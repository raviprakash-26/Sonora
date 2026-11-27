// The play queue. Pure logic, no DOM, so it can be unit tested.
let counter = 0;
const newUid = () => `q${Date.now().toString(36)}${(counter++).toString(36)}`;

function shuffled(list, random) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class Queue {
  constructor(random = Math.random) {
    this.random = random;
    this.entries = [];   // in play order: { uid, order, item }
    this.index = -1;
    this.shuffle = false;
    this.repeat = 'off'; // 'off' | 'all' | 'one'
    this.nextOrder = 0;
  }

  get current() { return this.entries[this.index] ?? null; }
  get upcoming() { return this.entries.slice(this.index + 1); }

  wrap(item) { return { uid: newUid(), order: this.nextOrder++, item }; }

  replace(items, startIndex = 0) {
    this.entries = items.map((item) => this.wrap(item));
    this.index = this.entries.length ? Math.max(0, Math.min(startIndex, this.entries.length - 1)) : -1;
    if (this.shuffle) this.mix();
    return this.current;
  }

  add(items) {
    this.entries.push(...items.map((item) => this.wrap(item)));
    if (this.index < 0 && this.entries.length) this.index = 0;
  }

  playNext(item) {
    const entry = this.wrap(item);
    // Give it an original position just after the current one, so unshuffling keeps it nearby.
    if (this.current) entry.order = this.current.order + 0.5 + this.nextOrder * 1e-9;
    this.entries.splice(this.index + 1, 0, entry);
    if (this.index < 0) this.index = 0;
    return entry;
  }

  jump(uid) {
    const i = this.entries.findIndex((e) => e.uid === uid);
    if (i >= 0) this.index = i;
    return i >= 0 ? this.current : null;
  }

  remove(uid) {
    const i = this.entries.findIndex((e) => e.uid === uid);
    if (i < 0) return false;
    const wasCurrent = i === this.index;
    this.entries.splice(i, 1);
    if (i < this.index) this.index--;
    if (this.index >= this.entries.length) this.index = this.entries.length - 1;
    return wasCurrent;
  }

  clearUpcoming() { this.entries.length = this.index + 1; }

  // auto = the track ended by itself (repeat-one applies); otherwise the person pressed Next.
  next({ auto = false } = {}) {
    if (!this.current) return null;
    if (auto && this.repeat === 'one') return this.current;
    if (this.index < this.entries.length - 1) this.index++;
    else if (this.repeat !== 'off') this.index = 0;
    else return null;
    return this.current;
  }

  previous() {
    if (!this.current) return null;
    if (this.index > 0) this.index--;
    else if (this.repeat === 'all') this.index = this.entries.length - 1;
    return this.current;
  }

  mix() {
    const current = this.current;
    const rest = this.entries.filter((e) => e !== current);
    this.entries = current ? [current, ...shuffled(rest, this.random)] : shuffled(rest, this.random);
    this.index = this.entries.length ? 0 : -1;
  }

  setShuffle(on) {
    this.shuffle = Boolean(on);
    if (this.shuffle) return this.mix();
    const current = this.current;
    this.entries.sort((a, b) => a.order - b.order);
    this.index = current ? this.entries.indexOf(current) : -1;
  }

  cycleRepeat() {
    this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat];
    return this.repeat;
  }

  toJSON() {
    const { entries, index, shuffle, repeat, nextOrder } = this;
    return { entries, index, shuffle, repeat, nextOrder };
  }

  restore(data) {
    if (!data || !Array.isArray(data.entries)) return;
    this.entries = data.entries.filter((e) => e && e.uid && e.item);
    this.index = this.entries.length ? Math.max(0, Math.min(data.index ?? 0, this.entries.length - 1)) : -1;
    this.shuffle = Boolean(data.shuffle);
    this.repeat = ['off', 'all', 'one'].includes(data.repeat) ? data.repeat : 'off';
    this.nextOrder = data.nextOrder ?? this.entries.length;
  }
}
