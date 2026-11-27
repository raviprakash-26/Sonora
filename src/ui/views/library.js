import { h, icon } from '../dom.js';
import { trackList } from '../rows.js';
import { plural } from '../../core/format.js';

export const matches = (item, query) =>
  !query || `${item.title} ${item.artist} ${item.album ?? ''}`.toLowerCase().includes(query.toLowerCase());

const SORTS = {
  added: ['Recently added', (a, b, order) => order.get(b.id) - order.get(a.id)],
  title: ['Title', (a, b) => a.title.localeCompare(b.title)],
  artist: ['Artist', (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title)],
};

export function libraryView(app) {
  const all = app.library.localItems();
  const addButtons = [
    h('button', { type: 'button', class: 'button primary', onclick: () => app.pickFiles(false) }, icon('upload'), 'Add music files'),
    h('button', { type: 'button', class: 'button folder-button', onclick: () => app.pickFiles(true) }, 'Add a folder'),
  ];

  if (!all.length) {
    return [
      h('div', { class: 'welcome' },
        h('h1', {}, 'Bring your music in'),
        h('p', {}, 'Drop MP3 files anywhere in this window, or choose them below. They are copied into this browser and never uploaded.'),
        h('div', { class: 'actions' }, addButtons),
        h('p', {}, 'For YouTube and YouTube Music, paste a song, video or playlist link into the search bar at the top.')),
    ];
  }

  const order = new Map(all.map((item, i) => [item.id, i]));
  const shown = all.filter((item) => matches(item, app.query))
    .sort((a, b) => SORTS[app.sort][1](a, b, order));

  return [
    h('header', { class: 'view-head' },
      h('div', {}, h('h1', {}, 'Your music'), h('p', { class: 'hint' }, plural(all.length, 'track'))),
      h('div', { class: 'actions' }, addButtons)),
    h('div', { class: 'toolbar' },
      h('button', { type: 'button', class: 'button', disabled: !shown.length, onclick: () => app.controller.playItems(shown) }, icon('play'), 'Play all'),
      h('button', { type: 'button', class: 'button', disabled: !shown.length, onclick: () => app.shufflePlay(shown) }, icon('shuffle'), 'Shuffle'),
      h('label', { class: 'sort' }, 'Sort by',
        h('select', { 'data-focus': 'sort', onchange: (e) => { app.sort = e.target.value; app.render(); } },
          Object.entries(SORTS).map(([value, [label]]) => h('option', { value, selected: value === app.sort }, label))))),
    shown.length
      ? trackList(app, shown)
      : h('p', { class: 'hint' }, `Nothing in your files matches “${app.query}”. Press Enter to search YouTube.`),
  ];
}
