/* classification lab — frontend logic */

const ENGINE_META = {
  model: { name: 'traditional classifier', tag: 'local tf-idf + naive bayes' },
  jev: { name: 'jev', tag: 'typesafe ai' },
  llm: { name: 'deepseek v4 pro', tag: 'llm' },
};

let TASKS = null;
let ENGINES = null;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// --- formatting helpers -----------------------------------------------------
function pct(v) {
  return v == null ? '—' : `${(v * 100).toFixed(1)}%`;
}
function money(v, digits = 6) {
  if (v == null) return '—';
  if (v === 0) return '$0.00';
  return `$${v.toFixed(digits)}`;
}
function ms(v) {
  if (v == null) return '—';
  if (v < 1) return '<1ms';
  return `${Math.round(v)}ms`;
}
function num(v) {
  if (v == null) return '—';
  return typeof v === 'number' ? v.toLocaleString() : String(v);
}
function sec(v) {
  return v == null ? '—' : `${(v / 1000).toFixed(2)}s`;
}
function truncate(s, n = 60) {
  s = String(s);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// --- tabs -------------------------------------------------------------------
function initTabs() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
      const name = tab.dataset.tab;
      $('#view-classify').classList.toggle('hidden', name !== 'classify');
      $('#view-compare').classList.toggle('hidden', name !== 'compare');
    });
  });
}

// --- bootstrap --------------------------------------------------------------
async function init() {
  initTabs();
  try {
    const res = await fetch('/api/tasks');
    const data = await res.json();
    TASKS = data.tasks;
    ENGINES = data.engines;
    renderStatus();
    buildClassifySections();
    buildCompareTaskSelect();
  } catch (err) {
    $('#status-line').textContent = `[!] failed to load: ${err.message}`;
    $('#status-line').classList.add('warn');
  }
}

function renderStatus() {
  const el = $('#status-line');
  const missing = [];
  if (!ENGINES.jev.available) missing.push('TYPESAFE_API_KEY');
  if (!ENGINES.llm.available) missing.push('DEEPSEEK_API_KEY');
  if (missing.length === 0) {
    el.textContent = '[ok] jev + llm configured · local models trained';
    el.classList.add('ok');
  } else {
    el.textContent = `[!] add ${missing.join(' / ')} to .env`;
    el.classList.add('warn');
  }
}

// --- classify sections ------------------------------------------------------
function buildClassifySections() {
  const container = $('#classify-sections');
  container.innerHTML = '';
  for (const [id, task] of Object.entries(TASKS)) {
    container.appendChild(buildClassifySection(id, task));
  }
}

function buildClassifySection(id, task) {
  const section = document.createElement('article');
  section.className = 'classify-section';
  section.dataset.task = id;

  const labels = task.labels.map((l) => `<code>${l}</code>`).join(' · ');

  section.innerHTML = `
    <header class="section-head">
      <h2>[+] ${task.heading}</h2>
      <p class="task-desc">${task.instruction} categories: ${labels}. the local model was trained on ${task.training.examples} labelled examples (${task.training.vocabulary} features).</p>
    </header>
    <div class="input-row">
      <textarea class="task-input" placeholder="${task.placeholder}"></textarea>
      <div class="btn-row">
        <button class="btn btn-secondary" data-engine="model">ask model</button>
        <button class="btn btn-secondary" data-engine="jev">ask jev</button>
        <button class="btn btn-secondary" data-engine="llm">ask llm</button>
      </div>
    </div>
    <div class="results-grid">
      ${['model', 'jev', 'llm'].map((e) => cardMarkup(e)).join('')}
    </div>
  `;

  const textarea = $('.task-input', section);

  $$('[data-engine]', section).forEach((btn) => {
    const engine = btn.dataset.engine;
    if ((engine === 'jev' && !ENGINES.jev.available) || (engine === 'llm' && !ENGINES.llm.available)) {
      btn.disabled = true;
      btn.title = 'API key not configured — see .env';
    }
    btn.addEventListener('click', () => runSingle(section, id, engine, textarea.value));
  });

  return section;
}

function cardMarkup(engine) {
  const meta = ENGINE_META[engine];
  return `
    <div class="result-card" data-engine="${engine}">
      <div class="rc-head">
        <span class="rc-engine">${meta.name}</span>
        <span class="rc-state">[—] waiting</span>
      </div>
      <div class="rc-body">
        <div class="rc-label">—</div>
        <div class="rc-conf">confidence —</div>
      </div>
      <div class="rc-meta">
        <div><span class="k">latency</span> —</div>
        <div><span class="k">cost</span> —</div>
        <div><span class="k">model</span> ${meta.tag}</div>
      </div>
    </div>
  `;
}

