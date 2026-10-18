import { config, deepseekCostUsd } from '../config.js';
import { ConfigError, APIError } from './typesafe.js';

function buildPrompt(task) {
  const categories = task.labels.join(', ');
  return [
    'You are a text classifier. Classify the text into exactly one category and return JSON.',
    `Allowed categories: ${categories}.`,
    'Category definitions (JSON):',
    JSON.stringify(task.criteria, null, 2),
    'Return only a JSON object in this exact shape (the word json appears here):',
    '{"category": "<one of the allowed categories>", "confidence": <number from 0 to 1>}',
  ].join('\n');
}

function normalizeLabel(raw, task) {
  if (typeof raw !== 'string') return null;
  const norm = raw
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
  for (const label of task.labels) {
    if (label === norm || label.toLowerCase() === norm) return label;
  }
  return null;
}

/**
 * Ask DeepSeek V4 Pro to classify text, using JSON mode with thinking mode
 * disabled so we measure a fair, generation-only cost/latency.
 */
export async function classifyWithLLM({ text, task }) {
  if (!config.deepseek.apiKey) {
    throw new ConfigError('DEEPSEEK_API_KEY is not set. Add it to .env.');
  }

  const body = {
    model: config.deepseek.model,
    messages: [
      { role: 'system', content: buildPrompt(task) },
      { role: 'user', content: text },
    ],
    response_format: { type: 'json_object' },
    thinking: { type: 'disabled' },
    temperature: 0,
    max_tokens: 200,
    stream: false,
  };

  const started = performance.now();
  let res;
  try {
    res = await fetch(`${config.deepseek.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.deepseek.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new APIError(`Network error calling DeepSeek: ${err.message}`, 0, null);
  }
  const latencyMs = performance.now() - started;

  let json;
  try {
    json = await res.json();
  } catch {
    throw new APIError(`DeepSeek returned a non-JSON response (HTTP ${res.status})`, res.status, null);
  }

  if (!res.ok) {
    throw new APIError(`DeepSeek error (HTTP ${res.status}): ${JSON.stringify(json)}`, res.status, json);
  }

  const content = json?.choices?.[0]?.message?.content ?? '';
  const usage = json?.usage || {};

  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch {
    parsed = null;
  }

  let label = parsed?.category != null ? normalizeLabel(parsed.category, task) : null;
  let confidence = typeof parsed?.confidence === 'number' ? parsed.confidence : null;

  if (label == null) {
    // Fall back to a naive label contained verbatim in the raw content.
    label = task.labels.find((l) => content.toLowerCase().includes(l)) || null;
  }

  const promptTokens = usage.prompt_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? 0;

  return {
    label,
    confidence,
    probabilities: null,
    latencyMs,
    usage: { input_tokens: promptTokens, output_tokens: completionTokens },
    costUsd: deepseekCostUsd(promptTokens, completionTokens),
    model: json?.model || config.deepseek.model,
    raw: json,
    parsed,
    unparseable: label == null,
  };
}
