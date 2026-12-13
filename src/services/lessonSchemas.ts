/**
 * The shape of a lesson, enforced by Ollama while it writes. Smaller local models
 * otherwise skip whole sections. Property order is the order they're written in, so
 * the explanation the learner reads first comes first. Keep in step with the prompts
 * in gemini.ts.
 */
const text = { type: 'string' };
const number = { type: 'number' };
const object = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties) });
const list = (items: object, minItems = 1) => ({ type: 'array', items, minItems });

const weightedWords = list(object({ word: text, weight: number }), 10);

export const CORE_SCHEMA = object({
  technical_explanation: text,
  analogy_explanation: text,
  segments: list(object({ tech: text, analogy: text, narrative: text, intuitions: list(text) }), 3),
  attention_map: object({ tech: weightedWords, analogy: weightedWords })
});

export const ENRICHMENT_SCHEMA = object({
  concept_map: list(object({
    id: { type: 'integer' },
    tech_term: text,
    analogy_term: text,
    six_word_definition: text,
    narrative_mapping: text,
    causal_explanation: text,
    why_it_matters: object({ connection: text, importance: text, critical: text })
  }), 7),
  importance_map: list(object({ term: text, importance: number }), 5),
  context: object({ header: text, emoji: text, why: text, real_world: text, narrative: text }),
  synthesis: object({ one_liner: text, core: text, deep: text, citation: text }),
  condensed: object({
    what: text,
    why: text,
    bullets: list(text, 3),
    mnemonic: object({ phrase: text, breakdown: list(text) })
  }),
  symbol_guide: list({
    ...object({ symbol: text, name: text, meaning: text, simple: text, formula: text, domain_analogy: text }),
    required: ['symbol', 'name', 'meaning', 'simple']
  }, 0)
});
