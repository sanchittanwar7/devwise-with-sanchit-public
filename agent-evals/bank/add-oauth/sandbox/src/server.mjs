// Minimal HTTP request handler. No authentication yet.
export function handleRequest(req) {
  const path = req.path || '/';

  if (path === '/health') {
    return { status: 200, body: 'ok' };
  }

  return { status: 200, body: `hello ${path}` };
}
