#!/usr/bin/env node
// Read one cycle out, beside what its numbers usually are (`lib/run-report.js`).
//
//   node scripts/cycle/report.js                    the last cycle
//   node scripts/cycle/report.js 2027-01-02_1402    that one

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathOf } from '../lib/datasets.js'
import { readRun } from '../lib/run-files.js'
import { runReport } from '../lib/run-report.js'

const series = existsSync(pathOf('cycleSeries')) ? readFileSync(pathOf('cycleSeries'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const id = process.argv[2] ?? series.at(-1)?.id
const record = series.find((r) => r.id === id)
if (!record) {
  console.error(id ? `report: no record of a cycle ${id}` : 'report: no cycle is on record here')
  process.exit(1)
}
process.stdout.write(runReport({ record, earlier: series, ...readRun(join(pathOf('cycleRuns'), id)) }))
