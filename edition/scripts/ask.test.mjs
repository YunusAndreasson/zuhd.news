import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const dir = mkdtempSync(join(tmpdir(), 'edition-slots-'))
const slots = join(dir, 'slots')
const log = join(dir, 'log/calls.jsonl')
process.env.EDITION_SLOTS = slots
process.env.EDITION_CALLS_LOG = log
process.env.EDITION_CALLS = '3'
// A stand-in for the real one: says what it is asked to say, after as long as it is asked to take.
mkdirSync(join(dir, 'bin'))
writeFileSync(
  join(dir, 'bin/claude'),
  `#!/usr/bin/env node
const { ms = 0, result = '{"yes":1}', code = 0 } = JSON.parse(process.argv.at(-1))
setTimeout(() => {
  console.log(JSON.stringify({ type: 'result', result, total_cost_usd: 0.5, usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 } }))
  process.exitCode = code
}, ms)
`,
)
chmodSync(join(dir, 'bin/claude'), 0o755)
process.env.PATH = join(dir, 'bin') + delimiter + process.env.PATH
const { ask, place, take, until } = await import('./ask.mjs')
test.after(() => rmSync(dir, { recursive: true, force: true }))
const model = 'claude-stub'
const put = (what, more) => ask(JSON.stringify(what), { model, ...more })
const logged = () =>
  readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))

test('no more calls at once than there are places, and every one gets its turn', async () => {
  let now = 0
  let most = 0
  let done = 0
  await Promise.all(
    Array.from({ length: 9 }, () =>
      place(async () => {
        most = Math.max(most, ++now)
        await wait(30)
        now--
        done++
      }),
    ),
  )
  assert.equal(most, 3)
  assert.equal(done, 9)
  assert.deepEqual(readdirSync(slots), [])
})

test('several processes share the places, though some of them die holding one', async () => {
  const marks = join(dir, 'marks')
  mkdirSync(marks)
  // Each puts down when it began and ended. Every third is killed at its work.
  const script = `
    import { appendFileSync } from 'node:fs'
    import { setTimeout as wait } from 'node:timers/promises'
    const { place } = await import(${JSON.stringify(new URL('./ask.mjs', import.meta.url).href)})
    for (let i = 0; i < 4; i++)
      await place(async () => {
        const from = Date.now()
        await wait(25)
        if (process.argv[1] === 'dies' && i === 1) process.kill(process.pid, 'SIGKILL')
        appendFileSync(${JSON.stringify(join(marks, 'all'))}, JSON.stringify([from, Date.now()]) + '\\n')
      })`
  const ended = Array.from({ length: 9 }, (_, i) => {
    const child = spawn(process.execPath, [
      '--input-type=module',
      '-e',
      script,
      '--',
      i % 3 ? 'lives' : 'dies',
    ])
    return new Promise((done) => child.on('close', done))
  })
  await Promise.all(ended)
  const spans = readFileSync(join(marks, 'all'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  assert.equal(spans.length, 6 * 4 + 3, 'those that lived did all their work')
  const most = Math.max(...spans.map(([t]) => spans.filter(([a, b]) => a <= t && t < b).length))
  assert.ok(most <= 3, `${most} at once`)
})

test('a place is given back when the work fails, or when whoever had it has died', async () => {
  await assert.rejects(place(() => Promise.reject(Error('no'))))
  for (const i of [0, 1, 2]) writeFileSync(join(slots, String(i)), '4194399')
  assert.equal(await place(async () => 'in'), 'in')
  for (const i of readdirSync(slots)) rmSync(join(slots, i))
})

test('a sign is given back only by who took it', () => {
  const path = join(dir, 'sign')
  const give = take(path)
  assert.equal(take(path), null)
  writeFileSync(path, `${process.pid} another`)
  give()
  assert.ok(existsSync(path))
  rmSync(path)
  take(path)()
  assert.ok(!existsSync(path))
})

test('an answer comes back with what it took in the log, and a failure as a reason', async () => {
  assert.deepEqual((await put({}, { what: 'kind' })).out, { yes: 1 })
  const { step, what, in: read, out, usd, error } = logged().at(-1)
  assert.deepEqual([step, what, read, out, usd, error], ['ask.test', 'kind', 15, 7, 0.5, undefined])
  assert.match((await put({ code: 1 })).error, /exit 1/)
  assert.match((await put({ result: 'no' })).error, /JSON/)
  assert.match((await put({ ms: 5000 }, { timeout: 150 })).error, /timed out/)
  assert.match(logged().at(-1).error, /timed out/)
  assert.deepEqual(readdirSync(slots), [])
})

test('a question too long for the command line is refused without a call', async () => {
  assert.match((await ask('x'.repeat(130_000), { model })).error, /too long/)
})

test('a step has the earlier of its own limit and that of the run, and asks nothing when that is near', async (t) => {
  t.after(() => delete process.env.EDITION_UNTIL)
  assert.ok(Math.abs(until(6) - Date.now() - 360_000) < 100)
  assert.equal(until(), Infinity)
  process.env.EDITION_UNTIL = String(Date.now() + 60_000)
  assert.equal(until(6), Number(process.env.EDITION_UNTIL))
  assert.ok(until(0.5) < Number(process.env.EDITION_UNTIL))
  process.env.EDITION_UNTIL = String(Date.now() + 4000)
  const before = logged().length
  assert.match((await put({})).error, /no time left/)
  assert.equal(logged().length, before)
  // A call that has begun is ended in time to save.
  process.env.EDITION_UNTIL = String(Date.now() + 5400)
  const began = Date.now()
  assert.match((await put({ ms: 20_000 })).error, /timed out/)
  assert.ok(Date.now() - began < 4500)
})