async function runSingle(section, taskId, engine, text) {
  if (!text.trim()) {
    const card = $(`.result-card[data-engine="${engine}"]`, section);
    setCardState(card, 'error', { error: 'enter some text first' });
    return;
  }
  const card = $(`.result-card[data-engine="${engine}"]`, section);
  setCardState(card, 'loading');

  try {
    const res = await fetch('/api/classify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: taskId, text, engine }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      setCardState(card, 'error', { error: data.error || `HTTP ${res.status}` });
      return;
    }
    setCardState(card, 'result', data.result, engine);
  } catch (err) {
    setCardState(card, 'error', { error: err.message });
  }
}

function setCardState(card, state, payload, engine) {
  const headState = $('.rc-state', card);
  const body = $('.rc-body', card);
  const meta = $('.rc-meta', card);

  if (state === 'loading') {
    headState.textContent = '[>] asking…';
    body.innerHTML = '<div class="rc-label rc-loading">working</div><div class="rc-conf">—</div>';
    meta.innerHTML = '';
    return;
  }

  if (state === 'error') {
    headState.textContent = '[x] error';
    body.innerHTML = `<div class="rc-error">${escapeHtml(payload.error)}</div>`;
    meta.innerHTML = '';
    return;
  }

  // result
  const r = payload;
  headState.textContent = '[ok] done';

  const probRows = r.probabilities
    ? Object.entries(r.probabilities)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([k, v]) => `
            <div class="prob-row">
              <span class="prob-name">${escapeHtml(k)}</span>
              <span class="prob-bar"><span class="prob-fill" style="width:${(v * 100).toFixed(1)}%"></span></span>
              <span class="prob-val">${(v * 100).toFixed(0)}%</span>
            </div>`,
        )
        .join('')
    : '<div class="rc-conf">no distribution (single label)</div>';

  body.innerHTML = `
    <div class="rc-label">${escapeHtml(r.label ?? 'unparseable')}</div>
    <div class="rc-conf">confidence ${pct(r.confidence)}</div>
    <div class="prob-list">${probRows}</div>
  `;

  const tokens =
    r.usage && r.usage.input_tokens != null
      ? `${num(r.usage.input_tokens)} in / ${num(r.usage.output_tokens)} out`
      : 'n/a (local)';

  const trained = r.trainedExamples ? `<div><span class="k">trained on</span> ${r.trainedExamples} examples</div>` : '';

  meta.innerHTML = `
    <div><span class="k">latency</span> ${ms(r.latencyMs)}</div>
    <div><span class="k">cost</span> ${money(r.costUsd)}</div>
    <div><span class="k">tokens</span> ${tokens}</div>
    <div><span class="k">model</span> ${escapeHtml(r.model || ENGINE_META[engine].tag)}</div>
    ${trained}
  `;

  if (r.raw) {
    const toggle = document.createElement('button');
    toggle.className = 'rc-raw-toggle';
    toggle.textContent = '[+] raw response';
    const raw = document.createElement('pre');
    raw.className = 'rc-raw';
    raw.hidden = true;
    raw.textContent = JSON.stringify(r.raw, null, 2);
    toggle.addEventListener('click', () => {
      raw.hidden = !raw.hidden;
      toggle.textContent = raw.hidden ? '[+] raw response' : '[-] raw response';
    });
    card.appendChild(toggle);
    card.appendChild(raw);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// --- compare view -----------------------------------------------------------
let compareQueries = [];

function buildCompareTaskSelect() {
  const sel = $('#compare-task');
  sel.innerHTML = '';
  for (const [id, task] of Object.entries(TASKS)) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = task.heading;
    sel.appendChild(opt);
  }
}

