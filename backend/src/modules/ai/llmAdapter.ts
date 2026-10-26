// The same Channel Adapter philosophy already used for OTA sync and
// notifications, applied to the LLM itself: the WhatsApp AI Front Desk (and
// later, AI Operations Intelligence) call only this interface, never a
// specific provider's SDK directly — swapping Gemini for Groq or Anthropic
// is a config change (LLM_PROVIDER), never a rewrite of the agent logic.
export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LlmAdapter {
  readonly provider: string;
  generateReply(system: string, messages: LlmMessage[]): Promise<string>;
}

export class LlmProviderError extends Error {
  constructor(provider: string, cause: unknown) {
    super(`${provider} request failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

let cachedAdapter: LlmAdapter | undefined;

// Constructed lazily (not at module load) and cached, so importing this
// module never requires every provider's key to be present — only
// whichever one LLM_PROVIDER actually names gets its key checked, and only
// the first time an adapter is actually needed.
export async function getActiveLlmAdapter(): Promise<LlmAdapter> {
  if (cachedAdapter) return cachedAdapter;

  const { env } = await import("../../config/env.js");
  // Fail closed: never build a provider adapter (and so never read a provider key) when integrations are off.
  if (env.integrationsMode === "disabled") {
    const { IntegrationDisabledError } = await import("../../config/runtimeMode.js");
    throw new IntegrationDisabledError("llm");
  }

  switch (env.llm.provider) {
    case "gemini": {
      if (!env.llm.gemini.apiKey) throw new Error("Missing GEMINI_API_KEY (LLM_PROVIDER=gemini)");
      const { GeminiAdapter } = await import("./providers/geminiAdapter.js");
      cachedAdapter = new GeminiAdapter(env.llm.gemini.apiKey, env.llm.gemini.model);
      return cachedAdapter;
    }
    case "groq": {
      if (!env.llm.groq.apiKey) throw new Error("Missing GROQ_API_KEY (LLM_PROVIDER=groq)");
      const { GroqAdapter } = await import("./providers/groqAdapter.js");
      cachedAdapter = new GroqAdapter(env.llm.groq.apiKey, env.llm.groq.model);
      return cachedAdapter;
    }
    case "anthropic": {
      if (!env.llm.anthropic.apiKey) throw new Error("Missing ANTHROPIC_API_KEY (LLM_PROVIDER=anthropic)");
      const { AnthropicAdapter } = await import("./providers/anthropicAdapter.js");
      cachedAdapter = new AnthropicAdapter(env.llm.anthropic.apiKey, env.llm.anthropic.model);
      return cachedAdapter;
    }
    default:
      throw new Error(`Unknown LLM_PROVIDER: ${env.llm.provider as string}`);
  }
}
