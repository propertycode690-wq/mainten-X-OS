import { IAIProvider, AICompletionResult } from "./aiProvider.interface.js";

export class MockAIProvider implements IAIProvider {
  name = "Mock/Simulator AI";

  async generateCompletion(_query: string, _systemContext: string): Promise<AICompletionResult> {
    return {
      reply: "AI provider is not configured; connect an AI provider for live answers.",
      tag: "AI Provider Not Configured",
      confidence: 0,
      sources: [],
      provider: "Unconfigured",
      modelUsed: "none",
    };
  }
}
