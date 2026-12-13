# Patches

`npm install` applies these through postinstall with `--error-on-fail`. Each
changes native code: a native rebuild is required; a JavaScript-only update
cannot supply it. When the package moves, rebuild the patch against the new
version or drop it once upstream carries the fix.

## `@expo+ui+58.1.0.patch`: Android Back inside a bottom sheet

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

## expo-widgets 58.0.31 and Daily briefing

The provider supplies per-instance Android bounds, a native launch action, pinning and verified configuration queries. WidgetKit supplies the gallery flag and accessibility size to the initial layout and registers the host’s embedded fonts. Recheck these adapters when upgrading expo-widgets.

The briefing footer uses a non-exported Android activity with no visible UI. It sends a request to the mounted player or opens the dated link on a cold launch. On iOS 17 and later the config plugin adds a WidgetKit button and includes the same AudioPlaybackIntent in both targets. The native module allows one claim of a pending request while the app mounts. The player rechecks the recording before playback. Test both launch states and a replaced recording when updating the widget library.
