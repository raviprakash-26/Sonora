// Plain lyrics, or time-stamped LRC text such as "[01:12.50] line".
const STAMP = /\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/y;

export function parseLyrics(text) {
  const rows = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const timed = [];
  let offset = 0;
  for (const row of rows) {
    const shift = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(row);
    if (shift) { offset = Number(shift[1]) / 1000; continue; }
    const line = row.trim();
    const times = [];
    let end = 0;
    STAMP.lastIndex = 0;
    for (let m = STAMP.exec(line); m; m = STAMP.exec(line)) {
      times.push(Number(m[1]) * 60 + Number(m[2]) + Number(`0.${m[3] ?? 0}`));
      end = STAMP.lastIndex;
    }
    const words = line.slice(end).trim();
    times.forEach((time) => timed.push({ time, text: words }));
  }
  if (timed.length) {
    // A positive offset means the words should appear earlier.
    timed.forEach((l) => { l.time = Math.max(0, l.time - offset); });
    return { synced: true, lines: timed.sort((a, b) => a.time - b.time) };
  }
  const plain = rows.join('\n').trim();
  return { synced: false, lines: plain ? plain.split('\n').map((t) => ({ time: null, text: t.trim() })) : [] };
}

// Index of the line being sung at `time`, or -1 before the first one.
export function activeLine(lines, time) {
  let found = -1;
  for (let i = 0; i < lines.length && lines[i].time <= time; i++) found = i;
  return found;
}
