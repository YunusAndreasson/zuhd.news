// What a working session of the model said, and what it used.

/** Tokens as every stage's log line writes them: `23.4k`. @param {number} n */
const k = (n) => `${(n / 1000).toFixed(1)}k`

/**
 * What a session printed when asked for JSON: its answer as it would have
 * printed it in plain text, and what it used in the words of a stage's log
 * line (`callCost`, `lib/claude-envelope.js`). Output that is not the CLI's
 * JSON is the answer itself.
 *
 * @param {string} raw
 * @returns {{ text: string, used: string | null }}
 */
export function sessionAnswer(raw) {
  /** @type {any} */
  let said
  try {
    const parsed = JSON.parse(raw)
    said = Array.isArray(parsed) ? parsed.findLast((e) => e?.type === 'result') : parsed
  } catch {
    /* plain text, or cut short */
  }
  if (said?.type !== 'result') return { text: raw, used: null }
  const text = typeof said.result === 'string' ? said.result : `Error: ${String(said.subtype ?? 'no answer').replaceAll('_', ' ')}`
  const u = said.usage ?? {}
  const read = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
  return {
    text: text && !text.endsWith('\n') ? `${text}\n` : text,
    used: `${said.num_turns ?? '?'} turns in ${Math.round((said.duration_ms ?? 0) / 1000)}s, $${Number(said.total_cost_usd ?? 0).toFixed(4)}, ${k(read)} in, ${k(u.output_tokens ?? 0)} out`,
  }
}
