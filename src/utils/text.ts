import { LATEX_CMD_REGEX } from '../constants';

/**
 * Ensure a formula string has $...$ delimiters.
 * API-returned formulas are always math content but often lack delimiters.
 * Without delimiters, wrapBareLatex fragments compound expressions into broken pieces.
 */
export const ensureFormulaDelimiters = (formula: string): string => {
  if (!formula || !formula.trim()) return formula;
  const trimmed = formula.trim();
  // Already has delimiters — pass through
  if (trimmed.startsWith('$') || trimmed.startsWith('\\(') || trimmed.startsWith('\\[')) return formula;
  // Contains backslash commands (LaTeX content) — wrap entire expression
  if (trimmed.includes('\\')) return `$${trimmed}$`;
  // No LaTeX detected — return as-is
  return formula;
};

/**
 * NUCLEAR SANITIZATION - Applied to raw API response BEFORE JSON parsing
 * This catches ALL math symbols at the source, preventing any from reaching the UI
 */
export const sanitizeRawApiResponse = (rawText: string): string => {
  if (!rawText) return rawText;

  let result = rawText;

  // ============================================================
  // PART 1: Strip math symbols from ANALOGY fields in the JSON
  // Target: "analogy_explanation", "analogy", "narrative" fields
  // ============================================================

  // Helper to strip symbols from a JSON string value
  const stripSymbolsFromValue = (value: string): string => {
    // Paragraph breaks first: to the LaTeX rules below, "\\nBy" looks like a command
    // called "nBy", and the word would vanish with it
    let cleaned = value.replace(/(?:\\+[nrt](?![a-z]))+/g, ' ');

    // ALL arrow variants (comprehensive list)
    cleaned = cleaned.replace(/→/g, ' to ');
    cleaned = cleaned.replace(/←/g, ' from ');
    cleaned = cleaned.replace(/↔/g, ' and ');
    cleaned = cleaned.replace(/⟶/g, ' to ');
    cleaned = cleaned.replace(/⟵/g, ' from ');
    cleaned = cleaned.replace(/⇒/g, ' leads to ');
    cleaned = cleaned.replace(/⇔/g, ' equals ');
    cleaned = cleaned.replace(/⇐/g, ' from ');
    cleaned = cleaned.replace(/➔/g, ' to ');
    cleaned = cleaned.replace(/➜/g, ' to ');
    cleaned = cleaned.replace(/➝/g, ' to ');
    cleaned = cleaned.replace(/➞/g, ' to ');
    cleaned = cleaned.replace(/⟹/g, ' leads to ');
    cleaned = cleaned.replace(/⟸/g, ' from ');

    // Set notation
    cleaned = cleaned.replace(/∈/g, ' in ');
    cleaned = cleaned.replace(/∉/g, ' not in ');
    cleaned = cleaned.replace(/∋/g, ' contains ');
    cleaned = cleaned.replace(/⊂/g, ' within ');
    cleaned = cleaned.replace(/⊃/g, ' contains ');
    cleaned = cleaned.replace(/⊆/g, ' within ');
    cleaned = cleaned.replace(/⊇/g, ' contains ');
    cleaned = cleaned.replace(/∪/g, ' and ');
    cleaned = cleaned.replace(/∩/g, ' and ');

    // Math operators
    cleaned = cleaned.replace(/∑/g, 'the total of ');
    cleaned = cleaned.replace(/∫/g, 'the accumulation of ');
    cleaned = cleaned.replace(/∂/g, '');
    cleaned = cleaned.replace(/∇/g, '');
    cleaned = cleaned.replace(/∆/g, 'change in ');
    cleaned = cleaned.replace(/Δ/g, 'change in ');
    cleaned = cleaned.replace(/×/g, ' times ');
    cleaned = cleaned.replace(/÷/g, ' divided by ');
    cleaned = cleaned.replace(/±/g, ' plus or minus ');
    cleaned = cleaned.replace(/∞/g, 'endlessly');
    cleaned = cleaned.replace(/≈/g, ' approximately ');
    cleaned = cleaned.replace(/≠/g, ' differs from ');
    cleaned = cleaned.replace(/≤/g, ' at most ');
    cleaned = cleaned.replace(/≥/g, ' at least ');
    cleaned = cleaned.replace(/⊗/g, ' combined with ');
    cleaned = cleaned.replace(/⊕/g, ' combined with ');

    // Greek letters (standalone)
    cleaned = cleaned.replace(/α/g, '');
    cleaned = cleaned.replace(/β/g, '');
    cleaned = cleaned.replace(/γ/g, '');
    cleaned = cleaned.replace(/δ/g, '');
    cleaned = cleaned.replace(/θ/g, '');
    cleaned = cleaned.replace(/λ/g, '');
    cleaned = cleaned.replace(/μ/g, '');
    cleaned = cleaned.replace(/ν/g, '');
    cleaned = cleaned.replace(/π/g, '');
    cleaned = cleaned.replace(/σ/g, '');
    cleaned = cleaned.replace(/τ/g, '');
    cleaned = cleaned.replace(/Σ/g, 'total');
    cleaned = cleaned.replace(/Π/g, 'product');

    // Subscript/superscript numbers
    cleaned = cleaned.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, '');
    cleaned = cleaned.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, '');

    // Remove $...$ LaTeX blocks from analogy text
    cleaned = cleaned.replace(/\$[^$]+\$/g, '');

    // Fix \not patterns BEFORE removing LaTeX commands
    // \not renders as "/" in LaTeX, so convert to readable text
    cleaned = cleaned.replace(/\\not\s*\\?empty/gi, 'not empty');
    cleaned = cleaned.replace(/\\not\s*\\?in\b/gi, 'not in');
    cleaned = cleaned.replace(/\\not\s*=/g, 'not equal to');
    cleaned = cleaned.replace(/\\not\s*\\?subset/gi, 'not a subset of');
    cleaned = cleaned.replace(/\\not\s*\\?equiv/gi, 'not equivalent to');
    cleaned = cleaned.replace(/\\neq/g, 'not equal to');
    cleaned = cleaned.replace(/\\notin/g, 'not in');
    // Catch any remaining \not followed by anything
    cleaned = cleaned.replace(/\\not\s*/g, 'not ');

    // Remove orphaned LaTeX commands (backslash followed by letters)
    // Handle both single and double-escaped forms (\\cdot and \cdot)
    cleaned = cleaned.replace(/\\{1,2}[a-zA-Z]+(\{[^}]*\})?/g, '');

    // Nuclear: remove any Unicode math symbols that individual rules missed
    cleaned = cleaned.replace(/[\u2200-\u22FF\u27C0-\u27EF\u2980-\u29FF]/g, ' ');
    // Remove stray curly braces and dollar signs
    cleaned = cleaned.replace(/[{}$]/g, '');

    // Clean up multiple spaces
    cleaned = cleaned.replace(/\s{2,}/g, ' ');

    return cleaned;
  };

  // Target specific JSON fields that should be pure prose (analogy fields)
  // Pattern: "field_name": "value" - we replace the value part
  const analogyFields = [
    'analogy_explanation',
    'analogyExplanation',
    'analogy',
    'narrative'
  ];

  for (const field of analogyFields) {
    // Match "field": "value" pattern in JSON (handles escaped quotes in value)
    const regex = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`,'g');
    result = result.replace(regex, (match, value) => {
      const cleanedValue = stripSymbolsFromValue(value);
      return `"${field}": "${cleanedValue}"`;
    });
  }

  // Also clean the "analogy" field inside segments array
  // Pattern: "analogy": "value" within segments
  result = result.replace(/"analogy"\s*:\s*"((?:[^"\\\\]|\\\\.)*)"/g, (match, value) => {
    const cleanedValue = stripSymbolsFromValue(value);
    return `"analogy": "${cleanedValue}"`;
  });

  // Clean narrative fields inside segments
  result = result.replace(/"narrative"\s*:\s*"((?:[^"\\\\]|\\\\.)*)"/g, (match, value) => {
    const cleanedValue = stripSymbolsFromValue(value);
    return `"narrative": "${cleanedValue}"`;
  });

  // ============================================================
  // PART 1.5: Universal symbol cleanup across ALL fields
  // These symbols should never appear as raw Unicode in ANY JSON field
  // ============================================================
  result = result.replace(/□/g, 'square');
  result = result.replace(/∈/g, ' in ');
  result = result.replace(/∃/g, ' there exists ');

  // ============================================================
  // PART 2: Fix malformed LaTeX in TECHNICAL fields
  // Target: "technical_explanation", "tech" fields
  // Fix: "\ μ" -> "\mu", "\ π" -> "\pi", etc.
  // ============================================================

  const technicalFields = ['technical_explanation', 'technicalExplanation', 'tech'];

  for (const field of technicalFields) {
    const regex = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`,'g');
    result = result.replace(regex, (match, value) => {
      let fixedValue = value;

      // Fix spaces after backslashes before Greek letters
      // "\ μ" -> "\mu", "\ π" -> "\pi", etc.
      fixedValue = fixedValue.replace(/\\\s+μ/g, '\\\\mu');
      fixedValue = fixedValue.replace(/\\\s+ν/g, '\\\\nu');
      fixedValue = fixedValue.replace(/\\\s+π/g, '\\\\pi');
      fixedValue = fixedValue.replace(/\\\s+α/g, '\\\\alpha');
      fixedValue = fixedValue.replace(/\\\s+β/g, '\\\\beta');
      fixedValue = fixedValue.replace(/\\\s+γ/g, '\\\\gamma');
      fixedValue = fixedValue.replace(/\\\s+δ/g, '\\\\delta');
      fixedValue = fixedValue.replace(/\\\s+θ/g, '\\\\theta');
      fixedValue = fixedValue.replace(/\\\s+λ/g, '\\\\lambda');
      fixedValue = fixedValue.replace(/\\\s+σ/g, '\\\\sigma');
      fixedValue = fixedValue.replace(/\\\s+τ/g, '\\\\tau');
      fixedValue = fixedValue.replace(/\\\s+Σ/g, '\\\\Sigma');
      fixedValue = fixedValue.replace(/\\\s+Π/g, '\\\\Pi');
      fixedValue = fixedValue.replace(/\\\s+∇/g, '\\\\nabla');
      fixedValue = fixedValue.replace(/\\\s+⊗/g, '\\\\otimes');
      fixedValue = fixedValue.replace(/\\\s+⊕/g, '\\\\oplus');

      // Fix standalone Greek Unicode symbols outside of $ - convert to LaTeX
      fixedValue = fixedValue.replace(/(?<!\$[^$]*)μ(?![^$]*\$)/g, '$\\\\mu$');
      fixedValue = fixedValue.replace(/(?<!\$[^$]*)ν(?![^$]*\$)/g, '$\\\\nu$');

      return `"${field}": "${fixedValue}"`;
    });
  }

  return result;
};

