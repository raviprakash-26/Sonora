# Third-party notices

## AdGuard Browser Extension

- Project: https://github.com/AdguardTeam/AdguardBrowserExtension
- Pinned upstream commit: `f96145b276214fbcdd94e653fb70481ba43cacd0`
- Build target: `firefox-amo` (Firefox Mobile WebExtension)
- Extension ID: `adguardadblocker@adguard.com`
- License: GNU General Public License v3.0 (GPL-3.0)
- The Android workflow checks out this exact upstream commit, builds the Firefox target, and packages its generated files into `android/app/src/main/assets/adguard/`. Generated extension files are not committed to SONORA's repository.
- The GeckoView-specific build removes the unsupported `contextMenus` permission, makes `short_name` the literal `AdGuard`, adds the `geckoViewAddons` and `nativeMessaging` permissions for Android-host native messaging, and increments the bundled extension version so an already-installed built-in add-on is refreshed.
- The SONORA build skips only AdGuard's optional first-run onboarding tab because the app embeds one GeckoView tab and does not create browser tabs for `browser.tabs.create()`. The subsequent default-filter installation and `engine.start()` calls remain intact. After engine startup, AdGuard reports its active rule count and filtering-enabled state to the Android host via `runtime.sendNativeMessage`.
- The corresponding source is available at the project URL and pinned commit above.

## GeckoView

- Project: https://mozilla.github.io/geckoview/
- Maven coordinate: `org.mozilla.geckoview:geckoview:163.0.20261127160416`
- License: Mozilla Public License 2.0 (MPL-2.0)
- Source: https://github.com/mozilla/gecko-dev/tree/master/mobile/android/geckoview
- The dependency is retrieved from Mozilla's Maven repository during the Android build.

## Font assets

Bricolage Grotesque and Instrument Sans are distributed under the SIL Open Font License. Their individual notices remain in `assets/fonts/`.
