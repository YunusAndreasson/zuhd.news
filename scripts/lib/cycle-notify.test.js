import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA_REMIND_EVERY, DISK_LOW_MB, REMIND_EVERY, dataAlert, dataAlertsIn, decide, loginWarningIn, tailOf } from './cycle-notify.js'
import { mailConfig } from './mail.js'

const NOW = Date.parse('2026-11-15T18:05:00Z')
const AUTH = "claude CLI authentication failed — re-run 'claude' interactively on the server to log in"
const alertOf = (consecutive, reason = AUTH) => ({ at: '2026-11-15T18:05:00.000Z', reason, log: '/logs/x.log', consecutive, since: '2026-11-14T05:01:45.578Z' })
const seen = (o) => ({ alert: null, state: {}, result: 'success', loginWarning: undefined, logTail: 'tail', log: '/logs/x.log', now: NOW, ...o })

test('the first failed cycle is mailed at once, with what to do about a login', () => {
  const { mails, state } = decide(seen({ alert: alertOf(1), result: 'exit-code' }))
  assert.equal(mails.length, 1)
  assert.match(mails[0].subject, /a cycle failed: claude CLI authentication failed/)
  assert.match(mails[0].text, /claude setup-token/)
  assert.match(mails[0].text, /--- end of the log ---\ntail/)
  assert.deepEqual(state, { since: '2026-11-14T05:01:45.578Z', count: 1, mailedAt: 1, reason: AUTH })
})

test('one quiet cycle is not mailed; a second in a row is', () => {
  const quiet = 'no articles published'
  const one = decide(seen({ alert: alertOf(1, quiet), result: 'success' }))
  assert.equal(one.mails.length, 0)
  assert.deepEqual(one.state, {})
  const two = decide(seen({ alert: alertOf(2, quiet), result: 'success', state: one.state }))
  assert.equal(two.mails.length, 1)
  assert.doesNotMatch(two.mails[0].text, /setup-token/, 'no login advice for a reason that is not the login')
})

test('a failure that lasts is mailed again about once a day, not every cycle', () => {
  let state = decide(seen({ alert: alertOf(1), result: 'exit-code' })).state
  const sent = []
  for (let n = 2; n <= 1 + 2 * REMIND_EVERY; n++) {
    const r = decide(seen({ alert: alertOf(n), result: 'exit-code', state }))
    state = r.state
    if (r.mails.length) sent.push(n)
  }
  assert.deepEqual(sent, [1 + REMIND_EVERY, 1 + 2 * REMIND_EVERY])
  assert.match(decide(seen({ alert: alertOf(1 + 3 * REMIND_EVERY), result: 'exit-code', state })).mails[0].subject, /still failing, 16 cycles/)
})

test('the first cycle that publishes after a mailed failure says so, once', () => {
  const failing = decide(seen({ alert: alertOf(8), result: 'exit-code' })).state
  const back = decide(seen({ alert: null, result: 'success', state: failing }))
  assert.equal(back.mails.length, 1)
  assert.match(back.mails[0].subject, /publishing again/)
  assert.match(back.mails[0].text, /after 8 cycles that did not \(since 2026-11-14T05:01:45.578Z\)/)
  assert.deepEqual(back.state, {})
  assert.equal(decide(seen({ alert: null, state: back.state })).mails.length, 0)
})

test('a cycle the unit stopped before it wrote a record is a failure too', () => {
  const first = decide(seen({ alert: null, result: 'timeout' }))
  assert.equal(first.mails.length, 1)
  assert.match(first.mails[0].text, /ended with "timeout"/)
  let state = first.state
  let mailed = 0
  for (let n = 2; n <= 1 + REMIND_EVERY; n++) {
    const r = decide(seen({ alert: null, result: 'timeout', state }))
    state = r.state
    mailed += r.mails.length
  }
  assert.equal(mailed, 1, 'the count it keeps itself reaches the reminder')
  assert.equal(state.count, 1 + REMIND_EVERY)
})

test('a quiet success with nothing open sends nothing; outside systemd a record still counts', () => {
  assert.deepEqual(decide(seen({})), { mails: [], state: {} })
  assert.equal(decide(seen({ alert: alertOf(1), result: undefined })).mails.length, 1)
})