/**
 * Strip mathematical symbols and notation from analogy text
 * This is a safety net to ensure pure prose in analogical explanations
 */
export const stripMathSymbols = (text: string): string => {
  if (!text) return "";

  let result = text;

  // --- Whitespace-aware replacements (arrows, sets, comparisons) ---
  const wsMap = new Map<string, string>([
    ['→', ' to '], ['⟶', ' to '], ['➔', ' to '], ['➜', ' to '], ['➝', ' to '],
    ['➞', ' to '], ['⇀', ' to '], ['←', ' from '], ['⟵', ' from '], ['⇐', ' from '],
    ['⟸', ' from '], ['↔', ' and '], ['⇔', ' equals '], ['⇒', ' leads to '],
    ['⟹', ' leads to '], ['↦', ' maps to '], ['↪', ' into '],
    ['∈', ' in '], ['∉', ' not in '], ['∋', ' contains '], ['⊂', ' within '],
    ['⊃', ' contains '], ['⊆', ' within '], ['⊇', ' contains '],
    ['∪', ' and '], ['∩', ' and '],
    ['≈', ' approximately '], ['≃', ' approximately '], ['≠', ' differs from '],
    ['≤', ' at most '], ['≥', ' at least '], ['≪', ' much less than '],
    ['≫', ' much greater than '], ['<', ' less than '], ['>', ' more than '],
    ['≡', ' identical to '], ['≢', ' not identical to '], ['≄', ' not approximately '],
  ]);
  const wsChars = Array.from(wsMap.keys()).join('|');
  result = result.replace(new RegExp(`\\s*(?:${wsChars})\\s*`, 'g'), m => wsMap.get(m.trim()) || ' ');

  // --- Direct symbol-to-word replacements ---
  const symMap = new Map<string, string>([
    ['∠', 'angle'], ['∡', 'angle'], ['∢', 'angle'],
    ['△', 'triangle'], ['▲', 'triangle'], ['▵', 'triangle'],
    ['◯', 'circle'], ['○', 'circle'], ['⊥', 'perpendicular to'],
    ['∥', 'parallel to'], ['≅', 'congruent to'], ['∼', 'similar to'], ['⊿', 'right triangle'],
    ['∧', ' and '], ['∨', ' or '], ['¬', 'not '], ['⊻', ' exclusive or '],
    ['⊼', ' nand '], ['⊽', ' nor '], ['⇏', ' does not imply '],
    ['∀', 'for all '], ['∃', 'there exists '], ['∄', 'there does not exist '],
    ['∑', 'the total of'], ['∫', 'the accumulation of'],
    ['∬', 'the double accumulation of'], ['∭', 'the triple accumulation of'],
    ['∮', 'the loop accumulation of'], ['∆', 'change in '], ['Δ', 'change in '],
    ['∏', 'the product of'],
    ['×', ' times '], ['÷', ' divided by '], ['±', ' plus or minus '],
    ['∓', ' minus or plus '], ['∞', 'endlessly'], ['√', 'square root of '],
    ['□', 'square '], ['∝', ' proportional to '], ['⊗', ' combined with '],
    ['⊕', ' combined with '], ['⊖', ' without '], ['⊘', ' divided by '],
    ['⊙', ' with '], ['·', ' times '], ['•', ' times '], ['∘', ' composed with '],
    ['∅', 'nothing'], ['⌀', 'nothing'],
    ['ℕ', 'natural numbers'], ['ℤ', 'integers'], ['ℚ', 'rational numbers'],
    ['ℝ', 'real numbers'], ['ℂ', 'complex numbers'], ['°', ' degrees'],
    ['Π', 'product of '], ['Σ', 'total of '],
  ]);
  const symChars = Array.from(symMap.keys()).map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  result = result.replace(new RegExp(symChars, 'g'), m => symMap.get(m) || '');

  // --- Strip to empty (Greek letters, misc symbols, sub/superscripts) ---
  result = result.replace(/[αβγδεζηθικλμνξοπρσςτυφχψωΑΒΓΕΖΗΘΙΚΛΜΝΞΟΡΤΥΦΧΨΩ∂∇ℵ℘ℏℓ′″‴]/g, '');
  result = result.replace(/[₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾]/g, '');

  // --- LaTeX and remaining math cleanup ---
  result = result.replace(/\$[^$]+\$/g, '');
  result = result.replace(/\\[a-zA-Z]+(\{[^}]*\})?/g, '');
  result = result.replace(/[\u2200-\u22FF\u27C0-\u27EF\u2980-\u29FF]/g, ' ');
  result = result.replace(/[\u0300-\u036F]/g, '');
  result = result.replace(/[{}$\\]/g, '');

  // ============================================================
  // FINAL CLEANUP
  // ============================================================
  // Clean up multiple spaces
  result = result.replace(/\s{2,}/g, ' ');

  // Clean up spaces before punctuation
  result = result.replace(/\s+([.,;:!?])/g, '$1');

  return result.trim();
};

