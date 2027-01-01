import assert from 'node:assert/strict'
import test from 'node:test'
import { prune } from './prune.mjs'

test('remove only unused helpers and types, including chains', () => {
  const live = `import './setup'
const used = 42
export const answer = () => used
const registration = register()
export type Result = ReturnType<typeof answer>
`
  const dead = `interface Dead { id:string }
type Alias = Dead
const a = 1
const b = () => a
function c():Alias { return {id:String(b())} }
`
  const result = prune(live + dead)
  assert.equal(result.trim(), live.trim())
  assert.equal(prune(result), result)
})

test('preserve exports, comments, other scopes and incomplete edits', () => {
  for (const source of [
    'const sharedGlobal = 1',
    'export const a = before()\nconst dead = 1;\n[1].forEach(after)',
    'export const value = 1; // keep\nconst broken = () =>',
    'export function read(unused:number) { return 1 }',
    'export const a = 1; class WithEffects { static { register() } }',
    'export const a = 1; const value = globalThis.sideEffect',
    'const a = 1; export { a }',
  ])
    assert.equal(prune(source), source)
})
