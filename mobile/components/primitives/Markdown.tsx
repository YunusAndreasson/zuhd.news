import { memo, useMemo } from 'react';
import type { TextVariant } from '../../constants/theme';
import { useTheme } from '../../hooks/useTheme';
import { makeMarkdownStyles, parseInline, renderSegments } from '../../lib/markdown';
import { openExternal } from '../../lib/open-link';
import { Text } from './Text';

export interface MarkdownProps {
  /** Markdown source. Renders nothing when null / undefined / empty. */
  children: string | null | undefined;
  variant: TextVariant;
  selectable?: boolean;
}

/** Markdown-aware text. Handles `**bold**`, `*italic*`, and `[link](url)`
 *  inline; falls through gracefully when the input is empty.
 *
 *  Prefer this over `<Text>{maybeMd}</Text>` for any data field that may
 *  contain markdown — server-composed fields like `entry.body`,
 *  `alert.narrative`, and similar LLM-emitted prose. The naked-Text
 *  shape was the bug class behind the asterisk leak fixed 2026-05-03
 *  in DisasterSheet (and a context sheet since deleted); using this primitive makes the
 *  same mistake structurally hard to commit. */
export const Markdown = memo(function Markdown({ children, variant, selectable }: MarkdownProps) {
  const { colors, font, typography } = useTheme();
  const mdStyles = useMemo(
    () => makeMarkdownStyles(colors, font, typography),
    [colors, font, typography],
  );

  if (!children) return null;
  return (
    <Text variant={variant} selectable={selectable}>
      {renderSegments(parseInline(children), mdStyles, openExternal)}
    </Text>
  );
});
