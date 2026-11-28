// Everything stays on this device: IndexedDB for music and lists, localStorage for settings.
// The storage names keep the app's first name, so renaming it did not erase anyone's library.
const DB_NAME = 'afterglow';
let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('tracks', { keyPath: 'id' }); // metadata + cover art
      db.createObjectStore('files');                     // audio blobs, loaded only to play
      db.createObjectStore('kv');                        // playlists, favourites, queue
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = work(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Storage failed'));
  });
}

export const allTracks = () => run('tracks', 'readonly', (tx) => tx.objectStore('tracks').getAll());
export const getFile = (id) => run('files', 'readonly', (tx) => tx.objectStore('files').get(id));
export const saveTrack = (track, file) => run(['tracks', 'files'], 'readwrite', (tx) => {
  tx.objectStore('tracks').put(track);
  tx.objectStore('files').put(file, track.id);
});
export const saveDetails = (track) => run('tracks', 'readwrite', (tx) => tx.objectStore('tracks').put(track));
export const deleteTrack = (id) => run(['tracks', 'files'], 'readwrite', (tx) => {
  tx.objectStore('tracks').delete(id);
  tx.objectStore('files').delete(id);
});
export const getValue = (key) => run('kv', 'readonly', (tx) => tx.objectStore('kv').get(key));
export const setValue = (key, value) => run('kv', 'readwrite', (tx) => tx.objectStore('kv').put(value, key));

const SETTINGS_KEY = 'afterglow.settings';
const DEFAULTS = { theme: 'dusk', artworkColor: true, glow: 70, blur: 24, volume: 80, muted: false, backgroundPlayback: true, eq: [0, 0, 0, 0, 0], apiKey: '', clientId: '' };

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Private windows can refuse storage; settings then last until the tab closes.
  }
}
