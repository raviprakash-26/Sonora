// One set of controls over both engines and the queue.
export class Controller extends EventTarget {
  constructor(queue, volume = 80, muted = false, now = Date.now) {
    super();
    this.now = now;
    this.sleep = null; // null | { until } | { track: true }
    this.sleepTimeout = null;
    this.queue = queue;
    this.volume = volume;
    this.muted = muted;
    this.state = 'idle'; // idle | paused | playing | buffering
    this.engine = null;
    this.loadedUid = null;
    this.failures = 0;
    this.resumeOnReturn = false;
    this.backgroundPlayback = true;
  }

  // engines: { local, youtube }
  connect(engines) {
    this.engines = engines;
    Object.values(engines).forEach((e) => e.setVolume(this.volume, this.muted));
  }

  // Callbacks handed to both engines.
  get events() {
    return {
      state: (engine, state) => this.onState(engine, state),
      backgroundPlaybackAllowed: () => this.backgroundPlayback,
      time: (engine) => { if (engine === this.engine) this.emit('time'); },
      error: (engine, message, options) => this.onError(engine, message, options),
      blocked: (engine) => {
        if (engine !== this.engine) return;
        this.setState('paused');
        this.notice('The browser blocked autoplay. Press play.');
      },
    };
  }

  get current() { return this.queue.current?.item ?? null; }
  get time() { return this.loaded ? this.engine.time : 0; }
  get duration() { return (this.loaded && this.engine.duration) || this.current?.duration || 0; }
  get loaded() { return Boolean(this.engine && this.queue.current?.uid === this.loadedUid); }
  get isPlaying() { return this.state === 'playing' || this.state === 'buffering'; }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  notice(message) { this.emit('notice', message); }
  setState(state) { this.state = state; this.emit('state'); }

  onState(engine, state) {
    if (engine !== this.engine) return;
    if (state === 'ended') return this.next({ auto: true });
    if (state === 'playing') {
      this.failures = 0;
      // YouTube may not keep playing from a hidden page.
      if (engine === this.engines.youtube && document.hidden && !this.backgroundPlayback) {
        this.resumeOnReturn = true;
        return engine.pause();
      }
    }
    this.setState(state);
  }

  onError(engine, message, { fatal = false } = {}) {
    if (engine !== this.engine) return;
    const title = this.current?.title;
    this.notice(title ? `${title}: ${message}` : message);
    this.setState('paused');
    if (fatal) { this.loadedUid = null; return; }
    // Skip forward, but stop once everything in the queue has failed.
    if (++this.failures >= Math.min(this.queue.entries.length, 5)) { this.failures = 0; return; }
    if (this.queue.next()) this.load();
  }

  async load({ autoplay = true, start = 0 } = {}) {
    const entry = this.queue.current;
    if (!entry) return this.clear();
    const engine = this.engines[entry.item.source];
    if (this.engine && this.engine !== engine) this.engine.stop();
    this.engine = engine;
    this.loadedUid = entry.uid;
    this.resumeOnReturn = autoplay && document.hidden && engine === this.engines.youtube && !this.backgroundPlayback;
    this.state = autoplay && !this.resumeOnReturn ? 'buffering' : 'paused';
    this.emit('track');
    this.emit('queue');
    engine.setVolume(this.volume, this.muted);
    try {
      await engine.load(entry.item, { autoplay, start });
    } catch (error) {
      console.warn(error);
      this.onError(engine, 'Playback failed.');
    }
  }

  playItems(items, startIndex = 0) {
    if (!items.length) return;
    this.queue.replace(items, startIndex);
    return this.load();
  }

  playNow(item) {
    this.queue.jump(this.queue.playNext(item).uid);
    return this.load();
  }

  // Ask the YouTube player for a playlist's video ids. This stops whatever is playing.
  async listYouTubePlaylist(listId) {
    this.engine?.stop();
    this.engine = null;
    this.loadedUid = null;
    this.resumeOnReturn = false;
    this.setState('paused');
    this.emit('borrow', true);
    try {
      return await this.engines.youtube.listVideos(listId);
    } finally {
      this.emit('borrow', false);
    }
  }

