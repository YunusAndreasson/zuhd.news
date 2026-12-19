import { BottomSheetModal, type BottomSheetProps } from '@expo/ui/community/bottom-sheet';
import { memo, type ReactNode, useCallback, useMemo } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IS_ANDROID } from '../constants/platform';
import { LAYOUT, SPACING } from '../constants/theme';
import { useKeyboardTop } from '../hooks/useKeyboardTop';
import { useTheme } from '../hooks/useTheme';
import { SheetHandle } from './SheetHandle';

/** The three wiring props every bottom sheet receives from the HomeScreen
 *  orchestrator: its modal ref, the safe-area bottom inset for content
 *  padding, and a dismiss callback. Concrete sheets extend this with their own
 *  payload-specific props so the wiring contract is declared once rather than
 *  re-typed in every sheet.
 *
 *  There is no `renderBackdrop` any more: the sheet is a real platform sheet,
 *  so the scrim is the system's (SwiftUI's on iOS, Material3's on Android) and
 *  a JS backdrop has nothing to render into. */
export interface BaseSheetProps {
  sheetRef: React.RefObject<BottomSheetMethodsRef | null>;
  bottomInset: number;
  onDismiss: () => void;
}

/** The imperative surface the orchestrator drives (`present`/`dismiss`).
 *  `@expo/ui` models this as `BottomSheetMethods`; naming it once here keeps
 *  every `useRef<…>` in the app off the library's own type path. */
export type BottomSheetMethodsRef = BottomSheetModal;

type OmittedModalProps = 'ref' | 'enablePanDownToClose' | 'backgroundStyle' | 'handleComponent';

interface SheetLayoutProps extends Omit<BottomSheetProps, OmittedModalProps> {
  sheetRef: React.RefObject<BottomSheetMethodsRef | null>;
  handleTitle?: string;
  /** Replaces the default titled handle. An element, so a sheet that changes
   *  its title or its back button re-renders the handle in place: it was a
   *  component type, rebuilt whenever its inputs changed, and every rebuild
   *  remounted the handle — a page change took a screen reader's focus off
   *  the back button it had just pressed. Rendered as the sheet's first
   *  child, not as `handleComponent` — see the note on the render below. */
  handle?: ReactNode;
  /** The sheet holds a text field. On Android the keyboard pushes a platform
   *  sheet up whole, so its cap becomes the room above the keyboard. */
  avoidKeyboard?: boolean;
  /** Hold a content-sized sheet at its ceiling whatever it shows. For a sheet
   *  of pages: a platform sheet resizes in one frame, so pages of different
   *  heights made the whole sheet jump at every change of page. */
  fill?: boolean;
}

export const SheetLayout = memo(function SheetLayout({
  sheetRef,
  handleTitle,
  handle,
  avoidKeyboard = false,
  fill = false,
  children,
  enableDynamicSizing = true,
  onBackPress,
  ...rest
}: SheetLayoutProps) {
  const dismiss = useCallback(() => sheetRef.current?.dismiss(), [sheetRef]);
  const { sheetStyles } = useTheme();
  const { height } = useWindowDimensions();
  const keyboardTop = useKeyboardTop(avoidKeyboard);
  const { left, right, top: topInset } = useSafeAreaInsets();
  // A content-sized sheet needs a ceiling, and the native side cannot give it
  // one. `enableDynamicSizing` with no `snapPoints` puts the library in
  // `fitToContents`, which measures the RN content's *natural* height and makes
  // the sheet that tall — so a long page (About, privacy, contact) grows past
  // the window and pushes its own handle, title and back chevron off the top of
  // the screen, leaving prose running under the status bar with no way back.
  //
  // gorhom's `maxDynamicContentSize` used to cap this. It was dropped on the
  // reasoning that iOS bounds a fitted detent itself and Android's partial
  // state is a fixed ~50%; the second half is only true for a sheet that is
  // *not* fit-to-content, so on Android nothing bounded it at all. The cap is
  // back, applied here rather than passed down, because only this component
  // knows which sizing mode the sheet is in.
  //
  // Fixed-snap sheets must NOT get the wrapper: they are handed a bounded
  // column already, and `SheetScrollView`'s `flexShrink: 1` fits the content to
  // it. Capping those at 70% would leave dead space inside an 85% sheet.
  //
  // **With the keyboard up, the cap is the room above it** (2026-10-03).
  // Android lifts the sheet by the keyboard's height, and a sheet 85% of the
  // window tall on top of a keyboard 35% tall put its first 20% past the top
  // of the screen: any search with more than a handful of results pushed the
  // search field, the title and the back chevron off the screen, with the
  // reader still typing into a field they could no longer see.
  const fitToContents = enableDynamicSizing && !(rest.snapPoints && rest.snapPoints.length > 0);
  const capStyle = useMemo(() => {
    const cap = Math.round(height * LAYOUT.sheetMaxFraction);
    const room = keyboardTop === null ? cap : Math.round(keyboardTop - topInset - SPACING.sm);
    const ceiling = Math.max(0, Math.min(cap, room));
    return fill ? { height: ceiling } : [styles.fitted, { maxHeight: ceiling }];
  }, [height, keyboardTop, topInset, fill]);
  // `handleComponent` is deliberately pinned to `null` and our handle rendered
  // as ordinary content instead. Native sheets do not render a custom handle —
  // `@expo/ui` only reads null-vs-non-null off that prop to decide whether to
  // show the platform's own drag indicator. Passing `SheetHandle` there would
  // silently drop the sheet's title *and* the back chevron that multi-page
  // sheets navigate with. Rendering it as the first child keeps both, and
  // keeps `SheetHandle`'s own indicator as the one the user drags — so the
  // sheet looks exactly as it did, with the platform indicator suppressed
  // rather than stacked on top of ours.
  //
  // The content sits in its own `GestureHandlerRootView`. On Android a
  // platform sheet is a dialog window, and `@expo/ui` hosts the React content
  // under a view that is a React `RootView`; gesture handler stops looking for
  // its root at any `RootView`, exactly as it does for RN's own `Modal`. With
  // no root inside, every gesture in a sheet — the menu's swipe back, Saved's
  // swipe to remove, a chart's scrub — was never recognised on Android. On
  // iOS the extra root is inert. It takes the flex rule `SheetScrollView`
  // documents: shrink-to-fit when the sheet is content-sized, fill when the
  // sheet has fixed stops.
  return (
    <BottomSheetModal
      ref={sheetRef}
      enablePanDownToClose
      enableDynamicSizing={enableDynamicSizing}
      backgroundStyle={sheetStyles.bg}
      handleComponent={null}
      onBackPress={onBackPress}
      {...rest}
    >
      <GestureHandlerRootView
        // VoiceOver needs a native ancestor to receive Escape from a focused child.
        collapsable={false}
        onAccessibilityEscape={onBackPress ?? dismiss}
        style={[
          sheetStyles.bg,
          fitToContents ? capStyle : styles.fill,
          IS_ANDROID && fitToContents && styles.androidFittedColumn,
          { paddingLeft: left, paddingRight: right },
        ]}
      >
        {handle ?? <SheetHandle title={handleTitle} />}
        {children}
      </GestureHandlerRootView>
    </BottomSheetModal>
  );
});

const styles = StyleSheet.create({
  // Expo's Android fit-to-contents host takes the window width and Compose
  // centres it inside Material 3's narrower BottomSheetDefaults.SheetMaxWidth.
  androidFittedColumn: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  // Content-sized: the natural height, capped. `flex: 1` would measure the
  // content as zero and collapse the sheet.
  fitted: { flexShrink: 1 },
  fill: { flex: 1 },
});
