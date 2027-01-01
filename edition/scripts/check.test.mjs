import assert from 'node:assert/strict'
import test from 'node:test'
import { english, missing, supported } from './check.mjs'

const on = (day) => ({ dates: [`2026-${day}T10:00:00Z`] })
const right = (source, text, known) => assert.deepEqual(missing(source, text, known), [])
const wrong = (source, text, lacks, known) => assert.deepEqual(missing(source, text, known), lacks)

test('a number written another way is the same number, and another amount is not', () => {
  right('They raised 8.5 billion yuan.', 'They raised 8.5bn yuan.')
  right('About 4200 people fled.', 'Some 4,200 people fled.')
  right('It costs 8 to 10 billion euros.', 'It costs at least 8 billion euros.')
  right('Two sailors and three officers died.', 'In all 3 officers died.')
  wrong('They raised 8.5 billion yuan.', 'They raised 8.5 million yuan.', ['8.5'])
  wrong('At least 534 died.', 'At least 53 died.', ['53'])
  wrong('One in four lost work.', 'About 1 lost work.', ['1'])
})
test('a year or a day comes from when the report was written, and a count never does', () => {
  right('The Senate vote on May 4 was lost.', 'The Senate lost the vote on 4 May 2026.', on('05-06'))
  right('The harvest was 29.61 million tonnes.', 'The 2026 harvest was 29.61 million tonnes.', on('12-30'))
  right('Bombs fell on Saturday.', 'The bombs fell on 26 December 2026.', on('12-27'))
  right('Unrest began on December 26.', 'The unrest began on 26 December 2026.', {
    dates: ['2027-01-01T08:00:00Z'],
  })
  wrong('Bombs fell on Saturday.', 'The bombs fell on 25 December.', ['25'], on('12-27'))
  wrong('The harvest was poor.', 'The 2025 harvest was poor.', ['2025'], on('12-30'))
  wrong('Many were killed.', 'In all 27 were killed.', ['27'], on('12-27'))
  wrong('Unrest began on December 26.', 'The unrest began on 26 December 2027.', ['2027'], {
    dates: ['2027-01-01T08:00:00Z'],
  })
})
test('a name in another form is the same name, and a name like it is not', () => {
  right('The EU set a limit of 15.', 'She proposed an EU-wide limit of 15.')
  right('The US released the photos.', 'He saw US-released photos from the United States.')
  right('The premier, Tarique Rahman, wrote.', 'Then Prime Minister Tarique Rahman wrote.')
  right('The WHO warned of cholera.', 'The World Health Organization warned of cholera.')
  right('The World Health Organization warned.', 'Then the WHO warned.')
  right('Troops left Cuba.', 'The Cuban army watched.')
  wrong('South Korea fired a missile.', 'Last night North Korea fired a missile.', ['North'])
  wrong('Wildfires burn in Australia.', 'Wildfires burn in Austria.', ['Austria.'])
  wrong('Voters in Nigeria waited.', 'Voters in Niger waited.', ['Niger'])
  wrong('Police stayed alive to the risk.', 'The officer Ali stayed.', ['Ali'])
  wrong('Talks were held in Doha.', 'Talks with Russia were held in Doha.', ['Russia'])
  wrong('Blumenthal asked for records.', 'Senator Richard Blumenthal asked.', ['Richard'])
})
test('an outlet in another language bears out its numbers and countries, and names it gives the words for', () => {
  const page =
    '钛资本研究院表示，本源量子融资近30亿元，国仪量子市值超过440亿元。美国拨款20亿美元。这是中国的融资总额。'
  assert.equal(english(page), false)
  right(page, 'The firm values it at 44 billion yuan, and the US gave $2 billion to others.')
  right(page, 'The firm, Titanium Capital, says so.', { as: { 'Titanium Capital': '钛资本' } })
  wrong(page, 'The firm, Titanium Capital, says so.', ['Titanium', 'Capital,'], {
    as: { 'Titanium Capital': '钛资金' },
  })
  wrong(page, 'The firm values it at 44 million yuan.', ['44'])
  const german =
    'Sie war die erste Frau, die in Ungarn von 1.250,5 Mio. Kronen leben konnte, und schrieb Gedichte.'
  right(german, 'She was the first in Hungary to live from 1,250.5 million crowns.')
  wrong(german, 'She was the first in Romania.', ['Romania.'])
})
test('markup never passes', () => {
  assert.equal(supported('A <b>word</b>.', 'A <b>word</b>.'), false)
})
