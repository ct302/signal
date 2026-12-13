/** @jest-environment node */
export {};

type Handler = (req: any, res: any) => Promise<any>;

let handler: Handler;
let sent: any[];
let clock: number;

const call = async (headers: Record<string, string> = {}, body: Record<string, any> = {}) => {
  clock += 61_000; // step past the per-minute burst limit
  const res: any = {
    headers: {} as Record<string, string>,
    setHeader(key: string, value: string) { this.headers[key] = value; },
    status(code: number) { this.statusCode = code; return this; },
    json(data: any) { this.body = data; return this; },
    end() { return this; }
  };
  await handler({
    method: 'POST',
    headers: { 'x-real-ip': '1.2.3.4', ...headers },
    body: { messages: [{ role: 'user', content: 'hi' }], ...body }
  }, res);
  return res;
};

const PRIMARY = { 'x-signal-primary': 'true' };

beforeEach(() => {
  jest.resetModules(); // fresh in-memory counters
  process.env.OPENROUTER_API_KEY = 'test-key';
  delete process.env.REDIS_URL;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  clock = new Date('2026-01-01T00:00:00Z').getTime();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);

  sent = [];
  (global as any).fetch = async (_url: string, options: any) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }] }) };
  };
  handler = require('../../api/chat.js');
});

afterEach(() => jest.restoreAllMocks());

test('follow-up calls for the last free search still work', async () => {
  for (let i = 0; i < 9; i++) await call(PRIMARY);

  const lastSearch = await call(PRIMARY);
  expect(lastSearch.statusCode).toBe(200);
  expect(lastSearch.headers['X-Free-Remaining']).toBe('0');

  expect((await call()).statusCode).toBe(200);
});

test('an 11th search is refused', async () => {
  for (let i = 0; i < 10; i++) await call(PRIMARY);

  const refused = await call(PRIMARY);
  expect(refused.statusCode).toBe(403);
  expect(refused.body.code).toBe('FREE_TIER_EXHAUSTED');
});

test('a client that never marks searches still hits the call ceiling', async () => {
  for (let i = 0; i < 60; i++) expect((await call()).statusCode).toBe(200);
  expect((await call()).statusCode).toBe(403);
});

test('oversized and malformed prompts are rejected without calling the provider', async () => {
  const bad = [
    { messages: [{ role: 'user', content: 'x'.repeat(60_001) }] },
    { messages: Array(21).fill({ role: 'user', content: 'hi' }) },
    { messages: [{ role: 'user', content: [{ type: 'image_url' }] }] },
    { messages: 'hi' },
    { messages: [] }
  ];
  for (const body of bad) expect((await call({}, body)).statusCode).toBe(400);
  expect(sent).toHaveLength(0);
});

test('web search is bounded and unknown plugins are dropped', async () => {
  await call({}, { plugins: [{ id: 'other' }, { id: 'web', max_results: 100, engine: 'x', search_prompt: 'find' }] });
  await call({}, { plugins: [{ id: 'other' }] });

  expect(sent[0].plugins).toEqual([{ id: 'web', max_results: 8, search_prompt: 'find' }]);
  expect(sent[1].plugins).toBeUndefined();
});

test('every provider request caps its output', async () => {
  await call();
  expect(sent[0].max_tokens).toBe(8192);
});

describe('streaming', () => {
  const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
  const DONE = 'data: [DONE]\n\n';

  // Each entry is one provider attempt: the chunks it sends
  const provide = (...attempts: string[][]) => {
    (global as any).fetch = async (_url: string, options: any) => {
      sent.push({ ...JSON.parse(options.body), signal: options.signal });
      const queue = attempts.shift()!.map(text => new Uint8Array(Buffer.from(text)));
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: async () => {
              if (options.signal.aborted) throw new Error('aborted');
              return queue.length ? { done: false, value: queue.shift() } : { done: true };
            }
          })
        }
      };
    };
  };

  const callStream = async (onWrite: (res: any) => void = () => {}) => {
    clock += 61_000;
    const res: any = {
      headers: {} as Record<string, string>,
      written: '',
      listeners: {} as Record<string, () => void>,
      on(event: string, listener: () => void) { this.listeners[event] = listener; },
      setHeader(key: string, value: string) { this.headers[key] = value; },
      status(code: number) { this.statusCode = code; return this; },
      json(data: any) { this.body = data; return this; },
      write(chunk: any) { this.written += Buffer.from(chunk).toString(); onWrite(this); },
      end() { this.ended = true; }
    };
    await handler({
      method: 'POST',
      headers: { 'x-real-ip': '1.2.3.4', ...PRIMARY },
      body: { stream: true, messages: [{ role: 'user', content: 'hi' }] }
    }, res);
    return res;
  };

  test('forwards the whole stream and counts one search', async () => {
    provide([': keepalive\n\n', delta('Hel'), delta('lo'), DONE]);
    const res = await callStream();

    expect(sent[0].stream).toBe(true);
    expect(res.headers['Content-Type']).toContain('text/event-stream');
    expect(res.headers['X-Free-Remaining']).toBe('9');
    expect(res.written).toBe(': keepalive\n\n' + delta('Hel') + delta('lo') + DONE);
    expect(res.ended).toBe(true);
  });

  test('a model that fails or says nothing after a 200 falls back to the next one', async () => {
    provide(
      ['data: {"error":{"code":502,"message":"down"}}\n\n'],
      [DONE],
      [delta('Hi'), DONE]
    );
    const res = await callStream();

    expect(new Set(sent.map(request => request.model)).size).toBe(3);
    expect(res.written).toBe(delta('Hi') + DONE);
    expect(res.headers['X-Free-Remaining']).toBe('9');
  });

  test('a search is not counted when every model fails', async () => {
    provide([DONE], [DONE], [DONE], [DONE]);
    expect((await callStream()).statusCode).toBe(502);

    provide([delta('Hi'), DONE]);
    expect((await callStream()).headers['X-Free-Remaining']).toBe('9');
  });

  test('stops generating when the client disconnects', async () => {
    provide([delta('a'), delta('b'), delta('c'), DONE]);
    const res = await callStream(r => r.listeners.close());

    expect(sent).toHaveLength(1);
    expect(sent[0].signal.aborted).toBe(true);
    expect(res.written).not.toContain(delta('c'));
  });
});
