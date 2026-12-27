// Free tier configuration
//
// The user-facing unit is a SEARCH, not an API call: one search fans out into
// several calls (ambiguity check, core, fact check, enrichment, colour map, analogy break). So the client
// marks the request that starts a search with X-Signal-Primary and only those
// count. That makes the number shown in the UI exact instead of a guess.
//
// A client could of course lie and never send that header. So a second,
// independent counter tracks *every* call and enforces a hard ceiling that no
// header can bypass. Honest clients see an exact search count; a client that
// omits the header still can't get more than roughly the same amount of work.
// Whichever limit is hit first wins.
const FREE_TIER_DAILY_LIMIT = 10;         // searches per IP per day
const MAX_CALLS_PER_SEARCH = 9;           // generous upper bound on fan-out
const FREE_TIER_CALL_CEILING = FREE_TIER_DAILY_LIMIT * MAX_CALLS_PER_SEARCH;

// Per-request caps. The body comes from the browser, so without these anyone
// could send arbitrarily large (and expensive) requests on our key.
const MAX_MESSAGES = 20;
const MAX_PROMPT_CHARS = 60000;           // the app's largest prompts are ~20k
const MAX_OUTPUT_TOKENS = 8192;           // the app's largest replies are ~4k
const MAX_WEB_RESULTS = 8;                // what Mastery Mode asks for
const MAX_SEARCH_PROMPT_CHARS = 4000;
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);

// Primary model: fast paid model — cheap, quick response vs 60-180s on free tier
const FREE_TIER_DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';

// Fallback chain: fast paid models first, free models as last resort.
// Verified against the OpenRouter model list on 2026-12-12. OpenRouter retires
// model ids without notice — if the free tier starts failing with "no response
// received", re-check these against https://openrouter.ai/api/v1/models first.
const FREE_TIER_MODELS = [
  'google/gemini-2.5-flash-lite',  // Primary: $0.10/$0.40 per 1M — cheapest paid
  'google/gemini-3.1-flash-lite',  // Fallback 1: $0.25/$1.50 per 1M
  'google/gemma-4-31b-it:free',    // Fallback 2: free
  'google/gemma-4-26b-a4b-it:free', // Fallback 3: free
];

// Statuses that should trigger trying the next model instead of returning error
// 400 = bad request (json mode unsupported), 402 = payment/quota issue on free models
// 404 = model not found, 429 = rate limit, 5xx = server errors
const RETRYABLE_STATUSES = new Set([400, 402, 404, 429, 500, 502, 503, 504]);

// ============================================
// USAGE STORAGE — tried in order:
//   1. Vercel KV / Upstash REST  (KV_REST_API_URL + KV_REST_API_TOKEN)
//   2. Redis over TCP            (REDIS_URL)
//   3. In-memory                 (last resort)
//
// Tiers 1 and 2 are shared across function instances, so the free-tier cap
// actually holds. Tier 3 is per-instance: Vercel spins these up and tears
// them down constantly, so the counter resets and the cap does NOT hold.
// It exists only so the endpoint keeps serving if the store is unreachable.
// ============================================

let kvClient = null;
let kvInitialized = false;

async function getKV() {
  if (kvInitialized) return kvClient;
  kvInitialized = true;

  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    try {
      const { kv } = await import('@vercel/kv');
      kvClient = kv;
    } catch (error) {
      console.warn('Vercel KV not available, trying Redis:', error);
    }
  }

  return kvClient;
}

// Redis (TCP) — what Vercel's Redis/Marketplace integrations provide as REDIS_URL.
// The promise is cached at module scope so a warm instance reuses one connection
// instead of dialing Redis on every request.
let redisClient = null;
let redisInitPromise = null;

