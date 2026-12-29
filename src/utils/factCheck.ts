import { FactCheck, FactCorrection } from '../types';

interface CheckableLesson {
  technical_explanation: string;
  segments?: any[];
}

const ABBREVIATION = /(?:\b(?:e\.g|i\.e|vs|etc|dr|mr|mrs|ms|st|fig|eq)|\b[A-Z])\.$/i;

/** Splits text into sentences without breaking up formulas. Every sentence is an exact piece of the text. */
export const splitSentences = (text: string): string[] => {
  const sentences: string[] = [];
  const boundary = /[.!?]["')\]]*\s+(?=["'(]?[A-Z$\\])/g;
  let start = 0;
  let match;
  while ((match = boundary.exec(text)) !== null) {
    const end = match.index + match[0].length;
    const sentence = text.slice(start, end).trim();
    const isInsideFormula = (sentence.match(/\$/g) || []).length % 2 === 1;
    if (isInsideFormula || ABBREVIATION.test(sentence)) continue;
    sentences.push(sentence);
    start = end;
  }
  const rest = text.slice(start).trim();
  return rest ? [...sentences, rest] : sentences;
};

const segmentText = (segment: any): string => (typeof segment?.tech === 'string' ? segment.tech.trim() : '');

/**
 * Every technical statement the lesson makes, in the order the verdicts are expected.
 * Segments aren't on the main screen, but the tutor and the quiz are built from them.
 */
export const statementsToCheck = (lesson: CheckableLesson): string[] => {
  const segments = Array.isArray(lesson.segments) ? lesson.segments : [];
  const all = [lesson.technical_explanation, ...segments.map(segmentText)].flatMap(splitSentences);
  return Array.from(new Set(all));
};

/** A rewrite that is empty, unchanged, far longer or has a broken formula is worse than none. */
const usableFix = (fix: unknown, original: string): string => {
  if (typeof fix !== 'string') return '';
  const text = fix.trim();
  const hasBrokenFormula = (text.match(/\$/g) || []).length % 2 === 1;
  if (!text || text === original || hasBrokenFormula || text.length > original.length * 2 + 80) return '';
  return text;
};

/**
 * Lines a story's verdicts up with its sentences by number, because a checker sometimes skips
 * one or judges two together. Returns undefined unless every sentence was judged.
 * Rewrites that would damage the story are cleared, though the doubt is still reported: ones that
 * lose a "(technical term)" the learner needs, or that spill into the sentences around them.
 */
export const matchStoryVerdicts = (statements: string[], verdicts: any): any[] | undefined => {
  if (!Array.isArray(verdicts)) return undefined;
  const matched = statements.map((statement, i) => {
    const verdict = verdicts.find(v => Number(v?.sentence) === i + 1);
    if (typeof verdict?.fix !== 'string') return verdict;
    const terms = statement.match(/\([^)]+\)/g) || [];
    const isSafe =
      terms.every(term => verdict.fix.includes(term)) &&
      splitSentences(verdict.fix).length <= splitSentences(statement).length;
    return isSafe ? verdict : { ...verdict, fix: '' };
  });
  return matched.every(Boolean) ? matched : undefined;
};

/**
 * Puts the checker's corrections into the lesson. Returns null if the checker didn't
 * judge every statement, because then the lesson can't honestly be called checked.
 */
export const applyFactCheck = <T extends CheckableLesson>(
  lesson: T,
  statements: string[],
  verdicts: any
): { lesson: T; factCheck: FactCheck } | null => {
  if (!Array.isArray(verdicts) || verdicts.length !== statements.length) return null;
  const judged = verdicts.map(v => String(v?.verdict).toLowerCase());
  if (judged.some(v => !['true', 'false', 'misleading'].includes(v))) return null;

  const corrections: FactCorrection[] = statements
    .map((before, i) => ({
      before,
      after: usableFix(verdicts[i].fix, before),
      why: typeof verdicts[i].reason === 'string' ? verdicts[i].reason.trim() : ''
    }))
    .filter((_, i) => judged[i] !== 'true');

  const correct = (text: string) =>
    corrections.reduce((result, { before, after }) => (after ? result.split(before).join(after) : result), text);

  return {
    lesson: {
      ...lesson,
      technical_explanation: correct(lesson.technical_explanation),
      ...(Array.isArray(lesson.segments) && {
        segments: lesson.segments.map(s => (segmentText(s) ? { ...s, tech: correct(s.tech) } : s))
      })
    },
    factCheck: { status: 'checked', corrections }
  };
};
