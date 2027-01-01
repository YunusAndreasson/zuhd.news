import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { onRequestGet, onRequestHead } from '../../functions/a/[slug].js'
import { onRequestGet as share, onRequestHead as shareHead } from '../../functions/s/[slug].js'

const slug = '2026-03-10-example'
function fixture(prefix, method, name = slug) {
  const request = new Request(`https://zuhd.news/${prefix}/${name}?utm_source=test`, { method })
  const missing = () => new Response(null, { status: 404 })
  const fetch = async url => {
    if (url.pathname === '/') return new Response('map')
    if (url.pathname === '/day/2026-03-10') return new Response(`<article id="${slug}"></article>`)
    return missing()
  }
  return { request, params: { slug: name }, next: async () => missing(), env: { ASSETS: { fetch } } }
}

for (const [prefix, method, handler] of /** @type {const} */ ([
  ['a', 'GET', onRequestGet], ['a', 'HEAD', onRequestHead],
  ['s', 'GET', share], ['s', 'HEAD', shareHead],
])) {
  test(`${method} /${prefix} resolves only the exact archived story`, async () => {
    const res = await handler(fixture(prefix, method))
    assert.equal(res.status, 301)
    assert.equal(res.headers.get('Location'), `https://zuhd.news/day/2026-03-10?utm_source=test#${slug}`)
    assert.equal(res.body, null)
    for (const name of ['2026-03-10-exam', '2026-03-11-missing']) {
      assert.equal((await handler(fixture(prefix, method, name))).status, 404)
    }
  })
}

test('existing pages pass through and malformed article IDs cannot trigger a lookup', async () => {
  const ctx = fixture('a', 'GET')
  ctx.env.ASSETS.fetch = async () => assert.fail('unexpected lookup')
  const page = new Response('recent')
  assert.equal(await onRequestGet({ ...ctx, next: async () => page }), page)
  ctx.params.slug = '../bad'
  assert.equal((await onRequestGet(ctx)).status, 404)
})

// What a shared link opens is the map. While the new edition has the front
// page the map is at /globe, where `edition/scripts/publish.mjs` keeps it.
const MAP = '<html><head><title>map</title></head><div data-island-auto="situation-map"></div></html>'
const SHELLS = [
  { name: 'the homepage while it is the map', pages: { '/': MAP }, opens: MAP },
  { name: 'the map at /globe under an edition', pages: { '/': 'the edition', '/globe': MAP }, opens: MAP },
  { name: 'the homepage when /globe is some other page', pages: { '/': MAP, '/globe': 'not found, with status 200' }, opens: MAP },
]
for (const { name, pages, opens } of SHELLS) {
  test(`a shared story opens ${name}`, async (t) => {
    // Workers have this and Node does not: here it hands each page on as it is.
    const worker = /** @type {any} */ (globalThis)
    worker.HTMLRewriter = class {
      on() { return this }
      transform(res) { return res }
    }
    t.after(() => { delete worker.HTMLRewriter })
    const ctx = fixture('s', 'GET')
    const asked = []
    ctx.env.ASSETS.fetch = async (url) => {
      asked.push(url.pathname)
      const text = { ...pages, [`/a/${slug}`]: 'the story' }[url.pathname]
      return new Response(text ?? 'no such page', { status: text ? 200 : 404 })
    }
    const res = await share(ctx)
    assert.equal(res.status, 200)
    assert.equal(await res.text(), opens)
    assert.ok(!asked.some((path) => path.endsWith('.html')), 'Pages answers an address with .html by sending it elsewhere')
  })
}

test('the share route names the file an edition moves the map to', () => {
  // `ready()` in edition/scripts/publish.mjs looks for exactly this.
  assert.ok(readFileSync(new URL('../../functions/s/[slug].js', import.meta.url), 'utf8').includes("'/globe.html'"))
})
