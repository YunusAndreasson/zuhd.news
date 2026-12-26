// What stands out about a country: the few of its figures a reader would not
// have guessed, one to a subject, and in words why each was picked.
//
// The card listed the six figures ranked nearest first place. That is one end
// of every table, so Chad's six left out the second shortest life expectancy
// there is, and 102 of 172 countries had a figure in the world's lowest
// twentieth that their card did not show. Both ends count here, and so does
// the end of a smaller table: the countries nearest in income. Sweden's youth
// unemployment is unremarkable in the world and the highest among the rich.

import { COUNTRY_DATA } from './country-data';
import { USUAL_YEAR } from './country-years';
import { getMetricValue, getRanking, METRICS, metricYear, type MetricKey, type RankingEntry } from './country-ranking';

export interface Standout {
  key: MetricKey;
  label: string;
  value: string;
  /** The year it is of. Null where nobody recorded it. */
  year: number | null;
  /** Where it stands: `2nd lowest of 175`, `highest of 31 at similar income`. Empty where that is nowhere in particular. */
  note: string;
}

type End = 'high' | 'low';

interface Rule {
  /** One figure to a subject: a rich country is not five kinds of rich. */
  subject: string;
  /** The end that says nothing: a small country publishes few papers. */
  skip?: End;
  /**
   * Under 1 for how people live, over 1 for what mostly restates how big or how
   * rich the country is, which a reader knows.
   */
  weight?: number;
  /** What each end is called, where `highest` would be read backwards. */
  words?: Record<End, string>;
}

const MOST: Record<End, string> = { high: 'most', low: 'fewest' };

/** `null`: never picked. The population is in the line under the name. */
const RULES: Record<MetricKey, Rule | null> = {
  population: null,
  gdp: { subject: 'size', skip: 'low', weight: 2, words: { high: 'largest', low: 'smallest' } },
  area: { subject: 'size', skip: 'low', weight: 2, words: { high: 'largest', low: 'smallest' } },
  gdpPerCapita: { subject: 'income', weight: 3 },
  // Made of income, schooling and life expectancy, which say it themselves.
  hdi: { subject: 'income', weight: 3 },
  lifeExpectancy: { subject: 'health', weight: 0.6, words: { high: 'longest', low: 'shortest' } },
  fertilityRate: { subject: 'births', weight: 0.8 },
  literacyPct: { subject: 'schooling', skip: 'high', weight: 0.8 },
  internetPct: { subject: 'internet' },
  military: { subject: 'military', skip: 'low', weight: 1.5 },
  militaryPctGdp: { subject: 'military' },
  populationDensity: { subject: 'settlement', weight: 1.5 },
  urbanPct: { subject: 'settlement', weight: 1.2 },
  co2PerCapita: { subject: 'emissions', weight: 1.2 },
  migrantPct: { subject: 'movement' },
  remittancePctGdp: { subject: 'movement', skip: 'low' },
  rdPctGdp: { subject: 'science', skip: 'low' },
  researchersPerMillion: { subject: 'science', skip: 'low' },
  scientificArticles: { subject: 'science', skip: 'low', weight: 1.5, words: MOST },
  highTechExportsPct: { subject: 'industry', skip: 'low', weight: 1.5 },
  giniIndex: { subject: 'equality', weight: 0.8, words: { high: 'most unequal', low: 'most equal' } },
  youthUnemploymentPct: { subject: 'jobs', weight: 0.8 },
  democracyIndex: { subject: 'freedom' },
  pressFreedomScore: { subject: 'freedom', words: { high: 'freest', low: 'least free' } },
  corruptionCpi: { subject: 'corruption' },
  refugeesHosted: { subject: 'refugees', skip: 'low', words: MOST },
  refugeesProduced: { subject: 'refugees', skip: 'low', words: MOST },
};

/** How many countries on each side of a country's income it is held against. */
const PEERS_EACH_SIDE = 15;
/** Past this share of a table a place in it is the middle, told only for want of better. */
const REMARKABLE = 0.25;
/** Fewer peers than this with a figure is not a comparison. */
const MIN_PEERS = 20;
/**
 * Figures that do not mean what they appear to, by country or by income.
 *
 * - Where few can afford to be out of work, youth unemployment is low: Chad's
 *   1% is not a labour market to be told about.
 * - Poorer countries' inequality is mostly measured by what people spend, which
 *   is far more equal than what they earn, and the table mixes the two.
 * - The refugee counts are UNHCR's, without the millions registered with UNRWA.
 * - A few thousand people are not a flight: the most of any rich country is the
 *   largest rich country.
 */
const misleads = (key: MetricKey, end: End, name: string, income: number): boolean =>
  (key === 'refugeesProduced' && (getRanking(key).find((e) => e.name === name)?.numeric ?? 0) < 10_000) ||
  (key === 'youthUnemploymentPct' && end === 'low' && income < 10_000) ||
  (key === 'giniIndex' && end === 'low' && income < 15_000) ||
  (key === 'refugeesProduced' && name === 'Palestine') ||
  (key === 'refugeesHosted' && UNRWA.has(name));

