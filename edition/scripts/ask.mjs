// Every question an edition puts to a model goes through here. The steps of an edition run side by side, each
// in a process of its own, so the number of calls at one time is held in one place: a file for each.
//
//   EDITION_CALLS   how many at once, 10 unless set. One takes about 150 MB.
//   EDITION_LEAVE   how many of those this step leaves to others. publish.mjs sets it for steps nobody waits for.
//   EDITION_UNTIL   when this step has to be done, in milliseconds since 1970. publish.mjs sets it for every step,
//                   and stops a step that is still at work then, so what is not saved by that time is lost.
//
// A step with a time limit of its own takes the earlier of the two from `until`:
//
//   const UNTIL = until(6)                      // six minutes from now, or sooner if the run has less
//   while (left.length && Date.now() < UNTIL)   // begin nothing after it, then save and exit 0
//
// `ask` keeps to EDITION_UNTIL by itself: a call gets no longer than that, and none begins in the last seconds.
// What each call took is written to `CALLS`, one line of JSON, for the report of the run.
import {
  appendFileSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { callClaudeJson } from '../../scripts/lib/claude-envelope.js'

const CACHE = fileURLToPath(new URL('../node_modules/.cache/', import.meta.url))
export const CALLS = process.env.EDITION_CALLS_LOG || join(CACHE, 'edition-calls.jsonl')
const SLOTS = process.env.EDITION_SLOTS || join(CACHE, 'edition-slots')
const MOST = Math.max(1, Number(process.env.EDITION_CALLS) || 10)
const LEAVE = Math.min(MOST - 1, Math.max(0, Number(process.env.EDITION_LEAVE) || 0))
// The CLI takes a question as one argument, which the system holds to 128 KB.
const LONGEST = 125_000
/** No answer worth having comes sooner than this. */
const SHORTEST = 5000

/** When a step has to be done: in this many minutes, or at EDITION_UNTIL if that is sooner. In epoch ms. */
export const until = (minutes = Infinity) =>
  Math.min(Date.now() + minutes * 60_000, Number(process.env.EDITION_UNTIL) || Infinity)

let taken = 0
/**
 * Take a file as a sign that something is in use, or get null if another process has it. Returns what gives it
 * back. The sign of a process that has died, or is older than `minutes`, does not count.
 */
export function take(path, minutes = 20) {
  if (!clear(path, minutes)) return null
  const mine = `${process.pid} ${Date.now()} ${++taken}`
  const own = `${path}.${process.pid}.${taken}`
  try {
    // Linked into place, so that nobody ever reads a sign without its owner.
    writeFileSync(own, mine)
    linkSync(own, path)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    return null
  } finally {
    rmSync(own, { force: true })
  }
  return () => {
    try {
      if (readFileSync(path, 'utf8') === mine) rmSync(path)
    } catch {}
  }
}
/** Take away a sign nobody stands behind any more. Returns whether the place may be free now. */
function clear(path, minutes) {
  const read = (at) => {
    try {
      return readFileSync(at, 'utf8')
    } catch {
      return null
    }
  }
  const sign = read(path)
  if (sign === null) return true
  try {
    const old = Date.now() - statSync(path).mtimeMs > minutes * 60_000
    if (!old && alive(Number.parseInt(sign))) return false
    // Moved aside first: another process may have cleared it and taken the place since it was read.
    const aside = `${path}.${process.pid}.old`
    renameSync(path, aside)
    if (read(aside) !== sign)
      try {
        linkSync(aside, path)
      } catch {}
    rmSync(aside, { force: true })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return true
}
const alive = (pid) => {
  if (!(pid > 0)) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Do some work with one of the places, as soon as there is one. Throws if the step's time is up before that. */
export async function place(work) {
  mkdirSync(SLOTS, { recursive: true })
  const end = until()
  for (;;) {
    if (Date.now() > end - SHORTEST) throw Error('no time left to ask')
    for (let i = LEAVE; i < MOST; i++) {
      const give = take(join(SLOTS, String(i)))
      if (!give) continue
      try {
        return await work()
      } finally {
        give()
      }
    }
    await wait(100 + Math.random() * 150)
  }
}

/** One line in the log of calls. `usage` and the cost are as the CLI gives them. A full disk is no reason to fail. */
export function note({ model, began, asked, usage = {}, costUsd, error, what }) {
  const read =
    (usage.input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0)
  const line = {
    step: basename(process.argv[1] ?? '', '.mjs'),
    what,
    model: model.replace(/^claude-/, ''),
    at: began,
    waited: began - asked,
    ms: Date.now() - began,
    in: read,
    out: usage.output_tokens ?? 0,
    usd: costUsd ?? 0,
    ...(error && { error: String(error).slice(0, 200) }),
  }
  try {
    mkdirSync(dirname(CALLS), { recursive: true })
    appendFileSync(CALLS, JSON.stringify(line) + '\n')
  } catch (failure) {
    console.error('  log of calls:', failure.message)
  }
}

/**
 * Put a question and get the JSON of the answer as `out`, or the reason there is none as `error`. Never throws.
 * The time limit begins when the call does, not while it waits for a place.
 * @param {string} prompt
 * @param {{ model: string, effort?: string, timeout?: number, what?: string }} options `what` names the kind of question in the log
 * @returns {Promise<{ out?: Record<string, any>, error?: string }>}
 */
export async function ask(prompt, { what, timeout = 120_000, ...options }) {
  if (Buffer.byteLength(prompt) > LONGEST) return { error: 'the question is too long' }
  const asked = Date.now()
  try {
    return await place(async () => {
      const began = Date.now()
      // Room to save what the answer brings.
      const most = Math.min(timeout, until() - began - 2000)
      const res = await callClaudeJson(prompt, { ...options, timeout: most }).catch((error) => ({
        error: error.message,
      }))
      note({ ...options, ...res, what, began, asked })
      return res
    })
  } catch (error) {
    return { error: error.message }
  }
}
