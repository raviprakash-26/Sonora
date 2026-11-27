// Cover images, generated covers for tracks without one, and colours sampled from artwork.
import { h } from './dom.js';
import { hashString } from '../core/format.js';
import { thumbnail } from '../services/youtube-api.js';

export class Artwork {
  constructor(library) {
    this.library = library;
    this.urls = new Map();
  }

  url(item) {
    if (item.source === 'youtube') return thumbnail(item.id);
    const track = this.library.tracks.get(item.id);
    if (!track?.art) return null;
    if (!this.urls.has(item.id)) this.urls.set(item.id, URL.createObjectURL(track.art));
    return this.urls.get(item.id);
  }

  release(id) {
    if (this.urls.has(id)) URL.revokeObjectURL(this.urls.get(id));
    this.urls.delete(id);
  }

  // A square cover. Without artwork, each track gets its own repeatable pattern of light.
  cover(item, className = 'cover') {
    // YouTube requires thumbnails that start playback to be at least 120 x 70, so they get their own size.
    const el = h('span', { class: item.source === 'youtube' ? `${className} yt` : className, 'aria-hidden': 'true' });
    const url = this.url(item);
    if (url) {
      el.append(h('img', { src: url, alt: '', draggable: 'false', loading: 'lazy', decoding: 'async', onerror: (e) => { e.target.remove(); this.paint(el, item); } }));
    } else this.paint(el, item);
    return el;
  }

  paint(el, item) {
    const hash = hashString(`${item.artist}|${item.album || item.title}`);
    el.classList.add('generated');
    el.style.setProperty('--hue', hash % 360);
    el.style.setProperty('--x', `${20 + ((hash >>> 9) % 60)}%`);
    el.style.setProperty('--y', `${20 + ((hash >>> 17) % 60)}%`);
  }

  // Two vivid colours from the artwork, or from the generated cover.
  async colours(item) {
    const url = this.url(item);
    if (!url) {
      const hue = hashString(`${item.artist}|${item.album || item.title}`) % 360;
      return [`hsl(${hue} 85% 66%)`, `hsl(${(hue + 70) % 360} 80% 60%)`];
    }
    try {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, 32, 32);
      return pickColours(context.getImageData(0, 0, 32, 32).data);
    } catch {
      return null; // the theme's own colours are used instead
    }
  }
}

export function toHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  return [hue, s, l];
}

export function pickColours(pixels) {
  const buckets = Array.from({ length: 12 }, () => ({ weight: 0, x: 0, y: 0, s: 0 }));
  for (let i = 0; i < pixels.length; i += 4) {
    const [hue, s, l] = toHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (s < 0.25 || l < 0.15 || l > 0.9) continue;
    const bucket = buckets[Math.floor(hue / 30) % 12];
    const weight = s * (1 - Math.abs(l - 0.55));
    bucket.weight += weight;
    bucket.x += Math.cos((hue * Math.PI) / 180) * weight;
    bucket.y += Math.sin((hue * Math.PI) / 180) * weight;
    bucket.s += s * weight;
  }
  const ranked = buckets.filter((b) => b.weight > 4).sort((a, b) => b.weight - a.weight);
  if (!ranked.length) return null;
  const colour = (b, lightness) => {
    const hue = Math.round((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360;
    const saturation = Math.round(Math.min(0.92, Math.max(0.6, b.s / b.weight)) * 100);
    return `hsl(${hue} ${saturation}% ${lightness}%)`;
  };
  return [colour(ranked[0], 68), colour(ranked[1] ?? ranked[0], 56)];
}
