import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import express from 'express';

import { config, engineStatus } from './config.js';
import { getTask, TASKS } from './tasks.js';
import { trainFromFile } from './classifier.js';
import { classifyWithJev, ConfigError } from './providers/typesafe.js';
import { classifyWithLLM } from './providers/deepseek.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');
const dataDir = path.join(__dirname, '..', 'data');

// ---------------------------------------------------------------------------
// Load labelled data and train the local (traditional) classifiers.
// ---------------------------------------------------------------------------
function loadData(name) {
  return JSON.parse(readFileSync(path.join(dataDir, name), 'utf8'));
}

// The demo has a single traditional model, trained on customer tickets. For
// the review task we deliberately reuse the SAME ticket-trained model: it will
// confidently return a ticket category for a product review — a wrong answer
// that demonstrates traditional models fail on data they were never trained on.
const ticketClassifier = trainFromFile('ticket', loadData('tickets.json').examples);

const classifiers = {
  ticket: ticketClassifier,
  review: ticketClassifier,
};

function classifyLocal(taskId, text) {
  const entry = classifiers[taskId];
  const started = performance.now();
  const { label, confidence, probabilities } = entry.model.predict(text);
  const latencyMs = performance.now() - started;
  return {
    label,
    confidence,
    probabilities,
    latencyMs,
    usage: { input_tokens: 0, output_tokens: 0 },
    costUsd: 0,
    model: 'tfidf-naive-bayes (local)',
    trainedExamples: entry.exampleCount,
    raw: null,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function mapConcurrent(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i += 1) workers.push(worker());
  await Promise.all(workers);
  return out;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(publicDir));

app.get('/api/tasks', (req, res) => {
  const tasks = {};
  for (const id of Object.keys(TASKS)) {
    const t = TASKS[id];
    tasks[id] = {
      id: t.id,
      name: t.name,
      heading: t.heading,
      inputLabel: t.inputLabel,
      placeholder: t.placeholder,
      instruction: t.instruction,
      labels: t.labels,
      criteria: t.criteria,
      training: {
        examples: classifiers[id].exampleCount,
        vocabulary: classifiers[id].model.vocabularySize,
      },
    };
  }
  res.json({ tasks, engines: engineStatus() });
});

app.post('/api/classify', async (req, res) => {
  const { task: taskId, text, engine } = req.body || {};

  if (!taskId || !TASKS[taskId]) {
    return res.status(400).json({ error: 'task must be "ticket" or "review"' });
  }
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' });
  }
  if (!['model', 'jev', 'llm'].includes(engine)) {
    return res.status(400).json({ error: 'engine must be "model", "jev", or "llm"' });
  }

  const task = getTask(taskId);
  const trimmed = text.trim();

  try {
    let result;
    if (engine === 'model') {
      result = classifyLocal(taskId, trimmed);
    } else if (engine === 'jev') {
      result = await classifyWithJev({ text: trimmed, task });
    } else {
      result = await classifyWithLLM({ text: trimmed, task });
    }
    return res.json({ task: taskId, engine, result });
  } catch (err) {
    const status = err instanceof ConfigError ? 400 : 500;
    return res.status(status).json({
      task: taskId,
      engine,
      error: err.message || String(err),
      configError: err instanceof ConfigError,
    });
  }
});

