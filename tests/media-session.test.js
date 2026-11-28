import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerMediaSessionHandlers,
  updateMediaSessionPlayback,
} from '../src/services/media-session.js';

function makeSession() {
  const actions = new Map();
  const positions = [];
  return {
    actions,
    positions,
    metadata: null,
    playbackState: 'none',
    setActionHandler(name, handler) { actions.set(name, handler); },
    setPositionState(state) { positions.push(state ? { ...state } : null); },
  };
}

function makeController(source = 'local') {
  const calls = [];
  const controller = {
    current: source ? { source } : null,
    loaded: true,
    isPlaying: true,
    time: 42,
    duration: 180,
    calls,
    play() { calls.push('play'); },
    pause() { calls.push('pause'); },
    previous() { calls.push('previous'); },
    next() { calls.push('next'); },
    seek(value) { calls.push(['seek', value]); },
  };
  return controller;
}

test('registers lock-screen and earbud actions for local playback', () => {
  const controller = makeController();
  const session = makeSession();

  assert.equal(registerMediaSessionHandlers(controller, session), true);
  for (const action of [
    'play', 'pause', 'stop', 'previoustrack', 'nexttrack',
    'seekto', 'seekbackward', 'seekforward',
  ]) assert.equal(session.actions.has(action), true, action);

  session.actions.get('play')();
  session.actions.get('pause')();
  session.actions.get('stop')();
  session.actions.get('previoustrack')();
  session.actions.get('nexttrack')();
  session.actions.get('seekto')({ seekTime: 91 });
  session.actions.get('seekbackward')({ seekOffset: 7 });
  session.actions.get('seekforward')({ seekOffset: 12 });

  assert.deepEqual(controller.calls, [
    'play', 'pause', 'pause', 'previous', 'next',
    ['seek', 91], ['seek', 35], ['seek', 54],
  ]);
});

test('routes earbud and system media actions through the mixed queue for YouTube', () => {
  const controller = makeController('youtube');
  const session = makeSession();
  registerMediaSessionHandlers(controller, session);

  session.actions.get('play')();
  session.actions.get('pause')();
  session.actions.get('nexttrack')();
  session.actions.get('previoustrack')();
  session.actions.get('seekto')({ seekTime: 20 });

  assert.deepEqual(controller.calls, [
    'play', 'pause', 'next', 'previous', ['seek', 20],
  ]);
});

test('publishes local track playback state and a valid seek position', () => {
  const controller = makeController();
  const session = makeSession();

  updateMediaSessionPlayback(controller, session);

  assert.equal(session.playbackState, 'playing');
  assert.deepEqual(session.positions.at(-1), {
    duration: 180,
    playbackRate: 1,
    position: 42,
  });

  controller.isPlaying = false;
  controller.time = 200; // Clamp a late timeupdate to the track duration.
  updateMediaSessionPlayback(controller, session);
  assert.equal(session.playbackState, 'paused');
  assert.deepEqual(session.positions.at(-1), {
    duration: 180,
    playbackRate: 1,
    position: 180,
  });
});

test('publishes YouTube queue playback state and clears it when no track remains', () => {
  const controller = makeController('youtube');
  const session = makeSession();

  updateMediaSessionPlayback(controller, session);
  assert.equal(session.playbackState, 'playing');
  assert.deepEqual(session.positions.at(-1), {
    duration: 180,
    playbackRate: 1,
    position: 42,
  });

  controller.current = null;
  updateMediaSessionPlayback(controller, session);
  assert.equal(session.playbackState, 'none');
  assert.equal(session.positions.at(-1), null);
});

test('does not publish a seek position until local playback is loaded', () => {
  const controller = makeController();
  const session = makeSession();
  controller.loaded = false;

  updateMediaSessionPlayback(controller, session);

  assert.equal(session.playbackState, 'playing');
  assert.equal(session.positions.at(-1), null);
});
