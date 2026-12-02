import { CONFIG } from './config.js';
import * as store from './core/store.js';
import { Library, updateLocalItems } from './core/library.js';
import { Queue } from './core/queue.js';
import { parseYouTubeUrl } from './core/youtube-url.js';
import { plural } from './core/format.js';
import { LocalEngine } from './players/local-engine.js';
import { YouTubeEngine } from './players/youtube-engine.js';
import { Controller } from './players/controller.js';
import { YouTubeApi, bareItem } from './services/youtube-api.js';
import * as auth from './services/google-auth.js';
import { registerMediaSessionHandlers } from './services/media-session.js';
import { $, h, closeMenu, icon, toast } from './ui/dom.js';
import { Artwork } from './ui/artwork.js';
import { PlayerUI } from './ui/player.js';
import { markPlaying, queueList } from './ui/rows.js';
import { libraryView } from './ui/views/library.js';
import { searchView } from './ui/views/search.js';
import { playlistsView } from './ui/views/playlists.js';
import { settingsView } from './ui/views/settings.js';
import { followLyrics, lyricsView } from './ui/views/lyrics.js';

const VIEWS = {
  library: libraryView,
  search: searchView,
  playlists: playlistsView,
  queue: (app) => [h('header', { class: 'view-head' }, h('h1', {}, 'Up next')), queueList(app)],
  settings: settingsView,
  lyrics: lyricsView,
};
const emptySearch = () => ({ query: '', musicOnly: true, items: [], nextPageToken: null, loading: '', error: '', playlist: null });

const settings = store.loadSettings();
const library = new Library();
const controller = new Controller(new Queue(), settings.volume, settings.muted);
controller.setBackgroundPlayback(settings.backgroundPlayback);
// With a relay, a key saved in this browser earlier is no longer used.
const api = new YouTubeApi(() => (CONFIG.searchRelay ? '' : settings.apiKey), auth.getToken, CONFIG.searchRelay);
const queueItems = () => controller.queue.entries.map((e) => e.item);

const engines = {
  local: new LocalEngine(store.getFile, controller.events),
  youtube: new YouTubeEngine($('#youtube'), {
    ...controller.events,
    details: (id, details) => {
      if (!library.updateYouTube(id, details, queueItems())) return;
      controller.emit('track');
      controller.emit('queue');
      scheduleRender();
    },
  }),
};
controller.connect(engines);
engines.local.setEqualizer(settings.eq);

