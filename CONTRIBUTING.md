# Contributing

Bug reports, themes and fixes are welcome.

## Set up

```bash
npm start   # http://localhost:5173
npm test    # unit tests
```

## Ground rules

- Plain JavaScript modules, no build step, no runtime dependencies. Discuss in an issue before adding either.
- Build the page with the `h()` helper in `src/ui/dom.js`. Never put file tags or YouTube text into `innerHTML`.
- Keep YouTube within its policies: official player and APIs only, player visible and unobstructed, no background playback, no downloading or stream extraction. See the table in the README.
- Never commit API keys, client IDs or copyrighted music.
- Logic that does not need the page belongs in `src/core/`, with a test.
- Check your change with a keyboard, at phone width and in the Daylight theme.

## Add a theme

1. Copy a block in `styles/themes.css` and change its name and colours.
2. Add it to `THEMES` in `src/ui/views/settings.js`.
3. Check that text stays readable, then attach a screenshot to your pull request.
