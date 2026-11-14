import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import express from 'express';

import { config } from './config.js';
import { loadBank } from './evals/bank.js';
import { readRuns, summarize } from './evals/results.js';
import { BANK_DIR, RESULTS_DIR } from './cli/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');

function collectData() {
  const bank = loadBank(BANK_DIR);
  const results = {};
  for (const t of bank) {
    const configDir = path.join(RESULTS_DIR, t.id);
    const configs = {};
    if (fs.existsSync(configDir)) {
      for (const f of fs.readdirSync(configDir).filter((f) => f.endsWith('.jsonl'))) {
        const slug = f.replace(/\.jsonl$/, '');
        const runs = readRuns(path.join(configDir, f));
        configs[slug] = {
          slug,
          model: runs[0]?.model ?? slug,
          reasoning: runs[0]?.reasoning ?? null,
          summary: summarize(runs),
          runs,
        };
      }
    }
    results[t.id] = { id: t.id, task: t.task, configs };
  }
  return {
    provider: {
      model: config.provider.model,
      baseURL: config.provider.baseURL,
      configured: Boolean(config.provider.apiKey),
    },
    tasks: bank.map((t) => ({ id: t.id, task: t.task })),
    results,
  };
}

const app = express();
app.use(express.static(publicDir));

app.get('/api/data', (_req, res) => {
  res.json(collectData());
});

app.listen(config.port, () => {
  console.log(`[agent-evals] dashboard on http://localhost:${config.port}`);
  console.log(`[agent-evals] provider: ${config.provider.model} (${config.provider.baseURL}) configured=${Boolean(config.provider.apiKey)}`);
});
