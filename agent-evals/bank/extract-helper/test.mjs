import { strict as assert } from 'node:assert';
import * as form from './src/form.mjs';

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

t('isValidEmail is exported as a function', () => {
  assert.equal(typeof form.isValidEmail, 'function');
});
t('isValidEmail accepts a normal email', () => {
  assert.equal(form.isValidEmail('a@b.co'), true);
});
t('isValidEmail rejects garbage', () => {
  assert.equal(form.isValidEmail('not-an-email'), false);
});
t('validateUser still works', () => {
  assert.deepEqual(form.validateUser({ email: 'a@b.co', name: 'Ana' }), { ok: true });
  assert.deepEqual(form.validateUser({ email: 'bad', name: 'Ana' }), { ok: false, error: 'email' });
});
t('validateSignup still works', () => {
  assert.deepEqual(form.validateSignup({ email: 'a@b.co', password: 'longenough' }), { ok: true });
  assert.deepEqual(form.validateSignup({ email: 'a@b.co', password: 'short' }), { ok: false, error: 'password' });
});

process.exitCode = failures > 0 ? 1 : 0;
