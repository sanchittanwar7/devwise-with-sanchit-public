# agent evals — a small benchmarking framework

A live demo for the DevWise video *"Evals Are the New Integration Tests"*. It is
a real (if small) benchmarking framework for a coding agent: a question bank, a
CLI to run evals, a collector that records metrics from every agentic session,
and a dashboard to visualize them.

## The five pieces

| Piece | Where | What it does |
|---|---|---|
| agent | `src/agent/` | A real LLM + tool loop (`list_files`, `read_file`, `write_file`, `run_tests`, `finish`) |
| question bank | `bank/` | Tasks the agent must solve, each with a pristine test suite + initial sandbox |
| CLI | `bin/eval.js` | `list` / `run` / `results` / `dashboard` — runs the agent N times per task |
| collector | `src/evals/collector.js` | Traces every model + tool step, aggregates success / cost / latency / tokens / trajectory |
| dashboard | `src/server.js` + `public/` | Dark terminal dashboard (OpenCode design language) reading the collected JSONL |

## Run it

```sh
cd 6-agent-evals/code
cp .env.example .env        # fill in LLM_API_KEY
npm install

# 1. list the question bank
node bin/eval.js list

# 2. run an eval — same task, same settings, multiple times
node bin/eval.js run --task add-oauth --runs 5

# 3. switch the model / reasoning effort and run again (the "compare" beat)
node bin/eval.js run --task add-oauth --runs 5 --reasoning high

# 4. open the dashboard
npm start                   # http://localhost:3100
```

The dashboard auto-refreshes every 3s. Click a run row to expand its full
trajectory. Hit `[=] compare` to diff two configs side by side.

## What you need

- `LLM_API_KEY` — an OpenAI-compatible key. Defaults to DeepSeek
  (`LLM_BASE_URL`, `LLM_MODEL`, `LLM_PRICE_PER_MTOK_*`). Any OpenAI-compatible
  endpoint works.

