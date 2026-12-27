import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { ROOT } from './paths.js'

const SCRIPT = readFileSync(join(ROOT, 'public', 'get.js'), 'utf8')
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)'

/** Run /get's script as a phone would, and return where it sends the phone. */
function storeFor(query, userAgent) {
  let target = null
  runInNewContext(SCRIPT, {
    URLSearchParams,
    encodeURIComponent,
    location: { search: query, replace: (url) => { target = url } },
    navigator: { userAgent },
    document: { addEventListener: () => {} },
  })
  return target
}

const referrerOf = (url) => new URL(url).searchParams.get('referrer')

test('a bio link’s tags reach Play’s referrer, and nothing else in the query does', () => {
  const url = storeFor('?utm_source=x&utm_medium=social&utm_campaign=x-bio&fbclid=abc', ANDROID)
  assert.equal(referrerOf(url), 'utm_source=x&utm_medium=social&utm_campaign=x-bio')
})

test('our tags win over the ones Instagram appends to a bio link', () => {
  const query = '?utm_source=instagram&utm_medium=social&utm_campaign=instagram-bio&utm_source=ig&utm_content=link_in_bio'
  const tags = new URLSearchParams(referrerOf(storeFor(query, ANDROID)))
  assert.equal(tags.get('utm_source'), 'instagram')
  assert.equal(tags.get('utm_campaign'), 'instagram-bio')
})

test('a visit with no tags goes to the store untagged, never credited to an ad', () => {
  assert.equal(storeFor('', ANDROID), 'https://play.google.com/store/apps/details?id=news.zuhd.app')
  assert.equal(storeFor('', IPHONE), 'https://apps.apple.com/app/id6760964753')
})

test('the App Store gets the provider token, and the campaign as ct', () => {
  const url = new URL(storeFor('?utm_source=x&utm_medium=social&utm_campaign=x-bio', IPHONE))
  assert.equal(`${url.origin}${url.pathname}`, 'https://apps.apple.com/app/id6760964753')
  assert.equal(url.searchParams.get('pt'), '2189605')
  assert.equal(url.searchParams.get('ct'), 'x-bio')
  assert.equal(url.searchParams.get('mt'), '8')
})

test('a campaign longer than Apple takes is cut to its 30 characters', () => {
  const url = new URL(storeFor(`?utm_campaign=${'a'.repeat(40)}`, IPHONE))
  assert.equal(url.searchParams.get('ct'), 'a'.repeat(30))
})

test('homepage tags its own links and later prompts without redirecting the visitor', () => {
  const apple = new URL('https://apps.apple.com/us/app/zuhd-news/id6760964753')
  const play = new URL('https://play.google.com/store/apps/details?id=news.zuhd.app')
  const other = new URL('https://play.google.com/store/apps/details?id=another.app')
  const anchors = [apple, play, other]
  for (const a of anchors) Object.assign(a, { getAttribute: () => a.href })
  const listeners = new Map()
  const tags = 'utm_source=facebook&utm_medium=social&utm_campaign=facebook-bio'
  runInNewContext(SCRIPT, {
    URL, URLSearchParams, encodeURIComponent,
    location: { search: `?${tags}&fbclid=discard&utm_term=discard&utm_content=discard`, replace: () => assert.fail('redirected') },
    navigator: { userAgent: ANDROID },
    document: {
      currentScript: { hasAttribute: (name) => name === 'data-store-links' },
      querySelectorAll: () => anchors,
      addEventListener: (type, fn) => listeners.set(type, fn),
    },
  })
  assert.equal(apple.search, '?pt=2189605&ct=facebook-bio&mt=8')
  assert.equal(referrerOf(play), tags)
  assert.equal(referrerOf(other), null)
  const late = { getAttribute: () => '/get', href: '/get' }
  listeners.get('click')({ target: { closest: () => late } })
  assert.equal(late.href, `/get?${tags}`)
})

test('Search follows a story to both stores without propagating click IDs', () => {
  const apple = new URL('https://apps.apple.com/us/app/zuhd-news/id6760964753')
  const play = new URL('https://play.google.com/store/apps/details?id=news.zuhd.app')
  const story = new URL('https://zuhd.news/a/a-story?lang=en')
  const external = new URL('https://other.example/a/story')
  for (const a of [apple, play, story, external]) Object.assign(a, { getAttribute: () => a.pathname })
  runInNewContext(SCRIPT, {
    URL, URLSearchParams, encodeURIComponent,
    location: { origin: 'https://zuhd.news', search: '?via=gs-zuhd-news-xx-01&gclid=discard' },
    document: {
      currentScript: { hasAttribute: () => true },
      querySelectorAll: () => [apple, play, story, external],
      addEventListener: () => {},
    },
  })
  assert.equal(story.search, '?lang=en&via=gs-zuhd-news-xx-01')
  assert.equal(external.search, '')
  assert.equal(apple.searchParams.get('ct'), 'gs-zuhd-news-xx-01')
  assert.equal(referrerOf(play), 'utm_source=google&utm_medium=cpc&utm_campaign=gs-zuhd-news-xx-01')
})
