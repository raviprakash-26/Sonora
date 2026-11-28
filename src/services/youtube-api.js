// Official YouTube Data API v3 and oEmbed only. No scraping, no stream extraction.
import { parseIsoDuration } from '../core/format.js';

const API = 'https://www.googleapis.com/youtube/v3/';
const MUSIC_CATEGORY = '10';

export class YouTubeError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export const thumbnail = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

// A placeholder item for a video we only know the id of.
export const bareItem = (id) => ({
  source: 'youtube', id, title: `YouTube video ${id}`, artist: 'YouTube', duration: null, fetchedAt: null,
});

function decodeEntities(text) {
  // search.list returns titles with HTML entities. A detached textarea decodes them without running markup.
  const el = document.createElement('textarea');
  el.innerHTML = text;
  return el.value;
}

const REASONS = {
  quotaExceeded: 'Today’s YouTube search limit is used up. It resets at midnight Pacific time. Pasted links still play.',
  rateLimitExceeded: 'Today’s YouTube search limit is used up. It resets at midnight Pacific time. Pasted links still play.',
  keyInvalid: 'YouTube rejected the API key. Check it in Settings.',
  playlistNotFound: 'That playlist is private or no longer exists. Connect your account to open private playlists.',
};

export class YouTubeApi {
  // relay: address of a search relay that holds the key on a server (see relay/worker.js).
  constructor(getKey, getToken, relay = '') {
    this.relay = relay && `${relay.replace(/\/+$/, '')}/`;
    this.getKey = getKey;
    this.getToken = getToken;
    this.cache = new Map();
  }

  get canSearch() { return Boolean(this.relay || this.getKey() || this.getToken()); }

  async request(path, params) {
    const token = this.getToken();
    // A signed-in person talks to Google directly. Everyone else uses the relay, if this site has one.
    const viaRelay = Boolean(this.relay) && !token;
    const url = new URL(path, viaRelay ? this.relay : API);
    Object.entries(params).forEach(([k, v]) => v != null && v !== '' && url.searchParams.set(k, v));
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    else if (!viaRelay && this.getKey()) url.searchParams.set('key', this.getKey());
    else if (!viaRelay) throw new YouTubeError('Add a YouTube API key in Settings to search and import.', 'noKey');

    let response;
    try {
      response = await fetch(url, { headers });
    } catch {
      throw new YouTubeError('Could not reach YouTube. Check your connection and try again.', 'network');
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = body.error?.errors?.[0]?.reason;
      if (response.status === 401) throw new YouTubeError('Your Google sign-in expired. Connect again in Settings.', 'auth');

      // Google reports service-level API access failures as 403 forbidden / ACCESS_DENIED.
      // Make the shared-relay case actionable without exposing any credential details.
      const service = body.error?.details?.find((detail) =>
        detail['@type'] === 'type.googleapis.com/google.rpc.ErrorInfo')?.metadata?.service;
      const relayAccessDenied = viaRelay && response.status === 403
        && (reason === 'forbidden' || body.error?.status === 'PERMISSION_DENIED')
        && service === 'youtube.googleapis.com';
      const known = relayAccessDenied
        ? 'SONORA’s shared YouTube API key is being denied access by Google. In the Google Cloud project that owns this key, make sure YouTube Data API v3 is enabled and the key’s API restrictions allow it. Then update YOUTUBE_API_KEY in Vercel with a working key and redeploy.'
        : reason === 'keyInvalid' && viaRelay
          ? 'SONORA’s shared YouTube API key is invalid. Update YOUTUBE_API_KEY in Vercel with a valid key and redeploy.'
          : REASONS[reason];
      throw new YouTubeError(known ?? body.error?.message ?? `YouTube returned error ${response.status}.`, reason);
    }
    return body;
  }

