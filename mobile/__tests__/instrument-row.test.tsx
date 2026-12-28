import { render } from '@testing-library/react';
import { InstrumentRow, type RowSlot } from '../components/InstrumentRow';
import type { CatalogRow } from '../lib/instrument-catalog';

let mockFontScale = 1;
Object.assign(jest.requireMock('react-native'), {
  useWindowDimensions: () => ({ width: 411, height: 914, fontScale: mockFontScale }),
});
let mockStacked: boolean | undefined;
jest.mock('../components/ListRow', () => ({
  ListRow: (props: { stackTrailing?: boolean }) => {
    mockStacked = props.stackTrailing;
    return null;
  },
  RowReading: () => null,
}));
jest.mock('../components/DeltaChip', () => ({}));
jest.mock('../components/FlagChip', () => ({ FlagGlyph: () => null }));
jest.mock('../components/primitives', () => ({}));
jest.mock('../components/RangeMark', () => ({ RANGE_WIDTH: 80 }));
jest.mock('../components/Spark', () => ({ SPARK_WIDTH: 56 }));

const row: CatalogRow = {
  id: 'merval',
  card: null,
  weekly: true,
  short: 'Argentina stocks',
};
const stacked = (fontScale: number, slot?: RowSlot) => {
  mockFontScale = fontScale;
  render(<InstrumentRow row={row} slot={slot} onPress={() => {}} />);
  return Boolean(mockStacked);
};

// At the largest text the two columns left a name a word's width: `Argen /
// tina / stocks` (2026-12-28).
it('puts the columns under the name once text is too large to sit beside them', () => {
  expect(stacked(2, { kind: 'line' })).toBe(true);
});

it('keeps them beside the name at ordinary text sizes', () => {
  for (const fontScale of [0.85, 1, 1.3]) {
    expect(stacked(fontScale, { kind: 'line' })).toBe(false);
  }
});

it('leaves a row with no columns as it is', () => {
  expect(stacked(2)).toBe(false);
});
