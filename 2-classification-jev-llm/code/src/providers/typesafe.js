import { config, jevCostUsd } from '../config.js';

export class ConfigError extends Error {}
export class APIError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * Ask Jev (TypeSafe AI) a single Choice question and return a normalized
 * classification result.
 */
export async function classifyWithJev({ text, task }) {
  if (!config.typesafe.apiKey) {
    throw new ConfigError('TYPESAFE_API_KEY is not set. Add it to .env.');
  }

  const body = {
    state: text,
    model: config.typesafe.model,
    questions: {
      category: {
        type: 'choice',
        instructions: task.instruction,
        criteria: task.criteria,
      },
    },
  };

  const started = performance.now();
  let res;
  try {
    res = await fetch(`${config.typesafe.baseURL}/v1/systemone`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.typesafe.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new APIError(`Network error calling Jev: ${err.message}`, 0, null);
  }
  const latencyMs = performance.now() - started;

  let json;
  try {
    json = await res.json();
  } catch {
    throw new APIError(`Jev returned a non-JSON response (HTTP ${res.status})`, res.status, null);
  }

  if (!res.ok) {
    throw new APIError(`Jev error (HTTP ${res.status}): ${JSON.stringify(json)}`, res.status, json);
  }

  const answer = json?.answers?.category;
  if (!answer || answer.type !== 'choice') {
    throw new APIError('Jev response missing a choice answer', res.status, json);
  }

  const usage = json.usage || { input_tokens: 0, output_tokens: 0 };

  return {
    label: answer.choice,
    confidence: typeof answer.confidence === 'number' ? answer.confidence : null,
    probabilities: answer.probabilities || {},
    latencyMs,
    usage,
    costUsd: jevCostUsd(usage.input_tokens),
    model: json.model,
    raw: json,
  };
}
