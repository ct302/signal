import { DEFAULT_OLLAMA_ENDPOINT } from '../constants';
import { OllamaConnection, OllamaModel, ProviderConfig } from '../types';

// Ollama's own default can be as low as 4k tokens, and it silently drops the start
// of anything longer. Signal's largest prompt plus its reply is around 10k. Keep this
// the same for every call: Ollama reloads the model whenever it changes.
const CONTEXT_TOKENS = 16384;
// Backstop for a model that won't stop writing. The same limit cloud replies get.
const MAX_OUTPUT_TOKENS = 8192;
const KEEP_LOADED = '15m'; // long enough to read a lesson without a slow reload

const OFFLINE_RULES = `You are running offline and cannot look anything up. No web search results are provided, so ignore any instruction to use them. Only name real people, dates, scores and quotes you are certain about. When you are not certain, describe a typical situation without inventing names or numbers.`;

/** A problem with the user's own Ollama. The message is written to be shown to them. */
export class OllamaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OllamaError';
  }
}

/** Accepts what people actually type, such as "localhost:11434/" */
export const normalizeEndpoint = (endpoint?: string): string => {
  const trimmed = (endpoint || '').trim().replace(/\/+$/, '').replace(/\/(api|v1)$/, '');
  if (!trimmed) return DEFAULT_OLLAMA_ENDPOINT;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
};

/** Embedding and other special-purpose models can't write a lesson. */
export const canWriteText = (model: OllamaModel): boolean =>
  model.capabilities
    ? model.capabilities.includes('completion')
    : !/embed|bert|rerank/i.test(model.name); // older Ollama versions don't list capabilities

/** Tagged models such as "gpt-oss:120b-cloud" run on Ollama's servers, not this computer. */
export const isCloudModel = (name: string): boolean => /[:-]cloud$/i.test(name);

export const isTooSmall = (model: OllamaModel): boolean => {
  const size = model.details?.parameter_size?.match(/^([\d.]+)\s*([MB])/i);
  return Boolean(size) && (size![2].toUpperCase() === 'M' || parseFloat(size![1]) < 2);
};

/** Largest model that still suits an ordinary computer, since bigger writes better lessons. */
export const pickDefaultModel = (models: OllamaModel[]): string => {
  const local = models.filter(m => !isCloudModel(m.name)).sort((a, b) => b.size - a.size);
  const comfortable = local.find(m => m.size <= 10e9);
  return (comfortable || local[local.length - 1] || models[0])?.name || '';
};

const isPermissionDenied = async (): Promise<boolean> => {
  // Chromium asks before a website may contact this computer. Names vary by version.
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      const { state } = await navigator.permissions.query({ name: name as PermissionName });
      if (state === 'denied') return true;
    } catch {
      // This browser doesn't know that permission
    }
  }
  return false;
};

/** Find Ollama, and if it can't be used, work out why. */
export const connectToOllama = async (endpoint?: string): Promise<OllamaConnection> => {
  const base = normalizeEndpoint(endpoint);
  try {
    const response = await fetch(`${base}/api/tags`);
    if (!response.ok) return { status: 'offline', models: [] };
    const data = await response.json();
    return { status: 'ready', models: Array.isArray(data.models) ? data.models : [] };
  } catch {
    if (await isPermissionDenied()) return { status: 'denied', models: [] };
  }

  // Browsers hide why a request failed. A "no-cors" request can't read the reply, but
  // it succeeds if anything answers, which separates "refusing this site" from "not running".
  try {
    await fetch(`${base}/api/version`, { mode: 'no-cors' });
    return { status: 'blocked', models: [] };
  } catch {
    return { status: 'offline', models: [] };
  }
};

