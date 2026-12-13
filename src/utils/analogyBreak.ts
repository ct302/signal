import { AnalogyBreak, AnalogyClaim } from '../types';
import { stripMathSymbols } from './text';

const toPlainText = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n(?![a-z])/g, ' ')
    .replace(/\\(["'/])/g, '$1')
    .replace(/\*+([^*]+)\*+/g, '$1'); // markdown emphasis
  // The prompt asks for plain English. stripMathSymbols also eats the text between
  // two prices ("$4 ... $5"), so only use it when LaTeX really slipped through.
  return (/\\[a-zA-Z]/.test(text) ? stripMathSymbols(text) : text).replace(/\s+/g, ' ').trim();
};

const shuffle = <T,>(items: T[]): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

/**
 * Turns the model's reply into something safe to show, or null if it isn't.
 * A half-formed puzzle would teach the wrong thing, so there is no partial result.
 */
export const parseAnalogyBreak = (data: any): AnalogyBreak | null => {
  const holds = toPlainText(data?.holds);
  const breaksWhere = toPlainText(data?.breaks_where);
  const reality = toPlainText(data?.reality);
  const trap: AnalogyClaim = { text: toPlainText(data?.trap?.claim), isTrap: true, why: toPlainText(data?.trap?.why) };
  const safe: AnalogyClaim[] = (Array.isArray(data?.true_claims) ? data.true_claims : [])
    .map((item: any) => ({ text: toPlainText(item?.claim), isTrap: false, why: toPlainText(item?.why) }))
    .filter((claim: AnalogyClaim) => claim.text && claim.why);

  if (!holds || !breaksWhere || !reality || !trap.text || !trap.why || safe.length === 0) return null;
  const claims = [trap, ...safe];

  // Models tend to put the odd one out in the same place every time
  return { holds, breaksWhere, reality, claims: shuffle(claims) };
};

/** Everything the learner will be told as fact, in the order keepVerifiedClaims expects the verdicts. */
export const statementsToVerify = ({ claims, reality }: AnalogyBreak): string[] => [
  ...claims.map(claim => claim.text),
  ...claims.map(claim => claim.why),
  reality
];

/**
 * Keeps only what an independent check agreed with. Claims must be judged exactly
 * as labelled. Explanations that are merely too loose use the checker's rewording.
 * Returns null unless the trap, its explanation, what really happens and at least
 * one true claim all survive, so there is always exactly one right answer.
 */
export const keepVerifiedClaims = (draft: AnalogyBreak, verdicts: any): AnalogyBreak | null => {
  const count = draft.claims.length;
  if (!Array.isArray(verdicts) || verdicts.length !== count * 2 + 1) return null;

  const verdictAt = (i: number) => String(verdicts[i]?.verdict).toLowerCase();
  const correctedText = (i: number, text: string): string => {
    if (verdictAt(i) === 'true') return text;
    return verdictAt(i) === 'depends' ? toPlainText(verdicts[i]?.fix) : '';
  };

  const reality = correctedText(count * 2, draft.reality);
  const agreed = draft.claims
    .map((claim, i) => ({ ...claim, why: correctedText(count + i, claim.why) }))
    .filter((claim, i) => claim.why && verdictAt(i) === (claim.isTrap ? 'false' : 'true'));
  const trueClaims = agreed.filter(claim => !claim.isTrap).slice(0, 2);

  if (!reality || !agreed.some(claim => claim.isTrap) || trueClaims.length === 0) return null;
  return { ...draft, reality, claims: agreed.filter(claim => claim.isTrap || trueClaims.includes(claim)) };
};
