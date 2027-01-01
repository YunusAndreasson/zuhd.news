// What AI models can do, and how fast they learned it: Epoch AI's test results
// (CC BY 4.0, no key) as src/data/edition/ai.json. Fetched at most once in 20
// hours, however often the edition is made. If the source is down or has
// changed shape, the last good copy stays and this still exits 0.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { csvObjects } from '../../scripts/lib/csv.js'

const out = fileURLToPath(new URL('../src/data/edition/ai.json', import.meta.url))
const last = (() => {
  try {
    return JSON.parse(readFileSync(out, 'utf8'))
  } catch {
    return null
  }
})()
if (last && Date.now() - Date.parse(last.fetched) < 20 * 3.6e6 && !process.argv.includes('--force')) {
  console.log('AI tests: under 20 hours old, kept.')
  process.exit(0)
}

/** One file from a zip held in memory. */
const unzip = (zip) => {
  let end = zip.length - 22
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw Error('not a zip')
  const files = new Map()
  let at = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const [size, name, extra, note, start] = [
      zip.readUInt32LE(at + 20),
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
      zip.readUInt16LE(at + 32),
      zip.readUInt32LE(at + 42),
    ]
    files.set(zip.toString('utf8', at + 46, at + 46 + name), {
      size,
      start,
      packed: zip.readUInt16LE(at + 10) === 8,
    })
    at += 46 + name + extra + note
  }
  return (name) => {
    const f = files.get(name)
    if (!f) throw Error('no ' + name)
    const from = f.start + 30 + zip.readUInt16LE(f.start + 26) + zip.readUInt16LE(f.start + 28)
    const body = zip.subarray(from, from + f.size)
    return (f.packed ? inflateRawSync(body, { maxOutputLength: 5e7 }) : body).toString('utf8')
  }
}
const get = async (path) => {
  const res = await fetch('https://epoch.ai/data/' + path, {
    signal: AbortSignal.timeout(60_000),
    headers: { 'user-agent': 'news-edition/1.0' },
  })
  if (!res.ok) throw Error(`${path}: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

// id, file and score column. What each one means is written in src/lib/ai.ts.
const TESTS = [
  ['time', 'metr_time_horizons_external', 'Time horizon'],
  ['science', 'gpqa_diamond', 'Best score (across scorers)'],
  ['maths', 'frontiermath_tiers_1_3_v2', 'Best score (across scorers)'],
  ['code', 'swe_bench_verified', 'Best score (across scorers)'],
  ['puzzles', 'arc_agi_2_external', 'Score'],
  ['facts', 'simpleqa_verified', 'Best score (across scorers)'],
  ['jobs', 'rli_external', 'Score'],
  ['computer', 'osworld_2_external', 'Partial score'],
  ['hacking', 'cybench_external', 'Unguided % Solved'],
  ['chess', 'chess_puzzles', 'Best score (across scorers)'],
]
const WORDS = { gpt: 'GPT', glm: 'GLM', deepseek: 'DeepSeek', openai: 'OpenAI' }
const tidy = (id) =>
  id
    .replace(/^gpt2.*/, 'gpt-2')
    .replace(/_[a-z0-9]+$/i, '')
    .replace(/-0\d{3}$/, '')
    .replace(/-?20\d{2}-?\d{2}-?\d{2}/g, '')
    .replace(/-(preview|early|pre-release|exp).*$/, '')
    .replace(/(\d)-(\d)(?!\d)/g, '$1.$2')
    .split('-')
    .map((w) => WORDS[w] ?? (/^o\d/.test(w) ? w : w[0]?.toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/^GPT /, 'GPT-')
const country = (s) =>
  /United States/.test(s)
    ? 'US'
    : /China/.test(s)
      ? 'CN'
      : /France/.test(s)
        ? 'FR'
        : /Kingdom/.test(s)
          ? 'GB'
          : /Korea/.test(s)
            ? 'KR'
            : /Emirates/.test(s)
              ? 'AE'
              : null
const org = (s) => s.split(',')[0].replace('Z.ai (Zhipu AI)', 'Zhipu').replace('Meta AI', 'Meta')

try {
  const read = unzip(await get('benchmark_data.zip'))
  const scores = csvObjects(read('epoch_capabilities_index/eci_scores.csv'), ['Model', 'eci', 'date'])
  const names = new Map()
  for (const m of scores)
    for (const v of [m.Model, ...String(m.model_versions ?? '').split(/[,;]\s*/)])
      names.set(v.trim(), m['Display name'] || m.Model)
  const name = (id) => names.get(id) ?? names.get(id.replace(/_[a-z0-9]+$/i, '')) ?? tidy(id)
  const models = scores
    .filter((m) => m.date && Number(m.eci))
    .map((m) => ({
      name: m['Display name'] || m.Model,
      date: m.date,
      org: org(m.Organization ?? ''),
      cc: country(m['Country (of organization)'] ?? ''),
      open: /^Open/.test(m['Accessibility group'] ?? ''),
      score: Number(m.eci),
      low: Number(m.eci_ci_low),
      high: Number(m.eci_ci_high),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
  if (models.length < 100) throw Error(`only ${models.length} models scored`)
  const tests = TESTS.flatMap(([id, file, column]) => {
    try {
      // Each time the best score rose, and by whose model.
      let best = -1
      const all = csvObjects(read(file + '.csv'), ['Model version', 'Release date'])
        .filter((r) => r['Release date'] && r[column] !== '' && Number.isFinite(Number(r[column])))
        .sort(
          (a, b) =>
            a['Release date'].localeCompare(b['Release date']) || Number(b[column]) - Number(a[column]),
        )
      const steps = all.filter((r) => Number(r[column]) > best && ((best = Number(r[column])), true))
      if (steps.length < 3) throw Error('too few results')
      return [
        {
          id,
          tested: all.length,
          until: all.at(-1)['Release date'],
          steps: steps.map((r) => ({
            date: r['Release date'],
            model: name(r['Model version']),
            org: org(r.Organization ?? ''),
            cc: country(r.Country ?? ''),
            score: Number(r[column]),
          })),
        },
      ]
    } catch (error) {
      const before = last?.tests.find((t) => t.id === id)
      console.error(`  ${id}: ${error.message}${before ? ', last copy kept' : ''}`)
      return before ? [before] : []
    }
  })
  const compute = csvObjects((await get('notable_ai_models.csv')).toString('utf8'), [
    'Model',
    'Publication date',
  ])
    .filter((m) => Number(m['Training compute (FLOP)']) > 0 && m['Publication date'] >= '2010')
    .map((m) => ({
      name: m.Model,
      date: m['Publication date'],
      org: org(m.Organization ?? ''),
      cc: country(m['Country (of organization)'] ?? ''),
      flop: Number(Number(m['Training compute (FLOP)']).toPrecision(3)),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
  writeFileSync(out + '.tmp', JSON.stringify({ fetched: new Date().toISOString(), models, tests, compute }))
  renameSync(out + '.tmp', out)
  console.log(
    `AI tests: ${models.length} models, ${tests.length} tests, ${compute.length} with training compute.`,
  )
} catch (error) {
  console.error(`AI tests: ${error.message}. ${last ? 'The last copy stays.' : 'There is no earlier copy.'}`)
}
