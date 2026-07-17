import Anthropic from "@anthropic-ai/sdk";
import type { LlmAdapter, LlmMessage } from "../llmAdapter.js";
import { LlmProviderError } from "../llmAdapter.js";

export class AnthropicAdapter implements LlmAdapter {
  readonly provider = "anthropic";
  private client: Anthropic;

  constructor(
    apiKey: string,
    private model: string,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async generateReply(system: string, messages: LlmMessage[]): Promise<string> {
    try {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 1024,
        system,
        messages,
      });
      const textBlock = response.content.find((b) => b.type === "text");
      return textBlock?.text ?? "";
    } catch (error) {
      throw new LlmProviderError(this.provider, error);
    }
  }
}
