const assert = require('node:assert/strict')
const mod = require(process.argv[2])
const { recordLine: line, seriesRecord, TRAFFIC_RECORD } = mod
const high = [...Array(30).fill(1), 2]
const since = [3, ...high]
const days = high.map((_, i) => String(i))
const span = { spanDays: 31 }
const missing = label => line(since, [label, ...days], undefined, span)
const probes = [
  () => assert.deepEqual(Object.keys(mod).sort(), ['PRICE_RECORD', 'RECORD_MIN_RUN', 'TRAFFIC_RECORD', 'recordLine', 'seriesRecord', 'spanWords']),
  () => assert.equal(missing(undefined), undefined),
  () => assert.equal(missing(''), undefined),
  () => assert.equal(missing(' \t\u00a0'), undefined),
  () => [NaN, Infinity, -Infinity].forEach(spanDays => assert.equal(line(high, days, undefined, { spanDays }), undefined)),
  () => [0, -365].forEach(spanDays => assert.equal(line(high, days, undefined, { spanDays }), undefined)),
  () => assert.equal(line(since, ['Jan', ...days], undefined, { spanDays: NaN }), 'Highest since Jan.'),
  () => assert.equal(line([3, 5, 2], ['a','b','c'], TRAFFIC_RECORD, {min: 2, ...span}), 'Fewest ships in a month.'),
  () => [ [31, 'a month'], [731, 'two years'] ].forEach(([spanDays, words]) => assert.equal(line(high, days, undefined, {spanDays}), 'Highest in '+words+'.')),
  () => [1, NaN].forEach(v => assert.equal(line([...high.slice(0,-1), v], days, undefined, span), undefined)),
  () => assert.equal(line(Object.freeze([...Array(100000).fill(1), 2]), Object.freeze(Array(100001).fill('x')), undefined, span), 'Highest in a month.'),
  () => assert.deepEqual(seriesRecord([1,4,3,2], ['a','b','c','d']), {extreme:'low',since:'a',run:2}),
]
console.log(JSON.stringify(probes.map(check => {
  try { check(); return 1 } catch { return 0 }
})))
