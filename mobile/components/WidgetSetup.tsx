import { useEffect, useState } from 'react';
import { Image, Linking, Platform, StyleSheet, View } from 'react-native';
import { ANALYTICS_EVENTS } from '../constants/analytics';
import { SPACING } from '../constants/theme';
import { useTheme } from '../hooks/useTheme';
import { analytics } from '../lib/analytics';
import {
  canPinWidget,
  currentWidgetEdition,
  observeWidget,
  pinWidget,
  setWidgetWallpaper,
  widgetPreview,
  widgetWallpaper,
} from '../lib/widget-store';
import { MenuRow } from './MenuRow';
import { Icon, Pressable, Text } from './primitives';
import { Spark } from './Spark';

export function WidgetSetup({ done }: { done: () => void }) {
  const { colors } = useTheme();
  const [guide, setGuide] = useState(false);
  const [wallpaper, setWallpaper] = useState(widgetWallpaper);
  const ios = Platform.OS === 'ios',
    pin = !ios && canPinWidget();
  const face = widgetPreview(),
    e = currentWidgetEdition();
  const points = e?.close?.observations;
  const baseline = points?.[0]?.value;
  useEffect(() => {
    void analytics.track(ANALYTICS_EVENTS.WIDGET_OFFER_VIEWED, { source: 'menu' });
    return () => {
      void observeWidget();
    };
  }, []);
  const setup = () => {
    void analytics.track(ANALYTICS_EVENTS.WIDGET_SETUP_STARTED, {
      source: 'menu',
      method: pin ? 'android_pin' : ios ? 'ios_guide' : 'android_guide',
    });
    if (pin && pinWidget()) return;
    setGuide(true);
  };
  return (
    <View style={styles.page}>
      {guide ? <Text variant="sectionHeading">Add to your Home Screen</Text> : null}
      {guide ? (
        (ios
          ? [
              'Touch and hold an empty area of your Home Screen.',
              'Tap Edit, then Add Widget. On older versions, tap +.',
              'Search for zuhd.news, choose Latest news or Daily briefing, then tap Add Widget.',
            ]
          : [
              'Touch and hold an empty area of your Home screen.',
              'Open Widgets and find zuhd.news.',
              'Touch and hold Latest news or Daily briefing, then place it on your Home screen.',
            ]
        ).map((line, i) => (
          <View key={line} style={styles.row}>
            <Text variant="rowTitle">{i + 1}</Text>
            <Text variant="body" style={styles.flex}>
              {line}
            </Text>
          </View>
        ))
      ) : (
        <MenuRow
          first
          title="Latest news"
          description="By section · optional locator globe"
          onPress={() => setGuide(true)}
        />
      )}
      {guide && ios ? (
        <>
          <Text variant="sectionHeading">Add to your Lock Screen</Text>
          <Text variant="body">
            Touch and hold the Lock Screen, tap Customize, then choose Lock Screen. Tap above or
            below the clock and find zuhd.news. Choose Latest news or Daily briefing, then tap Done.
          </Text>
        </>
      ) : null}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={
          [face.closeLabel, face.publicLabel].filter(Boolean).join(' ') || 'Daily briefing'
        }
        disabled={!face.url}
        onPress={() => {
          if (face.url) void Linking.openURL(`${face.url}?preview=1`);
        }}
        style={[styles.preview, { backgroundColor: colors.sheetBg, borderColor: colors.rule }]}
      >
        <View style={styles.row}>
          {face.date ? (
            <Image
              source={require('../assets/widget/sample-globe.png')}
              style={styles.cover}
              tintColor={colors.textEmphasis}
              accessible={false}
            />
          ) : null}
          <View style={styles.flex}>
            <View style={styles.row}>
              <Text variant="caption" style={styles.flex}>
                Daily briefing
              </Text>
              <Text variant="caption">
                {[face.weekdayShort, face.shortDate ?? face.date].filter(Boolean).join(' ')}
              </Text>
            </View>
            {face.subject ? (
              <Text variant="caption">{face.subject}</Text>
            ) : face.weekday ? (
              <Text variant="sectionHeading">{face.weekday}</Text>
            ) : null}
            {face.value ? (
              <View style={styles.row}>
                <Text variant="sectionHeading" style={styles.flex}>
                  {face.value}
                </Text>
                {points && baseline ? (
                  <Spark
                    path={{
                      days: points.map((p) => Date.parse(p.date) / 86400000),
                      values: points.map((p) => (p.value / baseline - 1) * 100),
                    }}
                  />
                ) : null}
              </View>
            ) : null}
            {face.move ? <Text variant="caption">{face.move}</Text> : null}
          </View>
        </View>
        {face.action ? (
          <View style={[styles.footer, { borderColor: colors.rule }]}>
            <Text variant="rowTitle" style={styles.flex}>
              {face.action === 'Daily briefing' ? 'Listen' : face.action}
            </Text>
            <Text variant="caption">{face.minutes ?? ''}</Text>
            <View style={[styles.play, { backgroundColor: colors.textEmphasis }]}>
              <Icon name={face.playable ? 'play' : 'headphones'} color={colors.sheetBg} size="sm" />
            </View>
          </View>
        ) : null}
      </Pressable>
      {!guide && !ios && Number(Platform.Version) >= 31 ? (
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: wallpaper }}
          onPress={() => {
            setWallpaper(!wallpaper);
            void setWidgetWallpaper(!wallpaper);
          }}
          style={styles.row}
        >
          <Text variant="body" style={styles.flex}>
            Use wallpaper colours
          </Text>
          <Text variant="caption">{wallpaper ? 'On' : 'Off'}</Text>
        </Pressable>
      ) : null}
      <MenuRow
        title={guide ? 'Done' : pin ? 'Add to Home screen' : 'Setup instructions'}
        onPress={guide ? done : setup}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  page: { padding: SPACING.md, gap: SPACING.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex: { flex: 1 },
  cover: { width: 72, height: 72 },
  play: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  preview: {
    padding: SPACING.md,
    gap: SPACING.xs,
    borderRadius: SPACING.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footer: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.sm,
    alignItems: 'center',
  },
});
