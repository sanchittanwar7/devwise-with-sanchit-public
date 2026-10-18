import 'dotenv/config';

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const env = process.env;

export const config = {
  port: num(env.PORT, 3000),

  typesafe: {
    apiKey: env.TYPESAFE_API_KEY || '',
    baseURL: (env.TYPESAFE_BASE_URL || 'https://api.typesafe.ai').replace(/\/+$/, ''),
    model: env.TYPESAFE_MODEL || 'jev-latest',
    // $ per 1M input tokens (output tokens are free).
    pricePerMtokInput: num(env.TYPESAFE_PRICE_PER_MTOK_INPUT, 0.042),
  },

  deepseek: {
    apiKey: env.DEEPSEEK_API_KEY || '',
    baseURL: (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, ''),
    model: env.DEEPSEEK_MODEL || 'deepseek-v4-pro',
    // $ per 1M tokens, off-peak. Peak is 2x these values.
    pricePerMtokInput: num(env.DEEPSEEK_PRICE_PER_MTOK_INPUT, 0.66),
    pricePerMtokOutput: num(env.DEEPSEEK_PRICE_PER_MTOK_OUTPUT, 1.98),
  },

  concurrency: {
    llm: num(env.COMPARE_CONCURRENCY_LLM, 8),
    jev: num(env.COMPARE_CONCURRENCY_JEV, 16),
  },
};

// Cost helpers. Per-token price = per-1M price / 1_000_000.
export function jevCostUsd(inputTokens) {
  return (inputTokens * config.typesafe.pricePerMtokInput) / 1_000_000;
}

export function deepseekCostUsd(promptTokens, completionTokens) {
  return (
    (promptTokens * config.deepseek.pricePerMtokInput) / 1_000_000 +
    (completionTokens * config.deepseek.pricePerMtokOutput) / 1_000_000
  );
}

export function engineStatus() {
  return {
    model: {
      available: true,
      kind: 'traditional classifier (local TF-IDF + Naive Bayes)',
    },
    jev: {
      available: Boolean(config.typesafe.apiKey),
      model: config.typesafe.model,
      baseURL: config.typesafe.baseURL,
      pricePerMtokInput: config.typesafe.pricePerMtokInput,
    },
    llm: {
      available: Boolean(config.deepseek.apiKey),
      model: config.deepseek.model,
      baseURL: config.deepseek.baseURL,
      pricePerMtokInput: config.deepseek.pricePerMtokInput,
      pricePerMtokOutput: config.deepseek.pricePerMtokOutput,
    },
  };
}
