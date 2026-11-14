import { chatCompletion } from '../providers/llm.js';
import { TOOL_DEFS, executeTool } from './tools.js';

const DEFAULT_INSTRUCTIONS = [
  'You are a coding agent working inside a small project.',
  'You can list files, read files, write files, and run the test suite.',
  'Solve the user task by modifying the project: read the relevant files first,',
  'make the change, then run the tests and iterate until they pass.',
  'When you are done, call `finish` with a one-line summary.',
].join(' ');

function summarizeArgs(name, args) {
  switch (name) {
    case 'read_file':
    case 'write_file':
    case 'list_files':
      return args.path || '.';
    case 'finish':
      return String(args.summary || '').slice(0, 120);
    default:
      return '';
  }
}

/**
 * Run the agent loop. Returns the full trajectory and aggregate usage so the
 * collector can record metrics without re-reading the transcript.
 */
export async function runAgent({ task, ctx, config, onEvent }) {
  const messages = [
    { role: 'system', content: config.instructions || DEFAULT_INSTRUCTIONS },
    { role: 'user', content: task },
  ];

  const trajectory = [];
  const totals = {
    promptTokens: 0,
    completionTokens: 0,
    costUsd: 0,
    latencyMs: 0,
    modelCalls: 0,
    toolCalls: 0,
  };
  let finalAnswer = '';
  let finished = false;

  for (let step = 0; step < config.maxSteps; step += 1) {
    const r = await chatCompletion({
      messages,
      tools: TOOL_DEFS,
      model: config.model,
      reasoning: config.reasoning,
      temperature: config.temperature,
    });

    totals.promptTokens += r.promptTokens;
    totals.completionTokens += r.completionTokens;
    totals.costUsd += r.costUsd;
    totals.latencyMs += r.latencyMs;
    totals.modelCalls += 1;

    messages.push({
      role: 'assistant',
      content: r.content || null,
      tool_calls: r.toolCalls.length
        ? r.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.function?.name, arguments: tc.function?.arguments },
          }))
        : undefined,
    });

    const modelEvent = {
      step,
      kind: 'model',
      content: (r.content || '').slice(0, 200),
      promptTokens: r.promptTokens,
      completionTokens: r.completionTokens,
      latencyMs: Math.round(r.latencyMs),
      costUsd: r.costUsd,
    };
    trajectory.push(modelEvent);
    onEvent?.({ type: 'model', ...modelEvent });

    if (r.toolCalls.length === 0) {
      finalAnswer = r.content || '';
      break;
    }

    for (const tc of r.toolCalls) {
      const name = tc.function?.name;
      const tStarted = performance.now();
      let result;
      try {
        result = executeTool(name, tc.function?.arguments, ctx);
      } catch (err) {
        result = { content: `error: ${err.message}`, summary: `${name} error` };
      }
      const tLatencyMs = performance.now() - tStarted;
      totals.toolCalls += 1;

      const toolEvent = {
        step,
        kind: 'tool',
        name,
        args: summarizeArgs(name, safeParse(tc.function?.arguments)),
        result: result.summary,
        latencyMs: Math.round(tLatencyMs),
      };
      trajectory.push(toolEvent);
      onEvent?.({ type: 'tool', ...toolEvent });

      if (name === 'finish') {
        finished = true;
        finalAnswer = safeParse(tc.function?.arguments)?.summary || '';
      }

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: result.content,
      });
    }

    if (finished) break;
  }

  return {
    trajectory,
    totals,
    finalAnswer,
    finished,
    steps: trajectory.length,
  };
}

function safeParse(s) {
  try {
    return JSON.parse(s || '{}');
  } catch {
    return {};
  }
}
