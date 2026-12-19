import { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { withAlpha } from '../../constants/theme';
import { useTheme } from '../../hooks/useTheme';
import { Text } from '../primitives';

/** Visible below the Android texture, from the first native layout until the
 * first terrain buffer. The grid needs neither an image decode nor a GPU
 * surface. Its centre and the live camera share the same story marker. */
export const OpeningGlobe = memo(function OpeningGlobe({
  width,
  height,
  radius,
  cy,
  preview,
  location,
}: {
  width: number;
  height: number;
  radius: number;
  cy: number;
  preview: string;
  location?: string | null;
}) {
  const { colors } = useTheme();
  const diameter = radius * 2;
  const line = withAlpha(colors.textSecondary, 0.26);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.layer, { width, height }]}
    >
      <View
        style={[
          styles.sphere,
          {
            left: width / 2 - radius,
            top: cy - radius,
            width: diameter,
            height: diameter,
            borderRadius: radius,
            borderColor: line,
            backgroundImage: `linear-gradient(145deg, ${withAlpha(colors.atmosphere, 0.44)}, ${withAlpha(colors.atmosphere, 0.07)})`,
            backgroundRepeat: 'no-repeat',
          },
        ]}
      >
        {[0.5, 0.866].map((scaleX) => (
          <View
            key={scaleX}
            style={[
              StyleSheet.absoluteFill,
              styles.meridian,
              { borderColor: line, borderRadius: radius, transform: [{ scaleX }] },
            ]}
          />
        ))}
        <View style={[styles.axis, { backgroundColor: line }]} />
        {[-0.866, -0.5, 0, 0.5, 0.866].map((sin) => (
          <View
            key={sin}
            style={[
              styles.parallel,
              {
                top: radius * (1 + sin),
                width: diameter * Math.sqrt(1 - sin * sin),
                backgroundColor: line,
              },
            ]}
          />
        ))}
      </View>
      {preview ? (
        <Image
          source={{ uri: preview }}
          resizeMode="stretch"
          fadeDuration={0}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {location ? (
        <View style={[styles.place, { top: cy - 16, left: width / 2 + 14 }]}>
          <Text variant="rowTitle" tone="emphasis" numberOfLines={1}>
            {location}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, overflow: 'hidden' },
  sphere: { position: 'absolute', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth },
  meridian: { borderWidth: 1 },
  axis: { position: 'absolute', height: '100%', width: StyleSheet.hairlineWidth },
  parallel: { position: 'absolute', height: StyleSheet.hairlineWidth },
  place: { position: 'absolute', right: 12, height: 32, justifyContent: 'center' },
});
