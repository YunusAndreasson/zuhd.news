import { cardWindows, gaugeMove } from '../lib/cards/week-move';
import { instrumentCardFor } from '../lib/instrument-catalog';
import { isRecordsSnapshot, type RecordsSnapshot, recordCard } from '../lib/records';

const row = {
  id: 'rec:deaths-sd',
  label: 'Killed in conflict, Sudan',
  reading: '443 in Nov',
  note: '440 in Oct',
  unit: 'a month',
  standing: 'Deaths a month in Sudan from battles.',
  sourceLabel: 'Uppsala Conflict Data Program',
  asOf: '2026-11-30',
  values: [900, 440, 443],
  periods: ['Sep 2026', 'Oct 2026', 'Nov 2026'],
};
const snapshot = (records: unknown[]) =>
  ({ generated: '2026-12-29T22:00:00Z', records }) as RecordsSnapshot;

describe('a story’s record', () => {
  it('opens as a card that states its yardstick and no move', () => {
    const card = recordCard(snapshot([row]), row.id);
    expect(card).toMatchObject({
      kind: 'reading',
      reading: '443 in Nov',
      readingNote: '440 in Oct',
    });
    expect(card && gaugeMove(card)).toBeNull();
    expect(card && cardWindows(card)).toBeNull();
  });

  it('has no week even when it is daily: a toll is never a coloured move', () => {
    const daily = {
      ...row,
      id: 'rec:gaza-killed',
      asOf: '2026-12-28',
      periods: ['Dec 14', 'Dec 21', 'Dec 28'],
    };
    const card = recordCard(snapshot([daily]), daily.id);
    expect(card && gaugeMove(card, Date.parse('2026-12-29'))).toBeNull();
  });

  it('is found by the id a story names, and passes the deck’s gate', () => {
    const inputs = {
      ranked: [],
      trends: null,
      chokepoints: [],
      analysis: {},
      articles: [],
      exchanges: [],
      records: snapshot([row]),
    } as unknown as Parameters<typeof instrumentCardFor>[1];
    expect(instrumentCardFor(row.id, inputs)?.title).toBe('Killed in conflict, Sudan');
    expect(instrumentCardFor('rec:none', inputs)).toBeNull();
    expect(instrumentCardFor(row.id, { ...inputs, records: null })).toBeNull();
  });

  it('a malformed row costs itself and no other', () => {
    const s = snapshot([{ ...row, id: 'rec:x', values: [1] }, null, row]);
    expect(isRecordsSnapshot(s)).toBe(true);
    expect(recordCard(s, 'rec:x')).toBeNull();
    expect(recordCard(s, row.id)).not.toBeNull();
    expect(isRecordsSnapshot({ records: [] })).toBe(false);
    expect(isRecordsSnapshot(null)).toBe(false);
  });
});
