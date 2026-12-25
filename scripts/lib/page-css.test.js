// Run: node --test scripts/lib/page-css.test.js

import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { cssToken, dropRulesNeedingClass, FAMILIES, PAGE_FAMILIES, pageCss, withCss, writePage } from './page-css.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const drop = (css) => dropRulesNeedingClass(css, FAMILIES.map)

test('a rule that needs a map class goes, and one that does not stays', () => {
  assert.equal(drop('.a{color:red}.map-x{color:red}.b .map-y{top:0}'), '.a{color:red}')
})

test('a selector list stays whole while any selector in it could match', () => {
  assert.equal(drop('.map-x,.doc-page{top:0}'), '.map-x,.doc-page{top:0}')
})

test('at-rules are walked, emptied ones go, and others are left alone', () => {
  assert.equal(drop('@media(min-width:1px){.map-x{top:0}}.a{top:0}'), '.a{top:0}')
  assert.equal(drop('@media(min-width:1px){.map-x{top:0}.a{top:0}}'), '@media(min-width:1px){.a{top:0}}')
  assert.equal(drop('@font-face{font-family:"a{b"}'), '@font-face{font-family:"a{b"}')
  assert.equal(drop('@keyframes map-spin{0%{top:0}to{top:1px}}'), '@keyframes map-spin{0%{top:0}to{top:1px}}')
})

test('nesting goes with its parent, and a brace in a string is not a brace', () => {
  assert.equal(drop('.map-x{top:0;&:hover{top:1px}}.a{content:"}"}'), '.a{content:"}"}')
})

test('a class inside a functional pseudo is not a requirement', () => {
  assert.equal(drop('.a:not(.map-x){top:0}'), '.a:not(.map-x){top:0}')
  assert.equal(drop(':is(.map-x,.b) .a{top:0}'), ':is(.map-x,.b) .a{top:0}')
  // And one outside it is, whatever else the selector asks.
  assert.equal(drop('.map-x:not(:has(.a:is(.b))){top:0}'), '')
})

test('a borrowed class keeps its rules', () => {
  assert.equal(drop('.map-popup-loading{top:0}.map-x{top:0}'), '.map-popup-loading{top:0}')
})

/** The classes an island's source puts on elements, its own modules' with them. */
const wornByIsland = (name) => {
  const seen = new Set()
  const worn = new Set()
  const read = (path) => {
    if (seen.has(path)) return
    seen.add(path)
    const text = readFileSync(path, 'utf8')
    for (const [, list] of text.matchAll(/(?:class=|className = |el\('[a-z0-9]+', |class: )["'`]([^"'`]+)["'`]/g)) {
      for (const c of list.split(/[\s$]+/)) if (/^[a-z][\w-]*$/.test(c)) worn.add(c)
    }
    for (const [, from] of text.matchAll(/from '(\.[^']+)'/g)) read(join(dirname(path), `${from}.ts`))
  }
  read(join(ROOT, 'public', 'islands', `${name}.ts`))
  return worn
}

test('no page wears a class whose rules it was not sent', (t) => {
  const dist = join(ROOT, 'dist')
  if (!existsSync(join(dist, 'index.html'))) return t.skip('no build')
  const inDir = (dir) => readdirSync(join(dist, dir)).filter((f) => f.endsWith('.html')).map((f) => join(dir, f))
  // Every twentieth is some 120 pages: enough for every shape a page takes.
  const some = (files) => files.filter((_, i) => i % 20 === 0)
  /** @type {Record<keyof typeof PAGE_FAMILIES, string[]>} */
  const pages = {
    'index.html': ['index.html'],
    'article.html': some(inDir('a')),
    'category.html': inDir('c'),
    'entity.html': some(inDir('e')),
    'country.html': some(inDir('country')),
    'archive.html': [...some(inDir('t')), ...some(inDir('day')), 'explore.html', 'subjects.html'],
    'static-page.html': ['about.html', 'contact.html', 'mcp.html', 'privacy.html'],
  }
  for (const [template, files] of Object.entries(pages)) {
    const worn = new Set()
    const islands = new Set()
    for (const file of files) {
      const html = readFileSync(join(dist, file), 'utf8').replace(/<style>[\s\S]*?<\/style>/g, '')
      for (const [, list] of html.matchAll(/class="([^"]*)"/g)) for (const c of list.split(/\s+/)) worn.add(c)
      for (const [, name] of html.matchAll(/data-island(?:-auto)?="([^"]+)"/g)) islands.add(name)
    }
    for (const name of islands) for (const c of wornByIsland(name)) worn.add(c)
    assert.ok(worn.size > 5, `${template}: ${files.length} pages, ${worn.size} classes`)
    for (const [name, pattern] of Object.entries(FAMILIES)) {
      if (PAGE_FAMILIES[template].includes(name)) continue
      assert.deepEqual([...worn].filter((c) => pattern.test(`.${c}`)), [], `${template} is not sent the ${name} rules`)
    }
  }
})

test('a page is sent its own families and what belongs to none', () => {
  const css = '.map-x{top:0}.chart-axis{top:0}.day-row{top:0}.country-link{top:0}.country-flag{top:0}.label{top:0}'
  assert.equal(pageCss(css, 'article.html'), '.chart-axis{top:0}.country-link{top:0}.label{top:0}')
  assert.equal(pageCss(css, 'archive.html'), '.day-row{top:0}.country-link{top:0}.label{top:0}')
})

test('a page gets its stylesheet as it is written, and one with nowhere to put it stops the build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'page-css-'))
  const css = '.a{color:red}/* $& $1 */'
  const path = join(dir, 'x.html')
  writePage(path, `<style>${cssToken(css)}</style><p>x</p>`)
  assert.equal(readFileSync(path, 'utf8'), `<style>${css}</style><p>x</p>`)
  assert.throws(() => withCss('<p>no head</p>'))
  rmSync(dir, { recursive: true })
})

test('no page of the site is written past it', () => {
  const dirs = [join(ROOT, 'scripts', 'build'), join(ROOT, 'scripts')]
  for (const dir of dirs) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
      const source = readFileSync(join(dir, file), 'utf8')
      if (!source.includes('writePage')) continue
      assert.doesNotMatch(source, /writeFileSync\([^\n]*\.html['"`]/, `${file} writes a page with writeFileSync`)
    }
  }
})
