# classification lab — model vs jev vs llm

A demo comparing three ways to classify short text, built for the DevWise video
*"Do we need another category of AI models?"*.

| Button | Engine | What it runs |
|---|---|---|
| `ask model` | Traditional classifier | Local TF-IDF + Multinomial Naive Bayes, trained on the bundled labelled data in `data/` |
| `ask jev` | Jev (TypeSafe AI) | `POST https://api.typesafe.ai/v1/systemone` with a `choice` question |
| `ask llm` | DeepSeek V4 Pro | `POST https://api.deepseek.com/chat/completions`, JSON mode, thinking disabled |

## Run it

```sh
cd 2-classification-jev-llm/code
cp .env.example .env        # then fill in your keys
npm install
npm start
```

Open http://localhost:3000

## What you need

- `TYPESAFE_API_KEY` — from the [TypeSafe console](https://console.typesafe.ai/)
- `DEEPSEEK_API_KEY` — from the [DeepSeek platform](https://platform.deepseek.com/)

The local `ask model` classifier works without any keys. The Jev and LLM
buttons (and the bulk comparison) need their keys.

## The two views

### classify
Two sections (ticket / review). Type text, hit each of the three buttons, and
compare the label, confidence, latency, cost, and token usage side by side.

### jev vs llm
Upload a file (up to 1000 queries) and run it against both Jev and DeepSeek to
compare total cost and time.

Accepted formats:

- **txt** — one query per line
- **csv / tsv** — first column is the text, optional second column is the
  expected label (used to report accuracy)
- **jsonl** — one JSON object per line: `{"text": "...", "label": "..."}`

## Pricing

Costs are computed from per-token prices in `.env` (see `.env.example`).
Defaults are the off-peak published rates at the time of writing. **These change —
verify current pricing before recording.** Peak DeepSeek rates are 2× the
off-peak values.

## Notes / caveats

- The local classifier is deliberately simple (Naive Bayes). It is a real
  trained model, not a hand-written rule set, and is intended to illustrate
  "train once, run offline, retrain when the task changes" — not to win on
  accuracy.
- The DeepSeek call uses `thinking: { type: "disabled" }` so latency and cost
  reflect generation only, not chain-of-thought.
- The `Jev vs LLM` tab runs both APIs concurrently; totals are wall-clock time
  for each engine's own concurrency pool (`COMPARE_CONCURRENCY_*` in `.env`).
