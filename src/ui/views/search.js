import { h, toast } from '../dom.js';
import { trackList } from '../rows.js';
import { matches } from './library.js';
import { plural } from '../../core/format.js';

export function searchView(app) {
  const s = app.search;
  const parts = [];

  if (s.playlist) {
    const { name, items, listId } = s.playlist;
    parts.push(
      h('header', { class: 'view-head' },
        h('div', {}, h('h1', {}, name), h('p', { class: 'hint' }, `${plural(items.length, 'video')} from YouTube`)),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'button primary', onclick: () => app.controller.playItems(items) }, 'Play all'),
          h('button', { type: 'button', class: 'button', onclick: () => {
            const saved = app.savePlaylist(name, items, listId);
            app.go('playlists', { id: saved.id });
            toast('Playlist saved');
          } }, 'Save playlist'))),
      trackList(app, items, { label: name }));
    return parts;
  }

  parts.push(h('header', { class: 'view-head' },
    h('div', {}, h('h1', {}, s.query ? `Results for “${s.query}”` : 'YouTube and YouTube Music'),
      !s.query && h('p', { class: 'hint' }, 'Search by song or artist, or paste a link from youtube.com or music.youtube.com.')),
    h('label', { class: 'switch' },
      h('input', { type: 'checkbox', checked: s.musicOnly, 'data-focus': 'music-only', onchange: (e) => { s.musicOnly = e.target.checked; app.runSearch(); } }),
      'Music only')));

  const local = s.query ? app.library.localItems().filter((i) => matches(i, s.query)).slice(0, 8) : [];
  if (local.length) parts.push(h('h2', {}, 'In your files'), trackList(app, local));

  if (!app.api.canSearch) {
    parts.push(h('div', { class: 'notice' },
      h('h2', {}, 'Set up YouTube search'),
      h('p', {}, 'Searching needs your own free YouTube Data API key. Pasting links works without one.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'button primary', onclick: () => app.go('settings') }, 'Add an API key'))));
    return parts;
  }

  if (s.error) {
    parts.push(h('div', { class: 'notice', role: 'alert' }, h('p', {}, s.error),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'button', onclick: () => app.runSearch() }, 'Try again'))));
  }
  if (s.items.length) {
    parts.push(h('h2', {}, 'On YouTube'), trackList(app, s.items));
    if (s.nextPageToken && !s.loading) {
      parts.push(h('button', { type: 'button', class: 'button more', onclick: () => app.runSearch({ more: true }) }, 'Show more results'));
    }
  } else if (s.query && !s.loading && !s.error) {
    parts.push(h('p', { class: 'hint' }, s.musicOnly ? 'No music found. Turn off “Music only” to search all videos.' : 'No videos found. Try different words.'));
  }
  if (s.loading) parts.push(h('p', { class: 'hint loading', role: 'status' }, s.loading));
  return parts;
}
