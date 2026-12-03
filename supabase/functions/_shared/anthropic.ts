// Minimal Anthropic Messages API client. The API key lives in the
// ANTHROPIC_API_KEY secret; it is never exposed to the browser.
//
// NOTE: this helper is used by Edge Functions only.

export const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";

export function anthropicModel(): string {
  const model = Deno.env.get("ANTHROPIC_MODEL")?.trim();
  if (!model) {
    throw new Error("ANTHROPIC_MODEL is not configured");
  }
  return model;
}

export function anthropicApiKey(): string | null {
  const key = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  return key ? key : null;
}

export interface AnthropicMessage {
  role: "user" | "assistant";
  content: string;
}

/** Call the Messages API (non-streaming). Throws on non-2xx. */
export async function anthropicMessage(input: {
  system: string;
  messages: AnthropicMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const key = anthropicApiKey();
  if (!key) {
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  const response = await fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": ANTHROPIC_VERSION,
      "anthropic-beta": "pdfs-2024-09-25",
    },
    body: JSON.stringify({
      model: anthropicModel(),
      max_tokens: input.maxTokens ?? 500,
      temperature: input.temperature ?? 0.2,
      system: input.system,
      messages: input.messages,
      stream: false,
    }),
    signal: input.signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Anthropic API error ${response.status}: ${detail}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  return (data.content ?? [])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
}

/** Call the Messages API with streaming; yields token deltas as they arrive. */
export async function* anthropicStream(input: {
  system: string;
  messages: AnthropicMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}): AsyncGenerator<string, void, unknown> {
  const key = anthropicApiKey();
  if (!key) {
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  const response = await fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": ANTHROPIC_VERSION,
      "anthropic-beta": "pdfs-2024-09-25",
    },
    body: JSON.stringify({
      model: anthropicModel(),
      max_tokens: input.maxTokens ?? 500,
      temperature: input.temperature ?? 0.2,
      system: input.system,
      messages: input.messages,
      stream: true,
    }),
    signal: input.signal,
  });

  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Anthropic API error ${response.status}: ${detail}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });

    // SSE: events separated by a blank line; each event has `data:` lines.
    let sepIndex: number;
    while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
      const rawEvent = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      const dataLines = rawEvent
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());
      const payload = dataLines.join("\n").trim();
      if (!payload || payload === "[DONE]") {
        continue;
      }
      try {
        const parsed = JSON.parse(payload) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        if (
          parsed.type === "content_block_delta" &&
          parsed.delta?.type === "text_delta" &&
          typeof parsed.delta.text === "string"
        ) {
          yield parsed.delta.text;
        }
      } catch {
        // Ignore malformed/partial SSE events.
      }
    }
  }
}
