// The person's collection: local tracks, favourites and playlists.
import * as store from './store.js';
import { readTags } from './id3.js';
import { itemKey, moveItem } from './format.js';

const AUDIO_NAME = /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;
const STALE_AFTER = 30 * 24 * 60 * 60 * 1000;

export function updateLocalItems(items, id, title) {
  let updated = 0;
  for (const item of items) {
    if (item?.source === 'local' && item.id === id) {
      item.title = title;
      updated++;
    }
  }
  return updated;
}

export const isAudioFile = (file) => file.type.startsWith('audio/') || AUDIO_NAME.test(file.name);

function readDuration(file) {
  return new Promise((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    const done = (value) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 8000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null);
    audio.onerror = () => done(undefined); // undefined: this browser cannot play the file
    audio.src = url;
  });
}

export class Library extends EventTarget {
  tracks = new Map();
  favourites = [];
  playlists = [];

  changed() { this.dispatchEvent(new Event('change')); }

  async load() {
    const [tracks, favourites, playlists] = await Promise.all([
      store.allTracks(), store.getValue('favourites'), store.getValue('playlists'),
    ]);
    tracks.sort((a, b) => a.addedAt - b.addedAt).forEach((t) => this.tracks.set(t.id, t));
    this.favourites = favourites ?? [];
    this.playlists = playlists ?? [];
    this.changed();
  }

  // A queue/playlist item for a local track (no blobs inside, so it saves cheaply).
  itemFor(track) {
    const { id, title, artist, album, duration } = track;
    return { source: 'local', id, title, artist, album, duration };
  }

  localItems() { return [...this.tracks.values()].map((t) => this.itemFor(t)); }

  async renameTrack(id, title) {
    const track = this.tracks.get(id);
    const nextTitle = String(title ?? '').trim();
    if (!track) throw new Error('This song is no longer in your library.');
    if (!nextTitle || nextTitle.length > 120) throw new Error('Enter a song title between 1 and 120 characters.');
    if (track.title === nextTitle) return false;

    const previousTitle = track.title;
    track.title = nextTitle;
    updateLocalItems(this.favourites, id, nextTitle);
    this.playlists.forEach((playlist) => updateLocalItems(playlist.items, id, nextTitle));

    try {
      await Promise.all([
        store.saveDetails(track),
        store.setValue('favourites', this.favourites),
        store.setValue('playlists', this.playlists),
      ]);
    } catch (error) {
      track.title = previousTitle;
      updateLocalItems(this.favourites, id, previousTitle);
      this.playlists.forEach((playlist) => updateLocalItems(playlist.items, id, previousTitle));
      throw error;
    }

    this.changed();
    return true;
  }

  async importFiles(files, onProgress = () => {}) {
    const audio = [...files].filter(isAudioFile);
    const known = new Set([...this.tracks.values()].map((t) => `${t.fileName}|${t.size}`));
    const result = { added: [], duplicates: 0, failed: 0, full: false };
    navigator.storage?.persist?.().catch(() => {});

    for (const [i, file] of audio.entries()) {
      onProgress(i + 1, audio.length);
      if (known.has(`${file.name}|${file.size}`)) { result.duplicates++; continue; }
      try {
        const duration = await readDuration(file);
        if (duration === undefined) { result.failed++; continue; }
        const tags = await readTags(file);
        const track = {
          id: crypto.randomUUID(),
          title: tags.title,
          artist: tags.artist ?? 'Unknown artist',
          album: tags.album ?? '',
          duration,
          fileName: file.name,
          size: file.size,
          addedAt: Date.now() + i,
          lyrics: tags.lyrics ?? '',
          art: tags.picture ? new Blob([tags.picture.data], { type: tags.picture.mime }) : null,
        };
        await store.saveTrack(track, file);
        this.tracks.set(track.id, track);
        known.add(`${file.name}|${file.size}`);
        result.added.push(this.itemFor(track));
        this.changed();
      } catch (error) {
        if (error?.name === 'QuotaExceededError') { result.full = true; break; }
        console.warn('Could not import', file.name, error);
        result.failed++;
      }
    }
    return result;
  }

  // Returns undefined while the words are still being read.
  // Tracks added by an older version have none stored, so read them from the file once.
  lyricsFor(id) {
    const track = this.tracks.get(id);
    if (!track) return '';
    if (track.lyrics === undefined) this.readLyrics(track);
    return track.lyrics;
  }

