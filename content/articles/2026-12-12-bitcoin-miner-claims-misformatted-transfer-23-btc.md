---
title: "Miner Claims Misformatted Bitcoin"
date: "2026-12-12T17:43:48Z"
category: "tech"
location: "New York"
lat: 40.71
lng: -74.01
sources:
  - name: "CoinDesk"
    url: "https://www.coindesk.com/business/2026/12/12/a-bitcoin-miner-scoops-up-usd1-1-million-in-misplaced-btc-after-apparent-transfer-error"
    country: "US"
    sentiment: 0
    image: "https://cdn.sanity.io/images/s3y3vcno/production/15569874f2b9412edcf4f48704e5bbfac7d33fe1-2500x1560.jpg?auto=format&fit=crop&crop=focalpoint&w=1200&h=675&q=75"
    angle: "walks through the Taproot-format error and the coinbase transaction that let the miner claim the 23.2 BTC"
concepts:
  - "Bitcoin"
  - "Taproot"
entities:
  - mention: "Bitcoin"
    indicatorId: "btc"
    kind: "crypto"
subjects: []
venues: []
thermal: false
starterReview: {"revision":"de4544b06b177d5409d31c47cdb2c7815a8613a7da4f2cf29234e331fe2744d2","domain":"technology","exclusions":[],"actors":"unknown","measurement":"23.2 bitcoin","sourceIndex":0,"subjectChart":null}
starterEligible: false
---

New York — 23.2 bitcoin sat spendable by anyone for 45 hours.

Funds untouched for over a decade lost their signature protection in one malformed transfer.

Its outputs held 20 bytes where Taproot needs 32, so the rules let anyone spend them, Galaxy's Alex Thorn said.

Ordinary users could not claim it, because Bitcoin Core normally won't relay such transactions, but miners choose their blocks.

No one has identified the miner or the holder who moved the coins.
