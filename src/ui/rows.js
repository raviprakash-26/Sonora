// Track rows and their menus, shared by every list.
import { h, iconButton, openMenu, toast } from './dom.js';
import { formatTime, itemKey, plural } from '../core/format.js';

export function addToPlaylistEntries(app, items) {
  const { library } = app;
  return [
    { heading: 'Add to playlist' },
    ...library.playlists.map((playlist) => ({
      label: playlist.name,
      run: () => {
        const added = library.addToPlaylist(playlist.id, items);
        toast(added ? `Added to ${playlist.name}` : `Already in ${playlist.name}`);
      },
    })),
    {
      label: 'New playlist',
      run: () => {
        const playlist = library.createPlaylist(items.length === 1 ? items[0].title : 'New playlist', items);
        app.go('playlists', { id: playlist.id, rename: true });
      },
    },
  ];
}

const ROW_TYPE = 'application/x-sonora-row';

function renameLocalTrack(app, item) {
  const input = h('input', {
    type: 'text',
    value: item.title ?? '',
    maxlength: 120,
    required: true,
    autocomplete: 'off',
    'aria-label': 'New song title',
  });
  const dialog = h('dialog', { class: 'rename-dialog' },
    h('form', {
      class: 'rename-form',
      onsubmit: (event) => {
        event.preventDefault();
        const title = input.value.trim();
        if (!title) {
          input.setCustomValidity('Enter a song title.');
          input.reportValidity();
          return;
        }
        dialog.close();
        app.renameTrack(item.id, title);
      },
    },
    h('h2', {}, 'Rename song'),
    h('p', {}, 'Change the title shown in SONORA. The original MP3 file stays unchanged.'),
    input,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'button', onclick: () => dialog.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'button primary' }, 'Save name'))));
  input.addEventListener('input', () => input.setCustomValidity(''));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
  input.select();
}

// Mouse users can drag rows; the menu offers the same moves for keyboard and touch.
function makeSortable(app, row, listId, index) {
  const ours = (e) => e.dataTransfer.types.includes(ROW_TYPE);
  const clear = () => row.classList.remove('drop-target');
  row.draggable = true;
  row.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData(ROW_TYPE, String(index));
    e.dataTransfer.effectAllowed = 'move';
  });
  row.addEventListener('dragover', (e) => { if (ours(e)) { e.preventDefault(); row.classList.add('drop-target'); } });
  row.addEventListener('dragleave', (e) => { if (!row.contains(e.relatedTarget)) clear(); });
  row.addEventListener('dragend', clear);
  row.addEventListener('drop', (e) => {
    if (!ours(e)) return;
    e.preventDefault();
    clear();
    app.library.move(listId, Number(e.dataTransfer.getData(ROW_TYPE)), index);
  });
}

function rowMenu(app, button, item, { playlistId, orderId, index, count }) {
  const { controller, library } = app;
  const entries = [
    { label: 'Play next', run: () => { controller.enqueue([item], { next: true }); toast('Playing next'); } },
    { label: 'Add to queue', run: () => { controller.enqueue([item]); toast('Added to queue'); } },
    ...addToPlaylistEntries(app, [item]),
  ];
  if (item.source === 'local') {
    entries.push({ heading: 'Song' }, {
      label: 'Rename',
      run: () => renameLocalTrack(app, item),
    });
  }
  if (orderId && count > 1) {
    entries.push({ heading: 'Order' });
    if (index > 0) entries.push({ label: 'Move up', run: () => library.move(orderId, index, index - 1) });
    if (index < count - 1) entries.push({ label: 'Move down', run: () => library.move(orderId, index, index + 1) });
  }
  if (playlistId) {
    entries.push({ heading: 'Remove' }, { label: 'Remove from this playlist', run: () => library.removeFromPlaylist(playlistId, itemKey(item)) });
  } else if (item.source === 'local') {
    entries.push({ heading: 'Remove' }, {
      label: 'Delete from library',
      danger: true,
      run: () => openMenu(button, [
        { heading: 'Delete this copy from SONORA? Your original file is not touched.' },
        { label: 'Delete', danger: true, run: () => app.deleteTrack(item.id) },
        { label: 'Keep it', run: () => {} },
      ]),
    });
  }
  openMenu(button, entries);
}

export function favouriteButton(app, item) {
  const on = app.library.isFavourite(item);
  const button = iconButton('heart', on ? 'Remove from favourites' : 'Add to favourites',
    () => app.library.toggleFavourite(item), on ? 'favourite on' : 'favourite');
  button.setAttribute('aria-pressed', on);
  button.dataset.focus = `fav:${itemKey(item)}`;
  return button;
}

export function trackRow(app, items, index, options = {}) {
  const item = items[index];
  const play = () => app.controller.playItems(items, index);
  const main = h('button', { type: 'button', class: 'row-main', onclick: play, 'data-focus': `row:${itemKey(item)}` },
    app.artwork.cover(item),
    h('span', { class: 'row-text' },
      h('span', { class: 'row-title' }, item.title),
      h('span', { class: 'row-artist' }, item.artist)),
    h('span', { class: 'bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
  const more = iconButton('more', `More actions for ${item.title}`, () => rowMenu(app, more, item, { ...options, index, count: items.length }));
  more.dataset.focus = `more:${itemKey(item)}`;
  const row = h('li', { class: 'row', 'data-key': itemKey(item) },
    main,
    h('span', { class: 'row-detail' }, item.source === 'youtube' ? 'YouTube' : item.album),
    h('span', { class: 'row-time' }, item.duration ? formatTime(item.duration) : ''),
    favouriteButton(app, item),
    more);
  if (options.orderId) makeSortable(app, row, options.orderId, index);
  return row;
}

export function trackList(app, items, options = {}) {
  return h('ul', { class: 'tracks', 'aria-label': options.label ?? plural(items.length, 'track') },
    items.map((_, i) => trackRow(app, items, i, options)));
}

export function markPlaying(app) {
  const current = app.controller.current;
  const key = current ? itemKey(current) : null;
  document.querySelectorAll('.row[data-key]').forEach((row) => {
    const on = row.dataset.key === key;
    row.classList.toggle('current', on);
    row.querySelector('.row-main')?.setAttribute('aria-current', on);
  });
}

export function queueList(app) {
  const { queue } = app.controller;
  if (!queue.current) return h('p', { class: 'hint' }, 'The queue is empty. Play something and it lines up here.');
  const entry = (e) => h('li', { class: `row compact${e === queue.current ? ' current' : ''}` },
    h('button', { type: 'button', class: 'row-main', onclick: () => app.controller.playEntry(e.uid), 'data-focus': `queue:${e.uid}` },
      app.artwork.cover(e.item),
      h('span', { class: 'row-text' },
        h('span', { class: 'row-title' }, e.item.title),
        h('span', { class: 'row-artist' }, e.item.artist)),
      h('span', { class: 'bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))),
    h('span', { class: 'row-time' }, e.item.duration ? formatTime(e.item.duration) : ''),
    iconButton('close', `Remove ${e.item.title} from queue`, () => app.controller.removeEntry(e.uid), 'quiet'));
  // Long queues only render the stretch around the current track.
  const visible = queue.entries.slice(queue.index, queue.index + 101);
  const hidden = queue.entries.length - queue.index - visible.length;
  return h('div', {},
    h('ul', { class: 'tracks' }, visible.map(entry)),
    hidden > 0 && h('p', { class: 'hint' }, `and ${plural(hidden, 'more track')}`));
}
