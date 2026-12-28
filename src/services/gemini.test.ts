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

describe('reasoning', () => {
  const requests: any[] = [];
  const reply = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Sure.' } }] }) };
  const lesson = { technical: 'T', analogy: 'A' };
  const useModel = (model: string, baseUrl?: string) => {
    requests.length = 0;
    localStorage.setItem('signalProviderConfig', JSON.stringify({ provider: 'cloud', apiKey: 'test', model, baseUrl }));
  };

  test('is switched off on OpenRouter', async () => {
    useModel('thinks-by-default');
    (global as any).fetch = async (_url: string, options: any) => { requests.push(JSON.parse(options.body)); return reply; };
    await askTutor('SVD', 'NFL', 'Why?', '', lesson);
    expect(requests[0].reasoning).toEqual({ enabled: false });
  });

  test('is kept low, not off, when judging whether input is ambiguous', async () => {
    useModel('thinks-by-default');
    (global as any).fetch = async (_url: string, options: any) => { requests.push(JSON.parse(options.body)); return reply; };
    await checkAmbiguity('NFL', 'domain');
    expect(requests[0].reasoning).toEqual({ effort: 'low' });
  });

  test('is not mentioned to other providers, which may reject the setting', async () => {
    useModel('some-model', 'https://api.openai.com/v1');
    (global as any).fetch = async (_url: string, options: any) => { requests.push(JSON.parse(options.body)); return reply; };
    await askTutor('SVD', 'NFL', 'Why?', '', lesson);
    expect(requests[0]).not.toHaveProperty('reasoning');
  });

  test('a model that must reason still answers, and is only asked wrongly once', async () => {
    useModel('must-reason');
    (global as any).fetch = async (_url: string, options: any) => {
      const body = JSON.parse(options.body);
      requests.push(body);
      return body.reasoning
        ? { ok: false, status: 400, statusText: 'Bad Request', headers: { get: () => null }, text: async () => 'Reasoning is mandatory' }
        : reply;
    };
    expect(await askTutor('SVD', 'NFL', 'Why?', '', lesson)).toBe('Sure.');
    expect(await askTutor('SVD', 'NFL', 'Why?', '', lesson)).toBe('Sure.');
    expect(requests.map(r => Boolean(r.reasoning))).toEqual([true, false, false]);
  });
});
