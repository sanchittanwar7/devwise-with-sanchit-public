import 'dotenv/config';

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const env = process.env;

export const config = {
  port: num(env.PORT, 3100),

  provider: {
    apiKey: env.LLM_API_KEY || '',
    baseURL: (env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, ''),
    model: env.LLM_MODEL || 'deepseek-v4-pro',
    pricePerMtokInput: num(env.LLM_PRICE_PER_MTOK_INPUT, 0.66),
    pricePerMtokOutput: num(env.LLM_PRICE_PER_MTOK_OUTPUT, 1.98),
  },

  agent: {
    reasoning: env.AGENT_REASONING || 'low',
    temperature: num(env.AGENT_TEMPERATURE, 0.3),
    maxSteps: num(env.AGENT_MAX_STEPS, 20),
  },
};

// Cost helper. Per-token price = per-1M price / 1_000_000.
export function costUsd(promptTokens, completionTokens) {
  return (
    (promptTokens * config.provider.pricePerMtokInput) / 1_000_000 +
    (completionTokens * config.provider.pricePerMtokOutput) / 1_000_000
  );
}

// The `thinking` request field for a given reasoning level. `low` disables
// reasoning; `high` enables it. This is the DeepSeek shape — verify for other
// providers before recording.
export function thinkingFor(reasoning) {
  if (reasoning === 'high') return { type: 'enabled' };
  return { type: 'disabled' };
}