app.post('/api/compare', async (req, res) => {
  const { task: taskId, queries: rawQueries } = req.body || {};

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const send = (obj) => {
    if (!res.writableEnded) res.write(`${JSON.stringify(obj)}\n`);
  };

  try {
    if (!taskId || !TASKS[taskId]) throw new Error('task must be "ticket" or "review"');
    if (!Array.isArray(rawQueries) || rawQueries.length === 0) {
      throw new Error('queries must be a non-empty array');
    }

    const task = getTask(taskId);
    const queries = rawQueries
      .map((q) => (typeof q === 'string' ? { text: q } : q))
      .map((q) => ({ text: String(q?.text ?? '').trim(), label: q?.label ?? null }))
      .filter((q) => q.text.length > 0);

    if (queries.length === 0) throw new Error('no non-empty queries found');

    const maxQueries = 10000;
    if (queries.length > maxQueries) throw new Error(`too many queries (max ${maxQueries})`);

    if (!config.typesafe.apiKey && !config.deepseek.apiKey) {
      throw new ConfigError('Neither TYPESAFE_API_KEY nor DEEPSEEK_API_KEY is set.');
    }

    const total = queries.length;
    send({ type: 'start', task: taskId, total, jevConfigured: Boolean(config.typesafe.apiKey), llmConfigured: Boolean(config.deepseek.apiKey) });

    let doneJev = 0;
    let doneLlm = 0;
    const maybeProgress = () => {
      const done = doneJev + doneLlm;
      const of = total * 2;
      if (done % 5 === 0 || done >= of) {
        send({ type: 'progress', done, of, doneJev, doneLlm });
      }
    };

    async function runEngine(engine, classify, concurrency) {
      const started = performance.now();
      const perQuery = new Array(total);
      let sumLatency = 0;
      let inTokens = 0;
      let outTokens = 0;
      let cost = 0;
      let errors = 0;

      await mapConcurrent(queries, concurrency, async (q, i) => {
        try {
          const r = await classify(q.text);
          perQuery[i] = {
            i,
            text: q.text,
            expected: q.label,
            prediction: r.label,
            confidence: r.confidence,
            probabilities: r.probabilities,
            latencyMs: Math.round(r.latencyMs),
            error: null,
          };
          sumLatency += r.latencyMs;
          inTokens += r.usage?.input_tokens ?? 0;
          outTokens += r.usage?.output_tokens ?? 0;
          cost += r.costUsd ?? 0;
        } catch (err) {
          perQuery[i] = { i, text: q.text, expected: q.label, prediction: null, confidence: null, probabilities: null, latencyMs: null, error: err.message || String(err) };
          errors += 1;
        } finally {
          if (engine === 'jev') doneJev += 1;
          else doneLlm += 1;
          maybeProgress();
        }
      });

      const totalWallMs = performance.now() - started;
      const latencies = perQuery.filter((r) => r.latencyMs != null).map((r) => r.latencyMs).sort((a, b) => a - b);

      let accuracy = null;
      const labelled = perQuery.filter((r) => r.expected);
      if (labelled.length > 0) {
        const correct = labelled.filter((r) => r.prediction === r.expected).length;
        accuracy = { correct, total: labelled.length, pct: (correct / labelled.length) * 100 };
      }

      const summary = {
        engine,
        model: engine === 'jev' ? config.typesafe.model : config.deepseek.model,
        totalQueries: total,
        errors,
        totalWallMs: Math.round(totalWallMs),
        totalInputTokens: inTokens,
        totalOutputTokens: outTokens,
        costUsd: cost,
        avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
        p50LatencyMs: percentile(latencies, 50),
        p95LatencyMs: percentile(latencies, 95),
        throughputPerSec: totalWallMs > 0 ? total / (totalWallMs / 1000) : null,
        accuracy,
      };

      return { summary, perQuery };
    }

    const jevPromise = config.typesafe.apiKey
      ? runEngine('jev', (text) => classifyWithJev({ text, task }), config.concurrency.jev)
      : Promise.resolve(null);
    const llmPromise = config.deepseek.apiKey
      ? runEngine('llm', (text) => classifyWithLLM({ text, task }), config.concurrency.llm)
      : Promise.resolve(null);

    const [jev, llm] = await Promise.all([jevPromise, llmPromise]);

    send({
      type: 'result',
      summary: {
        jev: jev ? jev.summary : null,
        llm: llm ? llm.summary : null,
      },
      details: {
        jev: jev ? jev.perQuery : [],
        llm: llm ? llm.perQuery : [],
      },
    });
  } catch (err) {
    send({ type: 'error', message: err.message || String(err), configError: err instanceof ConfigError });
  }

  res.end();
});

app.listen(config.port, () => {
  console.log(`[classify-demo] listening on http://localhost:${config.port}`);
  console.log(`[classify-demo] Jev configured: ${Boolean(config.typesafe.apiKey)} (${config.typesafe.model})`);
  console.log(`[classify-demo] LLM configured: ${Boolean(config.deepseek.apiKey)} (${config.deepseek.model})`);
  console.log(`[classify-demo] traditional classifier trained on ${classifiers.ticket.exampleCount} ticket examples (reused for the review task to show untrained-data failure)`);
});