const app = {
  settings, library, controller, api, engines,
  artwork: new Artwork(library),
  view: 'library',
  params: {},
  query: '',
  sort: 'added',
  search: emptySearch(),
  account: {},
  playlistImportBusy: false,
  playlistImportUrl: '',
  playlistImportError: '',

  go(view, params = {}) {
    closeMenu();
    // The large player hides the lists, so leave it when the person opens one.
    if ($('#app').classList.contains('theatre')) player.toggleTheatre();
    const same = view === app.view && params.id === app.params.id;
    app.view = view;
    app.params = params;
    // Preload Google's script so the sign-in pop-up opens straight from the click.
    if (view === 'settings' && settings.clientId) auth.loadGoogleScript().catch(() => {});
    render();
    if (!same) $('#view').scrollTop = 0;
  },

  render: () => render(),

  setSetting(key, value) {
    settings[key] = value;
    store.saveSettings(settings);
    applyAppearance();
    if (key === 'eq') engines.local.setEqualizer(value);
    if (key === 'backgroundPlayback') controller.setBackgroundPlayback(value);
    if (key === 'theme' || key === 'artworkColor') player.colour();
  },

  pickFiles(folder) { $(folder ? '#folder-input' : '#file-input').click(); },

  async deleteTrack(id) {
    for (const entry of [...controller.queue.entries]) {
      if (entry.item.source === 'local' && entry.item.id === id) controller.removeEntry(entry.uid);
    }
    app.artwork.release(id);
    try {
      await library.removeTrack(id);
      toast('Deleted from library');
    } catch {
      toast('Could not delete that track. Try again.');
    }
  },

  async renameTrack(id, title) {
    try {
      const renamed = await library.renameTrack(id, title);
      if (!renamed) {
        toast('Song title is unchanged');
        return;
      }
      updateLocalItems(controller.queue.entries.map((entry) => entry.item), id, title.trim());
      controller.emit('track');
      controller.emit('queue');
      toast('Song renamed');
    } catch (error) {
      console.warn('Could not rename local song', error);
      toast(error.message || 'Could not rename this song. Try again.');
    }
  },

  shufflePlay(items) {
    if (!items.length) return;
    controller.queue.shuffle = true;
    controller.playItems(items, Math.floor(Math.random() * items.length));
  },

  async runSearch({ more = false } = {}) {
    const s = app.search;
    const token = (s.token = (s.token ?? 0) + 1);
    s.playlist = null;
    s.error = '';
    if (!more) { s.items = []; s.nextPageToken = null; }
    if (!s.query || !api.canSearch) { s.loading = ''; return render(); }
    s.loading = 'Searching YouTube…';
    render();
    try {
      const result = await api.search(s.query, { musicOnly: s.musicOnly, pageToken: more ? s.nextPageToken : undefined });
      if (token !== s.token || s !== app.search) return;
      s.items = [...s.items, ...result.items];
      s.nextPageToken = result.nextPageToken;
    } catch (error) {
      if (token !== s.token || s !== app.search) return;
      s.error = error.message;
    }
    s.loading = '';
    render();
  },

  savePlaylist(name, items, origin) {
    const existing = library.playlists.find((p) => p.origin === origin);
    if (!existing) return library.createPlaylist(name, items, origin);
    existing.items = items.map((i) => ({ ...i }));
    library.saveLists();
    return existing;
  },

  async importPlaylist(listId, name) {
    if (listId === 'liked') return app.importLiked();
    toast(`Importing ${name}…`);
    try {
      const result = await api.playlist(listId);
      app.savePlaylist(result.name, result.items, listId);
      toast(`Imported ${plural(result.items.length, 'video')} into ${result.name}`);
    } catch (error) {
      toast(error.message);
    }
  },

  async importYouTubePlaylist(input = app.playlistImportUrl) {
    if (app.playlistImportBusy) return;
    const value = String(input ?? '').trim();
    const parsed = parseYouTubeUrl(value);
    const listId = parsed?.listId ?? (/^[A-Za-z0-9_-]{2,64}$/.test(value) ? value : null);
    if (!listId) {
      app.playlistImportError = 'Paste a valid YouTube or YouTube Music playlist link, or a playlist ID.';
      if (app.view === 'playlists' && !app.params.id) render();
      return;
    }

    app.playlistImportBusy = true;
    app.playlistImportUrl = value;
    app.playlistImportError = '';
    if (app.view === 'playlists' && !app.params.id) render();
    try {
      const result = await api.playlist(listId);
      if (!result.items.length) {
        throw new Error('This playlist has no playable videos to import.');
      }
      const saved = app.savePlaylist(result.name, result.items, listId);
      app.playlistImportUrl = '';
      toast(`Imported ${plural(result.items.length, 'video')} into ${result.name}`);
      app.go('playlists', { id: saved.id });
    } catch (error) {
      app.playlistImportError = error.message || 'Could not import this YouTube playlist.';
      toast(app.playlistImportError);
    } finally {
      app.playlistImportBusy = false;
      if (app.view === 'playlists' && !app.params.id) render();
    }
  },

  async importLiked() {
    if (!auth.getToken()) { toast('Connect your Google account first.'); return app.go('settings'); }
    toast('Importing liked music…');
    try {
      const items = await api.likedMusic();
      app.savePlaylist('Liked music on YouTube', items, 'liked');
      toast(`Imported ${plural(items.length, 'liked song')}`);
    } catch (error) {
      toast(error.message);
    }
  },

  async connectAccount() {
    try {
      await auth.signIn(settings.clientId);
      app.account = { busy: 'Loading your playlists…' };
      render();
      app.account = { playlists: await api.myPlaylists() };
    } catch (error) {
      app.account = { error: error.message };
      toast(error.message);
    }
    render();
  },
};

const player = new PlayerUI(app);

/* ---------- Rendering ---------- */
let renderTimer = 0;
function scheduleRender() {
  // Settings holds half-typed text, so background changes leave it alone.
  if (renderTimer || app.view === 'settings') return;
  renderTimer = setTimeout(render, 60);
}