async function getRedis() {
  if (!process.env.REDIS_URL) return null;
  if (redisClient) return redisClient;

  if (!redisInitPromise) {
    redisInitPromise = (async () => {
      try {
        const { createClient } = await import('redis');
        const client = createClient({
          url: process.env.REDIS_URL,
          socket: {
            connectTimeout: 3000,
            // Give up quickly rather than stalling the request; a failed
            // command falls through to the next tier.
            reconnectStrategy: (retries) => (retries > 2 ? false : 100),
          },
        });
        // Without a listener, a connection error becomes an unhandled
        // 'error' event and crashes the function.
        client.on('error', (error) => console.error('Redis client error:', error.message));
        await client.connect();
        return (redisClient = client);
      } catch (error) {
        console.warn('Redis unavailable, using in-memory tracking:', error.message);
        return null;
      }
    })();
  }

  return redisInitPromise;
}

// kind is 'usage' (searches) or 'calls' (every request). Keeping the 'usage'
// name means existing counters in Redis carry over rather than resetting.
function counterKey(ip, today, kind) {
  return `signal:${kind}:${ip}:${today}`;
}

// In-memory fallback for usage tracking
const memoryUsageStore = new Map();

function getClientIP(req) {
  // Prefer x-real-ip (set by Vercel's edge network, not spoofable by clients)
  const realIP = req.headers['x-real-ip'];
  if (realIP) return realIP.trim();

  // Fallback to x-forwarded-for (spoofable via curl, but better than nothing)
  const forwarded = req.headers['x-forwarded-for'];
  const ip = Array.isArray(forwarded) ? forwarded[0] : (forwarded ? forwarded.split(',')[0] : 'unknown');
  return ip.trim();
}

function getTodayString() {
  return new Date().toISOString().split('T')[0];
}

async function getCounter(ip, kind) {
  const today = getTodayString();
  const key = counterKey(ip, today, kind);

  const kv = await getKV();
  if (kv) {
    try {
      const count = await kv.get(key);
      return count || 0;
    } catch (error) {
      console.error('KV read error:', error);
    }
  }

  const redis = await getRedis();
  if (redis) {
    try {
      // node-redis returns strings; a missing key is null.
      const count = await redis.get(key);
      return count ? parseInt(count, 10) || 0 : 0;
    } catch (error) {
      console.error('Redis read error:', error.message);
    }
  }

  const record = memoryUsageStore.get(key);
  if (record && record.date === today) {
    return record.count;
  }
  return 0;
}

async function incrementCounter(ip, kind) {
  const today = getTodayString();
  const key = counterKey(ip, today, kind);

  const kv = await getKV();
  if (kv) {
    try {
      const newCount = await kv.incr(key);
      if (newCount === 1) {
        await kv.expire(key, 86400);
      }
      return newCount;
    } catch (error) {
      console.error('KV write error:', error);
    }
  }

  const redis = await getRedis();
  if (redis) {
    try {
      const newCount = await redis.incr(key);
      // Set the TTL only on first write, so the window is a rolling 24h from
      // the day's first request rather than being extended by every request.
      if (newCount === 1) {
        await redis.expire(key, 86400);
      }
      return newCount;
    } catch (error) {
      console.error('Redis write error:', error.message);
    }
  }

  const record = memoryUsageStore.get(key);
  if (record && record.date === today) {
    record.count++;
    return record.count;
  }
  memoryUsageStore.set(key, { count: 1, date: today });
  return 1;
}

// ============================================
// BURST RATE LIMITING (in-memory)
// ============================================

const burstStore = new Map();
const BURST_WINDOW_MS = 60 * 1000;
const BURST_MAX = 18; // two quick searches, at up to 9 calls each

function checkBurstLimit(ip) {
  const now = Date.now();
  const record = burstStore.get(ip);

  if (!record || now > record.resetTime) {
    burstStore.set(ip, { count: 1, resetTime: now + BURST_WINDOW_MS });
    return true;
  }

  if (record.count >= BURST_MAX) return false;
  record.count++;
  return true;
}

// ============================================
// REQUEST SANITIZING
// ============================================

