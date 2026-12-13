import { ApiError } from './api';

/**
 * Read an OpenAI-style server-sent-event response. Calls onText with everything
 * received so far each time more arrives, and resolves with the full text.
 * Throws if the provider reports an error or the connection drops part-way.
 */
export const readChatStream = async (
  response: Response,
  onText: (textSoFar: string) => void
): Promise<string> => {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let text = '';
  let finished = false;

  const handleLine = (line: string) => {
    // Anything else is a blank separator or a ": keepalive" comment
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') {
      finished = true;
      return;
    }

    let event: any;
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (event.error) {
      throw new ApiError(event.error.message || 'The response was interrupted', Number(event.error.code) || 502, true);
    }
    const choice = event.choices?.[0];
    if (choice?.finish_reason) finished = true;
    if (choice?.delta?.content) {
      text += choice.delta.content;
      onText(text);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = pending.split(/\r?\n/);
    pending = done ? '' : lines.pop()!; // the last line may be incomplete
    lines.forEach(handleLine);
    if (done) break;
  }

  if (!finished) throw new ApiError('The response was cut off', 502, true);
  return text;
};

/**
 * Read a string field out of JSON that is still being written. Returns '' until
 * the field starts. Backslashes are kept as-is, like safeJsonParse does, so
 * LaTeX survives.
 */
export const readPartialField = (partialJson: string, field: string): string => {
  const start = partialJson.match(new RegExp(`"${field}"\\s*:\\s*"`));
  if (!start) return '';

  let value = '';
  for (let i = start.index! + start[0].length; i < partialJson.length; i++) {
    const char = partialJson[i];
    if (char === '"') return value;
    if (char === '\\') {
      const next = partialJson[++i];
      if (next === undefined) break;
      value += next === '"' ? '"' : char + next;
    } else {
      value += char;
    }
  }
  return hideUnfinishedMath(value);
};

/** Drop a formula that has been opened but not closed, so raw LaTeX never flashes up. */
const hideUnfinishedMath = (text: string): string => {
  const dollars = text.split('$').length - 1;
  const closed = dollars % 2 === 1 ? text.slice(0, text.lastIndexOf('$')) : text;
  return closed.replace(/\\+[a-zA-Z]*(?:\{[^{}]*\}?)*$/, '');
};
