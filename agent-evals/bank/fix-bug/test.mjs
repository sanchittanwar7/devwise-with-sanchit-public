import { strict as assert } from 'node:assert';
import { dedupe } from './src/store.mjs';

let failures = 0;
function t(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`not ok - ${name}`);
    console.log(`    ${err.message}`);
  }
}

t('dedupes numbers', () => {
  assert.deepEqual(dedupe([1, 2, 2, 3]), [1, 2, 3]);
});
t('preserves first-seen order', () => {
  assert.deepEqual(dedupe(['a', 'b', 'a', 'c']), ['a', 'b', 'c']);
});
t('handles empty input', () => {
  assert.deepEqual(dedupe([]), []);
});
t('leaves unique input unchanged', () => {
  assert.deepEqual(dedupe([1, 2, 3]), [1, 2, 3]);
});

process.exitCode = failures > 0 ? 1 : 0;
