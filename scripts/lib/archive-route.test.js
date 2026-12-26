import assert from 'node:assert/strict'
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
