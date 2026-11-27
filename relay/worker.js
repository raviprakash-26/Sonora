// SONORA search relay for Cloudflare Workers.
// It holds the YouTube API key as a secret, so the key never reaches the website or this repository.
// Setup: see "Search for everyone" in the README.
//
// Secrets and variables:
//   YOUTUBE_API_KEY  (secret, required)
//   ALLOWED_ORIGINS  (optional, comma separated) sites allowed to use this relay

const API = 'https://www.googleapis.com/youtube/v3/';
// Change this, or set ALLOWED_ORIGINS, if you publish your own copy.
const DEFAULT_ORIGINS = 'https://raviprakash-26.github.io';

// Only these public, read-only requests are passed on. Anything else is refused or dropped.
const ROUTES = {
  search: {
    need: 'q', allow: ['q', 'pageToken', 'videoCategoryId'], ttl: 6 * 3600,
    fixed: { part: 'snippet', type: 'video', maxResults: '25', videoEmbeddable: 'true' },
  },
  videos: { need: 'id', allow: ['id'], ttl: 3600, fixed: { part: 'snippet,contentDetails,status' } },
  playlists: { need: 'id', allow: ['id'], ttl: 3600, fixed: { part: 'snippet' } },
  playlistItems: { need: 'playlistId', allow: ['playlistId', 'pageToken'], ttl: 600, fixed: { part: 'contentDetails', maxResults: '50' } },
};

// A light brake so one visitor cannot easily use up the day's searches. It is per server instance.
const SEARCHES_PER_HOUR = 20;
const recent = new Map();

function tooMany(visitor, now = Date.now()) {
  if (recent.size > 5000) recent.clear();
  const times = (recent.get(visitor) ?? []).filter((t) => now - t < 3600000);
  if (times.length >= SEARCHES_PER_HOUR) return true;
  recent.set(visitor, [...times, now]);
  return false;
}

function reply(body, status, origin, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

const failure = (status, reason, message, origin) =>
  reply(JSON.stringify({ error: { message, errors: [{ reason }] } }), status, origin);

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((o) => o.trim().replace(/\/$/, ''));
    // Browsers always send Origin on these requests. This keeps other websites out.
    if (!allowed.includes(origin)) return new Response('Not allowed', { status: 403 });
    if (request.method === 'OPTIONS') return reply(null, 204, origin, { 'Access-Control-Allow-Methods': 'GET' });
    if (request.method !== 'GET') return failure(405, 'method', 'Only GET is supported.', origin);

    const url = new URL(request.url);
    const name = url.pathname.replace(/^\/+|\/+$/g, '');
    const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
    if (!route) return failure(404, 'notFound', 'Unknown request.', origin);

    const params = new URLSearchParams(route.fixed);
    for (const key of route.allow) {
      const value = url.searchParams.get(key);
      if (value && value.length <= 700) params.set(key, value);
    }
    if (!params.has(route.need)) return failure(400, 'badRequest', 'The request is missing something.', origin);
    if (!env.YOUTUBE_API_KEY) return failure(500, 'keyInvalid', 'The relay has no API key yet.', origin);
    params.sort();

    const cache = globalThis.caches?.default;
    const cacheKey = new Request(`${url.origin}/${name}?${params}`);
    const hit = await cache?.match(cacheKey);
    if (hit) return reply(await hit.text(), 200, origin);

    if (name === 'search' && tooMany(request.headers.get('CF-Connecting-IP') ?? 'unknown')) {
      return failure(429, 'tooManySearches', 'Too many searches. Try again in a while.', origin);
    }

    let upstream;
    try {
      // The key goes in a header, so it never appears in a web address or a log of one.
      upstream = await fetch(`${API}${name}?${params}`, { headers: { 'X-Goog-Api-Key': env.YOUTUBE_API_KEY } });
    } catch {
      return failure(502, 'network', 'Could not reach YouTube.', origin);
    }
    const text = await upstream.text();
    if (!upstream.ok) {
      let error;
      try { error = JSON.parse(text).error; } catch { /* not JSON */ }
      const message = String(error?.message ?? `YouTube returned error ${upstream.status}.`)
        .replaceAll(env.YOUTUBE_API_KEY, '[key]');
      return failure(upstream.status, error?.errors?.[0]?.reason ?? 'upstream', message, origin);
    }
    if (cache) {
      const stored = new Response(text, { headers: { 'Cache-Control': `public, max-age=${route.ttl}` } });
      ctx?.waitUntil(cache.put(cacheKey, stored));
    }
    return reply(text, 200, origin);
  },
};
