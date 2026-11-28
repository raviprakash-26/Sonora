import test from 'node:test';
import assert from 'node:assert/strict';
import { YouTubeApi, YouTubeError } from '../src/services/youtube-api.js';

test('explains shared YouTube relay access-denied responses', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = new URL(url);
    return new Response(JSON.stringify({
      error: {
        code: 403,
        message: 'Permission denied on the service.',
        status: 'PERMISSION_DENIED',
        errors: [{ domain: 'global', reason: 'forbidden', message: 'Permission denied on the service.' }],
        details: [{
          '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
          reason: 'ACCESS_DENIED',
          domain: 'googleapis.com',
          metadata: { service: 'youtube.googleapis.com' },
        }],
      },
    }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const api = new YouTubeApi(() => '', () => null, 'https://sonora-youtube-relay.vercel.app/api');
    await assert.rejects(
      api.search('Naa ready'),
      (error) => {
        assert.ok(error instanceof YouTubeError);
        assert.match(error.message, /YouTube Data API v3 is enabled/);
        assert.match(error.message, /YOUTUBE_API_KEY in Vercel/);
        assert.notEqual(error.message, 'Permission denied on the service.');
        assert.equal(error.code, 'forbidden');
        return true;
      },
    );
    assert.equal(requestedUrl.pathname, '/api/search');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
