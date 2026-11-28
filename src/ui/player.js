// The stage (video or artwork) and the transport bar.
import { $, h, iconButton, openMenu, setButton } from './dom.js';
import { favouriteButton, addToPlaylistEntries, queueList } from './rows.js';
import { formatTime, itemKey } from '../core/format.js';
import { getFile } from '../core/store.js';
import { followLyrics } from './views/lyrics.js';
import { updateMediaSessionPlayback } from '../services/media-session.js';

const BARS = 140;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export class PlayerUI {
  constructor(app) {
    this.app = app;
    this.peaks = new Map();
    this.scrubbing = false;
    this.borrowing = false;
    this.frame = 0;
    this.colourToken = 0;
    this.lastMediaPositionAt = 0;

    const { controller } = app;
    this.buttons = {
      shuffle: iconButton('shuffle', 'Shuffle', () => controller.toggleShuffle()),
      prev: iconButton('prev', 'Previous', () => controller.previous()),
      play: iconButton('play', 'Play', () => controller.toggle(), 'play-button'),
      next: iconButton('next', 'Next', () => controller.next()),
      repeat: iconButton('repeat', 'Repeat', () => controller.cycleRepeat()),
      mute: iconButton('volume', 'Mute', () => controller.setVolume(controller.volume, !controller.muted)),
      sleep: iconButton('moon', 'Sleep timer', () => this.sleepMenu(), 'sleep-button'),
      lyrics: iconButton('lyrics', 'Lyrics', () => app.go(app.view === 'lyrics' ? 'library' : 'lyrics'), 'lyrics-button'),
      theatre: iconButton('expand', 'Large player', () => this.toggleTheatre(), 'theatre-button'),
    };
    $('#controls').append(this.buttons.shuffle, this.buttons.prev, this.buttons.play, this.buttons.next, this.buttons.repeat);
    this.volume = h('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Volume', oninput: (e) => controller.setVolume(Number(e.target.value)) });
    $('#extras').append(this.buttons.mute, this.volume, this.buttons.sleep, this.buttons.lyrics, this.buttons.theatre);
    this.buttons.sleep.setAttribute('aria-pressed', 'false');
    this.buttons.lyrics.setAttribute('aria-pressed', 'false');

    this.seek = $('#seek-input');
    this.wave = $('#wave');
    this.seek.addEventListener('input', () => { this.scrubbing = true; this.drawSeek(this.seek.value / 1000); $('#time').textContent = formatTime((this.seek.value / 1000) * controller.duration); });
    this.seek.addEventListener('change', () => { controller.seek((this.seek.value / 1000) * controller.duration); this.scrubbing = false; });
    this.seek.addEventListener('blur', () => { this.scrubbing = false; });
    new ResizeObserver(() => this.tick()).observe(this.wave);

    controller.addEventListener('track', () => this.track());
    controller.addEventListener('state', () => this.state());
    controller.addEventListener('queue', () => this.queue());
    controller.addEventListener('volume', () => this.volumeChanged());
    controller.addEventListener('time', () => { this.tick(); this.updateMediaPosition(); });
    controller.addEventListener('sleep', () => this.sleepLabel());
    setInterval(() => controller.sleep && this.sleepLabel(), 15000);
    controller.addEventListener('borrow', (e) => { this.borrowing = e.detail; this.track(); });
    setInterval(() => { if (!document.hidden && controller.isPlaying) this.tick(); }, 250);
    document.addEventListener('visibilitychange', () => { this.tick(); this.animate(); });
  }

  toggleTheatre() {
    const on = $('#app').classList.toggle('theatre');
    setButton(this.buttons.theatre, on ? 'shrink' : 'expand', on ? 'Normal player' : 'Large player');
  }

  sleepMenu() {
    const { controller } = this.app;
    const choose = (choice) => () => controller.setSleep(choice);
    openMenu(this.buttons.sleep, [
      { heading: this.sleepText() },
      ...[15, 30, 45, 60].map((m) => ({ label: `${m} minutes`, run: choose(m) })),
      { label: 'End of this track', run: choose('track') },
      ...(controller.sleep ? [{ label: 'Turn off', run: choose(null) }] : []),
    ]);
  }

  sleepText() {
    const { sleep } = this.app.controller;
    if (!sleep) return 'Pause playback after';
    if (sleep.track) return 'Pausing after this track';
    const minutes = Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000));
    return `Pausing in ${minutes} min`;
  }

  sleepLabel() {
    const button = this.buttons.sleep;
    const on = Boolean(this.app.controller.sleep);
    const label = on ? this.sleepText() : 'Sleep timer';
    button.setAttribute('aria-pressed', on);
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  // Everything that depends on which track is current.
  track() {
    const { controller, artwork, library } = this.app;
    const item = controller.current;
    const screen = $('#screen');
    const video = this.borrowing || (item?.source === 'youtube' && controller.loaded);
    screen.dataset.mode = video ? 'video' : item ? 'art' : 'empty';
    $('#app').dataset.mode = screen.dataset.mode;

    $('#art').replaceChildren(...(item && !video ? [artwork.cover(item, 'cover large')] : []));
    if (item?.source === 'youtube' && !video) {
      $('#art').append(iconButton('play', `Play ${item.title}`, () => controller.play(), 'big-play'));
    }

    $('#now-title').textContent = item?.title ?? 'Nothing playing';
    $('#now-artist').textContent = item?.artist ?? 'Pick a song, drop in MP3 files, or paste a YouTube link.';
    $('#now-source').textContent = item ? (item.source === 'youtube' ? 'From YouTube' : item.album ? `From ${item.album}` : 'From your files') : '';
    this.actions();

    $('#bar-cover').replaceChildren(...(item ? [artwork.cover(item)] : []));
    $('#bar-title').textContent = item?.title ?? '';
    $('#bar-artist').textContent = item?.artist ?? '';
    document.title = item ? `${item.title} · SONORA` : 'SONORA';

    const key = item ? itemKey(item) : '';
    if (key !== this.colourKey) {
      this.colourKey = key;
      this.colour();
      if (item?.source === 'local' && library.tracks.has(item.id)) this.loadPeaks(item);
      this.mediaSession(item);
    }
    this.state();
  }

  actions() {
    const item = this.app.controller.current;
    const focused = document.activeElement?.closest('#now-actions') ? document.activeElement.dataset.focus : null;
    const buttons = [];
    if (item) {
      const add = iconButton('plus', 'Add to playlist', () => openMenu(add, addToPlaylistEntries(this.app, [item])));
      add.dataset.focus = 'now-add';
      const favourite = favouriteButton(this.app, item);
      favourite.dataset.focus = 'now-fav';
      buttons.push(favourite, add);
    }
    $('#now-actions').replaceChildren(...buttons);
    buttons.find((b) => b.dataset.focus === focused)?.focus();
  }

  async colour() {
    const { controller, artwork, settings } = this.app;
    const token = ++this.colourToken;
    const item = controller.current;
    const colours = item && settings.artworkColor ? await artwork.colours(item) : null;
    if (token !== this.colourToken) return;
    const root = document.documentElement.style;
    if (colours) {
      root.setProperty('--art-a', colours[0]);
      root.setProperty('--art-b', colours[1]);
    } else {
      root.removeProperty('--art-a');
      root.removeProperty('--art-b');
    }
    this.tick();
    setTimeout(() => this.tick(), 950); // redraw once the colour fade has finished
  }

  state() {
    const { controller } = this.app;
    const playing = controller.isPlaying;
    setButton(this.buttons.play, playing ? 'pause' : 'play', playing ? 'Pause' : 'Play');
    this.buttons.play.classList.toggle('buffering', controller.state === 'buffering');
    $('#app').classList.toggle('playing', playing);
    this.updateMediaPosition(true);
    this.queue(false);
    this.tick();
    this.animate();
  }

  queue(redraw = true) {
    const { controller } = this.app;
    const { queue } = controller;
    const empty = !queue.current;
    ['prev', 'play', 'next'].forEach((name) => { this.buttons[name].disabled = empty; });
    this.seek.disabled = empty || !controller.loaded;
    this.buttons.shuffle.setAttribute('aria-pressed', queue.shuffle);
    this.buttons.repeat.setAttribute('aria-pressed', queue.repeat !== 'off');
    this.buttons.repeat.dataset.repeat = queue.repeat;
    const label = { off: 'Repeat off', all: 'Repeating the queue', one: 'Repeating this track' }[queue.repeat];
    this.buttons.repeat.setAttribute('aria-label', label);
    this.buttons.repeat.title = label;
    this.volumeChanged();
    if (redraw) $('#up-next').replaceChildren(queueList(this.app));
    $('#clear-queue').hidden = !queue.upcoming.length;
  }

  volumeChanged() {
    const { volume, muted } = this.app.controller;
    this.volume.value = muted ? 0 : volume;
    this.volume.style.setProperty('--fill', `${muted ? 0 : volume}%`);
    setButton(this.buttons.mute, muted || !volume ? 'mute' : 'volume', muted ? 'Unmute' : 'Mute');
  }

  tick() {
    const { controller } = this.app;
    const duration = controller.duration;
    const time = controller.loaded ? controller.time : (controller.resumeAt?.time ?? 0);
    if (!this.scrubbing) {
      const ratio = duration ? Math.min(1, time / duration) : 0;
      this.seek.value = ratio * 1000;
      this.seek.setAttribute('aria-valuetext', `${formatTime(time)} of ${formatTime(duration)}`);
      $('#time').textContent = controller.current ? formatTime(time) : '';
      this.drawSeek(ratio);
    }
    $('#duration').textContent = controller.current ? formatTime(duration || NaN) : '';
    if (this.app.view === 'lyrics') followLyrics(this.app);
    this.updateMediaPosition();
  }

  updateMediaPosition(force = false) {
    const now = Date.now();
    if (!force && now - this.lastMediaPositionAt < 1000) return;
    this.lastMediaPositionAt = now;
    updateMediaSessionPlayback(this.app.controller);
  }

  // Local files get a waveform to seek through; YouTube gets a plain line.
  async loadPeaks(item) {
    if (this.peaks.has(item.id) || !globalThis.OfflineAudioContext) return;
    if (!item.duration || item.duration > 15 * 60) return;
    this.peaks.set(item.id, null);
    try {
      const file = await getFile(item.id);
      if (!file || file.size > 40 * 1024 * 1024) return;
      const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await file.arrayBuffer());
      const data = audio.getChannelData(0);
      const step = Math.floor(data.length / BARS) || 1;
      const peaks = Array.from({ length: BARS }, (_, i) => {
        let sum = 0;
        let n = 0;
        for (let j = i * step; j < (i + 1) * step && j < data.length; j += 4, n++) sum += data[j] ** 2;
        return Math.sqrt(sum / (n || 1));
      });
      const max = Math.max(...peaks) || 1;
      this.peaks.set(item.id, peaks.map((p) => p / max));
      this.tick();
    } catch (error) {
      console.warn('No waveform for this file', error);
    }
  }

  sizeCanvas(canvas) {
    const scale = devicePixelRatio || 1;
    const { clientWidth: width, clientHeight: height } = canvas;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }
    const context = canvas.getContext('2d');
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, height);
    return [context, width, height];
  }

  drawSeek(ratio) {
    const [c, width, height] = this.sizeCanvas(this.wave);
    if (!width || !this.app.controller.current) return;
    const style = getComputedStyle(this.wave);
    const lit = c.createLinearGradient(0, 0, width, 0);
    lit.addColorStop(0, style.getPropertyValue('--glow-b').trim() || '#888');
    lit.addColorStop(1, style.getPropertyValue('--glow-a').trim() || '#fff');
    const dim = style.getPropertyValue('--track').trim() || 'rgba(128,128,128,.3)';
    const item = this.app.controller.current;
    const peaks = item.source === 'local' ? this.peaks.get(item.id) : null;
    const split = ratio * width;

    const shape = new Path2D();
    if (peaks) {
      const count = Math.max(20, Math.min(BARS, Math.floor(width / 4)));
      const gap = width / count;
      for (let i = 0; i < count; i++) {
        const peak = peaks[Math.floor((i / count) * peaks.length)];
        const h2 = Math.max(2, peak * (height - 2));
        shape.roundRect(i * gap, (height - h2) / 2, Math.max(1.5, gap - 1.5), h2, 1);
      }
    } else shape.roundRect(0, height / 2 - 2, width, 4, 2);

    c.fillStyle = dim;
    c.fill(shape);
    c.save();
    c.beginPath();
    c.rect(0, 0, split, height);
    c.clip();
    c.fillStyle = lit;
    c.fill(shape);
    c.restore();
    if (!peaks) {
      c.fillStyle = style.color;
      c.beginPath();
      c.arc(Math.max(6, Math.min(width - 6, split)), height / 2, 6, 0, Math.PI * 2);
      c.fill();
    }
  }

  // The spectrum under the cover, and the glow that breathes with it. Local files only.
  animate() {
    cancelAnimationFrame(this.frame);
    const { controller, engines } = this.app;
    const canvas = $('#spectrum');
    const analyser = engines.local.analyser;
    const live = controller.isPlaying && controller.current?.source === 'local' && analyser && !document.hidden && !reducedMotion.matches;
    if (!live) {
      $('#app').style.removeProperty('--level');
      this.sizeCanvas(canvas);
      return;
    }
    const data = new Uint8Array(analyser.frequencyBinCount);
    const draw = () => {
      analyser.getByteFrequencyData(data);
      const [c, width, height] = this.sizeCanvas(canvas);
      const used = 72;
      const gap = width / used;
      c.fillStyle = getComputedStyle(canvas).color;
      c.beginPath();
      for (let i = 0; i < used; i++) {
        const value = data[i] / 255;
        const bar = Math.max(2, value ** 1.6 * height);
        c.roundRect(i * gap + 1, height - bar, Math.max(1.5, gap - 2), bar, 2);
      }
      c.fill();
      const bass = data.subarray(0, 10).reduce((a, b) => a + b, 0) / (10 * 255);
      $('#app').style.setProperty('--level', bass.toFixed(3));
      this.frame = requestAnimationFrame(draw);
    };
    draw();
  }

  mediaSession(item) {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;

    if (!item) {
      session.metadata = null;
      this.updateMediaPosition(true);
      return;
    }

    // Advertise the SONORA queue item for local files and YouTube embeds alike.
    // This lets headset/lock-screen skip actions target the mixed SONORA queue.
    const track = item.source === 'local' ? this.app.library.tracks.get(item.id) : null;
    const art = this.app.artwork.url(item);
    const artwork = art
      ? [{ src: art, ...(track?.art?.type ? { type: track.art.type } : {}) }]
      : [];
    try {
      session.metadata = typeof globalThis.MediaMetadata === 'function'
        ? new globalThis.MediaMetadata({
          title: item.title || 'Unknown title',
          artist: item.artist || (item.source === 'youtube' ? 'YouTube' : 'Unknown artist'),
          album: item.album || (item.source === 'youtube' ? 'YouTube' : ''),
          artwork,
        })
        : null;
    } catch {
      session.metadata = null;
    }
    this.updateMediaPosition(true);
  }
}