// Rebuild messages from known fields only. Returns { messages } or { error }.
function sanitizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { error: 'Missing required field: messages' };
  }
  if (messages.length > MAX_MESSAGES) {
    return { error: 'Too many messages in one request.' };
  }

  let totalChars = 0;
  const clean = [];
  for (const message of messages) {
    if (!message || !ALLOWED_ROLES.has(message.role) || typeof message.content !== 'string') {
      return { error: 'Invalid message format.' };
    }
    totalChars += message.content.length;
    clean.push({ role: message.role, content: message.content });
  }
  if (totalChars > MAX_PROMPT_CHARS) {
    return { error: 'Request is too long. Please shorten your text and try again.' };
  }
  return { messages: clean };
}

// Web search is billed per result, so only the one plugin the app uses gets
// through, with a bounded result count.
function sanitizePlugins(plugins) {
  if (!Array.isArray(plugins)) return undefined;
  const web = plugins.find((plugin) => plugin && plugin.id === 'web');
  if (!web) return undefined;

  const requested = Math.floor(Number(web.max_results)) || 3;
  const clean = { id: 'web', max_results: Math.min(MAX_WEB_RESULTS, Math.max(1, requested)) };
  if (typeof web.search_prompt === 'string') {
    clean.search_prompt = web.search_prompt.slice(0, MAX_SEARCH_PROMPT_CHARS);
  }
  return [clean];
}

function sanitizeResponseFormat(format) {
  return format && format.type === 'json_object' ? { type: 'json_object' } : undefined;
}

// ============================================
// OPENROUTER REQUEST HELPER
// ============================================

// Models known to NOT support response_format: { type: "json_object" }.
// Empty as of 2026-07-30 — every model in FREE_TIER_MODELS advertises
// response_format support. A model that lacks it still self-heals: the 400
// handler below retries the same model once with json mode switched off.
const NO_JSON_MODE_MODELS = new Set([]);

function buildOpenRouterRequest(model, messages, response_format, plugins, apiKey, skipJsonMode) {
  const body = { model, messages, max_tokens: MAX_OUTPUT_TOKENS };
  // Only add response_format if the model supports it and we haven't been told to skip
  if (response_format && !skipJsonMode && !NO_JSON_MODE_MODELS.has(model)) {
    body.response_format = response_format;
  }
  if (plugins) body.plugins = plugins;

  return {
    body,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey,
      'HTTP-Referer': 'https://signal-app.com',
      'X-Title': 'Signal Analogy Engine'
    }
  };
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const UPSTREAM_TIMEOUT_MS = 45000;

async function tryOpenRouterRequest(...args) {
  const { body, headers } = buildOpenRouterRequest(...args);

  // Caps worst-case wait for slow fallback models
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }

  let data = {};
  try {
    data = await response.json();
  } catch (e) {
    data = { error: { message: 'Invalid response from AI provider' } };
  }
  return { ok: response.ok, status: response.status, data: data };
}

// Look through complete SSE lines for the first real text or an error.
function inspectStreamStart(text) {
  const lines = text.split('\n');
  lines.pop(); // may be incomplete
  for (const line of lines) {
    if (!line.startsWith('data:')) continue; // blank line or ": keepalive" comment
    try {
      const event = JSON.parse(line.slice(5));
      if (event.error) return { error: event.error };
      if (event.choices && event.choices[0] && event.choices[0].delta && event.choices[0].delta.content) {
        return { hasContent: true };
      }
    } catch (e) {
      // [DONE] or an unparseable line
    }
  }
  return {};
}

