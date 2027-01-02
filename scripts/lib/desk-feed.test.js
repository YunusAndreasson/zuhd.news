// Run: node --test scripts/lib/desk-feed.test.js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BASE_TOKENS, DESK_EVENTS, DESK_TOKENS, deskAffordable, deskEvents, deskOfEvent, isDeskReport, isFiller } from './desk-feed.js'

// Headlines the two desks' queries gave on 2027-01-02.
const NEWS = [
  'Copper miners rise as Trump announces tariffs on refined copper imports',
  "China's BYD posts weakest sales growth in six years as competition intensifies",
  "South Korea's Exports Hit Record in 2026 on Chip Boom",
  "US Tightens Curbs On China's Access To Advanced AI Chips After Nvidia Scandal",
  'New York AI safety law requires incident reports',
  'As AI cranks up datacenter voltage, solid-state transformers take the strain',
  'Iran bans tankers from Gulf oil terminals as Qatar clears ports',
  'SPACs are back, and robot makers are lining up to use them',
  'Suryoday Small Finance Bank suspends internet banking after cyber incident',
  'Oil prices could top $100 again, analysts say, amid fresh U.S. strikes on Iran',
  'Watchdog fines bank over loans to farmers',
  'S. Korea blocks Naver\'s $11 bln takeover of top crypto exchange operator',
  'NRG Energy shares rise on 1.2 GW Texas gas plant deal for AI hyperscaler',
  'Why Broadcom Bankrolling Oracle\'s Chip Purchases for OpenAI Would Matter',
]
const FILLER = [
  'Best 3 stocks to buy: Sumeet Bagadia recommends Nestle, Axis Bank, Coal India shares',
  'BUILD-A-BEAR DEADLINE: ROSEN, A LEADING LAW FIRM, Encourages Build-A-Bear Workshop, Inc. Investors',
  'Kaplan Fox Reminds Investors of a Securities Class Action Against SK hynix Inc. (SKHY)',
  'Should You Sell Your Stocks When the Market Is Shaky? Here’s What 100 Years of History Suggest.',
  'Can XRP Reach $2 by the End of 2027?',
  'Give your work laptop the Windows 11 Pro treatment for just $9.97',
  'How to Use Gemini to Save the Location of Anything in Google Find Hub',
  'What to expect at CES 2027',
  'Stock split, bonus next week: Sheetal Cool Products, Stylam Industries shares in focus',
  'Why Are Cupid Shares Falling Today? Stock Crashes 35% In 2 Days',
  'Why is Reckitt Benckiser stock rallying today?',
  'SmartStop Self Storage REIT announces January 2027 dividend declaration',
  'Numerology Horoscope Today, December 31, 2026',
  '',
  undefined,
]

test('a report is told from a share tip, an advertisement and advice for the home', () => {
  for (const title of NEWS) assert.equal(isFiller(title), false, title)
  for (const title of FILLER) assert.equal(isFiller(title), true, String(title))
})

test('a desk offers only what there is text enough to write from', () => {
  assert.equal(isDeskReport({ title: NEWS[0], body: 'x'.repeat(400) }), true)
  assert.equal(isDeskReport({ title: NEWS[0], body: 'x'.repeat(300) }), false)
  assert.equal(isDeskReport({ title: FILLER[0], body: 'x'.repeat(4000) }), false)
  assert.equal(isDeskReport(undefined), false)
})

test('the desks add the events the main query did not have, in the order given', () => {
  const event = (uri, title) => ({ uri, title: { eng: title } })
  const found = [event('a', NEWS[0]), event('b', NEWS[1]), event('c', FILLER[0]), event('d', NEWS[2]), { uri: 'e' }]
  assert.deepEqual(deskEvents(found, [{ uri: 'a' }]).map((e) => e.uri), ['b', 'd'])
  const many = Array.from({ length: 50 }, (_, i) => event(`n${i}`, NEWS[0]))
  assert.equal(deskEvents(many, []).length, DESK_EVENTS)
})

test('an event is filed under the desk whose news it is, whatever category comes first', () => {
  assert.equal(deskOfEvent([{ uri: 'dmoz/Society/Issues' }, { uri: 'news/Business' }]), 'economy')
  assert.equal(deskOfEvent([{ uri: 'news/Business' }, { uri: 'news/Technology' }]), 'tech')
  assert.equal(deskOfEvent(undefined), 'economy')
})

test('the desks are asked for while the month has tokens for every other cycle', () => {
  const now = Date.parse('2027-01-02T10:00:00Z')
  assert.equal(deskAffordable({ availableTokens: 5000, usedTokens: 149 }, now), true)
  // 29 days and 14 hours hold 148 cycles.
  const needed = 148 * BASE_TOKENS + DESK_TOKENS
  assert.equal(deskAffordable({ availableTokens: 5000, usedTokens: 5000 - needed }, now), true)
  assert.equal(deskAffordable({ availableTokens: 5000, usedTokens: 5001 - needed }, now), false)
  // A whole month of cycles with the desks stays within the plan.
  assert.ok(31 * 5 * (BASE_TOKENS + DESK_TOKENS) < 5000)
  // An account that could not be read does not stop them.
  for (const usage of [null, {}, { availableTokens: 'many' }]) assert.equal(deskAffordable(usage, now), true)
})
