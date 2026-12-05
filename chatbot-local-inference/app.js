const form = document.querySelector('#form'), prompt = document.querySelector('#prompt'), model = document.querySelector('#model'), messagesEl = document.querySelector('#messages'), status = document.querySelector('#status'), send = document.querySelector('#send'), clear = document.querySelector('#clear');
let messages = [];
function render() { messagesEl.replaceChildren(); if (!messages.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Ask a question to start the conversation.'; messagesEl.append(p); } for (const item of messages) { const p = document.createElement('p'); p.className = 'message'; const label = document.createElement('strong'); label.textContent = item.role === 'user' ? 'YOU' : 'MODEL'; p.append(label, document.createTextNode(item.content)); messagesEl.append(p); } messagesEl.scrollTop = messagesEl.scrollHeight; }
function reset() { messages = []; status.textContent = ''; render(); }
clear.addEventListener('click', reset);
model.addEventListener('change', reset);
form.addEventListener('submit', async event => {
  event.preventDefault(); const text = prompt.value.trim(); if (!text) return;
  messages.push({ role: 'user', content: text }); prompt.value = ''; render();
  send.disabled = clear.disabled = model.disabled = true; status.textContent = 'Thinking locally…';
  try { const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model.value, messages }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Request failed.'); messages.push({ role: 'assistant', content: data.message }); status.textContent = ''; }
  catch (error) { messages.pop(); prompt.value = text; status.textContent = error.message; }
  finally { send.disabled = clear.disabled = model.disabled = false; render(); }
});