// Open a streaming request and wait for the first real text before reporting
// success. OpenRouter commits to a 200 before the model has produced anything,
// and can then fail, so the status alone can't be trusted. Until this returns ok,
// nothing has been sent to the client and the next model can still be tried.
async function tryOpenRouterStream(controller, ...args) {
  const { body, headers } = buildOpenRouterRequest(...args);
  let timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, stream: true }),
      signal: controller.signal
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return { ok: false, status: response.status, data };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const buffered = [];
    let text = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        return { ok: false, status: 502, data: { error: { message: 'Empty response from AI provider' } } };
      }
      buffered.push(value);
      text += decoder.decode(value, { stream: true });

      const start = inspectStreamStart(text);
      if (start.error) {
        controller.abort();
        // Always a retryable status: the request itself was already accepted
        return { ok: false, status: 502, data: { error: start.error } };
      }
      if (start.hasContent) return { ok: true, reader, buffered };
    }
  } finally {
    clearTimeout(timeout);
  }
}

// Forward an opened stream to the client, giving up if the provider goes quiet.
async function pipeStream(stream, controller, res) {
  let timeout;
  const restartTimeout = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  };

  try {
    for (const chunk of stream.buffered) res.write(chunk);
    while (true) {
      restartTimeout();
      const { done, value } = await stream.reader.read();
      if (done) break;
      res.write(value);
    }
  } catch (error) {
    console.warn('Stream interrupted:', error.message);
    // Headers are long gone, so report the failure the way OpenRouter does
    res.write('\n\ndata: ' + JSON.stringify({ error: { code: 502, message: 'The response was interrupted' } }) + '\n\n');
  } finally {
    clearTimeout(timeout);
    res.end();
  }
}

// ============================================
// REQUEST HANDLER
// ============================================