test('the login warning is mailed once a day, beside whatever else is sent', () => {
  const warning = 'Warning: this sign-in ends between 2026-11-11 and 2026-11-14 (in 1 day at the earliest).'
  const first = decide(seen({ loginWarning: warning }))
  assert.equal(first.mails.length, 1)
  assert.match(first.mails[0].subject, /login on the server is ending/)
  assert.equal(first.state.loginWarnedOn, '2026-11-15')
  assert.equal(decide(seen({ loginWarning: warning, state: first.state })).mails.length, 0)
  assert.equal(decide(seen({ loginWarning: warning, state: first.state, now: NOW + 86_400_000 })).mails.length, 1)
  assert.equal(decide(seen({ loginWarning: warning, alert: alertOf(1), result: 'exit-code' })).mails.length, 2)
})

test('the log is read for the CLI warning and cut to a tail a mail can carry', () => {
  const log = `--- Stage 2: Writer ---\nWarning: this sign-in can end at any time from now until 2026-11-14. Renewing it does not move that date.\nWriter exit: 0\n`
  assert.equal(loginWarningIn(log), 'Warning: this sign-in can end at any time from now until 2026-11-14. Renewing it does not move that date.')
  assert.equal(loginWarningIn('Writer exit: 0\n'), undefined)
  const long = Array.from({ length: 50 }, (_, i) => `line ${i} ${'x'.repeat(i === 49 ? 400 : 1)}`).join('\n')
  const tail = tailOf(`${long}\n\n`).split('\n')
  assert.equal(tail.length, 30)
  assert.equal(tail[0], 'line 20 x')
  assert.ok(tail[29].endsWith('…') && tail[29].length === 241)
})

test('mail is off without an account, Gmail and the support address by default', () => {
  assert.equal(mailConfig({}), null)
  assert.equal(mailConfig({ SMTP_USER: 'a@example.com' }), null)
  assert.deepEqual(mailConfig({ SMTP_USER: ' a@example.com ', SMTP_PASS: 'abcd efgh ijkl mnop' }), {
    host: 'smtp.gmail.com',
    port: 587,
    user: 'a@example.com',
    pass: 'abcdefghijklmnop',
    to: 'support@zuhd.news',
    from: 'zuhd.news cycle <a@example.com>',
  })
  const other = mailConfig({ SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_HOST: 'mail.example.com', SMTP_PORT: '465', ALERT_EMAIL_TO: 'ops@example.com', ALERT_EMAIL_FROM: 'Ops <u@example.com>' })
  assert.deepEqual([other?.host, other?.port, other?.to, other?.from], ['mail.example.com', 465, 'ops@example.com', 'Ops <u@example.com>'])
})

test('a data source that stops answering is mailed in its second cycle, then every three days', () => {
  const wrong = { polymarket: 'no fresh row this cycle; the last ones read are shown' }
  assert.deepEqual(dataAlertsIn(`Wrote it\n${dataAlert('polymarket', wrong.polymarket)}\nDone\n`), wrong)
  assert.deepEqual(dataAlertsIn('no DATA ALERT: here'), {})

  let { mails, state } = decide(seen({ dataAlerts: wrong }))
  assert.equal(mails.length, 0, 'one cycle is often a timeout')
  ;({ mails, state } = decide(seen({ dataAlerts: wrong, state })))
  assert.equal(mails.length, 1)
  assert.match(mails[0].subject, /data has stopped arriving: polymarket/)
  let sent = 0
  for (let i = 0; i < DATA_REMIND_EVERY; i++) {
    ;({ mails, state } = decide(seen({ dataAlerts: wrong, state })))
    sent += mails.length
  }
  assert.equal(sent, 1)
  // A failed cycle may never have reached the fetch, and clears nothing.
  assert.deepEqual(decide(seen({ alert: alertOf(1), result: 'exit-code', state })).state.data, state.data)
  // It answered: the count starts over.
  assert.equal(decide(seen({ state })).state.data, undefined)
})

