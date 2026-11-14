const $ = (sel) => document.querySelector(sel);

const state = {
  data: null,
  taskId: null,
  configSlug: null,
  compareSlug: null,
  compareMode: false,
  openRuns: new Set(),
};

const el = {
  provider: $('#provider-chip'),
  live: $('#live-chip'),
  tabs: $('#task-tabs'),
  toolbar: $('#config-toolbar'),
  select: $('#config-select'),
  selectB: $('#config-select-b'),
  fieldB: $('#config-field-b'),
  labelA: $('#config-label-a'),
  compareBtn: $('#compare-btn'),
  metrics: $('#metrics'),
  compare: $('#compare'),
  runs: $('#runs'),
  runsTable: $('#runs-table'),
  empty: $('#empty'),
  footer: $('#footer'),
};

// ---------------------------------------------------------------- helpers
function fmtUsd(n) {
  return `$${Number(n || 0).toFixed(4)}`;
}
function fmtMs(n) {
  const v = Number(n || 0);
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`;
}
function fmtPct(x) {
  return `${(Number(x || 0) * 100).toFixed(0)}%`;
}
function fmtNum(n) {
  return Number(n || 0).toLocaleString();
}
function shortId(id) {
  return String(id).slice(0, 10);
}

function tasks() {
  return state.data?.tasks || [];
}
function taskResult() {
  return state.data?.results?.[state.taskId] || null;
}
function configs() {
  const r = taskResult();
  return r ? Object.values(r.configs) : [];
}
function getConfig(slug) {
  return taskResult()?.configs?.[slug] || null;
}
function currentConfig() {
  return getConfig(state.configSlug);
}

// ---------------------------------------------------------------- fetch
async function refresh() {
  try {
    const res = await fetch('/api/data');
    state.data = await res.json();
    renderProvider();
    renderTabs();
    renderAll();
    setLive('idle');
  } catch (err) {
    setLive('error', `fetch: ${err.message}`);
  }
}

function setLive(kind, text) {
  if (kind === 'idle') {
    el.live.textContent = '[·] idle';
    el.live.className = 'status-chip';
  } else if (kind === 'error') {
    el.live.textContent = `[!] ${text}`;
    el.live.className = 'status-chip err';
  } else {
    el.live.textContent = `[●] ${text}`;
    el.live.className = 'status-chip ok';
  }
}

function renderProvider() {
  const p = state.data.provider;
  if (p.configured) {
    el.provider.textContent = `[●] ${p.model}`;
    el.provider.className = 'status-chip ok';
  } else {
    el.provider.textContent = `[ ] ${p.model} (no key)`;
    el.provider.className = 'status-chip err';
  }
}

// ------------------------------------------------------------------ tabs
function renderTabs() {
  const list = tasks();
  if (list.length === 0) {
    el.tabs.innerHTML = '';
    return;
  }
  if (!state.taskId || !list.some((t) => t.id === state.taskId)) {
    state.taskId = list[0].id;
  }
  el.tabs.innerHTML = '';
  for (const t of list) {
    const btn = document.createElement('button');
    btn.className = `tab${t.id === state.taskId ? ' active' : ''}`;
    btn.textContent = `[${t.id}]`;
    btn.title = t.task;
    btn.addEventListener('click', () => {
      state.taskId = t.id;
      state.configSlug = null;
      state.compareSlug = null;
      state.openRuns.clear();
      renderTabs();
      renderAll();
    });
    el.tabs.appendChild(btn);
  }
}

// --------------------------------------------------------------- render
function renderAll() {
  const cfg = configs();
  const has = cfg.length > 0;

  el.toolbar.hidden = !has;
  el.metrics.hidden = !has;
  el.runs.hidden = !has;
  el.compare.hidden = !(has && state.compareMode);
  el.empty.hidden = has;

  if (!has) {
    el.footer.textContent = '[·] agent evals — run an eval to populate the dashboard';
    return;
  }

  renderSelect();
  renderMetrics();
  renderRuns();
  renderCompare();
  el.footer.textContent = `[·] ${state.taskId} · ${cfg.length} config${cfg.length > 1 ? 's' : ''}`;
}

function renderSelect() {
  const list = configs();
  if (!state.configSlug || !list.some((c) => c.slug === state.configSlug)) {
    state.configSlug = list[0].slug;
  }
  if (!state.compareSlug || !list.some((c) => c.slug === state.compareSlug) || state.compareSlug === state.configSlug) {
    state.compareSlug = list.find((c) => c.slug !== state.configSlug)?.slug || list[0].slug;
  }

  fillSelect(el.select, list, state.configSlug, (slug) => {
    state.configSlug = slug;
    state.openRuns.clear();
    renderMetrics();
    renderRuns();
    renderCompare();
  });

  fillSelect(el.selectB, list, state.compareSlug, (slug) => {
    state.compareSlug = slug;
    renderCompare();
  });

  el.fieldB.hidden = !state.compareMode;
  el.compareBtn.classList.toggle('active', state.compareMode);
  el.labelA.textContent = state.compareMode ? '[=] config A' : '[+] config';
}

function fillSelect(sel, list, value, onChange) {
  sel.innerHTML = '';
  for (const c of list) {
    const opt = document.createElement('option');
    opt.value = c.slug;
    opt.textContent = c.slug;
    sel.appendChild(opt);
  }
  sel.value = value;
  sel.onchange = () => onChange(sel.value);
}

// -------------------------------------------------------------- metrics
function renderMetrics() {
  const cfg = currentConfig();
  const s = cfg.summary;
  el.metrics.innerHTML = '';

  if (!s) return;

  const successTone = s.successRate >= 1 ? 'pass' : s.successRate > 0 ? 'warn' : 'fail';
  addMetric('success rate', fmtPct(s.successRate), `${s.passed}/${s.total} passed`, successTone);
  addMetric('avg cost', fmtUsd(s.avgCostUsd), `total ${fmtUsd(s.totalCostUsd)}`);
  addMetric('avg latency', fmtMs(s.avgLatencyMs), `p95 ${fmtMs(s.p95LatencyMs)}`);
  addMetric('avg tool calls', s.avgToolCalls.toFixed(1), `${s.avgModelCalls.toFixed(1)} model calls`);
  addMetric('avg tokens', fmtNum(s.avgTokens), `input/output per run`);
}

function addMetric(k, v, s, tone) {
  const div = document.createElement('div');
  div.className = 'metric';
  const kk = document.createElement('div');
  kk.className = 'k';
  kk.textContent = `[+] ${k}`;
  const vv = document.createElement('div');
  vv.className = `v${tone ? ` ${tone}` : ''}`;
  vv.textContent = v;
  const ss = document.createElement('div');
  ss.className = 's';
  ss.textContent = s;
  div.append(kk, vv, ss);
  el.metrics.appendChild(div);
}

// ------------------------------------------------------------------ runs
function renderRuns() {
  const cfg = currentConfig();
  const runs = cfg.runs;
  el.runsTable.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'run-head';
  head.style.cursor = 'default';
  head.innerHTML = [
    `<span class="cell mono">#</span>`,
    `<span class="cell mono">run</span>`,
    `<span class="cell hide-sm">cost</span>`,
    `<span class="cell">latency</span>`,
    `<span class="cell hide-sm">tokens</span>`,
    `<span class="cell hide-sm">tools</span>`,
    `<span class="cell"></span>`,
  ].join('');
  head.style.color = 'var(--dim)';
  head.style.fontSize = '12px';
  el.runsTable.appendChild(head);

  runs.forEach((run, i) => {
    const row = document.createElement('div');
    row.className = 'run-row';

    const m = run.metrics;
    const mark = run.error ? ['err', '[!]'] : run.passed ? ['pass', '[x]'] : ['fail', '[!]'];

    const rhead = document.createElement('div');
    rhead.className = 'run-head';
    rhead.innerHTML = [
      `<span class="cell mono">${i + 1}</span>`,
      `<span class="cell mono">${shortId(run.id)}</span>`,
      `<span class="cell hide-sm">${fmtUsd(m.costUsd)}</span>`,
      `<span class="cell">${fmtMs(m.latencyMs)}</span>`,
      `<span class="cell hide-sm">${fmtNum(m.totalTokens)}</span>`,
      `<span class="cell hide-sm">${m.toolCalls}</span>`,
      `<span class="cell mark ${mark[0]}">${mark[1]}</span>`,
    ].join('');

    rhead.addEventListener('click', () => {
      if (state.openRuns.has(run.id)) {
        state.openRuns.delete(run.id);
        row.classList.remove('open');
        row.querySelector('.trajectory')?.remove();
      } else {
        state.openRuns.add(run.id);
        row.classList.add('open');
        row.querySelector('.trajectory')?.remove();
        row.appendChild(trajectoryEl(run));
      }
    });

    row.appendChild(rhead);
    if (state.openRuns.has(run.id)) row.appendChild(trajectoryEl(run));
    el.runsTable.appendChild(row);
  });
}

