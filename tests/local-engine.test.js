import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalEngine } from '../src/players/local-engine.js';

class FakeAudio extends EventTarget {
  constructor() {
    super();
    this.preload = '';
    this.paused = true;
    this.ended = false;
    this.currentTime = 0;
    this.duration = 120;
    this.volume = 1;
    this.muted = false;
    this.playbackRate = 1;
    this.src = '';
    this.playCalls = 0;
    this.loadCalls = 0;
  }
  async play() { this.playCalls++; this.paused = false; }
  pause() { this.paused = true; }
  removeAttribute(name) { if (name === 'src') this.src = ''; }
  load() { this.loadCalls++; }
}

class FakeNode {
  constructor() {
    this.gain = { value: 1 };
    this.frequency = { value: 0 };
    this.Q = { value: 1 };
    this.fftSize = 0;
    this.smoothingTimeConstant = 0;
    this.frequencyBinCount = 128;
  }
  connect() { return this; }
  disconnect() {}
}

class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.destination = new FakeNode();
    FakeAudioContext.instances++;
  }
  createAnalyser() { return new FakeNode(); }
  createGain() { return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createMediaElementSource() { return new FakeNode(); }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
}
FakeAudioContext.instances = 0;

function installAudioMocks(t) {
  const oldAudio = globalThis.Audio;
  const oldContext = globalThis.AudioContext;
  globalThis.Audio = FakeAudio;
  globalThis.AudioContext = FakeAudioContext;
  FakeAudioContext.instances = 0;
  t.after(() => {
    globalThis.Audio = oldAudio;
    if (oldContext === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = oldContext;
  });
}

const events = {
  state() {},
  error(_engine, message) { throw new Error(message); },
};

test('Flat local playback bypasses Web Audio completely', async (t) => {
  installAudioMocks(t);
  const engine = new LocalEngine(async () => null, events);
  engine.url = 'blob:track';
  engine.audio.src = engine.url;

  await engine.play();

  assert.equal(FakeAudioContext.instances, 0);
  assert.equal(engine.audio.playCalls, 1);
  assert.equal(engine.audio.paused, false);
});

test('a non-flat EQ preset enables the processing graph', async (t) => {
  installAudioMocks(t);
  const engine = new LocalEngine(async () => null, events);

  engine.setEqualizer([7, 4, 0, 0, 0]);

  assert.equal(FakeAudioContext.instances, 1);
  assert.ok(engine.analyser);
  assert.ok(engine.sourceNode);
  assert.ok(engine.context);
});

test('returning to Flat restores a fresh native audio element at the same position', async (t) => {
  installAudioMocks(t);
  const engine = new LocalEngine(async () => null, events);
  engine.url = 'blob:track';
  engine.audio.src = engine.url;
  engine.audio.currentTime = 24;
  engine.audio.paused = false;
  engine.setEqualizer([7, 4, 0, 0, 0]);

  const processedAudio = engine.audio;
  engine.setEqualizer([0, 0, 0, 0, 0]);

  assert.notEqual(engine.audio, processedAudio);
  assert.equal(engine.audio.src, 'blob:track');
  assert.equal(engine.audio.currentTime, 24);
  assert.equal(engine.context, null);
  assert.equal(engine.analyser, null);
  assert.equal(engine.audio.paused, false);
  assert.equal(engine.audio.playCalls, 1);
});
