import { h, icon, openMenu } from '../dom.js';
import { trackList } from '../rows.js';
import { plural } from '../../core/format.js';

const FAVOURITES = 'favourites';

function tile(app, id, name, items) {
  const covers = items.slice(0, 4);
  return h('li', {}, h('button', { type: 'button', class: 'tile', onclick: () => app.go('playlists', { id }), 'data-focus': `tile:${id}` },
    h('span', { class: `mosaic n${covers.length >= 4 ? 4 : 1}` },
      covers.length >= 4 ? covers.map((i) => app.artwork.cover(i))
        : covers.length ? app.artwork.cover(covers[0]) : icon(id === FAVOURITES ? 'heart' : 'music')),
    h('span', { class: 'row-title' }, name),
    h('span', { class: 'row-artist' }, plural(items.length, 'track'))));
}

export function playlistsView(app) {
  const { library } = app;
  const { id, rename } = app.params;
  const playlist = library.playlists.find((p) => p.id === id);

  if (id === FAVOURITES || playlist) {
    const items = playlist ? playlist.items : library.favourites;
    const title = playlist && rename
      ? h('form', { class: 'inline-form', onsubmit: (e) => {
        e.preventDefault();
        playlist.name = new FormData(e.target).get('name').trim() || playlist.name;
        app.params = { id };
        library.saveLists();
      } },
      h('input', { name: 'name', value: playlist.name, maxlength: 80, 'aria-label': 'Playlist name', 'data-focus': 'rename', 'data-autofocus': true }),
      h('button', { type: 'submit', class: 'button primary' }, 'Save name'))
      : h('h1', {}, playlist ? playlist.name : 'Favourites');

    const options = h('button', { type: 'button', class: 'button', onclick: () => openMenu(options, [
      { label: 'Rename', run: () => app.go('playlists', { id, rename: true }) },
      ...(playlist.origin ? [{ label: 'Update from YouTube', run: () => app.importPlaylist(playlist.origin, playlist.name) }] : []),
      { label: 'Delete playlist', danger: true, run: () => openMenu(options, [
        { heading: `Delete “${playlist.name}”? The songs stay in your library.` },
        { label: 'Delete', danger: true, run: () => { app.go('playlists'); library.deletePlaylist(id); } },
        { label: 'Keep it', run: () => {} },
      ]) },
    ]) }, 'Edit');

    return [
      h('button', { type: 'button', class: 'back', onclick: () => app.go('playlists') }, 'All playlists'),
      h('header', { class: 'view-head' },
        h('div', {}, title, h('p', { class: 'hint' }, plural(items.length, 'track'))),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'button primary', disabled: !items.length, onclick: () => app.controller.playItems(items.slice()) }, icon('play'), 'Play'),
          h('button', { type: 'button', class: 'button', disabled: !items.length, onclick: () => app.shufflePlay(items.slice()) }, icon('shuffle'), 'Shuffle'),
          playlist && options)),
      items.length
        ? trackList(app, items, { playlistId: playlist?.id, orderId: id })
        : h('p', { class: 'hint' }, playlist ? 'This playlist is empty. Use the menu beside any song to add it.' : 'Tap the heart beside any song to keep it here.'),
    ];
  }

  return [
    h('header', { class: 'view-head' },
      h('h1', {}, 'Playlists'),
      h('form', { class: 'inline-form', onsubmit: (e) => {
        e.preventDefault();
        const name = new FormData(e.target).get('name').trim();
        if (name) app.go('playlists', { id: library.createPlaylist(name).id });
      } },
      h('input', { name: 'name', placeholder: 'Playlist name', maxlength: 80, required: true, 'aria-label': 'New playlist name', 'data-focus': 'new-playlist' }),
      h('button', { type: 'submit', class: 'button primary' }, 'Create playlist'))),
    h('section', { class: 'panel playlist-import' },
      h('h2', {}, 'Import from YouTube'),
      h('p', {}, 'Paste a YouTube or YouTube Music playlist link to save all its playable videos into Sonora. Public playlists import directly; for a private playlist, connect your Google account in Settings first.'),
      h('form', { class: 'inline-form playlist-import-form', onsubmit: (e) => {
        e.preventDefault();
        app.importYouTubePlaylist(new FormData(e.target).get('playlist'));
      } },
      h('input', {
        name: 'playlist',
        type: 'text',
        value: app.playlistImportUrl,
        placeholder: 'https://www.youtube.com/playlist?list=…',
        autocomplete: 'off',
        spellcheck: 'false',
        required: true,
        'aria-label': 'YouTube playlist URL or ID',
        'data-focus': 'youtube-playlist-import',
      }),
      h('button', { type: 'submit', class: 'button primary', disabled: app.playlistImportBusy },
        app.playlistImportBusy ? 'Importing…' : 'Import playlist')),
      app.playlistImportBusy && h('p', { class: 'hint loading', role: 'status' }, 'Fetching playlist details and videos…'),
      app.playlistImportError && h('p', { class: 'hint', role: 'alert' }, app.playlistImportError)),
    h('ul', { class: 'tiles' },
      tile(app, FAVOURITES, 'Favourites', library.favourites),
      library.playlists.map((p) => tile(app, p.id, p.name, p.items))),
  ];
}
