// Turns anything a person might paste into { videoId, listId, isMusic }.
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{2,64}$/;
const HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com',
]);

export function parseYouTubeUrl(input) {
  const text = String(input ?? '').trim();
  if (!text || /\s/.test(text)) return null;

  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  const parts = url.pathname.split('/').filter(Boolean);
  let videoId = null;
  if (host === 'youtu.be') videoId = parts[0] ?? null;
  else if (parts[0] === 'watch') videoId = url.searchParams.get('v');
  else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) videoId = parts[1] ?? null;

  if (!VIDEO_ID.test(videoId ?? '')) videoId = null;
  let listId = url.searchParams.get('list');
  if (!LIST_ID.test(listId ?? '')) listId = null;

  if (!videoId && !listId) return null;
  return { videoId, listId, isMusic: host === 'music.youtube.com' };
}
