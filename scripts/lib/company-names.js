// A listed company as a reader knows it, and the exchange its share trades on.
//
// Yahoo gives the name on the register (`Oatly Group AB (publ)`) and a code
// for the venue (`NMS`). Both are printed over a chart.

/** Where taking the legal form off does not give the name in use. */
const KNOWN = new Map([
  ['amazon.com', 'Amazon'],
  ['byd', 'BYD'],
  ['coinbase global', 'Coinbase'],
  ['eneos', 'Eneos'],
  ['honda motor', 'Honda'],
  ['l3harris technologies', 'L3Harris'],
  ['meta platforms', 'Meta'],
  ['nissan motor', 'Nissan'],
  ['nvidia', 'Nvidia'],
  ['one mobikwik systems', 'MobiKwik'],
  ['one97 communications', 'Paytm'],
  ['saudi arabian oil', 'Saudi Aramco'],
  ['space exploration technologies', 'SpaceX'],
  ['tcl technology', 'TCL'],
  ['toyota motor', 'Toyota'],
  ['yunnan lincang xinyuan germanium industry', 'Yunnan Germanium'],
])

/** Legal forms and the words that only stand beside one, at a name's end. */
const FORM =
  /[\s,]+(?:inc|incorporated|corp|corporation|co|company|ltd|limited|plc|llc|n\.?v|s\.?a|s\.?p\.?a|se|ag|ab|asa|a\/s|oyj|group|holdings?|\(publ\))\.?$/i

/**
 * @param {string} name
 * @returns {string}
 */
export function companyName(name) {
  let short = name.trim().replace(/^the\s+/i, '')
  while (true) {
    const next = short.replace(FORM, '').replace(/[\s,.&]+$/, '')
    if (next === short || next.length < 2) break
    short = next
  }
  return KNOWN.get(short.toLowerCase()) ?? short
}

const EXCHANGES = new Map([
  ['AMS', 'Amsterdam'],
  ['ASE', 'NYSE American'],
  ['GER', 'Xetra'],
  ['HKG', 'Hong Kong'],
  ['JPX', 'Tokyo'],
  ['KSC', 'Korea'],
  ['LSE', 'London'],
  ['MIL', 'Milan'],
  ['NCM', 'Nasdaq'],
  ['NGM', 'Nasdaq'],
  ['NMS', 'Nasdaq'],
  ['NSI', 'NSE India'],
  ['NYQ', 'NYSE'],
  ['PAR', 'Paris'],
  ['PCX', 'NYSE Arca'],
  ['SAO', 'São Paulo'],
  ['SAU', 'Riyadh'],
  ['SHH', 'Shanghai'],
  ['SHZ', 'Shenzhen'],
  ['STO', 'Stockholm'],
  ['TAI', 'Taiwan'],
  ['TOR', 'Toronto'],
])

/**
 * A share's row under the names above. Run on every row a snapshot is written
 * with, since one carried from an older snapshot has the register's name. A
 * row already named comes back as it is.
 *
 * @template {{ id: string, label: string, sourceLabel?: string }} T
 * @param {T} row
 * @returns {T}
 */
export const namedShare = (row) => {
  if (!row.id.startsWith('stocks:')) return row
  const [source, code] = (row.sourceLabel ?? '').split(' · ')
  return {
    ...row,
    label: companyName(row.label),
    ...(code ? { sourceLabel: `${source} · ${EXCHANGES.get(code) ?? code}` } : {}),
  }
}
