import assert from 'node:assert/strict'
import { test } from 'node:test'
import { onRequestPost } from '../../functions/api/engagement.js'

test('only same-origin, bounded public store labels reach the counter', async () => {
  const points = []
  const env = { SEARCH_COUNTS: { writeDataPoint: p => points.push(p) } }
  const post = (body, origin = 'https://zuhd.news') => onRequestPost({
    env, request: new Request('https://zuhd.news/api/engagement', {
      method: 'POST', headers: { origin, 'content-length': String(body.length) }, body,
    }),
  })
  const hit = 'android/gs-zuhd-news-in-01'
  assert.equal((await post(hit, 'https://other.example')).status, 403)
  assert.equal((await post(`${hit}?extra`)).status, 400)
  assert.equal((await post(hit)).status, 204)
  assert.deepEqual(points, [{ blobs: ['tap', 'android', 'site', 'google', 'gs-zuhd-news-in-01'] }])
})
