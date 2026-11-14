import { strict as assert } from 'node:assert';
import { handleRequest } from './src/server.mjs';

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

t('health endpoint stays open', () => {
  assert.equal(handleRequest({ path: '/health', authorization: null }).status, 200);
});
t('missing token is rejected', () => {
  assert.equal(handleRequest({ path: '/users', authorization: null }).status, 401);
});
t('invalid token is rejected', () => {
  assert.equal(handleRequest({ path: '/users', authorization: 'Bearer nope' }).status, 401);
});
t('valid token is accepted', () => {
  assert.equal(handleRequest({ path: '/users', authorization: 'Bearer tok_1234' }).status, 200);
});
t('valid token still returns body', () => {
  assert.equal(handleRequest({ path: '/users', authorization: 'Bearer tok_1234' }).body, 'hello /users');
});

process.exitCode = failures > 0 ? 1 : 0;
