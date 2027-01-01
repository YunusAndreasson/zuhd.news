// Which awaited dates still stand, and whether a report says what an entry quotes from it.

/** A day until it is over. A month until that month is. */
export const open = (i, today) =>
  i.precision === 'day' ? i.due >= today : i.due.slice(0, 7) >= today.slice(0, 7)

const plain = (s) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
/** A quote of some length that stands in the report word for word. */
export const quoted = (body, quote) => plain(quote).length > 24 && plain(body).includes(plain(quote))
