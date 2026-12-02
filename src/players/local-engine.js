// Plays files stored on this device. Keep the default/Flat route on the native
// media element: some Android/GeckoView audio stacks produce noisy output when every
// file is routed through a Web Audio graph that is only being used for visualisation.
import { BANDS, cleanGains, headroom } from '../core/equalizer.js';

export class LocalEngine {
  constructor(getFile, events) {
    this.getFile = getFile;
    this.events = events;
    this.audio = this.createAudio();
    this.url = null;
    this.token = 0;
    this.context = null;
    this.sourceNode = null;
    this.analyser = null;
    this.preamp = null;
    this.gains = cleanGains();
    this.filters = [];
    this.bindAudioEvents(this.audio);
  }

  createAudio() {
    const audio = new Audio();
    audio.preload = 'auto';
    return audio;
  }

  bindAudioEvents(audio) {
    const on = (name, fn) => audio.addEventListener(name, () => {
      // Ignore late events from an audio element replaced during EQ route changes.
      if (audio === this.audio && this.url) fn();
    });
    on('playing', () => this.events.state(this, 'playing'));
    on('pause', () => !audio.ended && this.events.state(this, 'paused'));
    on('waiting', () => this.events.state(this, 'buffering'));
    on('timeupdate', () => this.events.time?.(this));
    on('durationchange', () => this.events.time?.(this));
    on('ended', () => this.events.state(this, 'ended'));
    on('error', () => this.events.error(this, 'This file could not be played. It may be damaged or an unsupported format.'));
  }

  isFlat() {
    return this.gains.every((gain) => gain === 0);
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
    if (this.context) return true;
    if (!globalThis.AudioContext) return false;

    let context;
    try {
      context = new AudioContext();
      this.context = context;
      this.analyser = context.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.preamp = context.createGain();
      this.filters = BANDS.map(({ frequency, type }) => {
        const filter = context.createBiquadFilter();
        Object.assign(filter, { type });
        filter.frequency.value = frequency;
        filter.Q.value = 1;
        return filter;
      });
      this.applyEqualizer();

      // source -> preamp -> five EQ bands -> analyser -> speakers
      const chain = [this.preamp, ...this.filters, this.analyser, context.destination];
      chain.reduce((from, to) => (from.connect(to), to));
      this.sourceNode = context.createMediaElementSource(this.audio);
      this.sourceNode.connect(this.preamp);
      return true;
    } catch (error) {
      console.warn('Equaliser unavailable; using native audio output', error);
      this.analyser = null;
      // createMediaElementSource redirects this element away from native output.
      // Rebuild it if graph construction failed after that redirection.
      if (this.sourceNode || this.context) this.useNativeAudioOutput();
      return false;
    }
  }

  setEqualizer(gains) {
    this.gains = cleanGains(gains);
    if (this.isFlat()) {
      // Flat must be a true native-output bypass, not five zero-gain filters.
      this.useNativeAudioOutput();
      return;
    }

    if (!this.setUpAnalyser()) return;
    this.applyEqualizer();

    // A user may change EQ while a song is already playing. Resume immediately
    // from that interaction; if Web Audio cannot resume, restore clean native output.
    if (!this.audio.paused && this.context?.state === 'suspended') {
      this.context.resume().catch((error) => {
        console.warn('Could not resume the equaliser; restoring native audio output', error);
        this.useNativeAudioOutput();
      });
    }
  }

  applyEqualizer() {
    if (!this.preamp) return;
    this.preamp.gain.value = headroom(this.gains);
    this.filters.forEach((filter, i) => { filter.gain.value = this.gains[i]; });
  }

  useNativeAudioOutput() {
    if (!this.context) return;

    const previous = this.audio;
    const snapshot = {
      time: Number.isFinite(previous.currentTime) ? previous.currentTime : 0,
      playing: !previous.paused && !previous.ended,
      volume: previous.volume,
      muted: previous.muted,
      playbackRate: previous.playbackRate,
    };

    previous.pause();
    try { this.sourceNode?.disconnect(); } catch { /* The context may already be closed. */ }
    previous.removeAttribute('src');
    previous.load();

    const context = this.context;
    this.context = null;
    this.sourceNode = null;
    this.analyser = null;
    this.preamp = null;
    this.filters = [];
    context.close?.().catch?.(() => {});

    // A MediaElementAudioSourceNode permanently captures its original element.
    // A fresh element is required to get back to the browser/Android native route.
    const audio = this.createAudio();
    this.audio = audio;
    this.bindAudioEvents(audio);
    audio.volume = snapshot.volume;
    audio.muted = snapshot.muted;
    audio.playbackRate = snapshot.playbackRate;

    if (this.url) {
      if (snapshot.time > 0) {
        audio.addEventListener('loadedmetadata', () => {
          try { audio.currentTime = snapshot.time; } catch { /* Some formats are not seekable yet. */ }
        }, { once: true });
      }
      audio.src = this.url;
      if (snapshot.time > 0) {
        try { audio.currentTime = snapshot.time; } catch { /* loadedmetadata will retry. */ }
      }
      if (snapshot.playing) audio.play().catch((error) => {
        if (error.name !== 'AbortError') console.warn('Could not resume native audio output', error);
      });
    }
  }

  async play() {
    // Normal/Flat playback stays on HTMLMediaElement's native audio path.
    if (!this.isFlat()) this.setUpAnalyser();
    try {
      if (this.context?.state === 'suspended') {
        try {
          await this.context.resume();
        } catch (error) {
          console.warn('Web Audio could not resume; using native audio output', error);
          this.useNativeAudioOutput();
        }
      }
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
