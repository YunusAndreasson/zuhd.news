import assert from 'node:assert/strict'
import { test } from 'node:test'
import { companyName, namedShare } from './company-names.js'
import { namedOutlets, outletName } from './outlet-names.js'

test('a company is called what a reader calls it', () => {
  for (const [register, name] of [
    ['Oatly Group AB (publ)', 'Oatly'],
    ['Coinbase Global, Inc.', 'Coinbase'],
    ['Space Exploration Technologies Corp.', 'SpaceX'],
    ['Alibaba Group Holding Limited', 'Alibaba'],
    ['The Goldman Sachs Group, Inc.', 'Goldman Sachs'],
    ['Yunnan Lincang Xinyuan Germanium Industry Co.,LTD', 'Yunnan Germanium'],
    ['Saudi Arabian Oil Company', 'Saudi Aramco'],
    ['Anglo American plc', 'Anglo American'],
    ['SAP SE', 'SAP'],
    ['BYD Company Limited', 'BYD'],
    ['SK hynix Inc.', 'SK hynix'],
    ['State Bank of India', 'State Bank of India'],
    ['JD.com, Inc.', 'JD.com'],
    // Nothing but a legal form is left as it came.
    ['Co', 'Co'],
  ]) {
    assert.equal(companyName(register), name)
    assert.equal(companyName(name), name, `${name} is already named`)
  }
})

test('a share carries its exchange by name, once, and its currency as the feed gave it', () => {
  const row = { id: 'stocks:AAL.L', label: 'Anglo American plc', unit: 'GBP', sourceLabel: 'Yahoo Finance · LSE' }
  const named = namedShare(row)
  assert.deepEqual(named, { ...row, label: 'Anglo American', sourceLabel: 'Yahoo Finance · London' })
  assert.deepEqual(namedShare(named), named)
  const brent = { id: 'brent', label: 'Brent crude', unit: '$/bbl', sourceLabel: 'Yahoo Finance · NYMEX' }
  assert.equal(namedShare(brent), brent)
})

test('an outlet given as its address is named, and one named so is left', () => {
  assert.equal(outletName('www.Bluewin.ch'), 'Bluewin')
  assert.equal(outletName('TheRegister.com'), 'The Register')
  assert.equal(outletName('Al Jazeera Online'), 'Al Jazeera')
  assert.equal(outletName('Anadolu Ajansı'), 'Anadolu Agency')
  assert.equal(outletName('مدى مصر'), 'Mada Masr')
  for (const own of ['Phys.org', 'Investing.com', 'netzpolitik.org', 'Reuters']) assert.equal(outletName(own), own)
  const kept = { name: 'Reuters', url: 'https://reuters.com' }
  const [a, b] = namedOutlets([kept, { name: 'semafor.com', angle: 'x' }])
  assert.equal(a, kept)
  assert.deepEqual(b, { name: 'Semafor', angle: 'x' })
})
