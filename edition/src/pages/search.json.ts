import { ranked, url } from '../lib/edition'

// The reader's query stays on the device. Match the displayed headline as well as the original.
export const GET = () =>
  Response.json(
    Object.fromEntries(ranked.map((s) => [url(s), [s.title, s.text, s.location].join(' ').toLowerCase()])),
  )
