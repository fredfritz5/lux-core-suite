import { GoogleGenAI } from "@google/genai";
import type { LlmAdapter, LlmMessage } from "../llmAdapter.js";
import { LlmProviderError } from "../llmAdapter.js";

export class GeminiAdapter implements LlmAdapter {
  readonly provider = "gemini";
  private client: GoogleGenAI;

  constructor(
    private apiKey: string,
    private model: string,
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generateReply(system: string, messages: LlmMessage[]): Promise<string> {
    try {
      const response = await this.client.models.generateContent({
        model: this.model,
        // Gemini has no separate "system" role on a message — the system
        // prompt is its own top-level config field instead.
        config: { systemInstruction: system },
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
      });
      return response.text ?? "";
    } catch (error) {
      throw new LlmProviderError(this.provider, error);
    }
  }
}