module.exports = async function handler(req, res) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const clientIP = getClientIP(req);

  // Burst protection
  if (!checkBurstLimit(clientIP)) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.', retryAfter: 60 });
  }

  // Get API key from environment
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error('OPENROUTER_API_KEY not set');
    return res.status(500).json({ error: 'Server not configured. Please add your own API key in Settings.' });
  }

  try {
    var model = req.body && req.body.model;
    var response_format = sanitizeResponseFormat(req.body && req.body.response_format);
    var plugins = sanitizePlugins(req.body && req.body.plugins);

    var sanitized = sanitizeMessages(req.body && req.body.messages);
    if (sanitized.error) {
      return res.status(400).json({ error: sanitized.error });
    }
    var messages = sanitized.messages;

    // Default to our primary model if none specified or if a free model is requested
    if (typeof model !== 'string' || !model.trim()) {
      model = FREE_TIER_DEFAULT_MODEL;
    }

    // Enforce free-tier model whitelist
    if (!FREE_TIER_MODELS.includes(model)) {
      return res.status(403).json({
        error: 'Model "' + model + '" requires your own API key. Add it in Settings for unlimited access.',
        code: 'PREMIUM_MODEL'
      });
    }

    // Does this request start a new search? Only those count toward the search
    // limit. The header is a client hint for accurate display — the call
    // ceiling below is what actually stops someone who lies about it.
    var isPrimary = String(req.headers['x-signal-primary'] || '') === 'true';

    // Check both limits: searches (user-facing) and total calls (anti-bypass).
    var currentUsage = await getCounter(clientIP, 'usage');
    var currentCalls = await getCounter(clientIP, 'calls');

    // The search limit only blocks NEW searches. The last allowed search has
    // already used it up by the time its own follow-up calls (enrichment, colour
    // map, definitions, quiz) arrive, and those must still go through.
    var searchesUsedUp = isPrimary && currentUsage >= FREE_TIER_DAILY_LIMIT;

    if (searchesUsedUp || currentCalls >= FREE_TIER_CALL_CEILING) {
      res.setHeader('X-Free-Remaining', '0');
      res.setHeader('X-Free-Limit', String(FREE_TIER_DAILY_LIMIT));
      return res.status(403).json({
        error: searchesUsedUp
          ? 'You\'ve used your ' + FREE_TIER_DAILY_LIMIT + ' free searches for today. Add your own API key for unlimited access!'
          : 'You\'ve reached today\'s free usage limit. Add your own API key for unlimited access!',
        code: 'FREE_TIER_EXHAUSTED',
        remaining: 0,
        limit: FREE_TIER_DAILY_LIMIT
      });
    }

    // Build model attempt order: requested model first, then remaining models
    var modelsToTry = [model];
    for (var i = 0; i < FREE_TIER_MODELS.length; i++) {
      if (FREE_TIER_MODELS[i] !== model && modelsToTry.indexOf(FREE_TIER_MODELS[i]) === -1) {
        modelsToTry.push(FREE_TIER_MODELS[i]);
      }
    }

    var lastErrorStatus = 500;
    var lastErrorMessage = 'All models are currently unavailable. Please try again in a moment.';

    var skipJsonMode = false; // Track if we should stop sending response_format

    var wantsStream = Boolean(req.body && req.body.stream === true);
    var clientGone = false;
    var streamController = null;
    if (wantsStream) {
      // Stop paying for text nobody will read
      res.on('close', function () {
        clientGone = true;
        if (streamController) streamController.abort();
      });
    }

    for (var j = 0; j < modelsToTry.length; j++) {
      var attemptModel = modelsToTry[j];
      try {
        if (clientGone) return;
        if (wantsStream) streamController = new AbortController();
        var result = wantsStream
          ? await tryOpenRouterStream(streamController, attemptModel, messages, response_format, plugins, apiKey, skipJsonMode)
          : await tryOpenRouterRequest(attemptModel, messages, response_format, plugins, apiKey, skipJsonMode);

        if (result.ok) {
          // Every successful call counts toward the ceiling — no header can
          // opt out of this, so it can't be bypassed by a modified client.
          await incrementCounter(clientIP, 'calls');

          // Only search-starting calls count toward the user-facing limit, so
          // the number in the UI matches what a person actually did.
          var newUsage = isPrimary
            ? await incrementCounter(clientIP, 'usage')
            : currentUsage;

          var remaining = Math.max(0, FREE_TIER_DAILY_LIMIT - newUsage);
          res.setHeader('X-Free-Remaining', String(remaining));
          res.setHeader('X-Free-Limit', String(FREE_TIER_DAILY_LIMIT));
          if (wantsStream) {
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.status(200);
            return await pipeStream(result, streamController, res);
          }
          return res.status(200).json(result.data);
        }

        // If 400 and we sent response_format, retry SAME model without json mode first
        if (result.status === 400 && response_format && !skipJsonMode) {
          console.warn('OpenRouter 400 with json mode (' + attemptModel + ') - retrying without response_format');
          skipJsonMode = true;
          j--; // Retry same model index
          continue;
        }

        // Retryable error - log and try next model
        if (RETRYABLE_STATUSES.has(result.status)) {
          console.warn('OpenRouter retryable error (' + attemptModel + '): ' + result.status + ' - trying next model');
          lastErrorStatus = result.status;
          lastErrorMessage = (result.data && result.data.error && result.data.error.message) || 'Model unavailable';
          continue;
        }

        // Non-retryable error - return immediately (but do NOT count usage)
        console.error('OpenRouter non-retryable error (' + attemptModel + '):', result.status, result.data);
        return res.status(result.status).json({
          error: (result.data && result.data.error && result.data.error.message) || 'API request failed',
          code: (result.data && result.data.error && result.data.error.code) || undefined
        });

      } catch (fetchError) {
        console.warn('OpenRouter fetch error (' + attemptModel + '):', fetchError);
        lastErrorStatus = 500;
        lastErrorMessage = 'Network error reaching AI provider';
      }
    }

    // All models failed - do NOT count this against the user's limit
    console.error('All demo tier models failed, last status:', lastErrorStatus);
    return res.status(502).json({
      error: 'All models are temporarily unavailable. Please try again in a moment. This attempt was not counted against your free searches.',
      code: 'ALL_MODELS_FAILED'
    });

  } catch (error) {
    console.error('Proxy error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
