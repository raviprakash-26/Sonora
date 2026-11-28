// Wraps the official YouTube IFrame Player API. The player stays visible and unmodified.
const API_SRC = 'https://www.youtube.com/iframe_api';

const ERRORS = {
  2: 'That YouTube link is not valid.',
  5: 'YouTube could not play this video in this browser.',
  100: 'This video is private or has been removed.',
  101: 'The owner does not allow this video to play outside YouTube.',
  150: 'The owner does not allow this video to play outside YouTube.',
  153: 'YouTube could not identify this app. Open it from a web server (http or https), not as a file.',
};

let apiPromise = null;
function loadApi() {
  if (globalThis.YT?.Player) return Promise.resolve();
  apiPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      apiPromise = null;
      script.remove();
      reject(new Error('Could not load the YouTube player. Check your connection or content blocker.'));
    };
    const timer = setTimeout(fail, 15000);
    globalThis.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(); };
    script.src = API_SRC;
    script.onerror = () => { clearTimeout(timer); fail(); };
    document.head.append(script);
  });
  return apiPromise;
}

export class YouTubeEngine {
  constructor(mount, events) {
    this.mount = mount;
    this.events = events;
    this.player = null;
    this.readyPromise = null;
    this.token = 0;
    this.videoId = null;
    this.endedVideoId = null;
    this.volume = 80;
    this.muted = false;
  }

  ensurePlayer() {
    this.readyPromise ??= loadApi().then(() => new Promise((resolve) => {
      const target = document.createElement('div');
      this.mount.replaceChildren(target);
      const player = new YT.Player(target, {
        width: '100%',
        height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { this.player = player; resolve(); },
          onStateChange: ({ data }) => this.onState(data),
          onError: ({ data }) => this.videoId && this.events.error(this, ERRORS[data] ?? 'YouTube could not play this video.'),
          onAutoplayBlocked: () => this.videoId && this.events.blocked(this),
        },
      });
    })).catch((error) => {
      this.readyPromise = null;
      throw error;
    });
    return this.readyPromise;
  }

  onState(code) {
    if (!this.videoId) return;
    const data = this.player?.getVideoData?.();
    if (data?.video_id && data.video_id !== this.videoId) return; // late event from the previous video
    if (data?.title) {
      this.events.details(this.videoId, {
        title: data.title,
        artist: (data.author || 'YouTube').replace(/ - Topic$/, ''),
        duration: this.duration || null,
        fetchedAt: Date.now(),
      });
    }
    const state = { 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'paused' }[code];
    if (state === 'ended') {
      // Ignore duplicate ENDED events so one completed video cannot skip two queue items.
      if (this.endedVideoId === this.videoId) return;
      this.endedVideoId = this.videoId;
    }
    if (state) this.events.state(this, state);
  }

  async load(item, { autoplay = true, start = 0 } = {}) {
    const token = ++this.token;
    this.videoId = null;
    try {
      await this.ensurePlayer();
    } catch (error) {
      if (token === this.token) this.events.error(this, error.message, { fatal: true });
      return;
    }
    if (token !== this.token) return;
    this.videoId = item.id;
    this.endedVideoId = null;
    this.setVolume(this.volume, this.muted);
    const request = { videoId: item.id, startSeconds: start };
    // SONORA can allow background playback when the user enables it in Settings.
    const backgroundAllowed = this.events.backgroundPlaybackAllowed?.() === true;
    if (autoplay && (!document.hidden || backgroundAllowed)) this.player.loadVideoById(request);
    else {
      this.player.cueVideoById(request);
      this.events.state(this, 'paused');
    }
  }

  // Without an API key, the player itself can list a public playlist's videos.
  async listVideos(listId) {
    this.token++;
    this.videoId = null;
    await this.ensurePlayer();
    this.player.cuePlaylist({ listType: 'playlist', list: listId });
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const ids = this.player.getPlaylist?.();
      if (ids?.length && this.player.getPlaylistId?.() === listId) {
        this.player.stopVideo();
        return ids;
      }
    }
    throw new Error('Could not open that playlist. It may be private. Add an API key or connect your account in Settings.');
  }

  play() { this.videoId && this.player?.playVideo(); }
  pause() { this.videoId && this.player?.pauseVideo(); }
  seek(seconds) { this.videoId && this.player?.seekTo(seconds, true); }

  setVolume(volume, muted) {
    this.volume = volume;
    this.muted = muted;
    if (!this.player) return;
    this.player.setVolume(volume);
    if (muted) this.player.mute();
    else this.player.unMute();
  }

  get time() { return (this.videoId && this.player?.getCurrentTime?.()) || 0; }
  get duration() { return (this.videoId && this.player?.getDuration?.()) || 0; }

  stop() {
    this.token++;
    this.videoId = null;
    this.player?.stopVideo?.();
  }
}
