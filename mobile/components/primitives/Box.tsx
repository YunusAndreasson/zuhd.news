import { memo, type ReactNode } from 'react';
import { StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import { useTheme } from '../../hooks/useTheme';

type RuleSide = 'top' | 'bottom' | 'left' | 'right';

export interface BoxProps extends Omit<ViewProps, 'style'> {
  /** Draw hairline rules on the listed sides using `colors.rule`. */
  rule?: RuleSide | RuleSide[];
  children?: ReactNode;
}

const RULE_KEY: Record<RuleSide, keyof ViewStyle> = {
  top: 'borderTopWidth',
  bottom: 'borderBottomWidth',
  left: 'borderLeftWidth',
  right: 'borderRightWidth',
};

const RULE_COLOR_KEY: Record<RuleSide, keyof ViewStyle> = {
  top: 'borderTopColor',
  bottom: 'borderBottomColor',
  left: 'borderLeftColor',
  right: 'borderRightColor',
};

export const Box = memo(function Box({ rule, children, ...rest }: BoxProps) {
  const { colors } = useTheme();
  const computed: ViewStyle = {};
  if (rule) {
    const sides = Array.isArray(rule) ? rule : [rule];
    for (const side of sides) {
      (computed as Record<string, unknown>)[RULE_KEY[side]] = StyleSheet.hairlineWidth;
      (computed as Record<string, unknown>)[RULE_COLOR_KEY[side]] = colors.rule;
    }
  }
  return (
    <View {...rest} style={computed}>
      {children}
    </View>
  );
});
