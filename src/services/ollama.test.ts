/** @jest-environment jsdom */
import { TextDecoder, TextEncoder } from 'util';
import { canWriteText, chatWithOllama, connectToOllama, isCloudModel, isTooSmall, normalizeEndpoint, pickDefaultModel } from './ollama';
import { generateAnalogyCore, isOnFreeTier } from './gemini';
import { BREAK_SCHEMA, CORE_SCHEMA, ENRICHMENT_SCHEMA, verdictsSchema } from './lessonSchemas';

(global as any).TextDecoder = TextDecoder;

const config = { provider: 'ollama' as const, apiKey: '', model: 'gemma4:12b', ollamaEndpoint: 'http://localhost:11434' };
const model = (name: string, size = 5e9, extra = {}) => ({ name, size, capabilities: ['completion'], ...extra });

const streamOf = (chunks: string[]) => {
  const parts = chunks.map(c => new TextEncoder().encode(c));
  return { ok: true, status: 200, body: { getReader: () => ({ read: async () => parts.length ? { done: false, value: parts.shift() } : { done: true } }) } };
};
const line = (content: string, done = false) => JSON.stringify({ message: { content }, done }) + '\n';

let requests: any[];
const respondWith = (reply: (body: any, options: any) => any) => {
  requests = [];
  (global as any).fetch = jest.fn(async (url: string, options: any = {}) => {
    const body = options.body && JSON.parse(options.body);
    requests.push({ url, body, options });
    return reply(body, options);
  });
};

beforeEach(() => localStorage.clear());

describe('connecting', () => {
  test('lists models when Ollama answers', async () => {
    respondWith(() => ({ ok: true, json: async () => ({ models: [model('a')] }) }));
    expect(await connectToOllama('localhost:11434/')).toEqual({ status: 'ready', models: [model('a')] });
    expect(requests[0].url).toBe('http://localhost:11434/api/tags');
  });

  test('tells "refusing this site" apart from "not running"', async () => {
    respondWith((_body, options) => {
      if (options.mode === 'no-cors') return { type: 'opaque' };
      throw new TypeError('Failed to fetch');
    });
    expect((await connectToOllama()).status).toBe('blocked');

    respondWith(() => { throw new TypeError('Failed to fetch'); });
    expect((await connectToOllama()).status).toBe('offline');
  });

  test('notices when the browser denied access', async () => {
    respondWith(() => { throw new TypeError('Failed to fetch'); });
    (navigator as any).permissions = { query: async () => ({ state: 'denied' }) };
    expect((await connectToOllama()).status).toBe('denied');
    delete (navigator as any).permissions;
  });

  test('accepts addresses the way people type them', () => {
    expect(normalizeEndpoint('')).toBe('http://localhost:11434');
    expect(normalizeEndpoint(' 192.168.1.5:11434/ ')).toBe('http://192.168.1.5:11434');
    expect(normalizeEndpoint('https://box.example/v1')).toBe('https://box.example');
  });
});

describe('models', () => {
  test('only offers models that can write', () => {
    expect(canWriteText(model('a'))).toBe(true);
    expect(canWriteText(model('b', 1e9, { capabilities: ['embedding'] }))).toBe(false);
    expect(canWriteText({ name: 'nomic-embed-text', size: 1 })).toBe(false);
    expect(canWriteText({ name: 'llama3', size: 1 })).toBe(true);
  });

  test('picks a sensible default', () => {
    expect(pickDefaultModel([model('small', 2e9), model('huge', 60e9), model('good', 8e9)])).toBe('good');
    expect(pickDefaultModel([model('huge', 60e9), model('big', 20e9)])).toBe('big');
    expect(pickDefaultModel([model('x:120b-cloud', 400), model('tiny', 1e9)])).toBe('tiny');
    expect(pickDefaultModel([])).toBe('');
    expect(isCloudModel('gpt-oss:120b-cloud')).toBe(true);
    expect(isTooSmall(model('f', 1, { details: { parameter_size: '268.10M' } }))).toBe(true);
    expect(isTooSmall(model('g', 1, { details: { parameter_size: '11.9B' } }))).toBe(false);
  });
});

describe('asking', () => {
  test('streams the answer, even when lines arrive in pieces', async () => {
    const whole = line('Hello ') + line('there', true);
    respondWith(() => streamOf([whole.slice(0, 20), whole.slice(20)]));
    const seen: string[] = [];
    expect(await chatWithOllama('Hi', config, { onText: t => seen.push(t) })).toBe('Hello there');
    expect(seen).toEqual(['Hello ', 'Hello there']);
    expect(requests[0].body.options.num_ctx).toBeGreaterThanOrEqual(16384);
    expect(requests[0].body.options.num_predict).toBe(8192);
    expect(requests[0].body.messages[0].content).toMatch(/cannot look anything up/);
  });

  test.each([
    [404, 'model not found', /isn't installed/],
    [500, 'model requires more system memory (20 GiB) than is available', /smaller model/]
  ])('explains a %i error', async (status, error, message) => {
    respondWith(() => ({ ok: false, status, text: async () => JSON.stringify({ error }) }));
    await expect(chatWithOllama('Hi', config)).rejects.toThrow(message);
  });

  test('explains lost contact, cut-off answers and a missing model', async () => {
    respondWith(() => { throw new TypeError('Failed to fetch'); });
    await expect(chatWithOllama('Hi', config)).rejects.toThrow(/lost contact/);
    respondWith(() => streamOf([line('Half')]));
    await expect(chatWithOllama('Hi', config)).rejects.toThrow(/part-way/);
    await expect(chatWithOllama('Hi', { ...config, model: '' })).rejects.toThrow(/pick one/);
  });

  test('background work takes turns, and a new search cancels it', async () => {
    const signals: AbortSignal[] = [];
    respondWith((body, options) => {
      if (body.messages[1].content === 'new') return streamOf([line('ok', true)]);
      signals.push(options.signal);
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const first = chatWithOllama('one', config, { isBackground: true }).catch(() => 'cancelled');
    const second = chatWithOllama('two', config, { isBackground: true }).catch(() => 'cancelled');
    await new Promise(r => setTimeout(r, 0));
    expect(signals).toHaveLength(1); // the second one is waiting

    expect(await chatWithOllama('new', config, { startsSearch: true })).toBe('ok');
    expect(await first).toBe('cancelled');
    expect(await second).toBe('cancelled');
    expect(signals[0].aborted).toBe(true);
  });
});

test('every list in a lesson has a maximum, so a model cannot write forever', () => {
  const lists: any[] = [];
  const collect = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'array') lists.push(node);
    Object.values(node).forEach(collect);
  };
  [CORE_SCHEMA, ENRICHMENT_SCHEMA, BREAK_SCHEMA, verdictsSchema(4, 'depends')].forEach(collect);
  expect(lists.length).toBeGreaterThan(0);
  lists.forEach(l => expect(l.maxItems).toBeGreaterThanOrEqual(Math.max(1, l.minItems)));
});

test('a lesson goes to Ollama with its format enforced, and never touches the free tier', async () => {
  localStorage.setItem('signalProviderConfig', JSON.stringify(config));
  respondWith(() => streamOf([line('{"technical_explanation": "T"}', true)]));
  expect(await generateAnalogyCore('SVD', 'NFL')).toEqual({ technical_explanation: 'T' });
  expect(requests.map(r => r.url)).toEqual(['http://localhost:11434/api/chat']);
  expect(requests[0].body.format.required).toContain('attention_map');
  expect(requests[0].options.headers).toEqual({ 'Content-Type': 'application/json' });
  expect(isOnFreeTier()).toBe(false);
});
