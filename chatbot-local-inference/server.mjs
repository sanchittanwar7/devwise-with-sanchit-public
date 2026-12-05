import http from 'node:http';
import { readFile } from 'node:fs/promises';

// A deliberately small local-only proxy: browser → this server → Ollama.
const PORT = Number(process.env.PORT || 3000);
const models = new Set(['qwen3:8b', 'qwen2.5vl:7b']);
const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
const send = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'GET' && files[path]) {
    try { const [file, type] = files[path]; const body = await readFile(new URL(file, import.meta.url)); res.writeHead(200, { 'Content-Type': type }); res.end(body); } catch { send(res, 500, { error: 'Could not load the demo.' }); }
    return;
  }
  if (req.method !== 'POST' || path !== '/api/chat') return send(res, 404, { error: 'Not found.' });
  // Do not accept browser requests from other sites to this local service.
  const origin = req.headers.origin;
  if (origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) return send(res, 403, { error: 'Origin not allowed.' });
  try {
    let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 100000) return send(res, 413, { error: 'Conversation is too long. Start a new chat.' }); }
    const { model, messages } = JSON.parse(raw);
    if (!models.has(model) || !Array.isArray(messages) || !messages.length || messages.length > 50 || messages.some(m => !m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || m.content.length > 10000)) return send(res, 400, { error: 'Invalid model or conversation.' });
    const response = await fetch('http://127.0.0.1:11434/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages, stream: false, think: false }), signal: AbortSignal.timeout(180000) });
    const data = await response.json();
    if (!response.ok) return send(res, response.status, { error: data.error || 'Ollama could not run the model.' });
    if (!data.message?.content) return send(res, 502, { error: 'The model returned an empty response. Try again.' });
    send(res, 200, { message: data.message.content });
  } catch (error) { send(res, 502, { error: error.name === 'TimeoutError' ? 'Ollama took too long to respond.' : 'Could not reach Ollama. Open Ollama and make sure the selected model is downloaded.' }); }
}).listen(PORT, '127.0.0.1', () => console.log(`Demo ready at http://localhost:${PORT}`));
