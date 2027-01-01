import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ModelRegistry } from "../lib/ai/model-registry";
import { mapOpenRouterModels } from "../lib/ai/providers/openrouter";

const fakeProvider = (models: any[]) => ({ isConfigured: () => true, listModels: async () => models }) as any;

describe("vision candidates", () => {
  it("OpenRouter: live free vision models are added, non-vision ones are not", async () => {
    const data = {
      data: [
        { id: "a/text:free", architecture: { input_modalities: ["text"], output_modalities: ["text"] } },
        { id: "b/vl:free", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] } },
      ],
    };
    const reg = new ModelRegistry({ openrouter: fakeProvider(mapOpenRouterModels(data)), gemini: fakeProvider([]), groq: fakeProvider([]) } as any, {});
    const c = await reg.visionCandidates("openrouter");
    assert.ok(c.includes("b/vl:free"));
    assert.ok(!c.includes("a/text:free"));
    assert.equal(c[c.length - 1], "openrouter/free");
  });
  it("Gemini: newest live flash models are appended after the fixed list", async () => {
    const live = [{ id: "gemini-3-flash", name: "x", provider: "gemini" }, { id: "gemini-2.5-pro", name: "y", provider: "gemini" }];
    const reg = new ModelRegistry({ gemini: fakeProvider(live), openrouter: fakeProvider([]), groq: fakeProvider([]) } as any, {});
    const c = await reg.visionCandidates("gemini");
    assert.equal(c[0], "gemini-2.5-flash");
    assert.ok(c.includes("gemini-3-flash"));
    assert.ok(!c.includes("gemini-2.5-pro"));
  });
});