test('a cycle without a new edition is not mailed about; two in a row are, and then about daily', () => {
  /** @type {import('./cycle-edition.js').EditionReport} */
  const kept = { state: 'live', outcome: 'kept', why: 'the pages are too slow', missing: ['chart'] }
  const one = decide(seen({ edition: kept }))
  assert.equal(one.mails.length, 0)
  const two = decide(seen({ edition: kept, state: one.state }))
  assert.equal(two.mails.length, 1)
  assert.equal(two.mails[0].subject, 'zuhd.news: no new front page for 2 cycles')
  assert.match(two.mails[0].text, /the pages are too slow[\s\S]*Readers see the last good edition[\s\S]*Missing: chart/)
  let { state } = two
  const sent = []
  for (let n = 3; n <= 2 + REMIND_EVERY; n++) {
    const r = decide(seen({ edition: { ...kept, outcome: 'failed' }, state }))
    state = r.state
    if (r.mails.length) sent.push(n)
  }
  assert.deepEqual(sent, [2 + REMIND_EVERY])
  // A cycle with nothing new makes none, and is no answer; a new one starts the count over.
  assert.deepEqual(decide(seen({ state })).state, state)
  assert.deepEqual(decide(seen({ edition: { outcome: 'new', why: null }, state })).state, {})
  assert.match(decide(seen({ edition: { ...kept, state: 'build' }, state: one.state })).mails[0].text, /readers see nothing of this/)
})

/** @param {import('./live-check.js').LiveReport['outcome']} outcome @param {[import('./live-check.js').Fault['part'], string, string][]} [faults] @param {'deploy' | 'back' | null} [tried] @returns {import('./live-check.js').LiveReport} */
const opened = (outcome, faults = [], tried = null) => ({ outcome, tried, faults: faults.map(([part, kind, what]) => ({ part, kind, what })), seen: {}, seconds: 6 })

test('a fault on the live site is mailed at once, once for each kind while it lasts', () => {
  const missing = opened('faulty', [['edition', 'pictures', '/photo/a.webp answers 404'], ['edition', 'pictures', '/photo/b.webp answers 404']], 'back')
  const first = decide(seen({ live: missing }))
  assert.equal(first.mails.length, 1)
  assert.equal(first.mails[0].subject, 'zuhd.news: the live site is at fault: pictures')
  assert.match(first.mails[0].text, /- \/photo\/a\.webp answers 404\n- \/photo\/b\.webp[\s\S]*nor did the last edition that was sound/)
  assert.equal(decide(seen({ live: missing, state: first.state })).mails.length, 0)
  // Another kind beside it is news, and only that is named.
  const more = decide(seen({ live: opened('faulty', [['edition', 'pictures', 'a'], ['rest', "the apps' data", 'b']], 'deploy'), state: first.state }))
  assert.equal(more.mails[0].subject, "zuhd.news: the live site is at fault: the apps' data")
  // A cycle that did not look, or could not tell, changes nothing; a sound site starts over.
  assert.deepEqual(decide(seen({ state: more.state })).state, more.state)
  assert.deepEqual(decide(seen({ live: opened('unmeasured'), state: more.state })).state, more.state)
  assert.deepEqual(decide(seen({ live: opened('sound'), state: more.state })), { mails: [], state: {} })
  assert.deepEqual(decide(seen({ live: opened('healed', [['edition', 'pictures', 'a']], 'deploy') })), { mails: [], state: {} }, 'what was put right is not mailed')
})

test('each mail about the live site says what was done about it', () => {
  const said = (/** @type {import('./live-check.js').LiveReport} */ live) => decide(seen({ live })).mails[0]
  const back = said(opened('back', [['edition', 'pages', '/tech answers 404']], 'back'))
  assert.equal(back.subject, 'zuhd.news: the new front page was at fault, and the one before it is back')
  assert.match(back.text, /\/tech answers 404[\s\S]*the last edition that was sound is out again/)
  assert.match(said(opened('faulty', [['silent', 'no answer', '/ does not answer']])).text, /No deploy would help/)
  assert.match(said(opened('faulty', [['script', 'a script', '/: x is not defined']])).text, /Nothing was deployed for it/)
  assert.match(said(opened('faulty', [['rest', 'briefing', 'a']])).text, /too little of the cycle was left/)
})

test('a disk running full is mailed once, also after a cycle that failed, until there is room again', () => {
  const low = decide(seen({ freeMb: DISK_LOW_MB - 1, alert: alertOf(1), result: 'exit-code' }))
  assert.match(low.mails[1].subject, /the server's disk is nearly full, 1\.5 GB left/)
  const { state } = low
  assert.equal(decide(seen({ freeMb: 900, state: { diskLow: true } })).mails.length, 0)
  assert.equal(decide(seen({ freeMb: DISK_LOW_MB + 50, state: { diskLow: true } })).state.diskLow, true, 'a little room is not room')
  assert.equal(decide(seen({ freeMb: 2400, state: { diskLow: true } })).state.diskLow, undefined)
  assert.equal(state.diskLow, true)
  assert.deepEqual(decide(seen({ freeMb: 3600 })), { mails: [], state: {} })
})