function trajectoryEl(run) {
  const wrap = document.createElement('div');
  wrap.className = 'trajectory';

  if (run.error) {
    const e = document.createElement('div');
    e.className = 'traj-step';
    e.innerHTML = `<span class="idx">!!</span><span class="kind" style="color:var(--danger)">error</span><span class="detail">${run.error}</span>`;
    wrap.appendChild(e);
  }

  for (const ev of run.trajectory || []) {
    const step = document.createElement('div');
    step.className = 'traj-step';
    if (ev.kind === 'model') {
      step.innerHTML = [
        `<span class="idx">${ev.step}</span>`,
        `<span class="kind">model</span>`,
        `<span class="detail">in ${fmtNum(ev.promptTokens)} · out ${fmtNum(ev.completionTokens)} · ${fmtMs(ev.latencyMs)} · ${fmtUsd(ev.costUsd)}</span>`,
      ].join('');
    } else {
      const args = ev.args ? ` ${ev.args}` : '';
      step.innerHTML = [
        `<span class="idx">${ev.step}</span>`,
        `<span class="kind tool">${ev.name}</span>`,
        `<span class="detail">${args} → ${ev.result}</span>`,
      ].join('');
    }
    wrap.appendChild(step);
  }

  if (run.finalAnswer) {
    const fa = document.createElement('div');
    fa.className = 'traj-step';
    fa.innerHTML = `<span class="idx"></span><span class="kind" style="color:var(--mute)">done</span><span class="detail">${run.finalAnswer}</span>`;
    wrap.appendChild(fa);
  }

  return wrap;
}