  // Search is limited to 100 calls a day by default, so results are cached for the session.
  async search(query, { musicOnly = true, pageToken } = {}) {
    const cacheKey = JSON.stringify([query, musicOnly, pageToken]);
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey);
    const body = await this.request('search', {
      part: 'snippet', type: 'video', maxResults: 25, q: query, pageToken,
      videoEmbeddable: 'true', videoCategoryId: musicOnly ? MUSIC_CATEGORY : null,
    });
    const ids = body.items.map((i) => i.id.videoId).filter(Boolean);
    let items;
    try {
      items = await this.details(ids);
    } catch {
      items = body.items.map((i) => this.toItem(i.id.videoId, i.snippet, null, true));
    }
    const result = { items, nextPageToken: body.nextPageToken ?? null };
    this.cache.set(cacheKey, result);
    return result;
  }

  toItem(id, snippet, duration, encoded = false) {
    const clean = (t) => (encoded ? decodeEntities(t) : t);
    return {
      source: 'youtube', id,
      title: clean(snippet.title),
      // "Artist - Topic" is how YouTube names the channels behind YouTube Music tracks.
      artist: clean(snippet.videoOwnerChannelTitle ?? snippet.channelTitle ?? 'YouTube').replace(/ - Topic$/, ''),
      duration, fetchedAt: Date.now(),
    };
  }

  // Keeps the order of `ids` and drops videos that are gone or cannot be embedded.
  async details(ids) {
    const found = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const body = await this.request('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(',') });
      for (const video of body.items) {
        if (video.status?.embeddable === false) continue;
        found.set(video.id, this.toItem(video.id, video.snippet, parseIsoDuration(video.contentDetails?.duration)));
      }
    }
    return ids.map((id) => found.get(id)).filter(Boolean);
  }

  async playlist(listId, limit = 500) {
    const info = await this.request('playlists', { part: 'snippet', id: listId });
    const ids = [];
    let pageToken;
    do {
      const page = await this.request('playlistItems', { part: 'contentDetails', playlistId: listId, maxResults: 50, pageToken });
      ids.push(...page.items.map((i) => i.contentDetails.videoId));
      pageToken = page.nextPageToken;
    } while (pageToken && ids.length < limit);
    return { name: info.items[0]?.snippet.title ?? 'YouTube playlist', items: await this.details(ids.slice(0, limit)) };
  }

  async myPlaylists() {
    const all = [];
    let pageToken;
    do {
      const page = await this.request('playlists', { part: 'snippet,contentDetails', mine: 'true', maxResults: 50, pageToken });
      all.push(...page.items.map((p) => ({ id: p.id, name: p.snippet.title, count: p.contentDetails.itemCount })));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return all;
  }

  // Liked videos, filtered to the Music category.
  async likedMusic(limit = 500) {
    const items = [];
    let pageToken;
    let seen = 0;
    do {
      const page = await this.request('videos', { part: 'snippet,contentDetails,status', myRating: 'like', maxResults: 50, pageToken });
      seen += page.items.length;
      for (const v of page.items) {
        if (v.snippet.categoryId === MUSIC_CATEGORY && v.status?.embeddable !== false) {
          items.push(this.toItem(v.id, v.snippet, parseIsoDuration(v.contentDetails?.duration)));
        }
      }
      pageToken = page.nextPageToken;
    } while (pageToken && seen < limit);
    return items;
  }

  // Title and channel for a single pasted link, without an API key. Returns a bare item if unavailable.
  async lookup(id) {
    if (this.canSearch) {
      try {
        const [item] = await this.details([id]);
        if (item) return item;
      } catch (error) {
        console.warn(error);
      }
    }
    try {
      const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
      const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${watch}`);
      if (response.ok) {
        const data = await response.json();
        return { ...bareItem(id), title: data.title, artist: data.author_name.replace(/ - Topic$/, ''), fetchedAt: Date.now() };
      }
    } catch {
      // The player fills the details in once the video loads.
    }
    return bareItem(id);
  }
}
