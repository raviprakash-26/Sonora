// Tiny DOM helpers. All text goes in as text nodes, never as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

export const $ = (selector) => document.querySelector(selector);

const ICONS = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<path d="M8 5h3v14H8zM14 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 6l9 6-9 6z" fill="currentColor"/><path d="M18 6v12"/>',
  prev: '<path d="M18 6l-9 6 9 6z" fill="currentColor"/><path d="M6 6v12"/>',
  shuffle: '<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c1.7 0 2.8-1.1 3.700-2.600M13.500 9.200C14.300 8 15.400 7 17 7h3M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500"/>',
  repeat: '<path d="M5 12v-1a4 4 0 0 1 4-4h10M16 4l3 3-3 3M19 12v1a4 4 0 0 1-4 4H5M8 20l-3-3 3-3"/>',
  heart: '<path d="M12 19.500S4.500 15.200 4.500 9.600A4.100 4.100 0 0 1 12 7.300a4.100 4.100 0 0 1 7.500 2.300c0 5.600-7.500 9.900-7.500 9.900z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<path d="M5.500 12h.01M12 12h.01M18.500 12h.01" stroke-width="2.800"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4 4"/>',
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="17.500" cy="16" r="2.500"/>',
  video: '<rect x="3" y="6" width="18" height="12" rx="3.500"/><path d="m10.500 9.500 4 2.500-4 2.500z" fill="currentColor"/>',
  list: '<path d="M4 6.500h16M4 12h10M4 17.500h10M17.500 14v6M14.500 17h6"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  volume: '<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>',
  mute: '<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4zM16 9.500l5 5M21 9.500l-5 5"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  shrink: '<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  moon: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
  lyrics: '<path d="M4 6h16M4 10.500h11M4 15h16M4 19.500h8"/>',
  upload: '<path d="M12 15V4M7.500 8.500 12 4l4.500 4.500M4.500 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/>',
};

export function icon(name) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  // Static markup from the table above only.
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

export const iconButton = (name, label, onclick, extra = '') =>
  h('button', { type: 'button', class: `icon-button ${extra}`.trim(), 'aria-label': label, title: label, onclick }, icon(name));

export function setButton(button, name, label) {
  if (button.dataset.icon !== name) {
    button.dataset.icon = name;
    button.replaceChildren(icon(name));
  }
  button.setAttribute('aria-label', label);
  button.title = label;
}

let toastTimer;
export function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), Math.max(3500, message.length * 60));
}

// A small popup menu. It is positioned inside the main column so it never covers the video player.
export function openMenu(anchor, entries) {
  closeMenu();
  const menu = h('div', { class: 'menu', role: 'menu' }, entries.map((entry) => entry.heading
    ? h('p', { class: 'menu-heading' }, entry.heading)
    : h('button', { type: 'button', role: 'menuitem', class: entry.danger ? 'danger' : '', onclick: () => { closeMenu(); entry.run(); } }, entry.label)));
  document.body.append(menu);

  const a = anchor.getBoundingClientRect();
  const bounds = (anchor.closest('main, .stage') ?? document.body).getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: height } = menu;
  menu.style.left = `${Math.max(bounds.left + 8, Math.min(a.right - w, bounds.right - w - 8))}px`;
  const below = a.bottom + 6;
  if (anchor.closest('.stage')) {
    // The video sits above these buttons, so only ever open downwards.
    menu.style.top = `${below}px`;
    menu.style.maxHeight = `${Math.max(96, innerHeight - below - 8)}px`;
  } else {
    const top = below + height > innerHeight - 8 ? Math.max(bounds.top + 8, a.top - height - 6) : below;
    menu.style.top = `${top}px`;
    menu.style.maxHeight = `${innerHeight - top - 8}px`;
    const video = $('#screen[data-mode="video"]')?.getBoundingClientRect();
    const left = parseFloat(menu.style.left);
    if (video?.width && left < video.right && left + w > video.left && top < video.bottom + 4) {
      menu.style.top = `${video.bottom + 4}px`;
      menu.style.maxHeight = `${Math.max(96, innerHeight - video.bottom - 12)}px`;
    }
  }

  const away = (e) => { if (!menu.contains(e.target)) closeMenu(); };
  const key = (e) => {
    const items = [...menu.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { closeMenu(); anchor.focus(); }
    else if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length]?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const scroll = (e) => { if (!menu.contains(e.target)) closeMenu(); };
  setTimeout(() => document.addEventListener('pointerdown', away));
  document.addEventListener('keydown', key, true);
  document.addEventListener('scroll', scroll, true);
  menu.cleanup = () => {
    document.removeEventListener('pointerdown', away);
    document.removeEventListener('keydown', key, true);
    document.removeEventListener('scroll', scroll, true);
  };
  menu.querySelector('button')?.focus({ preventScroll: true });
}

export function closeMenu() {
  const menu = $('.menu');
  menu?.cleanup?.();
  menu?.remove();
}
