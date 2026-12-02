// Plays files stored on this device, with an equaliser and levels for the visualiser.
import { BANDS, cleanGains, headroom } from '../core/equalizer.js';

export class LocalEngine {
  constructor(getFile, events) {
    this.getFile = getFile;
    this.events = events;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.url = null;
    this.token = 0;
    this.context = null;
    this.analyser = null;
    this.gains = cleanGains();
    this.filters = [];

    const on = (name, fn) => this.audio.addEventListener(name, () => this.url && fn());
    on('playing', () => events.state(this, 'playing'));
    on('pause', () => !this.audio.ended && events.state(this, 'paused'));
    on('waiting', () => events.state(this, 'buffering'));
    on('timeupdate', () => events.time?.(this));
    on('durationchange', () => events.time?.(this));
    on('ended', () => events.state(this, 'ended'));
    on('error', () => events.error(this, 'This file could not be played. It may be damaged or an unsupported format.'));
  }

  async load(item, { autoplay = true, start = 0 } = {}) {
    const token = ++this.token;
    this.unload();
    const file = await this.getFile(item.id);
    if (token !== this.token) return;
    if (!file) return this.events.error(this, 'This file is no longer in your library.');
    this.url = URL.createObjectURL(file);
    this.audio.src = this.url;
    if (start) this.audio.currentTime = start;
    if (autoplay) await this.play();
    else this.events.state(this, 'paused');
  }

  setUpAnalyser() {
    if (this.context || !globalThis.AudioContext) return;
    try {
      this.context = new AudioContext();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.preamp = this.context.createGain();
      this.filters = BANDS.map(({ frequency, type }) => {
        const filter = this.context.createBiquadFilter();
        Object.assign(filter, { type });
        filter.frequency.value = frequency;
        filter.Q.value = 1;
        return filter;
      });
      this.applyEqualizer();
      // source -> preamp -> five bands -> analyser -> speakers
      const chain = [this.preamp, ...this.filters, this.analyser, this.context.destination];
      chain.reduce((from, to) => (from.connect(to), to));
      this.context.createMediaElementSource(this.audio).connect(this.preamp);
    } catch (error) {
      console.warn('Visualiser unavailable', error);
      this.analyser = null;
    }
  }

  setEqualizer(gains) {
    this.gains = cleanGains(gains);
    this.applyEqualizer();
  }

  applyEqualizer() {
    if (!this.preamp) return;
    this.preamp.gain.value = headroom(this.gains);
    this.filters.forEach((filter, i) => { filter.gain.value = this.gains[i]; });
  }

  async play() {
    this.setUpAnalyser();
    try {
      // Web Audio can remain suspended after app resume/background transitions.
      // Resume it before starting the element so its first audio frames are not
      // sent into a suspended processing graph.
      if (this.context?.state === 'suspended') await this.context.resume();
      await this.audio.play();
    } catch (error) {
      if (error.name === 'NotAllowedError') this.events.blocked(this);
      else if (error.name !== 'AbortError') console.warn(error);
    }
  }

  pause() { this.audio.pause(); }
  seek(seconds) { this.audio.currentTime = seconds; }
  setVolume(volume, muted) { this.audio.volume = volume / 100; this.audio.muted = muted; }
  get time() { return this.audio.currentTime; }
  get duration() { return Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }

  unload() {
    if (!this.url) return;
    const old = this.url;
    this.url = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    URL.revokeObjectURL(old);
  }

  stop() { this.token++; this.unload(); }
}
