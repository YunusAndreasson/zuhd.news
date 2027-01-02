// What a cycle left beside its record in `logs/runs/<id>/`, for the report.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** @param {string} path */
const text = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

/** @param {string} line @returns {any[]} */
const parsed = (line) => {
  try {
    return [JSON.parse(line)]
  } catch {
    return []
  }
}

/**
 * The timeline, and what each stage said of itself. Either may not be there:
 * a cycle from before 2027-01-02 left neither.
 *
 * @param {string} dir
 * @returns {{ timeline: { reach?: { app?: number, site?: number }, commands?: import('./cycle-run.js').TimedCommand[] } | null, stages: import('./schema.js').StageResult[] }}
 */
export const readRun = (dir) => ({
  timeline: parsed(text(join(dir, 'timeline.json')))[0] ?? null,
  stages: text(join(dir, 'stages.jsonl')).split('\n').filter(Boolean).flatMap(parsed),
})