function render() {
  clearTimeout(renderTimer);
  renderTimer = 0;
  const root = $('#view');
  const active = document.activeElement;
  const focusKey = root.contains(active) || active?.closest?.('.stage') ? active.dataset.focus : null;
  const typed = active?.matches?.('input[type="text"], input:not([type])') && root.contains(active)
    ? { value: active.value, start: active.selectionStart } : null;
  const scroll = root.scrollTop;

  root.replaceChildren(h('div', { class: `view view-${app.view}` }, VIEWS[app.view](app)));
  root.scrollTop = scroll;

  const again = focusKey && document.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`);
  if (again) {
    if (typed) { again.value = typed.value; again.setSelectionRange(typed.start, typed.start); }
    again.focus({ preventScroll: true });
  } else {
    const auto = root.querySelector('[data-autofocus]');
    auto?.focus();
    auto?.select?.();
  }
  document.querySelectorAll('[data-view]').forEach((button) => {
    if (button.dataset.view === app.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  markPlaying(app);
  player.buttons.lyrics.setAttribute('aria-pressed', app.view === 'lyrics');
  if (app.view === 'lyrics') followLyrics(app);
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty('--glow', settings.glow / 100);
  root.style.setProperty('--blur', `${settings.blur}px`);
  $('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
}

/* ---------- Adding music and links ---------- */
let importing = false;
async function importFiles(files) {
  if (importing) return toast('Still adding the previous files. Try again in a moment.');
  importing = true;
  const status = $('#status');
  try {
    const result = await library.importFiles(files, (i, total) => { status.textContent = `Adding ${i} of ${total}`; });
    const parts = [];
    if (result.added.length) parts.push(`Added ${plural(result.added.length, 'track')}`);
    if (result.duplicates) parts.push(`${plural(result.duplicates, 'track')} already in your library`);
    if (result.failed) parts.push(`${plural(result.failed, 'file')} could not be read`);
    if (result.full) parts.push('Browser storage is full. Free some disk space and try again');
    toast(parts.length ? `${parts.join('. ')}.` : 'No audio files found there.');
    if (result.added.length) {
      if (!controller.current) controller.enqueue(result.added);
      if (app.view !== 'library') app.go('library');
    }
  } finally {
    status.textContent = '';
    importing = false;
  }
}

async function filesFromDrop(transfer) {
  // Entries must be collected before the first await, or the browser discards them.
  const entries = [...transfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...transfer.files];
  const files = [];
  const walk = async (entry) => {
    if (entry.isFile) files.push(await new Promise((ok, fail) => entry.file(ok, fail)));
    else {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
        for (const child of batch) await walk(child);
      } while (batch.length);
    }
  };
  for (const entry of entries) await walk(entry).catch((e) => console.warn(e));
  return files;
}

async function openLink({ videoId, listId }) {
  // "RD" lists are endless mixes that cannot be imported, so play the linked song.
  if (listId && !(videoId && listId.startsWith('RD'))) return openPlaylist(listId, videoId);
  toast('Opening link…');
  const item = await api.lookup(videoId);
  await controller.playNow(item);
  toast('Playing from your link');
}

async function openPlaylist(listId, videoId) {
  const s = (app.search = { ...emptySearch(), loading: 'Opening playlist…' });
  app.go('search');
  try {
    let result;
    if (api.canSearch) result = await api.playlist(listId);
    else result = { name: 'YouTube playlist', items: (await controller.listYouTubePlaylist(listId)).map(bareItem) };
    if (s !== app.search) return;
    if (!result.items.length) throw new Error('That playlist has no videos that can play here.');
    s.playlist = { ...result, listId };
    s.loading = '';
    render();
    await controller.playItems(result.items, Math.max(0, result.items.findIndex((i) => i.id === videoId)));
    if (!api.canSearch) fillDetails(result.items.slice(0, 100));
  } catch (error) {
    if (videoId) return openLink({ videoId, listId: null });
    if (s !== app.search) return;
    app.search = emptySearch();
    toast(error.message);
    render();
  }
}

// Names for playlist videos when there is no API key.
async function fillDetails(items) {
  for (let i = 0; i < items.length; i += 5) {
    await Promise.all(items.slice(i, i + 5).map(async (item) => {
      const found = await api.lookup(item.id);
      if (!found.fetchedAt) return;
      Object.assign(item, found, { duration: item.duration ?? found.duration });
      library.updateYouTube(item.id, found, queueItems());
    }));
    controller.emit('track');
    controller.emit('queue');
    scheduleRender();
  }
}

/* ---------- Session ---------- */
let restored = false;
let saveTimer = 0;
function saveSession() {
  if (!restored) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const uid = controller.queue.current?.uid;
    const saved = uid && controller.resumeAt?.uid === uid ? controller.resumeAt.time : 0;
    const time = controller.loaded ? controller.time : saved;
    store.setValue('session', { queue: controller.queue.toJSON(), uid, time }).catch(console.warn);
  }, 250);
}

async function start() {
  applyAppearance();
  document.querySelectorAll('[data-icon-name]').forEach((el) => el.prepend(icon(el.dataset.iconName)));
  render();
  try {
    await library.load();
    const session = await store.getValue('session');
    if (session && !controller.queue.current) {
      const entries = session.queue.entries.filter((e) => e.item.source === 'youtube' || library.tracks.has(e.item.id));
      const index = entries.findIndex((e) => e.uid === session.uid);
      controller.queue.restore({ ...session.queue, entries, index: Math.max(0, index) });
      if (index >= 0) controller.resumeAt = { uid: session.uid, time: session.time };
    }
  } catch (error) {
    console.error(error);
    toast('This browser would not open local storage, so your library cannot be saved. Try a normal (not private) window.');
  }
  restored = true;
  controller.emit('track');
  controller.emit('queue');
  render();
  library.refreshStale(api.canSearch ? (ids) => api.details(ids) : null, queueItems())
    .then(() => { controller.emit('track'); controller.emit('queue'); })
    .catch(console.warn);
}

/* ---------- Events ---------- */
library.addEventListener('change', () => { player.actions(); scheduleRender(); });
controller.addEventListener('notice', (e) => toast(e.detail));
let lyricsFor = null;
controller.addEventListener('track', () => {
  markPlaying(app);
  saveSession();
  const uid = controller.queue.current?.uid;
  if (app.view === 'lyrics') {
    if (uid !== lyricsFor) $('#view').scrollTop = 0;
    scheduleRender();
  }
  lyricsFor = uid;
});
controller.addEventListener('queue', () => { if (app.view === 'queue') scheduleRender(); markPlaying(app); saveSession(); });
controller.addEventListener('state', saveSession);
controller.addEventListener('volume', () => {
  settings.volume = controller.volume;
  settings.muted = controller.muted;
  store.saveSettings(settings);
});
setInterval(() => controller.isPlaying && saveSession(), 5000);
addEventListener('pagehide', saveSession);
document.addEventListener('visibilitychange', () => {
  controller.checkSleep();
  controller.onVisibility(document.hidden);
  saveSession();
});

document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.view === 'search') app.search.playlist = null;
  app.go(button.dataset.view);
}));
$('#clear-queue').addEventListener('click', () => controller.clearUpcoming());

const searchInput = $('#search-input');
searchInput.addEventListener('input', () => {
  app.query = searchInput.value.trim();
  if (app.view === 'library') render();
});
$('#search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = searchInput.value.trim();
  const link = parseYouTubeUrl(text);
  if (link) {
    searchInput.value = app.query = '';
    openLink(link);
  } else if (/^https?:\/\//i.test(text)) {
    toast('Only YouTube and YouTube Music links can be opened.');
  } else {
    app.search = { ...emptySearch(), musicOnly: app.search.musicOnly, query: text };
    app.go('search');
    app.runSearch();
  }
});

for (const input of [$('#file-input'), $('#folder-input')]) {
  input.addEventListener('change', () => {
    if (input.files.length) importFiles([...input.files]);
    input.value = '';
  });
}

let dragDepth = 0;
const carries = (e) => e.dataTransfer?.types.some((t) => t === 'Files' || t === 'text/uri-list');
addEventListener('dragenter', (e) => { if (carries(e)) { dragDepth++; $('#app').classList.add('dragging'); } });
addEventListener('dragleave', (e) => { if (carries(e) && --dragDepth <= 0) { dragDepth = 0; $('#app').classList.remove('dragging'); } });
addEventListener('dragover', (e) => { if (carries(e)) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!carries(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('#app').classList.remove('dragging');
  const link = parseYouTubeUrl(e.dataTransfer.getData('text/uri-list').split('\n')[0]);
  if (link) return openLink(link);
  importFiles(await filesFromDrop(e.dataTransfer));
});

addEventListener('paste', (e) => {
  if (e.target.matches('input, textarea')) return;
  const link = parseYouTubeUrl(e.clipboardData.getData('text'));
  if (link) openLink(link);
});

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || $('.menu')) return;
  if (e.target.matches('input, select, textarea')) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  const onControl = e.target.matches('button, a');
  const actions = {
    ' ': !onControl && (() => controller.toggle()),
    ArrowLeft: () => (e.shiftKey ? controller.previous() : controller.seek(controller.time - 5)),
    ArrowRight: () => (e.shiftKey ? controller.next() : controller.seek(controller.time + 5)),
    ArrowUp: () => controller.setVolume(controller.volume + 5),
    ArrowDown: () => controller.setVolume(controller.volume - 5),
    m: () => controller.setVolume(controller.volume, !controller.muted),
    t: () => player.toggleTheatre(),
    '/': () => searchInput.focus(),
  };
  const run = actions[e.key];
  if (!run) return;
  e.preventDefault();
  run();
});

// Route Android media-button events into SONORA's mixed local/YouTube queue.
window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== location.origin
      || event.data?.source !== 'sonora-native-media-controls') return;
  if (event.data.command === 'next') controller.next();
  else if (event.data.command === 'previous') controller.previous();
});

registerMediaSessionHandlers(controller);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

start();
