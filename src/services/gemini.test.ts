import { askTutor, checkAmbiguity } from './gemini';

test('the tutor is given the lesson the user is looking at', async () => {
  localStorage.setItem('signalProviderConfig', JSON.stringify({ provider: 'cloud', apiKey: 'test', model: 'test-model' }));
  let prompt = '';
  (global as any).fetch = async (_url: string, options: any) => {
    prompt = JSON.parse(options.body).messages[0].content;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Sure.' } }] }) };
  };

  const answer = await askTutor('SVD', 'NFL', 'Why?', '', {
    technical: 'SVD factors a matrix.',
    analogy: 'Bill Walsh broke down film.'
  });

  expect(answer).toBe('Sure.');
  expect(prompt).toContain('SVD factors a matrix.');
  expect(prompt).toContain('Bill Walsh broke down film.');
});

test.each([
  [{ isAmbiguous: false }],
  [{ isAmbiguous: true, kind: 'clear' }]
])('clear input never asks "did you mean", even if the model lists options (%#)', async verdict => {
  localStorage.setItem('signalProviderConfig', JSON.stringify({ provider: 'cloud', apiKey: 'test', model: 'test-model' }));
  const content = JSON.stringify({ isValid: true, ...verdict, options: ['Cooking'], corrected: 'Cooking', emoji: '*' });
  (global as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });
  expect(await checkAmbiguity('Cooking', 'domain')).toMatchObject({ isAmbiguous: false, options: [] });
});