/** Ten years behind the rest of its table, a figure is no news of the country. */
const isOld = (key: MetricKey, name: string): boolean =>
  (USUAL_YEAR[key] ?? 0) - (metricYear(name, key) ?? USUAL_YEAR[key] ?? 0) > 9;

/** Where UNRWA registers refugees, by `COUNTRY_DATA`'s names. */
const UNRWA = new Set(['Palestine', 'Jordan', 'Lebanon', 'Syria']);

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

interface Place {
  /** 1 is the end itself. */
  at: number;
  of: number;
  joint: boolean;
  /** The share of the table that stands at least as far out. */
  tail: number;
}

/**
 * Where a figure stands in a table, from one end. Null in the other half, and
 * where it shares its place: fifteen countries with everyone online are no
 * record.
 */
const placeIn = (table: RankingEntry[], name: string, end: End): Place | null => {
  const own = table.find((e) => e.name === name);
  if (!own) return null;
  const beyond = table.filter((e) => (end === 'high' ? e.numeric > own.numeric : e.numeric < own.numeric)).length;
  const tied = table.filter((e) => e.numeric === own.numeric).length - 1;
  if (tied > 1 || beyond + 1 > table.length / 2) return null;
  return { at: beyond + 1, of: table.length, joint: tied > 0, tail: (beyond + 1 + tied) / table.length };
};

/** The countries nearest in income, the country itself among them. */
const peersOf = (name: string): Set<string> | null => {
  const byIncome = getRanking('gdpPerCapita');
  const i = byIncome.findIndex((e) => e.name === name);
  if (i < 0) return null;
  const width = 2 * PEERS_EACH_SIDE + 1;
  const from = Math.max(0, Math.min(i - PEERS_EACH_SIDE, byIncome.length - width));
  return new Set(byIncome.slice(from, from + width).map((e) => e.name));
};

/**
 * The figures that stand out about a country, the furthest out first.
 *
 * @param name the key in `COUNTRY_DATA`
 */
export function countryStandouts(name: string, count = 5): Standout[] {
  const data = COUNTRY_DATA[name];
  if (!data) return [];
  const peers = peersOf(name);
  const income = getRanking('gdpPerCapita').find((e) => e.name === name)?.numeric ?? 0;

  const found: Array<{ key: MetricKey; rule: Rule; value: string; end: End; place: Place; peer: boolean; score: number }> = [];
  for (const [key, rule] of Object.entries(RULES) as Array<[MetricKey, Rule | null]>) {
    if (!rule || isOld(key, name)) continue;
    const table = getRanking(key);
    const value = table.find((e) => e.name === name)?.value;
    if (value == null) continue;
    // Income against its own neighbours is no news.
    const near = peers && rule.subject !== 'income' ? table.filter((e) => peers.has(e.name)) : [];
    for (const end of ['high', 'low'] as const) {
      if (end === rule.skip || misleads(key, end, name, income)) continue;
      const world = placeIn(table, name, end);
      const local = near.length > MIN_PEERS ? placeIn(near, name, end) : null;
      // Told by the world's table unless the smaller one says much more.
      const peer = !!local && (!world || local.tail < (world.tail > 0.15 ? world.tail : world.tail / 2));
      const place = peer ? local : world;
      if (!place) continue;
      // Far out in both is the finding. Far out in the world and ordinary for
      // its income says again that a country is poor, or rich.
      const w = world?.tail ?? 0.5;
      const l = local?.tail ?? (near.length > MIN_PEERS ? 0.5 : w);
      found.push({ key, rule, value, end, place, peer, score: w ** 0.35 * l ** 0.65 * (rule.weight ?? 1) });
    }
  }

  const out: Standout[] = [];
  const told = new Set<string>();
  const dull = (f: { place: Place }) => Number(f.place.tail > REMARKABLE);
  for (const f of found.sort((a, b) => dull(a) - dull(b) || a.score - b.score)) {
    if (told.has(f.rule.subject)) continue;
    told.add(f.rule.subject);
    const word = f.rule.words?.[f.end] ?? (f.end === 'high' ? 'highest' : 'lowest');
    out.push({
      key: f.key,
      label: METRICS[f.key].label,
      value: f.value,
      year: metricYear(name, f.key),
      note: `${f.place.joint ? 'joint ' : ''}${f.place.at === 1 ? '' : `${ordinal(f.place.at)} `}${word} of ${f.place.of}${f.peer ? ' at similar income' : ''}`,
    });
    if (out.length === count) return out;
  }
  // A country few figures exist for has its plain ones, and nothing said of them.
  for (const [key, rule] of Object.entries(RULES) as Array<[MetricKey, Rule | null]>) {
    if (!rule || told.has(rule.subject) || misleads(key, 'low', name, income)) continue;
    const value = getMetricValue(name, data, key);
    if (value == null) continue;
    told.add(rule.subject);
    out.push({ key, label: METRICS[key].label, value, year: metricYear(name, key), note: '' });
    if (out.length === count) break;
  }
  return out;
}
