import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, activeLine } from '../src/core/lyrics.js';
import { parseId3v2 } from '../src/core/id3.js';
import { cleanGains, headroom, presetName } from '../src/core/equalizer.js';
import { moveItem } from '../src/core/format.js';
import { Controller } from '../src/players/controller.js';
import { Queue } from '../src/core/queue.js';
import { updateLocalItems } from '../src/core/library.js';

test('reads time-stamped and plain lyrics', () => {
  const timed = parseLyrics('[ar:Someone]\r\n[00:12.50]second\r\n[00:02.00][00:20.00]chorus');
  assert.equal(timed.synced, true);
  assert.deepEqual(timed.lines.map((l) => [l.time, l.text]), [[2, 'chorus'], [12.5, 'second'], [20, 'chorus']]);
  assert.equal(activeLine(timed.lines, 1), -1);
  assert.equal(activeLine(timed.lines, 13), 1);
  assert.equal(parseLyrics('[offset:500]\n[00:02.00]a').lines[0].time, 1.5);
  assert.deepEqual(parseLyrics('one\n\ntwo').lines.map((l) => l.text), ['one', '', 'two']);
  assert.deepEqual(parseLyrics('').lines, []);
});

const latin = (s) => [...Buffer.from(s, 'latin1')];
function tagWith(id, data) {
  const frame = [...latin(id), 0, 0, 0, data.length, 0, 0, ...data];
  return new Uint8Array([...latin('ID3'), 3, 0, 0, 0, 0, 0, frame.length, ...frame]).buffer;
}

test('reads lyrics from ID3 in single and double byte text', () => {
  assert.equal(parseId3v2(tagWith('USLT', [0, ...latin('eng'), 0, ...latin('line one\nline two')])).lyrics, 'line one\nline two');
  const wide = (s) => [0xff, 0xfe, ...Buffer.from(s, 'utf16le')];
  const data = [1, ...latin('tam'), ...wide(''), 0, 0, ...wide('பாடல்')];
  assert.equal(parseId3v2(tagWith('USLT', data)).lyrics, 'பாடல்');
});

test('reads lyrics saved in a custom text field', () => {
  assert.equal(parseId3v2(tagWith('TXXX', [0, ...latin('lyrics-eng'), 0, ...latin('words')])).lyrics, 'words');
  assert.equal(parseId3v2(tagWith('TXXX', [0, ...latin('comment'), 0, ...latin('words')])).lyrics, undefined);
});

test('equaliser values are bounded', () => {
  assert.deepEqual(cleanGains([99, -99, 'x', 3]), [12, -12, 0, 3, 0]);
  assert.equal(headroom([0, 0, 0, 0, 0]), 1);
  assert.ok(headroom([6, 0, 0, 0, 0]) < 0.51);
  assert.equal(presetName([0, 0, 0, 0, 0]), 'Flat');
  assert.equal(presetName([1, 0, 0, 0, 0]), 'Custom');
});

test('moves entries and ignores impossible moves', () => {
  const list = ['a', 'b', 'c'];
  assert.equal(moveItem(list, 2, 0), true);
  assert.deepEqual(list, ['c', 'a', 'b']);
  for (const [from, to] of [[0, 0], [-1, 1], [0, 3], [NaN, 1]]) assert.equal(moveItem(list, from, to), false);
});

// The controller only asks the page whether it is hidden.
globalThis.document = { hidden: false };

function player() {
  const calls = [];
  const engine = { load: async (item, o) => calls.push(['load', item.id, o.autoplay]), pause: () => calls.push(['pause']), stop() {}, setVolume() {}, seek() {}, play: () => calls.push(['play']) };
  let time = 0;
  const controller = new Controller(new Queue(), 80, false, () => time);
  controller.connect({ local: engine, youtube: engine });
  return { controller, engine, calls, wait: (ms) => { time += ms; } };
}

test('background playback keeps YouTube playing when SONORA is hidden', async () => {
  const { controller, engine, calls } = player();
  controller.setBackgroundPlayback(true);
  await controller.playItems([{ source: 'youtube', id: 'yt-track' }]);
  calls.length = 0;
  globalThis.document.hidden = true;

  controller.onVisibility(true);
  controller.onState(engine, 'playing');

  assert.deepEqual(calls, []);
  assert.equal(controller.resumeOnReturn, false);
});

test('YouTube queue auto-advances while SONORA is hidden', async () => {
  globalThis.document.hidden = false;
  const { controller, engine, calls } = player();
  controller.setBackgroundPlayback(true);
  await controller.playItems([
    { source: 'youtube', id: 'yt-current' },
    { source: 'youtube', id: 'yt-up-next' },
  ]);
  calls.length = 0;
  globalThis.document.hidden = true;

  await controller.onState(engine, 'ended');

  assert.equal(controller.current.id, 'yt-up-next');
  assert.deepEqual(calls, [['load', 'yt-up-next', true]]);
  assert.equal(controller.resumeOnReturn, false);
  globalThis.document.hidden = false;
});

test('disabled background playback keeps the previous hide-and-resume behavior', async () => {
  globalThis.document.hidden = false;
  const { controller, calls } = player();
  controller.setBackgroundPlayback(false);
  await controller.playItems([{ source: 'youtube', id: 'yt-track' }]);
  calls.length = 0;
  globalThis.document.hidden = true;

  controller.onVisibility(true);
  assert.deepEqual(calls, [['pause']]);
  assert.equal(controller.resumeOnReturn, true);

  globalThis.document.hidden = false;
  controller.onVisibility(false);
  assert.deepEqual(calls, [['pause'], ['play']]);
  assert.equal(controller.resumeOnReturn, false);
  globalThis.document.hidden = false;
});

test('sleep timer pauses only once its time has passed', () => {
  const { controller, engine, calls, wait } = player();
  controller.engine = engine;
  controller.setSleep(15);
  wait(14 * 60000);
  controller.checkSleep();
  assert.equal(calls.length, 0);
  wait(60000);
  controller.checkSleep();
  assert.deepEqual(calls, [['pause']]);
  assert.equal(controller.sleep, null);
});

test('sleep at the end of a track lines up the next one without playing', async () => {
  const { controller, calls } = player();
  await controller.playItems([{ source: 'local', id: 'a' }, { source: 'local', id: 'b' }]);
  controller.setSleep('track');
  await controller.next({ auto: true });
  assert.deepEqual(calls.at(-1), ['load', 'b', false]);
  assert.equal(controller.sleep, null);
});

test('renaming a local track updates its copies but leaves YouTube entries alone', () => {
  const items = [
    { source: 'local', id: 'song-1', title: 'Old title' },
    { source: 'youtube', id: 'song-1', title: 'YouTube title' },
    { source: 'local', id: 'song-2', title: 'Other song' },
    { source: 'local', id: 'song-1', title: 'Old title in playlist' },
  ];

  assert.equal(updateLocalItems(items, 'song-1', 'New title'), 2);
  assert.equal(items[0].title, 'New title');
  assert.equal(items[1].title, 'YouTube title');
  assert.equal(items[2].title, 'Other song');
  assert.equal(items[3].title, 'New title');
  assert.equal(updateLocalItems(items, 'missing', 'Nothing'), 0);
});
