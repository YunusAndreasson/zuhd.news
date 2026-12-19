# Patches

`npm install` applies these through postinstall with `--error-on-fail`. Each
changes native code: a native rebuild is required; a JavaScript-only update
cannot supply it. When the package moves, rebuild the patch against the new
version or drop it once upstream carries the fix.

## `@expo+ui+58.2.0.patch`: Android Back inside a bottom sheet

Adds an optional `onBackPress` to community bottom sheets. The Android adapter
forwards it to the dialog's Android Back dispatcher and key listener, disabling
default back dismissal only while a callback is supplied. Scrim and
downward-swipe dismissal remain unchanged. With no callback, native Back
behavior is unchanged; iOS does not use the callback.

Country rankings and the menu use this to step back a page before dismissing
the sheet. React Native's activity-level BackHandler cannot intercept the
dialog's Back events, and upstream's `shouldDismissOnBackPress: false` swallows
Back without telling JavaScript (expo/expo#50555 asks for the callback).

Metro bundles the package's compiled `build/` files, so the patch changes
`build/community/bottom-sheet/BottomSheet.android.js` beside the `src/` and
`.d.ts` files. The Android autolinking `buildFromSource: ["expo-ui"]` setting
in package.json is required: otherwise Expo uses the prebuilt AAR and ignores
the Kotlin patch.

## `react-native-reanimated+4.7.1.patch`: unparseable animation scale

Backports software-mansion/react-native-reanimated#10824. `getIsReducedMotion`
read the system transition animation scale as a string and parsed it with
`toFloat()`, which throws on a value such as `1,0` or one written in
Arabic-Indic digits: Android crashed at launch. `Settings.Global.getFloat`
falls back to `1` instead. Drop once a Reanimated release includes #10824.

## `react-native-fbsdk-next+13.4.3.patch`: the install report after consent

With auto-init off, the SDK's `activateApp` runs at process start, before
`initializeSDK` has made it deliverable, so its one-time install report fails
the same way on every launch. `initializeSDK` repeats it. Android only: the iOS
build does not link this package.

## expo-widgets 58.0.34 and Daily briefing

The provider supplies per-instance Android bounds, a native launch action, pinning and verified configuration queries. WidgetKit supplies the gallery flag and accessibility size to the initial layout and registers the host’s embedded fonts. Recheck these adapters when upgrading expo-widgets.

Both widgets lay out from one measured frame. WidgetKit's entry views read their own bounds and the reader's text size and pass them to the layout as `widthDp`, `heightDp` and `fontScale`, the names the Android provider already used. A `widgetAccentable` modifier puts the kicker, the mark and the locator globe in the accent group of a tinted Home Screen. On Android a `newsWidgetText` names a role (`kicker`, `headline`, `body`, `figure`, `trailing`), each a text layout the config plugin writes with its own face, tracking and digits; `newsWidgetTint` gives an image a day and a night tint in one render. The two original text layouts stay for a layout stored by an earlier version.

The native news refresh passes `location`, `day` and `place` through and attaches a locator globe the app has already drawn for that place (`news-seal-v1-{longitude}-{latitude}.png` in the widgets directory). Keep that name in step with `sealName` in `lib/news-widget-images.tsx`. A failed fetch over a saved edition shows nothing; Android retries twice before waiting for the next launcher update. A tall Daily briefing reads the newest three headlines from the news widget's store as `env.headlines`.

Android sets widget text itself. A launcher inflates a widget in a restricted context, which never loads an app's bundled fonts, so a `TextView` there is always Roboto. `typesetNewsText` lays a `newsWidgetText` with a `width` out in Source Sans in the app's process and sends the result as an alpha bitmap, tinted by the launcher with the day and night pair, so a change of theme needs no new render. The words stay in the image's content description. The text is set against the edge the system's language reads from, not the app's: the launcher lays the rows out by the system's. For the same reason the layouts use spacers, not unequal start and end padding, which Glance turns by the app's language. A text without a `width`, Android before 8 and any failure fall back to the `TextView`. Keep the faces, tracking and leading there in step with `WIDGET_TYPE` in `constants/paper.ts`: the frame is measured from those.

On Android 15 and later `WidgetsUpdater.publishPreview` hands the widget picker a real render of the reader's own edition (`setWidgetPreview`), once a day at most, again after an app update, and for the briefing when the theme has changed. Earlier versions and a fresh install show the preview layouts in `assets/widget/`, and before Android 12 the preview image.

The Daily briefing draws no photograph. Its art is `briefingGlobe` in `lib/news-widget-images.tsx`: the day's story places as dots on a globe turned to where most of them are, baked as an alpha mask (`briefing-globe-v1-…png`) and passed as the `globe` prop, which both layouts ink like their text. The gallery example and the Android preview layout use `assets/widget/sample-globe.png`, drawn by `scripts/generate-widget-art.mjs` to the same recipe.

Regenerate with `npx patch-package expo-widgets --exclude '^android/(build|\.cxx)/|^bundle/build/|package\.json$'`: without the exclusions a local Android build's outputs land in the patch.

The briefing footer uses a non-exported Android activity with no visible UI. It sends a request to the mounted player or opens the dated link on a cold launch. On iOS 17 and later the config plugin adds a WidgetKit button and includes the same AudioPlaybackIntent in both targets. The native module allows one claim of a pending request while the app mounts. The player rechecks the recording before playback. Test both launch states and a replaced recording when updating the widget library.
