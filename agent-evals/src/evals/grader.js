import { spawnSync } from 'node:child_process';

/**
 * Grade a finished run by executing the task's test suite in the work
 * directory. The caller is responsible for restoring the pristine `test.mjs`
 * before grading so the agent can't edit tests to fake a pass.
 */
export function runGrader(workDir) {
  const r = spawnSync(process.execPath, ['test.mjs'], {
    cwd: workDir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  const out = `${r.stdout || ''}${r.stderr ? `\n${r.stderr}` : ''}`;
  const checks = [...out.matchAll(/^(ok|not ok) - (.*)$/gm)].map((m) => ({
    name: m[2].trim(),
    passed: m[1] === 'ok',
  }));
  const passed = r.status === 0 && checks.length > 0 && checks.every((c) => c.passed);
  return { passed, checks, exitCode: r.status, output: out.trim() };
}