const post = (config: ProviderConfig, body: object, signal?: AbortSignal): Promise<Response> =>
  fetch(`${normalizeEndpoint(config.ollamaEndpoint)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      keep_alive: KEEP_LOADED,
      options: { num_ctx: CONTEXT_TOKENS, num_predict: MAX_OUTPUT_TOKENS },
      ...body
    }),
    signal
  });

/** Load the model into memory ahead of the first question. Best effort. */
export const warmUpOllama = (config: ProviderConfig): void => {
  post(config, { messages: [], stream: false }).catch(() => {});
};

const describeFailure = (model: string, status: number, detail: string): OllamaError => {
  if (status === 404) return new OllamaError(`"${model}" isn't installed in Ollama any more. Open Settings and choose another model.`);
  if (/memory/i.test(detail)) return new OllamaError(`"${model}" needs more memory than this computer has free. Open Settings and choose a smaller model.`);
  return new OllamaError(`Ollama couldn't run "${model}"${detail ? `: ${detail.slice(0, 160)}` : '.'}`);
};

// A local model works through requests slowly, so order matters. Background calls take
// turns, which lets something the user clicks go in between them, and starting a new
// search cancels whatever is left over from the last one.
let currentSearch = new AbortController();
let backgroundQueue: Promise<unknown> = Promise.resolve();

interface OllamaChatOptions {
  format?: 'json' | object;
  onText?: (textSoFar: string) => void;
  signal?: AbortSignal;
  isBackground?: boolean;
  startsSearch?: boolean;
}

export const chatWithOllama = async (prompt: string, config: ProviderConfig, options: OllamaChatOptions = {}): Promise<string> => {
  if (!config.model) throw new OllamaError('No local model chosen yet. Open Settings and pick one.');

  if (options.startsSearch) {
    currentSearch.abort();
    currentSearch = new AbortController();
  }
  const searchSignal = currentSearch.signal;
  if (!options.isBackground) return runChat(prompt, config, options, searchSignal);

  const turn = backgroundQueue.then(() => runChat(prompt, config, options, searchSignal));
  backgroundQueue = turn.catch(() => {});
  return turn;
};

const runChat = async (
  prompt: string,
  config: ProviderConfig,
  { format, onText, signal }: OllamaChatOptions,
  searchSignal: AbortSignal
): Promise<string> => {
  const signals = [searchSignal, signal].filter(Boolean) as AbortSignal[];
  if (signals.some(s => s.aborted)) throw new Error('Cancelled before it started');

  const controller = new AbortController();
  const cancel = () => controller.abort();
  signals.forEach(s => s.addEventListener('abort', cancel));

  try {
    const response = await post(config, {
      messages: [{ role: 'system', content: OFFLINE_RULES }, { role: 'user', content: prompt }],
      stream: true, // a long silent reply can hit the browser's time limit
      think: false, // reasoning would multiply the wait
      ...(format && { format })
    }, controller.signal);

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      let detail = body;
      try { detail = JSON.parse(body).error || body; } catch { /* plain text */ }
      throw describeFailure(config.model, response.status, String(detail));
    }

    const text = await readOllamaStream(response, config.model, onText);
    if (!text.trim()) throw new OllamaError(`"${config.model}" returned an empty answer. Try again, or choose another model in Settings.`);
    return text;
  } catch (error) {
    if (error instanceof OllamaError || controller.signal.aborted) throw error;
    throw new OllamaError("Signal lost contact with Ollama. Make sure it's running, then open Settings to check the connection.");
  } finally {
    signals.forEach(s => s.removeEventListener('abort', cancel));
  }
};

/** Ollama streams one JSON object per line. */
const readOllamaStream = async (response: Response, model: string, onText?: (textSoFar: string) => void): Promise<string> => {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let text = '';
  let finished = false;

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.error) throw describeFailure(model, 500, String(event.error));
    if (event.message?.content) {
      text += event.message.content;
      onText?.(text);
    }
    if (event.done) finished = true;
  };

  while (true) {
    const { done, value } = await reader.read();
    pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = done ? '' : lines.pop()!; // the last line may be incomplete
    lines.forEach(handleLine);
    if (done) break;
  }

  if (!finished) throw new OllamaError('Ollama stopped part-way through the answer. Please try again.');
  return text.replace(/^\s*<think>[\s\S]*?<\/think>/, ''); // models that ignore think: false
};
