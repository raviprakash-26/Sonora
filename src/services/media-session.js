// Connect SONORA's mixed local/YouTube queue to the browser/Android system media controls.
const DEFAULT_SEEK_OFFSET = 10;

function clearPosition(mediaSession) {
  try { mediaSession.setPositionState?.(); } catch { /* Not supported by every browser. */ }
}

export function updateMediaSessionPlayback(controller, mediaSession = globalThis.navigator?.mediaSession) {
  if (!mediaSession) return;

  // Publish playback for both local tracks and official YouTube embeds in SONORA's queue.
  if (!controller.current) {
    mediaSession.playbackState = 'none';
    clearPosition(mediaSession);
    return;
  }

  mediaSession.playbackState = controller.isPlaying ? 'playing' : 'paused';
  const duration = Number(controller.duration);
  const position = Number(controller.time);
  if (!controller.loaded || !Number.isFinite(duration) || duration <= 0
      || !Number.isFinite(position) || position < 0) {
    clearPosition(mediaSession);
    return;
  }

  try {
    mediaSession.setPositionState?.({
      duration,
      playbackRate: 1,
      position: Math.min(position, duration),
    });
  } catch {
    // Invalid or unsupported position state must never interrupt audio playback.
    clearPosition(mediaSession);
  }
}

export function registerMediaSessionHandlers(controller, mediaSession = globalThis.navigator?.mediaSession) {
  if (!mediaSession || typeof mediaSession.setActionHandler !== 'function') return false;

  const forCurrentTrack = (action) => (details) => {
    if (controller.current) action(details);
  };
  const handlers = {
    play: forCurrentTrack(() => controller.play()),
    pause: forCurrentTrack(() => controller.pause()),
    stop: forCurrentTrack(() => controller.pause()),
    previoustrack: forCurrentTrack(() => controller.previous()),
    nexttrack: forCurrentTrack(() => controller.next()),
    seekto: forCurrentTrack((details) => {
      if (Number.isFinite(details?.seekTime) && details.seekTime >= 0) controller.seek(details.seekTime);
    }),
    seekbackward: forCurrentTrack((details) => {
      const offset = Number.isFinite(details?.seekOffset) && details.seekOffset > 0
        ? details.seekOffset : DEFAULT_SEEK_OFFSET;
      controller.seek(controller.time - offset);
    }),
    seekforward: forCurrentTrack((details) => {
      const offset = Number.isFinite(details?.seekOffset) && details.seekOffset > 0
        ? details.seekOffset : DEFAULT_SEEK_OFFSET;
      controller.seek(controller.time + offset);
    }),
  };

  for (const [action, handler] of Object.entries(handlers)) {
    try { mediaSession.setActionHandler(action, handler); }
    catch { /* Some Android/browser versions do not expose every action. */ }
  }
  return true;
}
