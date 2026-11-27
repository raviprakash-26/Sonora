export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–:––';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// ISO 8601 durations from the YouTube API, such as PT1H2M3S.
export function parseIsoDuration(text) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text ?? '');
  if (!m) return null;
  const [d, h, min, s] = m.slice(1).map((v) => Number(v ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s || null;
}

export const itemKey = (item) => `${item.source}:${item.id}`;

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Moves one entry within an array. Returns false if there was nothing to do.
export function moveItem(list, from, to) {
  const valid = (i) => Number.isInteger(i) && i >= 0 && i < list.length;
  if (!valid(from) || !valid(to) || from === to) return false;
  list.splice(to, 0, ...list.splice(from, 1));
  return true;
}

export function hashString(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}
