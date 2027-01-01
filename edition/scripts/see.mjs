// A question to the model about pictures. They are handed over with the words, so that one answer is enough:
// reading them from files takes a second turn and five times the tokens.
import { spawn } from 'node:child_process'
import { note, place } from './ask.mjs'
import { claudeArgs, parseClaudeEnvelopeWithUsage } from '../../scripts/lib/claude-envelope.js'

const run = (args, input, timeout) =>
  new Promise((done, fail) => {
    const { CLAUDECODE, ...env } = process.env
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let said = ''
    const late = setTimeout(() => {
      child.kill('SIGKILL')
      fail(Error(`no answer after ${Math.round(timeout / 1000)} s`))
    }, timeout)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (said += d))
    child.stdin.on('error', () => {})
    child.on('error', fail)
    child.on('close', (code) => {
      clearTimeout(late)
      if (code === 0) done(out)
      else fail(Error(`claude exit ${code}: ${(said || out).trim().slice(0, 300)}`))
    })
    child.stdin.end(input)
  })

/**
 * Like `ask`, with pictures among the words. Never throws.
 * @param {(string | Buffer)[]} parts text, and pictures as JPEG, in the order they are to be read
 * @param {{ model: string, effort?: string, timeout?: number, what?: string }} options
 * @returns {Promise<{ out?: Record<string, any>, error?: string }>}
 */
export async function see(parts, { model, effort, timeout = 120_000, what }) {
  const content = parts.map((p) =>
    typeof p === 'string'
      ? { type: 'text', text: p }
      : {
          type: 'image',
          source: { type: 'base64', media_type: 'image/jpeg', data: p.toString('base64') },
        },
  )
  // The question comes on the standard input, so `-p` stands without words.
  const args = claudeArgs('', { model, effort, json: false }).slice(0, -2)
  args.push('--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '-p')
  const asked = Date.now()
  return place(async () => {
    const began = Date.now()
    const log = (more) => note({ model, what, began, asked, ...more })
    try {
      const input = JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n'
      const lines = (await run(args, input, timeout)).trim().split('\n')
      const last = lines.findLast((l) => l.startsWith('{"type":"result"')) ?? lines.at(-1)
      const { result, usage, total_cost_usd: costUsd } = parseClaudeEnvelopeWithUsage(last)
      log({ usage, costUsd })
      return { out: result }
    } catch (error) {
      log({ error: error.message })
      return { error: error.message }
    }
  }).catch((error) => ({ error: error.message }))
}
