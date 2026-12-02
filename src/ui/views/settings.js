import { h, toast } from '../dom.js';
import { CONFIG } from '../../config.js';
import * as auth from '../../services/google-auth.js';
import { plural } from '../../core/format.js';
import { BANDS, PRESETS, cleanGains, presetName } from '../../core/equalizer.js';

export const THEMES = [
  ['dusk', 'Dusk'], ['reef', 'Reef'], ['ember', 'Ember'], ['graphite', 'Graphite'], ['daylight', 'Daylight'],
];

const external = (href, label) => h('a', { href, target: '_blank', rel: 'noopener' }, label);

function slider(app, key, label, min, max, unit) {
  const output = h('output', {}, `${app.settings[key]}${unit}`);
  return h('label', { class: 'slider' }, h('span', {}, label),
    h('input', { type: 'range', min, max, value: app.settings[key], oninput: (e) => {
      app.setSetting(key, Number(e.target.value));
      output.textContent = `${e.target.value}${unit}`;
    } }),
    output);
}

function equalizer(app) {
  const gains = cleanGains(app.settings.eq);
  const decibels = (v) => `${v > 0 ? '+' : ''}${v} dB`;
  const custom = h('option', { value: 'Custom', disabled: true }, 'Custom');
  const preset = h('select', { 'data-focus': 'eq-preset', onchange: (e) => { app.setSetting('eq', [...PRESETS[e.target.value]]); app.render(); } },
    Object.keys(PRESETS).map((name) => h('option', { value: name }, name)), custom);
  preset.value = presetName(gains);
  return h('section', { class: 'panel' },
    h('h2', {}, 'Equaliser'),
    h('p', {}, 'Changes the sound of your own files. YouTube audio is left as it is.'),
    h('label', { class: 'switch' }, 'Preset', preset),
    BANDS.map((band, i) => {
      const output = h('output', {}, decibels(gains[i]));
      return h('label', { class: 'slider' }, h('span', {}, band.label),
        h('input', { type: 'range', min: -12, max: 12, step: 1, value: String(gains[i]), 'data-focus': `eq:${i}`, oninput: (e) => {
          gains[i] = Number(e.target.value);
          output.textContent = decibels(gains[i]);
          app.setSetting('eq', [...gains]);
          preset.value = presetName(gains);
        } }),
        output);
    }));
}

function secretField(app, key, label, placeholder, saved) {
  return h('form', { class: 'field', onsubmit: (e) => {
    e.preventDefault();
    app.setSetting(key, new FormData(e.target).get(key).trim());
    toast(saved);
    app.render();
  } },
  h('label', { for: key }, label),
  h('div', { class: 'inline-form' },
    h('input', { id: key, name: key, type: 'text', autocomplete: 'off', spellcheck: 'false', value: app.settings[key], placeholder, 'data-focus': key }),
    h('button', { type: 'submit', class: 'button' }, 'Save')));
}

function account(app) {
  const state = app.account;
  if (!auth.getToken()) {
    return [h('button', { type: 'button', class: 'button primary', disabled: !app.settings.clientId, onclick: () => app.connectAccount() }, 'Connect Google account'),
      !app.settings.clientId && h('p', { class: 'hint' }, 'Save an OAuth client ID first.')];
  }
  return [
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'button primary', onclick: () => app.importLiked() }, 'Import liked music'),
      h('button', { type: 'button', class: 'button', onclick: () => { auth.signOut(); app.account = {}; app.render(); } }, 'Disconnect')),
    state.error && h('p', { class: 'hint', role: 'alert' }, state.error),
    state.busy && h('p', { class: 'hint loading', role: 'status' }, state.busy),
    state.playlists && (state.playlists.length
      ? h('ul', { class: 'account-lists' }, state.playlists.map((p) => h('li', {},
        h('span', { class: 'row-text' }, h('span', { class: 'row-title' }, p.name), h('span', { class: 'row-artist' }, plural(p.count, 'video'))),
        h('button', { type: 'button', class: 'button', 'data-focus': `import:${p.id}`, onclick: () => app.importPlaylist(p.id, p.name) }, 'Import'))))
      : h('p', { class: 'hint' }, 'This account has no playlists yet.')),
  ];
}

