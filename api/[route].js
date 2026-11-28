// SONORA YouTube Data API relay for Vercel.
// The API key is read only from the encrypted YOUTUBE_API_KEY environment variable.
// It is never included in browser code, query strings, or error responses.

const API = 'https://www.googleapis.com/youtube/v3/';
const DEFAULT_ORIGINS = 'https://raviprakash-26.github.io,https://sonora-youtube-relay.vercel.app,http://localhost:5173';
const SEARCHES_PER_HOUR = 20;
const recentSearches = new Map();

const ROUTES = {
  search: {
    need: 'q',
    allow: ['q', 'pageToken', 'videoCategoryId'],
    ttl: 6 * 3600,
    fixed: { part: 'snippet', type: 'video', maxResults: '25', videoEmbeddable: 'true' },
  },
  videos: {
    need: 'id',
    allow: ['id'],
    ttl: 3600,
    fixed: { part: 'snippet,contentDetails,status' },
  },
  playlists: {
    need: 'id',
    allow: ['id'],
    ttl: 3600,
    fixed: { part: 'snippet' },
  },
  playlistItems: {
    need: 'playlistId',
    allow: ['playlistId', 'pageToken'],
    ttl: 600,
    fixed: { part: 'contentDetails', maxResults: '50' },
  },
};

function sendJson(res, status, body, origin) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(status).json(body);
}

function failure(res, status, reason, message, origin) {
  return sendJson(res, status, { error: { message, errors: [{ reason }] } }, origin);
}

function firstString(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

function tooManySearches(visitor, now = Date.now()) {
  if (recentSearches.size > 5000) recentSearches.clear();
  const times = (recentSearches.get(visitor) ?? []).filter((time) => now - time < 3600000);
  if (times.length >= SEARCHES_PER_HOUR) return true;
  recentSearches.set(visitor, [...times, now]);
  return false;
}

export default async function handler(req, res) {
  const origin = firstString(req.headers?.origin);
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean);

  if (!allowedOrigins.includes(origin)) {
    return res.status(403).send('Not allowed');
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    return res.status(204).end();
  }
  if (req.method !== 'GET') {
    return failure(res, 405, 'method', 'Only GET is supported.', origin);
  }

  const name = firstString(req.query?.route);
  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
  if (!route) return failure(res, 404, 'notFound', 'Unknown request.', origin);

  const params = new URLSearchParams(route.fixed);
  for (const key of route.allow) {
    const value = firstString(req.query?.[key]);
    if (value && value.length <= 700) params.set(key, value);
  }
  if (!params.has(route.need)) {
    return failure(res, 400, 'badRequest', 'The request is missing something.', origin);
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return failure(res, 500, 'keyInvalid', 'The relay has no API key yet.', origin);
  params.sort();

  if (name === 'search') {
    const forwardedFor = firstString(req.headers?.['x-forwarded-for']);
    const visitor = forwardedFor.split(',')[0].trim() || firstString(req.socket?.remoteAddress) || 'unknown';
    if (tooManySearches(visitor)) {
      return failure(res, 429, 'tooManySearches', 'Too many searches. Try again in a while.', origin);
    }
  }

  let upstream;
  try {
    upstream = await fetch(`${API}${name}?${params}`, {
      headers: { 'X-Goog-Api-Key': apiKey },
    });
  } catch {
    return failure(res, 502, 'network', 'Could not reach YouTube.', origin);
  }

  const bodyText = await upstream.text();
  let body;
  try { body = JSON.parse(bodyText); } catch { body = {}; }

  if (!upstream.ok) {
    const upstreamError = body.error;
    const message = String(upstreamError?.message ?? `YouTube returned error ${upstream.status}.`)
      .replaceAll(apiKey, '[key]');
    return failure(
      res,
      upstream.status,
      upstreamError?.errors?.[0]?.reason ?? 'upstream',
      message,
      origin,
    );
  }

  res.setHeader('Cache-Control', `public, s-maxage=${route.ttl}, stale-while-revalidate=60`);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(200).send(bodyText);
}
