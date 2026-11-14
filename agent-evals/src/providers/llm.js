import { config, costUsd, thinkingFor } from '../config.js';

export class LLMError extends Error {
  constructor(message, status = 0, body = null) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * One OpenAI-compatible chat completion (with optional tool calls).
 * Defaults to the DeepSeek provider; any OpenAI-compatible base URL works.
 */
export async function chatCompletion({ messages, tools, model, reasoning, temperature }) {
  if (!config.provider.apiKey) {
    throw new LLMError('LLM_API_KEY is not set. Add it to .env.');
  }

  const body = {
    model: model || config.provider.model,
    messages,
    temperature,
    thinking: thinkingFor(reasoning),
    stream: false,
  };
  if (tools && tools.length) body.tools = tools;

  const started = performance.now();
  let res;
  try {
    res = await fetch(`${config.provider.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.provider.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new LLMError(`Network error calling LLM: ${err.message}`);
  }
  const latencyMs = performance.now() - started;

  let json;
  try {
    json = await res.json();
  } catch {
    throw new LLMError(`LLM returned a non-JSON response (HTTP ${res.status})`, res.status, null);
  }

  if (!res.ok) {
    throw new LLMError(
      `LLM error (HTTP ${res.status}): ${JSON.stringify(json).slice(0, 500)}`,
      res.status,
      json,
    );
  }

  const message = json?.choices?.[0]?.message ?? {};
  const usage = json?.usage ?? {};
  const promptTokens = usage.prompt_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? 0;

  return {
    content: message.content ?? '',
    reasoningContent: message.reasoning_content ?? '',
    toolCalls: message.tool_calls ?? [],
    promptTokens,
    completionTokens,
    latencyMs,
    costUsd: costUsd(promptTokens, completionTokens),
    model: json.model || body.model,
    raw: json,
  };
}
