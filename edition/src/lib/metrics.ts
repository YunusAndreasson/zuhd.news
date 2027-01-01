import type { MetricKey } from '../../../shared/countries/country-ranking'

export interface Metric {
  key: string
  label: string
  description: string
  source: string
  sourceUrl: string
  ascending: boolean
  total: number
  domain: { dark: string; light: string }
  values: Record<string, { p: number; v: string; r: number }>
}
const files = import.meta.glob<Metric>('../data/edition/metric/*.json', { eager: true, import: 'default' })
export const metrics = new Map(Object.values(files).map((m) => [m.key as MetricKey, m]))

// The newsroom's labels are written for a lower-case map legend. These are for a sentence or a heading.
export const titles: Partial<Record<MetricKey, string>> = {
  population: 'Population',
  gdp: 'Size of the economy',
  gdpPerCapita: 'Income per person',
  military: 'Military spending',
  militaryPctGdp: 'Military spending, share of the economy',
  area: 'Land area',
  populationDensity: 'People per square kilometre',
  lifeExpectancy: 'Life expectancy',
  internetPct: 'People online',
  co2PerCapita: 'CO₂ per person',
  urbanPct: 'People living in cities',
  fertilityRate: 'Births per woman',
  giniIndex: 'Income inequality (Gini)',
  migrantPct: 'Residents born abroad',
  remittancePctGdp: 'Money sent home, share of the economy',
  rdPctGdp: 'Research spending, share of the economy',
  researchersPerMillion: 'Researchers per million people',
  scientificArticles: 'Scientific articles a year',
  highTechExportsPct: 'High-tech share of exports',
  youthUnemploymentPct: 'Young people out of work',
  literacyPct: 'Adults who can read and write',
  democracyIndex: 'Democracy (V-Dem, 0 to 1)',
  corruptionCpi: 'Clean government (0 to 100)',
  pressFreedomScore: 'Press freedom (0 to 100)',
  hdi: 'Human development',
  refugeesHosted: 'Refugees sheltered',
  refugeesProduced: 'Refugees who fled from here',
}
