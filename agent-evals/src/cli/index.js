import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

import { config } from '../config.js';
import { loadBank, findTask } from '../evals/bank.js';
import { collectRun } from '../evals/collector.js';
import { appendRun, readRuns, summarize, ensureDir } from '../evals/results.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
export const BANK_DIR = path.join(ROOT, 'bank');
export const RESULTS_DIR = path.join(ROOT, 'results');

const VALUE_FLAGS = new Set([
  '--task', '--runs', '--model', '--reasoning', '--instructions', '--instructions-file',
  '--max-steps', '--parallel', '--temperature',
]);

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (VALUE_FLAGS.has(a)) opts[key] = argv[++i];
      else opts[key] = true;
    } else {
      opts._.push(a);
    }
  }
  return opts;
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
}

function shortHash(s) {
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 6);
}

function buildConfig(opts) {
  const model = opts.model || config.provider.model;
  const reasoning = opts.reasoning || config.agent.reasoning;
  const temperature = opts.temperature != null ? Number(opts.temperature) : config.agent.temperature;
  const maxSteps = opts['max-steps'] != null ? Number(opts['max-steps']) : config.agent.maxSteps;

  let instructions = null;
  if (opts.instructions) instructions = opts.instructions;
  if (opts['instructions-file']) instructions = fs.readFileSync(opts['instructions-file'], 'utf8').trim();

  const parts = [slugify(model), `r-${slugify(reasoning)}`];
  if (temperature !== config.agent.temperature) parts.push(`t-${temperature}`);
  if (instructions) parts.push(`i-${shortHash(instructions)}`);
  const slug = parts.join('__');

  return { model, reasoning, temperature, maxSteps, instructions, slug };
}

function fmtUsd(n) {
  return `$${n.toFixed(4)}`;
}
function fmtMs(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}ms`;
}

function printRunHeader(runIndex, total, taskId, cfg) {
  console.log('');
  console.log(`[run ${runIndex}/${total}] ${taskId} :: ${cfg.model} :: reasoning=${cfg.reasoning}`);
}

function printRun(record) {
  const m = record.metrics;
  const mark = record.error ? '[!] ERROR' : record.passed ? '[x] PASS' : '[!] FAIL';
  const line = [
    `  model calls: ${m.modelCalls}`,
    `tool calls: ${m.toolCalls}`,
    `tokens: ${m.totalTokens.toLocaleString()}`,
    `cost: ${fmtUsd(m.costUsd)}`,
    `latency: ${fmtMs(m.latencyMs)}`,
  ].join('  ');
  console.log(`  ${line}`);
  console.log(`  ${mark}${record.error ? `  ${record.error}` : ''}`);
}

function printSummary(title, summary) {
  console.log('');
  console.log(`── ${title} ──────────────────────────────`);
  console.log(`  success rate  ${(summary.successRate * 100).toFixed(1)}%   (${summary.passed}/${summary.total})`);
  console.log(`  avg cost      ${fmtUsd(summary.avgCostUsd)}`);
  console.log(`  avg latency   ${fmtMs(summary.avgLatencyMs)}   (p95 ${fmtMs(summary.p95LatencyMs)})`);
  console.log(`  avg tool calls ${summary.avgToolCalls.toFixed(1)}   avg tokens ${summary.avgTokens.toLocaleString()}`);
}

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

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function cmdList() {
  const bank = loadBank(BANK_DIR);
  if (bank.length === 0) {
    console.log('no tasks found in bank/');
    return;
  }
  console.log('question bank:');
  for (const t of bank) {
    const firstLine = t.task.split('\n')[0];
    console.log(`  [${t.id}]  ${firstLine}`);
  }
  console.log('');
  console.log('run one:  node bin/eval.js run --task <id> --runs 5');
}

async function cmdRun(opts) {
  const bank = loadBank(BANK_DIR);
  if (bank.length === 0) {
    console.log('error: no tasks found in bank/');
    return;
  }
  const taskId = opts.task;
  const taskDef = findTask(bank, taskId);
  if (!taskDef) {
    console.log(`error: unknown task "${taskId}". Available: ${bank.map((t) => t.id).join(', ')}`);
    return;
  }
  const runs = opts.runs != null ? Number(opts.runs) : 3;
  const parallel = opts.parallel != null ? Number(opts.parallel) : 1;
  const cfg = buildConfig(opts);

  const configDir = path.join(RESULTS_DIR, taskId);
  const runsFile = path.join(configDir, `${cfg.slug}.jsonl`);
  ensureDir(path.join(RESULTS_DIR, '.work'));

  console.log(`eval: ${taskId} x ${runs} runs`);
  console.log(`model: ${cfg.model}  reasoning: ${cfg.reasoning}  temperature: ${cfg.temperature}`);
  console.log(`config: ${cfg.slug}`);
  console.log(`log: ${path.relative(ROOT, runsFile)}`);

  const runIndex = Array.from({ length: runs }, (_, i) => i + 1);
  const records = await mapConcurrent(runIndex, parallel, async (i) => {
    const workDir = path.join(RESULTS_DIR, '.work', `${cfg.slug}-${i}-${Date.now().toString(36)}`);
    const record = await collectRun({ taskDef, config: cfg, workDir, runIndex: i });
    appendRun(runsFile, record);
    printRunHeader(i, runs, taskId, cfg);
    printRun(record);
    return record;
  });

  const all = readRuns(runsFile);
  const summary = summarize(all);
  if (summary) printSummary(taskId, summary);
}

function cmdResults() {
  const bank = loadBank(BANK_DIR);
  if (bank.length === 0) {
    console.log('no results yet — run an eval first.');
    return;
  }
  for (const t of bank) {
    const configDir = path.join(RESULTS_DIR, t.id);
    if (!fs.existsSync(configDir)) continue;
    const files = fs.readdirSync(configDir).filter((f) => f.endsWith('.jsonl'));
    for (const f of files) {
      const slug = f.replace(/\.jsonl$/, '');
      const summary = summarize(readRuns(path.join(configDir, f)));
      if (!summary) continue;
      printSummary(`${t.id} · ${slug}`, summary);
    }
  }
}

function cmdDashboard() {
  import('../server.js');
}

export async function main(argv) {
  const opts = parseArgs(argv);
  const cmd = opts._[0];

  if (!cmd || cmd === 'help') {
    console.log([
      'agent evals — a small benchmarking framework',
      '',
      'usage: node bin/eval.js <command> [flags]',
      '',
      'commands:',
      '  list        list tasks in the question bank',
      '  run         run the agent against a task N times and collect metrics',
      '  results     print collected summaries from the terminal',
      '  dashboard   start the visualization dashboard (http://localhost:<PORT>)',
      '',
      'run flags:',
      '  --task <id>            question-bank task id',
      '  --runs <n>             runs per eval (default 3)',
      '  --model <name>         model override',
      '  --reasoning low|high   reasoning effort (default from .env)',
      '  --temperature <n>      sampling temperature',
      '  --instructions <str>   custom system instructions',
      '  --max-steps <n>        max agent steps (default 20)',
      '  --parallel <n>         concurrent runs (default 1)',
    ].join('\n'));
    return;
  }

  if (cmd === 'list') return cmdList();
  if (cmd === 'run') return cmdRun(opts);
  if (cmd === 'results') return cmdResults();
  if (cmd === 'dashboard') return cmdDashboard();

  console.log(`unknown command "${cmd}" — run "node bin/eval.js help"`);
}
