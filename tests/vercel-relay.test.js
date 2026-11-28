import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/[route].js';

const SITE = 'https://raviprakash-26.github.io';
const KEY = 'vercel-relay-test-key';

function responseMock() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; },
    send(value) { this.body = value; return this; },
    end() { this.ended = true; return this; },
  };
}

async function call(query, { method = 'GET', origin = SITE, headers = {}, apiKey = KEY, upstreamStatus = 200, upstreamBody = { items: [] } } = {}) {
  const previousKey = process.env.YOUTUBE_API_KEY;
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  const realFetch = globalThis.fetch;
  const sent = [];
  process.env.YOUTUBE_API_KEY = apiKey;
  process.env.ALLOWED_ORIGINS = SITE;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), init });
    return new Response(JSON.stringify(upstreamBody), { status: upstreamStatus });
  };
  try {
    const req = { method, headers: { ...(origin ? { origin } : {}), ...headers }, query };
    const res = responseMock();
    await handler(req, res);
    return { res, sent };
  } finally {
    globalThis.fetch = realFetch;
    if (previousKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previousKey;
    if (previousOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previousOrigins;
  }
}

test('Vercel relay keeps the API key server-side and filters request parameters', async () => {
  const { res, sent } = await call({ route: 'search', q: 'ambient music', key: 'attacker-key', maxResults: '500', forMine: 'true' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['access-control-allow-origin'], SITE);
  const url = new URL(sent[0].url);
  assert.equal(sent[0].init.headers['X-Goog-Api-Key'], KEY);
  assert.equal(url.searchParams.get('maxResults'), '25');
  assert.equal(url.searchParams.has('key'), false);
  assert.equal(url.searchParams.has('forMine'), false);
  assert.ok(!String(res.body).includes(KEY));
  assert.ok(!sent[0].url.includes(KEY));
});

test('Vercel relay refuses unknown origins, methods and routes', async () => {
  for (const options of [
    { query: { route: 'search', q: 'x' }, origin: 'https://evil.example' },
    { query: { route: 'search', q: 'x' }, origin: null },
    { query: { route: 'channels', id: 'x' } },
    { query: { route: 'search' } },
    { query: { route: 'search', q: 'x' }, method: 'POST' },
  ]) {
    const { res, sent } = await call(options.query, options);
    assert.ok(res.statusCode >= 400 || res.statusCode === 403);
    assert.equal(sent.length, 0);
  }
});

test('Vercel relay does not disclose a key in upstream errors and reports missing configuration', async () => {
  const { res } = await call(
    { route: 'videos', id: 'abc' },
    { upstreamStatus: 400, upstreamBody: { error: { message: `Invalid API key ${KEY}`, errors: [{ reason: 'badRequest' }] } } },
  );
  assert.equal(res.statusCode, 400);
  assert.ok(!JSON.stringify(res.body).includes(KEY));

  const missing = await call({ route: 'videos', id: 'abc' }, { apiKey: '' });
  assert.equal(missing.res.statusCode, 500);
  assert.equal(missing.res.body.error.errors[0].reason, 'keyInvalid');
});