  enqueue(items, { next = false } = {}) {
    const wasEmpty = !this.queue.current;
    if (next) [...items].reverse().forEach((item) => this.queue.playNext(item));
    else this.queue.add(items);
    if (wasEmpty) return this.load({ autoplay: false });
    this.emit('queue');
  }

  playEntry(uid) { if (this.queue.jump(uid)) return this.load(); }

  removeEntry(uid) {
    const wasPlaying = this.isPlaying;
    if (this.queue.remove(uid)) return this.load({ autoplay: wasPlaying });
    this.emit('queue');
  }

  clearUpcoming() { this.queue.clearUpcoming(); this.emit('queue'); }

  clear() {
    this.engine?.stop();
    this.engine = null;
    this.loadedUid = null;
    this.state = 'idle';
    this.emit('track');
    this.emit('queue');
  }

  play() {
    if (!this.current) return;
    if (!this.loaded) {
      // After a reload, pick up where the last session stopped.
      const resume = this.resumeAt?.uid === this.queue.current.uid ? this.resumeAt.time : 0;
      this.resumeAt = null;
      return this.load({ start: resume });
    }
    return this.engine.play();
  }

  pause() { this.resumeOnReturn = false; this.engine?.pause(); }
  toggle() { return this.isPlaying ? this.pause() : this.play(); }

  setBackgroundPlayback(enabled) {
    this.backgroundPlayback = Boolean(enabled);
    if (this.backgroundPlayback && this.resumeOnReturn && this.engine === this.engines?.youtube) {
      this.resumeOnReturn = false;
      this.engine.play();
    }
  }

  // choice: a number of minutes, 'track', or null to turn it off.
  setSleep(choice) {
    clearTimeout(this.sleepTimeout);
    if (choice === 'track') this.sleep = { track: true };
    else if (choice > 0) {
      this.sleep = { until: this.now() + choice * 60000 };
      this.sleepTimeout = setTimeout(() => this.checkSleep(), choice * 60000);
    } else this.sleep = null;
    this.emit('sleep');
  }

  // Also called when the page becomes visible, in case the browser delayed the timer.
  checkSleep() {
    if (!this.sleep?.until || this.now() < this.sleep.until) return;
    this.setSleep(null);
    this.pause();
    this.notice('Sleep timer finished. Playback paused.');
  }

  next({ auto = false } = {}) {
    if (auto && this.sleep?.track) {
      // Line up the following track without starting it.
      this.setSleep(null);
      this.notice('Sleep timer finished. Playback paused.');
      if (this.queue.next({ auto })) return this.load({ autoplay: false });
      return this.setState('paused');
    }
    const before = this.queue.current;
    const entry = this.queue.next({ auto });
    if (!entry) { this.setState('paused'); return; }
    if (entry === before) {
      this.engine.seek(0);
      return this.engine.play();
    }
    return this.load();
  }

  previous() {
    if (this.time > 4) return this.seek(0);
    const before = this.queue.current;
    const entry = this.queue.previous();
    if (entry === before) return this.seek(0);
    if (entry) return this.load();
  }

  seek(seconds) {
    if (!this.loaded) return;
    this.engine.seek(Math.max(0, Math.min(seconds, this.duration || seconds)));
    this.emit('time');
  }

  setVolume(volume, muted = false) {
    this.volume = Math.round(Math.max(0, Math.min(volume, 100)));
    this.muted = muted;
    Object.values(this.engines).forEach((e) => e.setVolume(this.volume, this.muted));
    this.emit('volume');
  }

  toggleShuffle() { this.queue.setShuffle(!this.queue.shuffle); this.emit('queue'); }
  cycleRepeat() { this.queue.cycleRepeat(); this.emit('queue'); }

  // Local files may play in the background. YouTube pauses until the page is visible again.
  onVisibility(hidden) {
    if (!this.engine || this.engine !== this.engines.youtube || this.backgroundPlayback) return;
    if (hidden && this.isPlaying) {
      this.resumeOnReturn = true;
      this.engine.pause();
    } else if (!hidden && this.resumeOnReturn) {
      this.resumeOnReturn = false;
      this.engine.play();
    }
  }
}
