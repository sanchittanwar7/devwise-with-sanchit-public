import fs from 'node:fs';
import path from 'node:path';

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function appendRun(file, record) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`);
}

export function readRuns(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function avg(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

export function summarize(runs) {
  const total = runs.length;
  if (total === 0) return null;
  const passed = runs.filter((r) => r.passed).length;
  const lat = runs.map((r) => r.metrics.latencyMs).sort((a, b) => a - b);
  const costs = runs.map((r) => r.metrics.costUsd);
  return {
    total,
    passed,
    failed: total - passed,
    successRate: passed / total,
    avgCostUsd: avg(costs),
    totalCostUsd: costs.reduce((a, b) => a + b, 0),
    avgLatencyMs: Math.round(avg(lat)),
    p50LatencyMs: Math.round(percentile(lat, 50)),
    p95LatencyMs: Math.round(percentile(lat, 95)),
    avgToolCalls: avg(runs.map((r) => r.metrics.toolCalls)),
    avgModelCalls: avg(runs.map((r) => r.metrics.modelCalls)),
    avgTokens: Math.round(avg(runs.map((r) => r.metrics.totalTokens))),
  };
}
