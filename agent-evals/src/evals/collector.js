import fs from 'node:fs';
import path from 'node:path';
import { runAgent } from '../agent/agent.js';
import { runGrader } from './grader.js';

/**
 * Collect one agentic run: copy the sandbox, run the agent, grade the result,
 * and return a full run record for the collector log.
 */
export async function collectRun({ taskDef, config, workDir, runIndex }) {
  const id = `${Date.now().toString(36)}-${runIndex}-${Math.random().toString(36).slice(2, 6)}`;

  fs.cpSync(taskDef.sandboxDir, workDir, { recursive: true });
  // Seed the pristine tests so the agent can read the contract immediately.
  fs.copyFileSync(taskDef.testPath, path.join(workDir, 'test.mjs'));

  const ctx = { workDir, testSourcePath: taskDef.testPath };
  const events = [];
  const startedAt = new Date().toISOString();
  const started = performance.now();

  let agent;
  let error = null;
  try {
    agent = await runAgent({
      task: taskDef.task,
      ctx,
      config,
      onEvent: (e) => events.push(e),
    });
  } catch (err) {
    error = err.message || String(err);
  }

  const wallMs = performance.now() - started;
  const endedAt = new Date().toISOString();

  // Restore pristine tests before grading (agent may have edited test.mjs).
  let grade = { passed: false, checks: [] };
  if (!error) {
    fs.copyFileSync(taskDef.testPath, path.join(workDir, 'test.mjs'));
    grade = runGrader(workDir);
  }

  const t = agent ? agent.totals : { promptTokens: 0, completionTokens: 0, costUsd: 0, latencyMs: 0, modelCalls: 0, toolCalls: 0 };

  return {
    id,
    taskId: taskDef.id,
    configSlug: config.slug,
    model: config.model,
    reasoning: config.reasoning,
    temperature: config.temperature,
    startedAt,
    endedAt,
    wallMs: Math.round(wallMs),
    passed: grade.passed,
    checks: grade.checks,
    error,
    metrics: {
      modelCalls: t.modelCalls,
      toolCalls: t.toolCalls,
      steps: agent ? agent.steps : 0,
      inputTokens: t.promptTokens,
      outputTokens: t.completionTokens,
      totalTokens: t.promptTokens + t.completionTokens,
      costUsd: t.costUsd,
      latencyMs: Math.round(wallMs),
    },
    finalAnswer: agent ? agent.finalAnswer : '',
    trajectory: agent ? agent.trajectory : [],
  };
}
