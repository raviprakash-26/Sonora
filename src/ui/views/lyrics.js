import { h } from '../dom.js';
import { activeLine, parseLyrics } from '../../core/lyrics.js';

const head = (title, detail) => h('header', { class: 'view-head' },
  h('div', {}, h('h1', {}, title), detail && h('p', { class: 'hint' }, detail)));

export function lyricsView(app) {
  const item = app.controller.current;
  if (!item) return [head('Lyrics'), h('p', { class: 'hint' }, 'Play one of your files to see its lyrics.')];
  if (item.source !== 'local') {
    return [head('Lyrics', item.title), h('p', { class: 'hint' }, 'Lyrics come from the tags inside your own audio files, so there are none for YouTube videos.')];
  }

  const text = app.library.lyricsFor(item.id);
  if (text === undefined) return [head('Lyrics', item.title), h('p', { class: 'hint loading', role: 'status' }, 'Reading lyrics…')];
  const { synced, lines } = parseLyrics(text);
  if (!lines.length) {
    return [head('Lyrics', item.title), h('p', { class: 'hint' },
      'This file has no lyrics saved in it. Add them with a tag editor (the “unsynchronised lyrics” field, plain or LRC text), then add the file again.')];
  }
  return [
    head('Lyrics', `${item.title} by ${item.artist}`),
    h('ol', { class: synced ? 'lyrics synced' : 'lyrics' }, lines.map((line) => h('li', {}, synced
      ? h('button', { type: 'button', 'data-time': line.time, onclick: () => app.controller.seek(line.time) }, line.text || '♪')
      : line.text || ' '))),
  ];
}

// Light up the current line and keep it in view.
export function followLyrics(app) {
  const buttons = [...document.querySelectorAll('.lyrics.synced button')];
  if (!buttons.length || !app.controller.loaded) return;
  const index = activeLine(buttons.map((b) => ({ time: Number(b.dataset.time) })), app.controller.time + 0.15);
  const now = buttons[index];
  if (!now || now.classList.contains('active')) return;
  buttons.forEach((b) => b.classList.toggle('active', b === now));
  const view = document.querySelector('#view');
  const delta = now.getBoundingClientRect().top - view.getBoundingClientRect().top - view.clientHeight * 0.4;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  view.scrollBy({ top: delta, behavior: calm ? 'auto' : 'smooth' });
}