function initCompare() {
  const drop = $('#drop');
  const input = $('#file-input');
  const meta = $('#compare-meta');
  const runBtn = $('#run-compare');

  drop.addEventListener('click', () => input.click());
  input.addEventListener('change', (e) => e.target.files[0] && loadFile(e.target.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('dragover'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('dragover');
    const f = e.dataTransfer.files[0];
    if (f) loadFile(f);
  });

  runBtn.addEventListener('click', runCompare);
}

async function loadFile(file) {
  const text = await file.text();
  const parsed = parseQueries(text, file.name);
  compareQueries = parsed.queries.slice(0, 1000);
  const meta = $('#compare-meta');
  const runBtn = $('#run-compare');

  if (compareQueries.length === 0) {
    meta.textContent = '[x] no queries found in file';
    meta.classList.add('warn');
    runBtn.disabled = true;
    return;
  }

  const labelled = compareQueries.filter((q) => q.label).length;
  const overflow = parsed.queries.length > 1000 ? ' · truncated to 1000' : '';
  meta.textContent = `[ok] ${compareQueries.length} queries loaded · ${labelled} labelled${overflow}`;
  meta.classList.remove('warn');
  runBtn.disabled = false;
}

function parseQueries(text, filename) {
  const name = filename.toLowerCase();
  const queries = [];

  if (name.endsWith('.jsonl')) {
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try {
        const obj = JSON.parse(t);
        if (typeof obj === 'string') queries.push({ text: obj, label: null });
        else queries.push({ text: obj.text ?? obj.query ?? '', label: obj.label ?? null });
      } catch {
        queries.push({ text: t, label: null });
      }
    }
    return { queries };
  }

  const firstTab = text.indexOf('\t');
  const delim = name.endsWith('.csv') || (firstTab === -1 && text.includes(',')) ? ',' : firstTab !== -1 ? '\t' : '\n';

  if (name.endsWith('.txt') || (!name.endsWith('.csv') && !name.endsWith('.tsv'))) {
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (t) queries.push({ text: t, label: null });
    }
    return { queries };
  }

  const rows = parseDelimited(text, delim);
  for (const row of rows) {
    if (row.length === 0) continue;
    const txt = (row[0] || '').trim();
    if (!txt) continue;
    const label = row[1] ? String(row[1]).trim().toLowerCase().replace(/\s+/g, '_') : null;
    queries.push({ text: txt, label });
  }
  return { queries };
}

