// Run: node --test scripts/lib/desk-feed.test.js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ECONOMY_OUTLETS, OUTLET_GROUPS, TECH_OUTLETS, deskOf, filedBy, isDeskReport, isFiller } from './desk-feed.js'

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
  'Israel Reviews Domestic Gas Needs before Setting Export Policy',
  'Roblox warns of malicious games that can hack players\' Windows PCs',
  'Mars Is Not Geologically Dead And Could Contain Habitable Pockets',
  'DSI launches export system with first 58,000-tonne coal shipment to Bangladesh',
  'Turned away on New Year\'s Day as SHA contracts lapse',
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
  // And what the groups of outlets gave the same day.
  'HPPWRSAV - HPPWRSAV.EXE - Program Information',
  'QuickBooks Desktop Pro Plus 2024 is just $299.99 for a year',
  'Pansophy is a $55.97 AI assistant that keeps chats saved locally',
  'Science word of the day: Hawking radiation',
  'Full moons of 2027: When to see 3 lunar eclipses',
  'Press Release',
  'Oyedepo releases five 2027 prophecies, predicts \'spiritual revolution\'',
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

test('an article is filed under the desk whose news it is, whatever category comes first', () => {
  assert.equal(deskOf([{ uri: 'dmoz/Society/Issues' }, { uri: 'news/Business' }]), 'economy')
  assert.equal(deskOf([{ uri: 'news/Business' }, { uri: 'news/Technology' }]), 'tech')
  assert.equal(deskOf(undefined), 'economy')
  assert.equal(deskOf([{ uri: 'news/Business' }], 'tech'), 'tech', 'a technology outlet on a company')
  assert.equal(deskOf([{ uri: 'news/Business' }, { uri: 'iptc/conflict,_war_and_peace' }], 'economy'), null, 'an air raid on an oil site')
  assert.equal(deskOf([{ uri: 'news/Politics' }], 'tech'), null)
})

test('a group\'s story is filed by the search that is a desk, and by its own subject otherwise', () => {
  assert.equal(filedBy('science', [{ uri: 'news/Science' }]), 'science')
  assert.equal(filedBy('trade', [{ uri: 'news/Business' }]), 'economy')
  assert.equal(filedBy('muslim-world', [{ uri: 'news/Business' }]), null)
})

test('an outlet has one group, and none that has a desk of its own', () => {
  const named = Object.values(OUTLET_GROUPS).flatMap((g) => g.sourceUri)
  assert.equal(new Set(named).size, named.length)
  assert.deepEqual(named.filter((o) => TECH_OUTLETS.includes(o) || (o !== 'economist.com' && ECONOMY_OUTLETS.includes(o))), [])
})
