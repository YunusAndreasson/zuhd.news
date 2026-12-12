import { memo, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { RADIUS, SPACING } from '../constants/theme';
import { useTheme } from '../hooks/useTheme';
import { afterwards } from '../lib/afterwards';
import { Pressable, Text } from './primitives';
import { SheetScrollView } from './SheetContent';
import { type BaseSheetProps, SheetLayout } from './SheetLayout';

export const NotificationPrimerSheet = memo(function NotificationPrimerSheet({
  sheetRef,
  bottomInset,
  onDismiss,
  onContinue,
}: BaseSheetProps & { onContinue: () => Promise<void> }) {
  const { colors } = useTheme();
  const busy = useRef(false);
  const heading = useRef<React.ComponentRef<typeof View>>(null);
  const focusHeading = () => {
    if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
  };
  return (
    <SheetLayout sheetRef={sheetRef} onDismiss={onDismiss} handle={<View />}>
      <SheetScrollView bottomInset={bottomInset} contentContainerStyle={styles.content}>
        <View ref={heading} accessible accessibilityRole="header" onLayout={focusHeading}>
          <Text variant="title" tone="emphasis" maxFontSizeMultiplier={0}>
            News alerts
          </Text>
        </View>
        <Text variant="body" maxFontSizeMultiplier={0}>
          One alert per audio briefing, plus breaking news.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue"
          accessibilityHint="Asks the system for notification permission"
          style={[styles.button, { backgroundColor: colors.textEmphasis }]}
          onPress={async () => {
            if (busy.current) return;
            busy.current = true;
            await afterwards(onContinue, () => {
              busy.current = false;
              sheetRef.current?.dismiss();
            });
          }}
        >
          <Text variant="body" tone="inverse" maxFontSizeMultiplier={0}>
            Continue
          </Text>
        </Pressable>
      </SheetScrollView>
    </SheetLayout>
  );
});
const styles = StyleSheet.create({
  content: { gap: SPACING.sm, paddingTop: SPACING.lg },
  button: {
    minHeight: SPACING.xxl,
    marginTop: SPACING.sm,
    borderRadius: RADIUS.floating,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
