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


test('imports every page of a public YouTube playlist and filters unavailable videos', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    const request = new URL(url);
    requests.push(request);
    if (request.pathname === '/api/playlists') {
      return new Response(JSON.stringify({ items: [{ snippet: { title: 'Tamil favourites' } }] }), { status: 200 });
    }
    if (request.pathname === '/api/playlistItems') {
      const pageToken = request.searchParams.get('pageToken');
      return new Response(JSON.stringify(pageToken
        ? { items: [
          { contentDetails: { videoId: 'lmnopqrstuv' } },
          { contentDetails: { videoId: 'unavailable1' } },
        ] }
        : {
          items: [{ contentDetails: { videoId: 'abcdefghijk' } }],
          nextPageToken: 'page-two',
        }), { status: 200 });
    }
    if (request.pathname === '/api/videos') {
      return new Response(JSON.stringify({ items: [
        {
          id: 'abcdefghijk',
          snippet: { title: 'First song', channelTitle: 'Artist One' },
          contentDetails: { duration: 'PT3M' },
          status: { embeddable: true },
        },
        {
          id: 'lmnopqrstuv',
          snippet: { title: 'Second song', channelTitle: 'Artist Two' },
          contentDetails: { duration: 'PT4M' },
          status: { embeddable: true },
        },
        {
          id: 'unavailable1',
          snippet: { title: 'Unavailable song', channelTitle: 'Artist Three' },
          contentDetails: { duration: 'PT5M' },
          status: { embeddable: false },
        },
      ] }), { status: 200 });
    }
    throw new Error(`Unexpected YouTube API route: ${request.pathname}`);
  };

  try {
    const api = new YouTubeApi(() => '', () => null, 'https://sonora.example/api');
    const result = await api.playlist('PL-tamil-music');

    assert.equal(result.name, 'Tamil favourites');
    assert.deepEqual(result.items.map((item) => item.id), ['abcdefghijk', 'lmnopqrstuv']);
    assert.deepEqual(result.items.map((item) => item.title), ['First song', 'Second song']);
    assert.equal(result.items[0].duration, 180);
    assert.deepEqual(
      requests.filter((request) => request.pathname === '/api/playlistItems')
        .map((request) => request.searchParams.get('pageToken')),
      [null, 'page-two'],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
