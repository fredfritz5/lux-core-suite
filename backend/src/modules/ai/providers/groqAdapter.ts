import Groq from "groq-sdk";
import type { LlmAdapter, LlmMessage } from "../llmAdapter.js";
import { LlmProviderError } from "../llmAdapter.js";

export class GroqAdapter implements LlmAdapter {
  readonly provider = "groq";
  private client: Groq;

  constructor(
    apiKey: string,
    private model: string,
  ) {
    this.client = new Groq({ apiKey });
  }

  async generateReply(system: string, messages: LlmMessage[]): Promise<string> {
    try {
      const completion = await this.client.chat.completions.create({
        model: this.model,
        messages: [{ role: "system", content: system }, ...messages],
      });
      return completion.choices[0]?.message?.content ?? "";
    } catch (error) {
      throw new LlmProviderError(this.provider, error);
    }
  }
}