export function settingsView(app) {
  return [
    h('header', { class: 'view-head' }, h('h1', {}, 'Settings')),

    h('section', { class: 'panel' },
      h('h2', {}, 'Theme'),
      h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Theme' }, THEMES.map(([id, name]) =>
        h('button', { type: 'button', role: 'radio', 'aria-checked': String(app.settings.theme === id), class: 'swatch', 'data-theme': id, 'data-focus': `theme:${id}`,
          onclick: () => { app.setSetting('theme', id); app.render(); } },
        h('span', { class: 'swatch-light', 'aria-hidden': 'true' }), name))),
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', checked: app.settings.artworkColor, 'data-focus': 'artwork-colour', onchange: (e) => app.setSetting('artworkColor', e.target.checked) }),
        'Colour the glow from the cover art'),
      slider(app, 'glow', 'Glow', 0, 100, '%'),
      slider(app, 'blur', 'Glass blur', 0, 48, 'px')),

    equalizer(app),

    h('section', { class: 'panel' },
      h('h2', {}, 'Background playback'),
      h('p', {}, 'Keep YouTube and YouTube Music playing when you switch apps or lock your screen. Android power management and changes to YouTube may still interrupt playback on some devices.'),
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', checked: app.settings.backgroundPlayback, 'data-focus': 'background-playback', onchange: (e) => app.setSetting('backgroundPlayback', e.target.checked) }),
        'Allow YouTube audio in the background')),

    // A site with a search relay needs no key, so the field is not shown at all.
    !CONFIG.searchRelay && h('section', { class: 'panel' },
      h('h2', {}, 'YouTube search'),
      h('p', {}, 'Create a free key in the ', external('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'Google Cloud console'),
        ': enable YouTube Data API v3, then create an API key and restrict it to this site’s address. The default allowance is 100 searches a day.'),
      secretField(app, 'apiKey', 'API key', 'Paste your API key', 'API key saved')),

    h('section', { class: 'panel' },
      h('h2', {}, 'Your YouTube and YouTube Music account'),
      h('p', {}, 'Import your playlists and liked music, with read-only access. In a Google Cloud project, create an OAuth client ID of type “Web application” and add ',
        h('code', {}, location.origin), ' as an authorised JavaScript origin.'),
      secretField(app, 'clientId', 'OAuth client ID', '1234-abc.apps.googleusercontent.com', 'Client ID saved'),
      account(app)),

    h('section', { class: 'panel' },
      h('h2', {}, 'Keyboard'),
      h('dl', { class: 'keys' }, [
        ['Space', 'Play or pause'], ['← →', 'Back or forward 5 seconds'], ['Shift ← →', 'Previous or next track'],
        ['↑ ↓', 'Volume'], ['M', 'Mute'], ['T', 'Large player'], ['/', 'Search'],
      ].map(([key, what]) => h('div', {}, h('dt', {}, h('kbd', {}, key)), h('dd', {}, what))))),

    h('section', { class: 'panel' },
      h('h2', {}, 'Privacy and YouTube'),
      h('p', {}, CONFIG.searchRelay
        ? 'Your files and playlists stay in this browser. YouTube searches and link details go through this site’s search relay. '
        : 'Your files, playlists and keys stay in this browser. Sonora has no server of its own. ',
      'There is no tracking. Videos play in YouTube’s own player, which may show ads. Background playback can be enabled above; YouTube or Android may still restrict it.'),
      h('p', {}, 'Using YouTube features means you agree to the ', external('https://www.youtube.com/t/terms', 'YouTube Terms of Service'),
        '. See the ', external('https://policies.google.com/privacy', 'Google Privacy Policy'),
        '. You can remove this app’s access on your ', external('https://myaccount.google.com/permissions', 'Google permissions page'), '.')),
  ];
}
