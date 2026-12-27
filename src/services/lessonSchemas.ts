/**
 * The shape of a lesson, enforced by Ollama while it writes. Smaller local models
 * otherwise skip whole sections, or keep adding to a list until they run out of room,
 * so every list has a minimum and a maximum. Property order is the order they're written in, so
 * the explanation the learner reads first comes first. Keep in step with the prompts
 * in gemini.ts.
 */
const text = { type: 'string' };
const number = { type: 'number' };
const object = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties) });
const list = (items: object, minItems: number, maxItems: number) => ({ type: 'array', items, minItems, maxItems });

const weightedWords = list(object({ word: text, weight: number }), 10, 60);

export const CORE_SCHEMA = object({
  technical_explanation: text,
  analogy_explanation: text,
  segments: list(object({ tech: text, analogy: text, narrative: text, intuitions: list(text, 1, 3) }), 3, 8),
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
  }), 7, 10),
  importance_map: list(object({ term: text, importance: number }), 5, 25),
  context: object({ header: text, emoji: text, why: text, real_world: text, narrative: text }),
  synthesis: object({ one_liner: text, core: text, deep: text, citation: text }),
  condensed: object({
    what: text,
    why: text,
    bullets: list(text, 3, 5),
    mnemonic: object({ phrase: text, breakdown: list(text, 1, 5) })
  }),
  symbol_guide: list({
    ...object({ symbol: text, name: text, meaning: text, simple: text, formula: text, domain_analogy: text }),
    required: ['symbol', 'name', 'meaning', 'simple']
  }, 0, 12)
});

const claim = object({ claim: text, why: text });

export const BREAK_SCHEMA = object({
  candidates: list(text, 3, 3),
  holds: text,
  breaks_where: text,
  reality: text,
  trap: claim,
  true_claims: list(claim, 3, 3)
});

/** One verdict per statement, in order. */
export const verdictsSchema = (count: number, inDoubt: 'misleading' | 'depends') => object({
  verdicts: list({
    ...object({ reason: text, verdict: { type: 'string', enum: ['true', 'false', inDoubt] }, fix: text }),
    required: ['reason', 'verdict']
  }, count, count)
});
