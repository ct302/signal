import { applyFactCheck, splitSentences, statementsToCheck } from './factCheck';
import { isFillerWord, isWordInTerm } from './highlight';

const wrong = 'Directions are called singular values.';
const lesson = {
  technical_explanation: `SVD splits a matrix. ${wrong} We write $A = U \\Sigma V^T$. It works.`,
  segments: [{ tech: wrong, analogy: 'x' }, { tech: 'Rank is a count.' }]
};
const verdictsFor = (statements: string[], bad: object) =>
  statements.map(s => (s === wrong ? { reason: 'They are sizes', ...bad } : { reason: 'ok', verdict: 'true' }));

test('splits sentences but not formulas, decimals or abbreviations', () => {
  expect(splitSentences('It costs 3.5 units. Use e.g. A or B. Take $a. B$ next. Done!')).toEqual([
    'It costs 3.5 units.', 'Use e.g. A or B. Take $a. B$ next.', 'Done!'
  ]);
  expect(splitSentences('')).toEqual([]);
});

test('checks each statement once, including the ones only the tutor sees', () => {
  const statements = statementsToCheck(lesson);
  expect(statements.filter(s => s === wrong)).toHaveLength(1);
  expect(statements).toContain('Rank is a count.');
});

test('puts a correction everywhere the statement appears and leaves the rest alone', () => {
  const statements = statementsToCheck(lesson);
  const fix = 'The strengths $\\sigma$ are called singular values.';
  const result = applyFactCheck(lesson, statements, verdictsFor(statements, { verdict: 'false', fix }))!;
  expect(result.lesson.technical_explanation).toBe(lesson.technical_explanation.replace(wrong, () => fix));
  expect(result.lesson.segments[0].tech).toBe(fix);
  expect(result.factCheck.corrections).toEqual([{ before: wrong, after: fix, why: 'They are sizes' }]);
});

test.each([[undefined], [''], ['Costs $5'], ['long '.repeat(100)]])('keeps the text but reports the doubt when the fix is unusable (%#)', fix => {
  const statements = statementsToCheck(lesson);
  const result = applyFactCheck(lesson, statements, verdictsFor(statements, { verdict: 'misleading', fix }))!;
  expect(result.lesson.technical_explanation).toBe(lesson.technical_explanation);
  expect(result.factCheck.corrections[0].after).toBe('');
});

test('an incomplete or garbled check does not count as checked', () => {
  const statements = statementsToCheck(lesson);
  expect(applyFactCheck(lesson, statements, undefined)).toBeNull();
  expect(applyFactCheck(lesson, statements, [{ verdict: 'true' }])).toBeNull();
  expect(applyFactCheck(lesson, statements, statements.map(() => ({ verdict: 'maybe' })))).toBeNull();
});

test('highlighting compares whole words', () => {
  expect(isWordInTerm('a', 'matrix')).toBe(false);
  expect(isWordInTerm('one', 'component')).toBe(false);
  expect(isWordInTerm('matrices', 'singular matrix')).toBe(true);
  expect(isFillerWord('their')).toBe(true);
  expect(isFillerWord('—')).toBe(true);
  expect(isFillerWord('svd')).toBe(false);
});
