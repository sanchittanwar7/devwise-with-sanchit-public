import fs from 'node:fs';
import path from 'node:path';

/**
 * Load the question bank. Each task is a directory containing:
 *   task.md      — the natural-language task given to the agent
 *   test.mjs     — the pristine test suite (re-injected before every run)
 *   sandbox/     — the initial project state the agent edits
 */
export function loadBank(bankDir) {
  if (!fs.existsSync(bankDir)) return [];
  return fs
    .readdirSync(bankDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => {
      const dir = path.join(bankDir, d.name);
      const taskPath = path.join(dir, 'task.md');
      const testPath = path.join(dir, 'test.mjs');
      const sandboxDir = path.join(dir, 'sandbox');
      if (!fs.existsSync(taskPath) || !fs.existsSync(testPath) || !fs.existsSync(sandboxDir)) {
        return null;
      }
      return {
        id: d.name,
        task: fs.readFileSync(taskPath, 'utf8').trim(),
        testPath,
        sandboxDir,
      };
    })
    .filter(Boolean);
}

export function findTask(bank, id) {
  return bank.find((t) => t.id === id);
}
