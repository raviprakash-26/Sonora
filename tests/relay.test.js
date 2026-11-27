import test from 'node:test';
import assert from 'node:assert/strict';
import relay from '../relay/worker.js';

const KEY = 'secret-test-key';
const SITE = 'https://raviprakash-26.github.io';
const env = { YOUTUBE_API_KEY: KEY };

async function call(path, { origin = SITE, upstream = { status: 200, body: { items: [] } }, ip = '1.1.1.1', settings = env } = {}) {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), init });
    return new Response(JSON.stringify(upstream.body), { status: upstream.status });
  };
  try {
    const headers = { 'CF-Connecting-IP': ip, ...(origin && { Origin: origin }) };
    const response = await relay.fetch(new Request(`https://relay.test/${path}`, { headers }), settings);
    const text = await response.text();
    return { status: response.status, text, headers: response.headers, sent };
  } finally {
    globalThis.fetch = real;
  }
}

test('adds the key on the server and never returns it', async () => {
  const r = await call('search?q=monsoon&key=other&maxResults=500&forMine=true');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
  const url = new URL(r.sent[0].url);
  assert.equal(r.sent[0].init.headers['X-Goog-Api-Key'], KEY);
  assert.equal(url.searchParams.get('maxResults'), '25');
  assert.equal(url.searchParams.has('key'), false);
  assert.equal(url.searchParams.has('forMine'), false);
  assert.ok(!r.text.includes(KEY) && !r.sent[0].url.includes(KEY));
});

test('refuses other sites, other requests and private data', async () => {
  for (const origin of ['https://evil.test', `${SITE}.evil.test`, null]) {
    const r = await call('search?q=a', { origin });
    assert.equal(r.status, 403);
    assert.equal(r.sent.length, 0);
  }
  for (const path of ['channels?id=a', 'constructor?id=a', 'videos?myRating=like', 'playlists?mine=true', 'search']) {
    const r = await call(path);
    assert.ok(r.status >= 400, path);
    assert.equal(r.sent.length, 0, path);
  }
});

test('hides the key in error messages and explains a missing key', async () => {
  const r = await call('videos?id=abc', { upstream: { status: 400, body: { error: { message: `API key ${KEY} not valid`, errors: [{ reason: 'badRequest' }] } } } });
  assert.equal(r.status, 400);
  assert.ok(!r.text.includes(KEY));
  assert.equal((await call('videos?id=abc', { settings: {} })).status, 500);
});

test('slows down one visitor who searches too much', async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await call(`search?q=${i}`, { ip: '9.9.9.9' });
  assert.equal(last.status, 429);
  assert.equal((await call('search?q=x', { ip: '8.8.8.8' })).status, 200);
});
