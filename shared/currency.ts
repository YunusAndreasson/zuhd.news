/** A price's sign and what it is per, for every surface that prints one. */

const SIGNS: Record<string, string> = {
  AUD: 'A$',
  BRL: 'R$',
  CAD: 'C$',
  CNY: 'CN¥',
  EUR: '€',
  GBP: '£',
  HKD: 'HK$',
  ILS: '₪',
  INR: '₹',
  JPY: '¥',
  KRW: '₩',
  USD: '$',
}

/**
 * A share price's unit as it is written, from the code a feed gives.
 *
 * For prices only: an exchange's payload carries a currency too, and an index
 * level is not an amount of money. The payloads keep their codes, which
 * released apps print as they come.
 */
export const currencySign = (code: string): string => SIGNS[code] ?? code

/** A unit's leading sign, and what it is priced per: `$/bbl` is `$` and `/bbl`. */
export const priced = (unit: string | undefined): { sign: string; per: string } | null => {
  const m = /^([A-Z]{0,2}[$€£¥₹₩₪])(\/\S+)?$/.exec(unit ?? '')
  return m?.[1] ? { sign: m[1], per: m[2] ?? '' } : null
}