function parseDelimited(text, delim) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (inQuotes) {
      if (c === '"') {
        if (chars[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

async function runCompare() {
  const task = $('#compare-task').value;
  const runBtn = $('#run-compare');
  const progress = $('#progress');
  const results = $('#compare-results');

  runBtn.disabled = true;
  $('#compare-results').classList.add('hidden');
  progress.classList.remove('hidden');
  $('#progress-fill').style.width = '0%';
  $('#progress-meta').textContent = '[>] sending to jev + deepseek…';

  const started = performance.now();

  try {
    const res = await fetch('/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, queries: compareQueries }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let total = compareQueries.length * 2;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        const evt = JSON.parse(line);
        if (evt.type === 'start') {
          total = evt.total * 2;
        } else if (evt.type === 'progress') {
          const pctDone = total ? (evt.done / total) * 100 : 0;
          $('#progress-fill').style.width = `${pctDone}%`;
          const elapsed = ((performance.now() - started) / 1000).toFixed(1);
          $('#progress-meta').textContent = `[>] ${evt.done}/${total} · jev ${evt.doneJev} · llm ${evt.doneLlm} · ${elapsed}s`;
        } else if (evt.type === 'result') {
          renderCompareResults(evt.summary, evt.details);
        } else if (evt.type === 'error') {
          throw new Error(evt.message);
        }
      }
    }
    $('#progress-fill').style.width = '100%';
    $('#progress-meta').textContent = `[ok] complete in ${((performance.now() - started) / 1000).toFixed(1)}s`;
  } catch (err) {
    $('#progress-meta').textContent = `[x] ${err.message}`;
    $('#progress-meta').style.color = 'var(--danger)';
  } finally {
    runBtn.disabled = false;
  }
}

function renderCompareResults(summary, details) {
  const grid = $('#summary-grid');
  grid.innerHTML = '';

  const jev = summary.jev;
  const llm = summary.llm;

  if (jev) grid.appendChild(summaryCard('jev', 'typesafe ai', jev, summary));
  if (llm) grid.appendChild(summaryCard('llm', 'deepseek v4 pro', llm, summary));

  renderDetailTable(details);
  $('#download-csv').disabled = false;
  $('#download-csv').onclick = () => downloadCsv(details);

  $('#compare-results').classList.remove('hidden');
}

function summaryCard(engine, tag, s, summary) {
  const other = engine === 'jev' ? summary.llm : summary.jev;
  const winTime = other && s.totalWallMs <= other.totalWallMs;
  const winCost = other && s.costUsd <= other.costUsd;

  const el = document.createElement('div');
  el.className = 'summary-card';
  el.innerHTML = `
    <h3>${engine === 'jev' ? 'jev' : 'deepseek v4 pro'}</h3>
    <div class="sm-model">${escapeHtml(s.model || tag)}</div>
    <div class="metric"><span class="m-k">total time</span><span class="m-v ${winTime ? 'winner' : ''}">${sec(s.totalWallMs)}</span></div>
    <div class="metric"><span class="m-k">throughput</span><span class="m-v">${s.throughputPerSec != null ? `${s.throughputPerSec.toFixed(1)}/s` : '—'}</span></div>
    <div class="metric"><span class="m-k">avg latency</span><span class="m-v">${ms(s.avgLatencyMs)}</span></div>
    <div class="metric"><span class="m-k">p95 latency</span><span class="m-v">${ms(s.p95LatencyMs)}</span></div>
    <div class="metric"><span class="m-k">input tokens</span><span class="m-v">${num(s.totalInputTokens)}</span></div>
    <div class="metric"><span class="m-k">output tokens</span><span class="m-v">${num(s.totalOutputTokens)}</span></div>
    <div class="metric"><span class="m-k">total cost</span><span class="m-v ${winCost ? 'winner' : ''}">${money(s.costUsd, 4)}</span></div>
    <div class="metric"><span class="m-k">errors</span><span class="m-v">${s.errors}</span></div>
    ${s.accuracy ? `<div class="metric"><span class="m-k">accuracy (labelled)</span><span class="m-v">${s.accuracy.pct.toFixed(1)}% (${s.accuracy.correct}/${s.accuracy.total})</span></div>` : ''}
  `;
  return el;
}

function renderDetailTable(details) {
  const table = $('#detail-table');
  const jev = details.jev || [];
  const llm = details.llm || [];
  const n = Math.max(jev.length, llm.length);

  const hasLabels = jev.some((r) => r.expected) || llm.some((r) => r.expected);

  let head = '<thead><tr><th>#</th><th>query</th>';
  if (hasLabels) head += '<th>expected</th>';
  head += '<th>jev</th><th>jev ms</th><th>llm</th><th>llm ms</th></tr></thead>';

  let rows = '';
  for (let i = 0; i < n; i++) {
    const j = jev[i];
    const l = llm[i];
    const text = (j?.text || l?.text || '').trim();
    const expected = j?.expected || l?.expected || null;
    rows += '<tr>';
    rows += `<td>${i + 1}</td>`;
    rows += `<td title="${escapeHtml(text)}">${escapeHtml(truncate(text, 48))}</td>`;
    if (hasLabels) rows += `<td>${escapeHtml(expected || '')}</td>`;
    rows += `<td>${predCell(j, expected)}</td>`;
    rows += `<td>${ms(j?.latencyMs)}</td>`;
    rows += `<td>${predCell(l, expected)}</td>`;
    rows += `<td>${ms(l?.latencyMs)}</td>`;
    rows += '</tr>';
  }

  table.innerHTML = head + `<tbody>${rows}</tbody>`;
  $('#detail-title').textContent = `[+] per-query detail (${n} queries)`;
}

function predCell(r, expected) {
  if (!r) return '<td>—</td>';
  if (r.error) return `<td class="err" title="${escapeHtml(r.error)}">error</td>`;
  const cls = expected ? (r.prediction === expected ? 'match' : 'miss') : '';
  return `<td class="${cls}">${escapeHtml(r.prediction ?? '—')}</td>`;
}

function downloadCsv(details) {
  const jev = details.jev || [];
  const llm = details.llm || [];
  const n = Math.max(jev.length, llm.length);
  const lines = ['index,query,expected,jev_prediction,jev_latency_ms,llm_prediction,llm_latency_ms'];
  for (let i = 0; i < n; i++) {
    const j = jev[i] || {};
    const l = llm[i] || {};
    const cells = [
      i + 1,
      (j.text || l.text || '').replace(/"/g, '""'),
      (j.expected || l.expected || '').replace(/"/g, '""'),
      j.error ? `error:${j.error}` : (j.prediction || ''),
      j.latencyMs ?? '',
      l.error ? `error:${l.error}` : (l.prediction || ''),
      l.latencyMs ?? '',
    ];
    lines.push(cells.map((c) => `"${c}"`).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'jev-vs-llm.csv';
  a.click();
  URL.revokeObjectURL(url);
}

initCompare();
init();
