# Third-party notices

## AdGuard Browser Extension

- Project: https://github.com/AdguardTeam/AdguardBrowserExtension
- Pinned upstream commit: `f96145b276214fbcdd94e653fb70481ba43cacd0`
- Build target: `firefox-amo` (Firefox Mobile WebExtension)
- Extension ID: `adguardadblocker@adguard.com`
- License: GNU General Public License v3.0 (GPL-3.0)
- The Android workflow checks out this exact upstream commit, builds the Firefox target, and packages its generated files into `android/app/src/main/assets/adguard/`. Generated extension files are not committed to SONORA's repository.
- The GeckoView-specific APK build makes two manifest-only compatibility adjustments: it removes the unsupported `contextMenus` permission (AdGuard's upstream source checks for that API before initializing context menus) and makes `short_name` the literal `AdGuard` because GeckoView's manifest localizer did not resolve that message key in the emulator. The filtering permissions `webRequest` and `webRequestBlocking` remain required and are checked during CI.
- The corresponding source is available at the project URL and pinned commit above.

## GeckoView

- Project: https://mozilla.github.io/geckoview/
- Maven coordinate: `org.mozilla.geckoview:geckoview:163.0.20261127160416`
- License: Mozilla Public License 2.0 (MPL-2.0)
- Source: https://github.com/mozilla/gecko-dev/tree/master/mobile/android/geckoview
- The dependency is retrieved from Mozilla's Maven repository during the Android build.

## Font assets

Bricolage Grotesque and Instrument Sans are distributed under the SIL Open Font License. Their individual notices remain in `assets/fonts/`.