/**
 * Clean text by replacing common unicode issues
 */
export const cleanText = (text: string | null | undefined): string => {
  if (!text || typeof text !== 'string') return "";
  return text
    .replace(/â€"/g, " - ")
    .replace(/â€"/g, " - ")
    .replace(/"/g, '"')
    .replace(/"/g, '"')
    .replace(/'/g, "'")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
};

/**
 * Clean stray LLM prose artifacts — slashes, backslashes, control chars, and other
 * non-semantic characters that leak through from LaTeX conversion or model quirks.
 * Apply AFTER cleanText/fixUnicode/stripMathSymbols for final prose polish.
 */
// All Unicode slash/solidus variants that LLMs may output
const SLASH_CHARS = '/\\\\∕⁄⧸／';
const SLASH_CLASS = `[${SLASH_CHARS}]`;
const SLASH_RE_NEGATION = new RegExp(`${SLASH_CLASS}not\\b`, 'gi');
const SLASH_RE_COMMON_WORDS = new RegExp(`(?<=\\s|^)${SLASH_CLASS}(?=(?:the|a|an|in|or|and|is|it|its|be|to|of|for|on|at|by|as|but|if|no|so|up|do|my|we|he|us|just|not|all|can|had|her|was|one|our|out|has|his|how|its|may|new|now|old|see|way|who|did|get|let|say|she|too|use)\\b)`, 'gi');
const SLASH_RE_ISOLATED = new RegExp(`(?<=\\s)${SLASH_CLASS}(?=\\s)`, 'g');
const SLASH_RE_BEFORE_WORD = new RegExp(`(?<=\\s|^)${SLASH_CLASS}(?=[a-z]{2,})`, 'gi');

export const cleanProseArtifacts = (text: string): string => {
  if (!text) return "";
  return text
    // Fix LaTeX negation artifacts: "\not" or "/not" or "∕not" → "not"
    .replace(SLASH_RE_NEGATION, 'not')
    // Fix common slash-prefixed words from LaTeX: /the, /a, /an, ∕the, etc.
    .replace(SLASH_RE_COMMON_WORDS, '')
    // Remove any remaining stray slashes sitting alone between words
    .replace(SLASH_RE_ISOLATED, '')
    // Remove stray isolated slashes/solidus before ANY word (catches anything the above missed)
    .replace(SLASH_RE_BEFORE_WORD, '')
    // Remove stray pipe characters | that aren't part of tables or code
    .replace(/(?<=\s)\|(?=\s)/g, '')
    // Remove stray caret ^ not in math context
    .replace(/(?<=\s)\^(?=\s)/g, '')
    // Remove stray tilde ~ not in math/URL context
    .replace(/(?<=\s)~(?=\s)/g, ' ')
    // Collapse multiple spaces into single space
    .replace(/  +/g, ' ')
    .trim();
};

/**
 * Irregular plural forms common in math/science/technical vocabulary.
 * Maps plural → singular base form so both sides resolve to the same key.
 */
const IRREGULAR_STEMS: ReadonlyMap<string, string> = new Map([
  // Latin -ix/-ices
  ['matrices', 'matrix'], ['vertices', 'vertex'], ['indices', 'index'],
  ['appendices', 'appendix'],
  // Latin -is/-es
  ['axes', 'axis'], ['bases', 'basis'], ['analyses', 'analysis'],
  ['hypotheses', 'hypothesis'], ['theses', 'thesis'], ['syntheses', 'synthesis'],
  ['parentheses', 'parenthesis'], ['ellipses', 'ellipsis'], ['crises', 'crisis'],
  // Latin -us/-i
  ['radii', 'radius'], ['nuclei', 'nucleus'], ['foci', 'focus'],
  ['loci', 'locus'], ['stimuli', 'stimulus'], ['fungi', 'fungus'],
  // Latin -um/-a
  ['data', 'datum'], ['spectra', 'spectrum'], ['strata', 'stratum'],
  ['media', 'medium'], ['criteria', 'criterion'], ['phenomena', 'phenomenon'],
  // Greek -on/-a
  ['automata', 'automaton'],
  // -f/-ves
  ['halves', 'half'], ['leaves', 'leaf'], ['selves', 'self'],
  ['wolves', 'wolf'], ['knives', 'knife'], ['lives', 'life'],
  // Other
  ['formulae', 'formula'], ['larvae', 'larva'],
  ['children', 'child'], ['mice', 'mouse'], ['dice', 'die'],
]);

/**
 * Lightweight morphological stemmer for concept color matching.
 * Reduces English words to a canonical stem so morphological variants
 * (matrix/matrices, vector/vectors, value/values) map to the same concept color.
 *
 * NOT a general-purpose stemmer — optimized for technical/scientific vocabulary.
 * Both storage and query sides must use this function for consistent matching.
 */
export const stemWord = (word: string): string => {
  if (!word || word.length < 3) return word;

  const lower = word.toLowerCase();

  // Layer 1: Irregular forms lookup
  const irregular = IRREGULAR_STEMS.get(lower);
  if (irregular) return irregular;

  // Layer 2: Suffix stripping (first match wins, most specific first)
  let stem = lower;

  if (stem.length > 4 && stem.endsWith('ies')) {
    stem = stem.slice(0, -3) + 'y';                         // boundaries → boundary
  } else if (stem.length > 5 && stem.endsWith('sses')) {
    stem = stem.slice(0, -2);                                // masses → mass
  } else if (stem.length > 4 && stem.endsWith('xes')) {
    stem = stem.slice(0, -2);                                // indexes → index
  } else if (stem.length > 5 && stem.endsWith('ches')) {
    stem = stem.slice(0, -2);                                // batches → batch
  } else if (stem.length > 5 && stem.endsWith('shes')) {
    stem = stem.slice(0, -2);                                // meshes → mesh
  } else if (stem.length > 5 && stem.endsWith('ing')) {
    const base = stem.slice(0, -3);
    // Doubled final consonant: mapping → mapp → map
    stem = (base.length > 2 && base[base.length - 1] === base[base.length - 2])
      ? base.slice(0, -1)
      : base;
  } else if (stem.length > 4 && stem.endsWith('ed') && !stem.endsWith('eed')) {
    const base = stem.slice(0, -2);
    // Doubled final consonant: mapped → mapp → map
    stem = (base.length > 2 && base[base.length - 1] === base[base.length - 2])
      ? base.slice(0, -1)
      : base;
  } else if (stem.length > 4 && stem.endsWith('ly')) {
    stem = stem.slice(0, -2);                                // linearly → linear
  } else if (stem.length > 3 && stem.endsWith('s')
             && !stem.endsWith('ss') && !stem.endsWith('us') && !stem.endsWith('is')) {
    stem = stem.slice(0, -1);                                // vectors → vector
  }

  // Layer 3: Final -e normalization
  // Ensures "compute" and "computing" both → "comput"
  if (stem.length > 3 && stem.endsWith('e')) {
    stem = stem.slice(0, -1);
  }

  return stem;
};

/**
 * Fix unicode escape sequences in text
 */
export const fixUnicode = (text: string | null | undefined): string => {
  if (!text || typeof text !== 'string') return "";
  return text
    .replace(/\\U([0-9a-fA-F]{8})/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
};

/**
 * Convert escape sequences like \n, \t, \r to actual characters
 * This handles the output from safeJsonParse where backslashes are restored
 * but escape sequences weren't converted to actual control characters.
 *
 * Note: We convert \n to space (not newline) since our display is inline prose.
 */
export const unescapeControlSequences = (text: string | null | undefined): string => {
  if (!text || typeof text !== 'string') return "";
  return text
    // CRITICAL: Only protect \n, \r, \t when followed by a LOWERCASE letter
    // LaTeX commands are always lowercase: \nabla, \neq, \times, \theta, \rho, etc.
    // But \nThe, \nA, \rX etc. are actual control sequences + uppercase word start
    .replace(/\\n(?![a-z])/g, ' ')   // \n→space UNLESS followed by lowercase (preserves \nabla, \neq, \nu, etc.)
    .replace(/\\r(?![a-z])/g, ' ')   // \r→space UNLESS followed by lowercase (preserves \rho, \rangle, etc.)
    .replace(/\\t(?![a-z])/g, ' ')   // \t→space UNLESS followed by lowercase (preserves \times, \theta, etc.)
    .replace(/\s{2,}/g, ' ')         // Collapse multiple spaces to single
    .replace(/\\\\/g, '\\');         // Handle escaped backslashes
};

/**
 * Fix LaTeX commands that are missing backslashes
 * e.g., "mathbf{x}" -> "\mathbf{x}", "cdot" -> "\cdot"
 *
 * This is a recovery mechanism for when LLM outputs lose backslashes
 * during JSON parsing or other text processing.
 */
const fixMissingBackslashes = (text: string): string =>
  text
    .split(/(\$\$[\s\S]*?\$\$|\$[^$]*\$)/) // odd pieces are already-delimited math
    .map((piece, i) => restoreBackslashes(piece, i % 2 === 1))
    .join('');

/**
 * Command names that are also everyday words, abbreviations or contractions
 * ("not", "three times", "3 pm", "we'll"). In prose these are only treated as
 * LaTeX when math syntax follows, as in "text{" or "sum_".
 */
const ENGLISH_WORD_COMMANDS = new Set([
  'text', 'root', 'sum', 'prod', 'int', 'bar', 'hat', 'vec', 'tilde', 'overline', 'underline',
  'acute', 'grave', 'breve', 'check', 'ring', 'dots', 'times', 'div', 'pm', 'mp', 'ast', 'star',
  'bullet', 'wedge', 'vee', 'cap', 'cup', 'll', 'gg', 'sim', 'ni', 'mid', 'parallel', 'perp',
  'quad', 'partial', 'top', 'bot', 'dagger', 'prime', 'neg', 'land', 'lor', 'implies', 'beth',
  'ell', 'wp', 'Re', 'Im', 'angle', 'triangle', 'diamond', 'Box', 'Diamond', 'gets', 'not',
  'atop', 'choose', 'phantom'
]);

const restoreBackslashes = (text: string, isMath: boolean): string => {
  // Comprehensive list of LaTeX commands that might appear without backslash
  const commands = [
    // Text formatting
    'mathbf', 'mathrm', 'mathcal', 'mathbb', 'mathit', 'mathsf', 'mathtt',
    'textbf', 'textrm', 'textit', 'textsf', 'texttt', 'text', 'mbox',
    'boldsymbol', 'bm',

    // Fractions and roots
    'frac', 'dfrac', 'tfrac', 'cfrac', 'sqrt', 'root',

    // Big operators
    'sum', 'prod', 'int', 'iint', 'iiint', 'oint', 'coprod',
    'bigcup', 'bigcap', 'bigsqcup', 'bigvee', 'bigwedge', 'bigoplus', 'bigotimes',

    // Limits and bounds
    'lim', 'limsup', 'liminf', 'sup', 'inf', 'max', 'min',

    // Accents and decorations (CRITICAL - these were missing!)
    // NOTE: Removed 'dot' - too common in "dot product" phrase
    'tilde', 'widetilde', 'hat', 'widehat', 'bar', 'overline', 'underline',
    'vec', 'overrightarrow', 'overleftarrow', 'ddot', 'dddot',
    'acute', 'grave', 'breve', 'check', 'ring',
    'overbrace', 'underbrace', 'overleftrightarrow',

    // Dots (CRITICAL - these were missing!)
    'dots', 'ldots', 'cdots', 'vdots', 'ddots',

    // Greek letters - lowercase
    'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon',
    'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa', 'lambda',
    'mu', 'nu', 'xi', 'omicron', 'pi', 'varpi', 'rho', 'varrho',
    'sigma', 'varsigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega',

    // Greek letters - uppercase
    'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon',
    'Phi', 'Psi', 'Omega',

    // Binary operators
    'cdot', 'times', 'div', 'pm', 'mp', 'ast', 'star', 'circ', 'bullet',
    'oplus', 'ominus', 'otimes', 'oslash', 'odot',
    'wedge', 'vee', 'cap', 'cup', 'setminus',

    // Relations
    'approx', 'neq', 'leq', 'geq', 'll', 'gg', 'prec', 'succ',
    'preceq', 'succeq', 'sim', 'simeq', 'cong', 'equiv', 'propto',
    // NOTE: Removed 'in' - too common as English word "in", causes prose "in" → \in → ∈ symbol
    'subset', 'supset', 'subseteq', 'supseteq', 'notin', 'ni',
    'parallel', 'perp', 'mid', 'nmid',

    // Arrows
    'rightarrow', 'leftarrow', 'Rightarrow', 'Leftarrow',
    'leftrightarrow', 'Leftrightarrow', 'longrightarrow', 'longleftarrow',
    'Longrightarrow', 'Longleftarrow', 'mapsto', 'longmapsto',
    'uparrow', 'downarrow', 'Uparrow', 'Downarrow', 'updownarrow',
    'nearrow', 'searrow', 'swarrow', 'nwarrow',
    'hookrightarrow', 'hookleftarrow', 'rightharpoonup', 'rightharpoondown',

    // Delimiters (only include ones that can render standalone)
    // NOTE: Removed 'left', 'right', 'big', 'Big', 'bigg', 'Bigg' - these need matching pairs
    'langle', 'rangle', 'lfloor', 'rfloor', 'lceil', 'rceil',
    'lvert', 'rvert', 'lVert', 'rVert',

    // Spacing
    'quad', 'qquad', 'hspace', 'vspace', 'hfill', 'vfill',

    // Special symbols
    'infty', 'partial', 'nabla', 'top', 'bot', 'dagger', 'prime', 'backprime',
    // NOTE: Removed 'exists' - too common as English word, causes prose "exists" → \exists → ∃ symbol
    'forall', 'nexists', 'emptyset', 'varnothing',
    'neg', 'lnot', 'land', 'lor', 'implies', 'iff',
    'aleph', 'beth', 'hbar', 'ell', 'wp', 'Re', 'Im',
    'angle', 'measuredangle', 'sphericalangle',
    // NOTE: Removed 'square' - too common as English word "square roots", causes "square" → \square → □
    'triangle', 'diamond', 'Box', 'Diamond',
    'clubsuit', 'diamondsuit', 'heartsuit', 'spadesuit',

    // Functions
    'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
    'arcsin', 'arccos', 'arctan', 'arccot',
    'sinh', 'cosh', 'tanh', 'coth',
    'log', 'ln', 'lg', 'exp', 'arg', 'deg',
    'det', 'dim', 'gcd', 'hom', 'ker', 'Pr',

    // Calculus and analysis
    // NOTE: Removed 'to' - too common as English word
    'gets', 'leadsto',

    // NOTE: Removed entire matrices/environments section - these can't render standalone:
    // 'begin', 'end', 'matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'Vmatrix',
    // 'cases', 'array', 'aligned', 'gathered'

    // Misc
    'not', 'stackrel', 'overset', 'underset', 'atop', 'choose',
    'binom', 'tbinom', 'dbinom',
    'phantom', 'vphantom', 'hphantom',
    'operatorname', 'DeclareMathOperator'
  ];

  let result = text;
  for (const cmd of commands) {
    // Match command NOT preceded by backslash, followed by { or end/space/punctuation
    // Be careful not to match inside words like "symbol" when looking for "sum"
    const followedBy = !isMath && ENGLISH_WORD_COMMANDS.has(cmd) ? '[{_^]' : '\\{|\\s|$|[^a-zA-Z]';
    const regex = new RegExp(`(?<!\\\\)(?<![a-zA-Z])${cmd}(?=${followedBy})`, 'g');
    result = result.replace(regex, `\\${cmd}`);
  }
  return result;
};

/**
 * Wrap bare LaTeX commands in $ delimiters
 */
export const wrapBareLatex = (text: string): string => {
  if (!text) return "";

  // First fix any missing backslashes
  text = fixMissingBackslashes(text);

  const DOLLAR = String.fromCharCode(36);

  const findClosingBrace = (str: string, start: number): number => {
    let depth = 1;
    for (let i = start; i < str.length; i++) {
      if (str[i] === '{') depth++;
      else if (str[i] === '}') {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  };

  const extractLatexExpr = (str: string, pos: number): string => {
    let end = pos;
    while (end < str.length && /[a-zA-Z]/.test(str[end])) end++;
    while (end < str.length) {
      if (str[end] === '_' || str[end] === '^') {
        end++;
        if (end < str.length && str[end] === '{') {
          const close = findClosingBrace(str, end + 1);
          if (close !== -1) end = close + 1;
          else break;
        } else if (end < str.length && /[a-zA-Z0-9]/.test(str[end])) {
          end++;
        }
      } else if (str[end] === '{') {
        const close = findClosingBrace(str, end + 1);
        if (close !== -1) end = close + 1;
        else break;
      } else {
        break;
      }
    }
    return str.slice(pos, end);
  };

  let result = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === DOLLAR) {
      const isDouble = text[i + 1] === DOLLAR;
      const searchStart = isDouble ? i + 2 : i + 1;
      const endDelim = isDouble ? DOLLAR + DOLLAR : DOLLAR;
      let endIdx = text.indexOf(endDelim, searchStart);
      if (endIdx === -1) endIdx = text.length;
      else endIdx += endDelim.length;
      result += text.slice(i, endIdx);
      i = endIdx;
    } else if (text[i] === '\\' && LATEX_CMD_REGEX.test(text.slice(i))) {
      const expr = extractLatexExpr(text, i + 1);
      result += DOLLAR + '\\' + expr + DOLLAR;
      i += 1 + expr.length;
    } else {
      result += text[i];
      i++;
    }
  }
  return result;
};

/**
 * Sanitize LaTeX content - fix common malformation issues
 * This runs BEFORE rendering to clean up problematic patterns
 */
export const sanitizeLatex = (text: string): string => {
  if (!text) return "";

  let result = text;

  // 0a. Remove LaTeX line breaks (\\ or \\ with spaces) outside of math mode
  // LLMs often generate "\\" as paragraph/line breaks in prose - these render as "\ \"
  // Must be done BEFORE other processing to avoid partial matches
  // Only remove \\ that are NOT inside $ delimiters (math mode)
  const mathRegions: Array<{start: number; end: number}> = [];
  let mathMatch: RegExpExecArray | null;
  const mathFinder = /\$\$[\s\S]*?\$\$|\$[^$]*\$/g;
  while ((mathMatch = mathFinder.exec(result)) !== null) {
    mathRegions.push({ start: mathMatch.index, end: mathMatch.index + mathMatch[0].length });
  }
  // Replace \\ outside math mode with a space (they're just line breaks)
  result = result.replace(/\\\\\s*/g, (match, offset) => {
    // Check if this offset is inside any math region
    for (const region of mathRegions) {
      if (offset >= region.start && offset < region.end) return match; // Keep it
    }
    return ' '; // Replace with space
  });

  // 0b. Fix \not patterns BEFORE any other processing
  // \not renders as "/" in KaTeX when malformed, convert to proper form
  // Handle both inside and outside math mode

  // First, handle proper mathematical negations - convert to forms without \not
  result = result.replace(/\\not\s*\\?empty/gi, '\\neq \\emptyset');
  result = result.replace(/\\not\s*\\?in\b/gi, '\\notin');
  result = result.replace(/\\not\s*=/g, '\\neq');
  result = result.replace(/\\not\s*\\?subset/gi, '\\nsubseteq');
  result = result.replace(/\\not\s*\\?equiv/gi, '\\not\\equiv'); // This is valid LaTeX

  // NOW: Aggressively convert ALL remaining \not patterns to plain text "not "
  // This catches cases like "\not cause", "\not the", "\not a", etc.
  // These are NOT valid LaTeX negations and would render as "/" in KaTeX
  // Use a regex that won't match inside valid LaTeX like \not\equiv
  result = result.replace(/\\not(?!\\)(?:\s+)?/g, 'not ');

  // Also catch \lnot used outside of proper math context (renders as / or ¬)
  result = result.replace(/\\lnot\s*/g, 'not ');

  // Catch any stray slash surrounded by spaces (artifact from malformed \not rendering)
  // Normal prose rarely has " / " - this is almost always a KaTeX artifact
  // Also catch Unicode variants: ∕ (U+2215), ⁄ (U+2044), ⧸ (U+29F8), ／ (U+FF0F)
  result = result.replace(/\s+[/∕⁄⧸／]\s+(?=[a-z])/gi, ' not ');
  // Also catch slash DIRECTLY touching the next word (no space after slash): "but /the" → "but not the"
  result = result.replace(/\s+[/∕⁄⧸／](?=[a-z])/gi, ' not ');
  // Also catch "/" followed by specific words that suggest negation
  result = result.replace(/\s+[/∕⁄⧸／]\s*(?=just|only|merely|simply)\b/gi, ' not ');

  // Fix triangle symbols appearing as raw Unicode in prose context
  // Convert to word "triangle" when followed by spaces (not in math expressions)
  result = result.replace(/[△▲▵]\s+(?=[a-z])/gi, 'triangle ');

  // Fix \square used as the word "square" (common LLM mistake)
  // \square renders as □ (geometric square symbol) but LLM often means "square" as in "square roots"
  // In technical explanations outside of $...$ math mode, □ and \square should become "square"
  // Handle ALL occurrences of □ outside math mode - replace with word "square"
  result = result.replace(/□/g, 'square');
  // Handle \square outside math mode - convert to word "square"
  // (Inside math mode it's fine as-is since KaTeX renders it properly)
  result = result.replace(/\\square(?![{])/g, 'square');

  // Fix \in used as the word "in" outside of math context
  // \in renders as ∈ (element of) symbol, but in prose should be the word "in"
  // Only convert when followed by a space and lowercase word (not valid math like \int)
  result = result.replace(/\\in(?=\s+[a-z])/gi, 'in');

  // Fix ∈ (element-of symbol) misused as the word "in" in prose
  // LLMs sometimes output ∈ when they mean "in" — e.g., "technique ∈ linear algebra"
  // Unconditional: bare ∈ should never appear in prose text outside $...$ math blocks
  result = result.replace(/\s*∈\s*/g, ' in ');

  // Fix ∃ (there-exists symbol) misused in prose — e.g., "it always ∃ because"
  // Same pattern as ∈: bare ∃ outside $...$ math blocks is always an AI mistake
  result = result.replace(/\s*∃\s*/g, ' there exists ');

  // Catch-all: remove backslash before 5+ letter English words outside math mode
  // Real LaTeX commands (alpha, frac, sqrt, quad) are ≤5 chars; words like
  // \obvious, \important, \significant, \because are AI artifacts
  result = result.replace(/\\([a-z]{5,})\b/gi, '$1');

  // Remove leading slash from /word artifacts (KaTeX renders unknown \word as /word)
  result = result.replace(/(?<=\s|^)\/([a-z]{3,})\b/gi, '$1');

  // 1. Remove environment commands that appear as standalone text (not proper LaTeX)
  // These are LaTeX environments that can't be rendered inline and shouldn't appear as \command
  // We need to handle them appearing OUTSIDE of $ delimiters

  // Split by $ to process non-math regions only
  const parts = result.split(/(\$[^$]*\$)/g);
  result = parts.map((part, index) => {
    // Inside $ delimiters (math mode) — fix concatenated commands then pass through
    if (part.startsWith('$') && part.endsWith('$')) {
      // Split concatenated LaTeX commands inside math blocks
      // e.g., \topdelta → \top \delta, \botgamma → \bot \gamma
      // KaTeX can't parse unknown commands like \topdelta — they must be separated
      let mathContent = part;
      const shortCmds = ['top', 'bot', 'mid', 'mod', 'det', 'dim', 'gcd', 'inf', 'sup', 'max', 'min', 'log', 'exp', 'sin', 'cos', 'tan', 'dag'];
      const greekAndCommon = 'alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|frac|sqrt|partial|nabla|cdot|times|left|right|vec|hat|bar|text|mathrm|mathbf';
      for (const cmd of shortCmds) {
        const regex = new RegExp(`\\\\${cmd}(${greekAndCommon})`, 'g');
        mathContent = mathContent.replace(regex, `\\${cmd} \\$1`);
      }
      return mathContent;
    }

    // Even indices are outside $ delimiters - clean up orphaned LaTeX commands
    let cleaned = part;

    // Environment commands that shouldn't appear as text
    const envCommands = ['matrix', 'array', 'begin', 'end', 'pmatrix', 'bmatrix', 'vmatrix', 'Vmatrix', 'cases', 'aligned', 'gathered'];
    for (const cmd of envCommands) {
      // Match \command followed by space, punctuation, or word boundary (not followed by {)
      cleaned = cleaned.replace(new RegExp(`\\\\${cmd}(?![{a-zA-Z])`, 'g'), cmd);
    }

    // Accent commands used incorrectly as standalone words
    const accentCommands = ['tilde', 'hat', 'bar', 'vec', 'dot', 'ddot', 'overline', 'underline', 'check', 'acute', 'grave', 'breve', 'ring'];
    for (const cmd of accentCommands) {
      // Match \command NOT followed by { (proper usage)
      cleaned = cleaned.replace(new RegExp(`\\\\${cmd}(?![{])`, 'g'), cmd);
    }

    return cleaned;
  }).join('');

  // 2. Remove any remaining unpaired backslashes before common words
  // (These might be leftovers from failed LaTeX parsing)
  const commonWords = ['the', 'a', 'an', 'of', 'in', 'on', 'to', 'for', 'is', 'are', 'was', 'were'];
  for (const word of commonWords) {
    result = result.replace(new RegExp(`\\\\${word}\\b`, 'g'), word);
  }

  return result;
};

/**
 * Convert raw Unicode math symbols to $\command$ form for KaTeX rendering.
 * Only used in technical mode — analogy mode uses stripMathSymbols() instead.
 * Skips content already inside $...$ or $$...$$ delimiters.
 */
export const convertUnicodeToLatex = (text: string): string => {
  if (!text) return "";

  // Split on existing math regions — don't touch content already in math mode
  const parts = text.split(/(\$\$[\s\S]*?\$\$|\$[^$]+\$)/g);

  return parts.map(part => {
    if (part.startsWith('$') && part.endsWith('$')) return part;

    let result = part;

    // Calculus operators
    result = result.replace(/∇/g, '$\\nabla$');
    result = result.replace(/∑/g, '$\\sum$');
    result = result.replace(/∂/g, '$\\partial$');
    result = result.replace(/∫/g, '$\\int$');
    result = result.replace(/∬/g, '$\\iint$');
    result = result.replace(/∮/g, '$\\oint$');
    result = result.replace(/∏/g, '$\\prod$');

    // Comparison / arithmetic
    result = result.replace(/×/g, '$\\times$');
    result = result.replace(/÷/g, '$\\div$');
    result = result.replace(/±/g, '$\\pm$');
    result = result.replace(/∞/g, '$\\infty$');
    result = result.replace(/≈/g, '$\\approx$');
    result = result.replace(/≠/g, '$\\neq$');
    result = result.replace(/≤/g, '$\\leq$');
    result = result.replace(/≥/g, '$\\geq$');
    result = result.replace(/≡/g, '$\\equiv$');
    result = result.replace(/∝/g, '$\\propto$');

    // Set theory — ∈ outside math delimiters is almost always prose "in" (AI mistake)
    // Real math ∈ should be inside $...$ blocks which are preserved above (line 884)
    result = result.replace(/∈/g, ' in ');
    result = result.replace(/∅/g, '$\\emptyset$');
    result = result.replace(/⊂/g, '$\\subset$');
    result = result.replace(/⊆/g, '$\\subseteq$');
    result = result.replace(/∪/g, '$\\cup$');
    result = result.replace(/∩/g, '$\\cap$');

    // Logic
    result = result.replace(/∀/g, '$\\forall$');
    // ∃ outside math delimiters is almost always prose "there exists" (AI mistake)
    // Real math ∃ should be inside $...$ blocks which are preserved above (line 884)
    result = result.replace(/∃/g, 'there exists ');

    // Arrows
    result = result.replace(/⇒/g, '$\\Rightarrow$');
    result = result.replace(/⇔/g, '$\\Leftrightarrow$');
    result = result.replace(/→/g, '$\\to$');
    result = result.replace(/←/g, '$\\leftarrow$');

    // Miscellaneous
    result = result.replace(/⊕/g, '$\\oplus$');
    result = result.replace(/⊗/g, '$\\otimes$');

    return result;
  }).join('');
};

/**
 * Lightweight fuzzy scorer for word search (no external deps).
 * Returns 0-1 score: prefix match = 1.0, substring = 0.8, subsequence = proportional, no match = 0.
 */
export const fuzzyScore = (query: string, target: string): number => {
  const q = query.toLowerCase();
  const t = target.toLowerCase();

  // Exact prefix match is best
  if (t.startsWith(q)) return 1.0;

  // Substring match is good
  if (t.includes(q)) return 0.8;

  // Character-by-character subsequence match
  let qi = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      consecutive++;
      maxConsecutive = Math.max(maxConsecutive, consecutive);
    } else {
      consecutive = 0;
    }
  }

  if (qi < q.length) return 0; // Not all query chars found

  // Score based on coverage and consecutiveness
  return 0.3 + (maxConsecutive / q.length) * 0.4 + (q.length / t.length) * 0.2;
};