// --------------------------------------------------------------- compare
function renderCompare() {
  if (!state.compareMode) {
    el.compare.innerHTML = '';
    return;
  }
  const a = getConfig(state.configSlug);
  const b = getConfig(state.compareSlug);
  if (!a || !b || !a.summary || !b.summary) {
    el.compare.innerHTML = '';
    return;
  }
  el.compare.innerHTML = '';
  el.compare.appendChild(compareCard(a, b));
  el.compare.appendChild(compareCard(b, a));
}

function compareCard(self, other) {
  const card = document.createElement('div');
  card.className = 'compare-card';
  const h = document.createElement('h3');
  h.textContent = `[=] ${self.slug}`;
  card.appendChild(h);

  // [label, value, rawDelta, lowerIsBetter]
  const rows = [
    ['success rate', fmtPct(self.summary.successRate), self.summary.successRate - other.summary.successRate, false],
    ['avg cost', fmtUsd(self.summary.avgCostUsd), self.summary.avgCostUsd - other.summary.avgCostUsd, true],
    ['avg latency', fmtMs(self.summary.avgLatencyMs), self.summary.avgLatencyMs - other.summary.avgLatencyMs, true],
    ['p95 latency', fmtMs(self.summary.p95LatencyMs), self.summary.p95LatencyMs - other.summary.p95LatencyMs, true],
    ['avg tool calls', self.summary.avgToolCalls.toFixed(1), self.summary.avgToolCalls - other.summary.avgToolCalls, true],
    ['avg tokens', fmtNum(self.summary.avgTokens), self.summary.avgTokens - other.summary.avgTokens, true],
    ['runs', `${self.summary.passed}/${self.summary.total}`, 0, null],
  ];

  for (const [label, value, rawDelta, lowerBetter] of rows) {
    const r = document.createElement('div');
    r.className = 'compare-row';
    const badge = deltaBadge(rawDelta, lowerBetter);
    r.innerHTML = `<span class="l">${label}</span><span>${value}${badge}</span>`;
    card.appendChild(r);
  }
  return card;
}

// Produce a small colored "Δ +0.0012" badge, green when self is better.
function deltaBadge(rawDelta, lowerBetter) {
  if (lowerBetter == null || rawDelta === 0) return '';
  const better = lowerBetter ? rawDelta < 0 : rawDelta > 0;
  const cls = better ? 'delta-better' : 'delta-worse';
  const sign = rawDelta > 0 ? '+' : '−';
  const mag = Math.abs(rawDelta);
  const text = mag < 1 && mag > 0 ? mag.toFixed(4) : mag.toFixed(1);
  return ` <span class="${cls}">${sign}${text}</span>`;
}

// --------------------------------------------------------------- init
el.compareBtn.addEventListener('click', () => {
  state.compareMode = !state.compareMode;
  renderAll();
});

refresh();
setInterval(refresh, 3000);
