// Five-band equaliser settings, for local files only.
export const BANDS = [
  { frequency: 60, type: 'lowshelf', label: '60 Hz' },
  { frequency: 230, type: 'peaking', label: '230 Hz' },
  { frequency: 910, type: 'peaking', label: '910 Hz' },
  { frequency: 3600, type: 'peaking', label: '3.6 kHz' },
  { frequency: 14000, type: 'highshelf', label: '14 kHz' },
];

export const PRESETS = {
  Flat: [0, 0, 0, 0, 0],
  'Bass boost': [7, 4, 0, 0, 0],
  Vocal: [-2, -1, 3, 4, 1],
  'Treble boost': [0, 0, 0, 3, 6],
  'Late night': [-4, -1, 2, 1, -3],
};

export const cleanGains = (gains) => BANDS.map((_, i) => {
  const value = Number(gains?.[i]);
  return Number.isFinite(value) ? Math.max(-12, Math.min(12, value)) : 0;
});

export const presetName = (gains) => Object.keys(PRESETS)
  .find((name) => PRESETS[name].every((v, i) => v === gains[i])) ?? 'Custom';

// Equaliser boosts stack across bands. Attenuate by the sum of positive gains,
// not merely the largest band, to leave enough headroom and avoid clipping.
export const headroom = (gains) => {
  const totalBoost = cleanGains(gains).reduce((sum, gain) => sum + Math.max(0, gain), 0);
  return 10 ** (-totalBoost / 20);
};
