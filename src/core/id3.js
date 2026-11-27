// A small ID3 reader (v1, v2.2, v2.3, v2.4): title, artist, album, track number and cover art.
const FRAMES = {
  TIT2: 'title', TT2: 'title',
  TPE1: 'artist', TP1: 'artist',
  TALB: 'album', TAL: 'album',
  TRCK: 'track', TRK: 'track',
};
const ENCODINGS = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'];
const MAX_TAG = 16 * 1024 * 1024;

const synchsafe = (b, o) => ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127);
const uint32 = (b, o) => b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const ascii = (b) => String.fromCharCode(...b);

// `marked` is where to look for a byte order mark when the text itself has none.
function decodeText(bytes, encoding, marked = bytes) {
  let label = ENCODINGS[encoding] ?? 'windows-1252';
  if (encoding === 1) {
    const bigEndian = (b) => b[0] === 0xfe && b[1] === 0xff;
    const hasMark = (b) => bigEndian(b) || (b[0] === 0xff && b[1] === 0xfe);
    label = bigEndian(hasMark(bytes) ? bytes : marked) ? 'utf-16be' : 'utf-16le';
  }
  return new TextDecoder(label).decode(bytes).replace(/\0+$/, '').trim();
}

const decode = (bytes, encoding) => decodeText(bytes, encoding).split('\0').filter(Boolean).join(', ').trim();

function removeUnsync(b) {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
}

// Index just past the string terminator that starts searching at `from`.
function afterTerminator(b, from, wide) {
  if (wide) {
    for (let i = from; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i + 2;
  } else {
    const i = b.indexOf(0, from);
    if (i >= 0) return i + 1;
  }
  return b.length;
}

function readPicture(data, version) {
  const encoding = data[0];
  let offset;
  let mime;
  if (version === 2) {
    mime = ascii(data.subarray(1, 4)).toUpperCase() === 'PNG' ? 'image/png' : 'image/jpeg';
    offset = 4;
  } else {
    const end = afterTerminator(data, 1, false);
    mime = ascii(data.subarray(1, end - 1)).toLowerCase();
    offset = end;
  }
  const type = data[offset];
  const start = afterTerminator(data, offset + 1, encoding === 1 || encoding === 2);
  if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) return null;
  if (start >= data.length) return null;
  return { type, mime: mime === 'image/jpg' ? 'image/jpeg' : mime, data: data.slice(start) };
}

export function parseId3v2(buffer) {
  let bytes = new Uint8Array(buffer);
  if (bytes.length < 10 || ascii(bytes.subarray(0, 3)) !== 'ID3') return {};
  const version = bytes[3];
  if (version < 2 || version > 4) return {};
  const flags = bytes[5];
  const size = synchsafe(bytes, 6);
  let body = bytes.subarray(10, Math.min(bytes.length, 10 + size));
  if (flags & 0x80 && version < 4) body = removeUnsync(body);

  let pos = 0;
  if (flags & 0x40 && version > 2) pos = version === 4 ? synchsafe(body, 0) : uint32(body, 0) + 4;

  const idLength = version === 2 ? 3 : 4;
  const headerLength = version === 2 ? 6 : 10;
  const tags = {};
  while (pos + headerLength <= body.length) {
    const id = ascii(body.subarray(pos, pos + idLength));
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let length;
    if (version === 2) length = (body[pos + 3] << 16) | (body[pos + 4] << 8) | body[pos + 5];
    else if (version === 3) length = uint32(body, pos + 4);
    else length = synchsafe(body, pos + 4);
    const frameFlags = version === 2 ? 0 : body[pos + 9];
    pos += headerLength;
    if (length <= 0 || pos + length > body.length) break;
    let data = body.subarray(pos, pos + length);
    pos += length;

    if (version === 4) {
      if (frameFlags & 0x0c) continue;              // compressed or encrypted
      if (frameFlags & 0x01) data = data.subarray(4); // data length indicator
      if (frameFlags & 0x02 || flags & 0x80) data = removeUnsync(data);
    } else if (version === 3 && frameFlags & 0xc0) continue;

    if (FRAMES[id]) {
      const value = decode(data.subarray(1), data[0]);
      if (value) tags[FRAMES[id]] = value;
    } else if (id === 'USLT' || id === 'ULT') {
      // encoding, three-letter language, a short description, then the words
      const wide = data[0] === 1 || data[0] === 2;
      const words = decodeText(data.subarray(afterTerminator(data, 4, wide)), data[0], data.subarray(4));
      if (words && !tags.lyrics) tags.lyrics = words;
    } else if (id === 'TXXX' || id === 'TXX') {
      // Some tools (ffmpeg among them) save lyrics in a custom field named "lyrics-eng" or similar.
      const wide = data[0] === 1 || data[0] === 2;
      const from = afterTerminator(data, 1, wide);
      const name = decodeText(data.subarray(1, from), data[0]);
      if (/^(unsynced ?)?lyrics/i.test(name) && !tags.lyrics) {
        tags.lyrics = decodeText(data.subarray(from), data[0], data.subarray(1)) || undefined;
      }
    } else if (id === 'APIC' || id === 'PIC') {
      const picture = readPicture(data, version);
      // Prefer the front cover (type 3) over any other picture.
      if (picture && (!tags.picture || picture.type === 3)) tags.picture = picture;
    }
  }
  return tags;
}

export function parseId3v1(buffer) {
  const b = new Uint8Array(buffer);
  if (b.length < 128) return {};
  const t = b.subarray(b.length - 128);
  if (ascii(t.subarray(0, 3)) !== 'TAG') return {};
  const text = (from, to) => new TextDecoder('windows-1252').decode(t.subarray(from, to)).split('\0')[0].trim();
  const tags = { title: text(3, 33), artist: text(33, 63), album: text(63, 93) };
  return Object.fromEntries(Object.entries(tags).filter(([, v]) => v));
}

// Guess "Artist - Title" from a file name when a file has no tags.
export function fromFileName(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[\s.)-]+(?=\S)/, '').trim();
  const split = base.match(/^(.+?)\s+[-–]\s+(.+)$/);
  return split ? { artist: split[1], title: split[2] } : { title: base || name };
}

export async function readTags(file) {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  let tags = {};
  if (head.length === 10 && ascii(head.subarray(0, 3)) === 'ID3') {
    const size = Math.min(synchsafe(head, 6) + 10, MAX_TAG);
    tags = parseId3v2(await file.slice(0, size).arrayBuffer());
  }
  if (!tags.title) {
    const old = parseId3v1(await file.slice(Math.max(0, file.size - 128)).arrayBuffer());
    tags = { ...old, ...tags };
  }
  return { ...fromFileName(file.name), ...tags };
}
