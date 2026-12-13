/** @jest-environment node */
import { readChatStream, readPartialField } from './stream';

const responseOf = (...chunks: Uint8Array[]): Response => {
  const queue = [...chunks];
  return {
    body: { getReader: () => ({ read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true }) }) }
  } as any;
};
const bytes = (text: string) => new Uint8Array(Buffer.from(text));
const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

describe('readChatStream', () => {
  test('joins text across arbitrary chunk boundaries, including inside a character', async () => {
    const all = bytes(`: OPENROUTER PROCESSING\n\n${delta('Hé')}${delta('llo')}data: [DONE]\n\n`);
    const seen: string[] = [];
    const oneByteAtATime = Array.from(all, byte => new Uint8Array([byte]));

    expect(await readChatStream(responseOf(...oneByteAtATime), text => seen.push(text))).toBe('Héllo');
    expect(seen).toEqual(['Hé', 'Héllo']);
  });

  test('throws when the provider fails part-way', async () => {
    const response = responseOf(bytes(delta('Hi')), bytes('data: {"error":{"code":429,"message":"Slow down"}}\n\n'));
    await expect(readChatStream(response, () => {})).rejects.toMatchObject({ status: 429, message: 'Slow down' });
  });

  test('throws when the connection drops before the end', async () => {
    await expect(readChatStream(responseOf(bytes(delta('Hi'))), () => {})).rejects.toThrow('cut off');
  });
});

describe('readPartialField', () => {
  test.each([
    ['', ''],
    ['{"technical_expl', ''],
    ['{"technical_explanation": "A matr', 'A matr'],
    ['{"technical_explanation": "Done.", "analogy_explanation": "Next', 'Done.'],
    ['{"technical_explanation": "a \\"quoted\\" word', 'a "quoted" word'],
    ['{"technical_explanation": "ends in escape \\', 'ends in escape '],
    ['{"technical_explanation": "so $x^2$ and $\\\\frac{a', 'so $x^2$ and '],
    ['{"technical_explanation": "so \\\\frac{a}{b', 'so ']
  ])('%s', (json, expected) => {
    expect(readPartialField(json, 'technical_explanation')).toBe(expected);
  });
});