  async readLyrics(track) {
    this.reading ??= new Set();
    if (this.reading.has(track.id)) return;
    this.reading.add(track.id);
    try {
      const file = await store.getFile(track.id);
      track.lyrics = file ? (await readTags(file)).lyrics ?? '' : '';
      if (this.tracks.has(track.id)) await store.saveDetails(track);
    } catch (error) {
      console.warn('Could not read lyrics', error);
      track.lyrics ??= '';
    }
    this.reading.delete(track.id);
    this.changed();
  }

  // Reorder a playlist, or the favourites.
  move(listId, from, to) {
    const list = listId === 'favourites' ? this.favourites : this.playlists.find((p) => p.id === listId)?.items;
    if (list && moveItem(list, from, to)) this.saveLists();
  }

  async removeTrack(id) {
    await store.deleteTrack(id);
    this.tracks.delete(id);
    const keep = (item) => !(item.source === 'local' && item.id === id);
    this.favourites = this.favourites.filter(keep);
    this.playlists.forEach((p) => { p.items = p.items.filter(keep); });
    await this.saveLists();
  }

  async saveLists() {
    this.changed();
    await Promise.all([
      store.setValue('favourites', this.favourites),
      store.setValue('playlists', this.playlists),
    ]);
  }

  isFavourite(item) { return this.favourites.some((f) => itemKey(f) === itemKey(item)); }

  toggleFavourite(item) {
    this.favourites = this.isFavourite(item)
      ? this.favourites.filter((f) => itemKey(f) !== itemKey(item))
      : [...this.favourites, { ...item }];
    return this.saveLists();
  }

  createPlaylist(name, items = [], origin = null) {
    const playlist = { id: crypto.randomUUID(), name: name.trim() || 'New playlist', items: [], origin };
    this.playlists.push(playlist);
    this.addToPlaylist(playlist.id, items);
    return playlist;
  }

  addToPlaylist(id, items) {
    const playlist = this.playlists.find((p) => p.id === id);
    if (!playlist) return 0;
    const keys = new Set(playlist.items.map(itemKey));
    const fresh = items.filter((item) => !keys.has(itemKey(item)) && keys.add(itemKey(item)));
    playlist.items.push(...fresh.map((item) => ({ ...item })));
    this.saveLists();
    return fresh.length;
  }

  removeFromPlaylist(id, key) {
    const playlist = this.playlists.find((p) => p.id === id);
    if (!playlist) return;
    playlist.items = playlist.items.filter((item) => itemKey(item) !== key);
    this.saveLists();
  }

  deletePlaylist(id) {
    this.playlists = this.playlists.filter((p) => p.id !== id);
    return this.saveLists();
  }

  youtubeItems(extra = []) {
    return [...this.favourites, ...this.playlists.flatMap((p) => p.items), ...extra]
      .filter((item) => item.source === 'youtube');
  }

  // YouTube's API policy limits how long its data may be kept. Refresh or clear details after 30 days.
  async refreshStale(fetchDetails, extra = []) {
    const stale = this.youtubeItems(extra).filter((i) => i.fetchedAt && Date.now() - i.fetchedAt > STALE_AFTER);
    if (!stale.length) return;
    let fresh = new Map();
    if (fetchDetails) {
      try {
        const found = await fetchDetails([...new Set(stale.map((i) => i.id))]);
        fresh = new Map(found.map((i) => [i.id, i]));
      } catch (error) {
        console.warn('Could not refresh YouTube details', error);
      }
    }
    for (const item of stale) {
      Object.assign(item, fresh.get(item.id) ?? {
        title: `YouTube video ${item.id}`, artist: 'Play to load details', duration: null, fetchedAt: null,
      });
    }
    await this.saveLists();
  }

  // Fill in details learned from the player for videos added by link.
  // Returns true if anything visible changed.
  updateYouTube(id, details, extra = []) {
    let changed = false;
    let saved = false;
    const listed = new Set(this.youtubeItems());
    for (const item of this.youtubeItems(extra)) {
      if (item.id !== id) continue;
      const differs = item.title !== details.title || item.artist !== details.artist
        || (!item.duration && details.duration);
      if (!differs) continue;
      Object.assign(item, details, { duration: details.duration ?? item.duration });
      changed = true;
      saved ||= listed.has(item);
    }
    if (saved) this.saveLists();
    return changed;
  }
}
