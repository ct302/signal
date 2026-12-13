import { keepVerifiedClaims, parseAnalogyBreak, statementsToVerify } from './analogyBreak';
import { safeJsonParse } from './json';

const reply = {
  holds: 'Prices matter.',
  breaks_where: 'The chef shrinks one dish.',
  reality: 'Bread went from $4 to $5 while milk went from $2 to $3.',
  trap: { claim: 'trap', why: 'trap why' },
  true_claims: [{ claim: 'one', why: 'one why' }, { claim: 'two', why: 'two why' }, { claim: 'three', why: 'three why' }]
};

const draft = () => parseAnalogyBreak(safeJsonParse(JSON.stringify(reply)))!;

// Verdicts that agree with the draft, apart from the statements named in `changes`
const verdictsFor = (parsed: ReturnType<typeof draft>, changes: Record<string, object> = {}) =>
  statementsToVerify(parsed).map(text => changes[text] || { verdict: text === 'trap' ? 'false' : 'true' });

const textsOf = (result: ReturnType<typeof keepVerifiedClaims>) => result?.claims.map(c => c.text).sort();

test('prices survive, formatting does not', () => {
  expect(draft().reality).toBe(reply.reality);
  expect(parseAnalogyBreak({ ...reply, holds: 'It *really* is\\u2019nt' })!.holds).toBe('It really is’nt');
});

test('an incomplete reply is refused', () => {
  expect(parseAnalogyBreak(null)).toBeNull();
  expect(parseAnalogyBreak({ ...reply, reality: '' })).toBeNull();
  expect(parseAnalogyBreak({ ...reply, trap: { claim: 'trap' } })).toBeNull();
  expect(parseAnalogyBreak({ ...reply, true_claims: 'none' })).toBeNull();
});

test('keeps one trap and at most two agreed facts', () => {
  const parsed = draft();
  const result = keepVerifiedClaims(parsed, verdictsFor(parsed));
  expect(result!.claims).toHaveLength(3);
  expect(result!.claims.filter(c => c.isTrap)).toHaveLength(1);
});

test('drops a fact the checker disputes', () => {
  const parsed = draft();
  const result = keepVerifiedClaims(parsed, verdictsFor(parsed, {
    one: { verdict: 'depends', fix: 'one, reworded' },
    'two why': { verdict: 'false' }
  }));
  expect(textsOf(result)).toEqual(['three', 'trap']);
});

test('uses the corrected wording for a loose explanation', () => {
  const parsed = draft();
  const result = keepVerifiedClaims(parsed, verdictsFor(parsed, {
    [reply.reality]: { verdict: 'depends', fix: 'Most prices rise.' },
    'trap why': { verdict: 'depends', fix: 'Usually not.' }
  }));
  expect(result!.reality).toBe('Most prices rise.');
  expect(result!.claims.find(c => c.isTrap)!.why).toBe('Usually not.');
});

test('shows nothing when the puzzle cannot be trusted', () => {
  const parsed = draft();
  const check = (changes: Record<string, object>) => keepVerifiedClaims(parsed, verdictsFor(parsed, changes));
  expect(check({ trap: { verdict: 'depends', fix: 'x' } })).toBeNull();
  expect(check({ trap: { verdict: 'true' } })).toBeNull();
  expect(check({ [reply.reality]: { verdict: 'false' } })).toBeNull();
  expect(check({ [reply.reality]: { verdict: 'depends' } })).toBeNull(); // no correction offered
  expect(check({ one: { verdict: 'false' }, two: { verdict: 'false' }, three: { verdict: 'false' } })).toBeNull();
  expect(keepVerifiedClaims(parsed, undefined)).toBeNull();
  expect(keepVerifiedClaims(parsed, [{ verdict: 'false' }])).toBeNull();
});
