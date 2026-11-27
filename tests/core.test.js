import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeUrl } from '../src/core/youtube-url.js';
import { Queue } from '../src/core/queue.js';
import { parseId3v2, parseId3v1, fromFileName } from '../src/core/id3.js';
import { formatTime, parseIsoDuration } from '../src/core/format.js';

const ID = 'dQw4w9WgXcQ';

test('reads YouTube and YouTube Music links', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`, `https://youtu.be/${ID}?si=abc`, `youtube.com/shorts/${ID}`,
    `https://m.youtube.com/watch?v=${ID}&t=10`, `https://www.youtube.com/embed/${ID}`,
  ]) assert.equal(parseYouTubeUrl(url).videoId, ID, url);
  assert.deepEqual(parseYouTubeUrl(`https://music.youtube.com/watch?v=${ID}&list=PL123abc`), { videoId: ID, listId: 'PL123abc', isMusic: true });
  assert.equal(parseYouTubeUrl('https://music.youtube.com/playlist?list=PL123abc').videoId, null);
});

test('rejects look-alike hosts, bad ids and plain searches', () => {
  for (const text of [
    `https://youtube.com.evil.test/watch?v=${ID}`, `https://notyoutube.com/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/', 'arijit singh songs', '', 'javascript:alert(1)',
  ]) assert.equal(parseYouTubeUrl(text), null, text);
});

const items = (...ids) => ids.map((id) => ({ source: 'local', id }));
const ids = (queue) => queue.entries.map((e) => e.item.id).join('');

test('queue moves, repeats and stops at the end', () => {
  const q = new Queue();
  q.replace(items('a', 'b', 'c'));
  assert.equal(q.next().item.id, 'b');
  assert.equal(q.next().item.id, 'c');
  assert.equal(q.next(), null);
  assert.equal(q.current.item.id, 'c');
  q.repeat = 'all';
  assert.equal(q.next().item.id, 'a');
  assert.equal(q.previous().item.id, 'c');
  q.repeat = 'one';
  assert.equal(q.next({ auto: true }).item.id, 'c');
  assert.equal(q.next().item.id, 'a');
});

test('shuffle keeps the current track and can be undone', () => {
  const q = new Queue(() => 0);
  q.replace(items('a', 'b', 'c', 'd'), 2);
  q.setShuffle(true);
  assert.equal(q.current.item.id, 'c');
  assert.equal(q.index, 0);
  assert.equal(q.entries.length, 4);
  q.setShuffle(false);
  assert.equal(ids(q), 'abcd');
  assert.equal(q.current.item.id, 'c');
});

test('play next, remove and restore', () => {
  const q = new Queue();
  q.replace(items('a', 'b'));
  q.playNext(items('x')[0]);
  assert.equal(ids(q), 'axb');
  q.setShuffle(false);
  assert.equal(ids(q), 'axb');
  assert.equal(q.remove(q.current.uid), true);
  assert.equal(q.current.item.id, 'x');
  assert.equal(q.remove(q.entries[1].uid), false);
  const copy = new Queue();
  copy.restore(JSON.parse(JSON.stringify(q)));
  assert.equal(copy.current.item.id, 'x');
  q.remove(q.current.uid);
  assert.equal(q.current, null);
});

const text = (s) => [...Buffer.from(s, 'latin1')];
const size4 = (n, bits) => [3, 2, 1, 0].map((i) => (n >>> (i * bits)) & ((1 << bits) - 1));
function tag(version, frames) {
  const body = frames.flatMap(([id, data]) => [...text(id), ...size4(data.length, version === 4 ? 7 : 8), 0, 0, ...data]);
  return new Uint8Array([...text('ID3'), version, 0, 0, ...size4(body.length, 7), ...body]).buffer;
}

for (const version of [3, 4]) {
  test(`reads ID3v2.${version} text and cover art`, () => {
    const picture = [0, ...text('image/png'), 0, 3, 0, 1, 2, 3, 4];
    const utf16 = [1, 0xff, 0xfe, ...Buffer.from('தமிழ் பாடல்', 'utf16le'), 0, 0];
    const long = 'x'.repeat(200); // longer than 127 bytes, so synchsafe sizes matter
    const tags = parseId3v2(tag(version, [['TIT2', utf16], ['TPE1', [0, ...text('Ravi'), 0]], ['TALB', [3, ...text(long)]], ['APIC', picture]]));
    assert.equal(tags.title, 'தமிழ் பாடல்');
    assert.equal(tags.artist, 'Ravi');
    assert.equal(tags.album, long);
    assert.equal(tags.picture.mime, 'image/png');
    assert.deepEqual([...tags.picture.data], [1, 2, 3, 4]);
  });
}

test('damaged or missing tags do not throw', () => {
  assert.deepEqual(parseId3v2(new Uint8Array([1, 2, 3]).buffer), {});
  assert.deepEqual(parseId3v2(new Uint8Array([...text('ID3'), 3, 0, 0, 0, 0, 0, 20, ...text('TIT2'), 255, 255, 255, 255, 0, 0, 0]).buffer), {});
});

test('reads ID3v1 and falls back to the file name', () => {
  const block = new Uint8Array(128);
  block.set(text('TAGOld Song'));
  assert.deepEqual(parseId3v1(block.buffer), { title: 'Old Song' });
  assert.deepEqual(fromFileName('03 - Meera - Night Train.mp3'), { artist: 'Meera', title: 'Night Train' });
  assert.deepEqual(fromFileName('rain_loop.mp3'), { title: 'rain loop' });
});

test('formats times', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(NaN), '–:––');
  assert.equal(parseIsoDuration('PT1H2M3S'), 3723);
  assert.equal(parseIsoDuration('P0D'), null);
});
