import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const MAX_RESULT_CHARS = 4000;

// Tool definitions in OpenAI function-calling format.
export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories in the working directory, optionally under a sub-path.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Sub-path to list. Omit to list the root.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file and return its contents with line numbers.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to the working directory.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a file with the given content.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to the working directory.' },
          content: { type: 'string', description: 'Full file contents to write.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_tests',
      description: 'Run the project test suite and return the output and exit status.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish',
      description: 'Signal that you are done. Provide a one-line summary of what you changed.',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'One-line summary of the change.' },
        },
        required: ['summary'],
      },
    },
  },
];

function resolveInWork(workDir, rel) {
  const abs = path.resolve(workDir, rel || '.');
  if (abs !== workDir && !abs.startsWith(workDir + path.sep)) {
    throw new Error(`path escapes working directory: ${rel}`);
  }
  return abs;
}

function truncate(s) {
  return s.length > MAX_RESULT_CHARS ? `${s.slice(0, MAX_RESULT_CHARS)}\n… (truncated)` : s;
}

function listFiles(dir, prefix = '') {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.name !== 'node_modules' && e.name !== '.git')
    .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
  const lines = [];
  for (const e of entries) {
    lines.push(`${prefix}${e.name}${e.isDirectory() ? '/' : ''}`);
    if (e.isDirectory()) lines.push(...listFiles(path.join(dir, e.name), `${prefix}  `));
  }
  return lines;
}

function runTests(ctx) {
  // Restore the pristine test file so the agent can't edit tests to fake green.
  if (ctx.testSourcePath) {
    fs.copyFileSync(ctx.testSourcePath, path.join(ctx.workDir, 'test.mjs'));
  }
  const r = spawnSync(process.execPath, ['test.mjs'], {
    cwd: ctx.workDir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  const out = `${r.stdout || ''}${r.stderr ? `\n${r.stderr}` : ''}`.trim();
  const checks = [...out.matchAll(/^(ok|not ok) - (.*)$/gm)].map((m) => ({
    name: m[2].trim(),
    passed: m[1] === 'ok',
  }));
  const passed = checks.filter((c) => c.passed).length;
  const status = r.status === 0 ? 'pass' : 'fail';
  return {
    content: truncate(out || '(no test output)'),
    summary: `exit ${r.status} · ${passed}/${checks.length || 0} passed`,
    status,
  };
}

/**
 * Execute a tool call and return `{ content, summary }`.
 * `content` is the string fed back to the model; `summary` is a short
 * human-readable description recorded in the trajectory.
 */
export function executeTool(name, rawArgs, ctx) {
  let args = {};
  try {
    args = JSON.parse(rawArgs || '{}');
  } catch {
    args = {};
  }

  switch (name) {
    case 'list_files': {
      const dir = resolveInWork(ctx.workDir, args.path);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        return { content: `no such directory: ${args.path || '.'}`, summary: `list ${args.path || '.'} → missing` };
      }
      const lines = listFiles(dir);
      return { content: truncate(lines.join('\n') || '(empty)'), summary: `list ${args.path || '.'} → ${lines.length} entries` };
    }
    case 'read_file': {
      const abs = resolveInWork(ctx.workDir, args.path);
      if (!fs.existsSync(abs)) return { content: `no such file: ${args.path}`, summary: `read ${args.path} → missing` };
      const raw = fs.readFileSync(abs, 'utf8');
      const numbered = raw.split('\n').map((l, i) => `${String(i + 1).padStart(4)}  ${l}`).join('\n');
      return { content: truncate(numbered), summary: `read ${args.path} → ${raw.split('\n').length} lines` };
    }
    case 'write_file': {
      const abs = resolveInWork(ctx.workDir, args.path);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, String(args.content ?? ''));
      return { content: `wrote ${args.path} (${String(args.content ?? '').length} chars)`, summary: `write ${args.path}` };
    }
    case 'run_tests':
      return runTests(ctx);
    case 'finish':
      return { content: JSON.stringify({ ok: true, summary: args.summary || '' }), summary: `finish: ${args.summary || ''}` };
    default:
      return { content: `unknown tool: ${name}`, summary: `unknown: ${name}` };
  }
}
