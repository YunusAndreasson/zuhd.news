// What to mail after a cycle, from the alert record and what was mailed before.
//
// The alert record (`lib/cycle-alert.js`) said that cycles were failing, and
// only the dashboard read it: from 2026-11-14 05:00 eight cycles in a row died
// on an expired Claude login, and the next human look was a day and a half
// later. `scripts/cycle/notify.js` runs after every cycle and mails from this.

/** Cycles between two mails about the same failure: about a day, at five a day. */
export const REMIND_EVERY = 5

/** Cycles a data source is wrong before it is mailed about, since one is often
 *  a timeout, and between two mails about it: about three days. */
export const DATA_AFTER = 2
export const DATA_REMIND_EVERY = 15

/** Cycles in a row without a new edition before it is mailed about: one is often a page over its time, and the last
 *  good edition stands meanwhile. Then about daily, as for a cycle that fails (`REMIND_EVERY`). */
export const EDITION_AFTER = 2

/** Free megabytes on the server under which its owner is told, and above which that is over. An edition being made needs
 *  some 250 beside the last one, and a full disk stops the news itself. */
export const DISK_LOW_MB = 1500
const DISK_FINE_MB = 2000

/** Lines of the cycle's log a mail carries, and the width each is cut to. */
const TAIL_LINES = 30
const TAIL_WIDTH = 240

/**
 * What was mailed, kept between cycles.
 *
 * @typedef {object} MailState
 * @property {string} [since] ISO, when the failure the mails are about began; absent when none is open
 * @property {number} [count] how many cycles that failure has lasted, as last seen
 * @property {number} [mailedAt] the count the last mail about it was sent at
 * @property {string} [reason] what the last mail said was wrong
 * @property {Record<string, { count: number, mailedAt?: number }>} [data] the data sources that have been failing, each with its cycles so far
 * @property {{ count: number, mailedAt?: number }} [edition] the cycles in a row that made no new edition
 * @property {string[]} [live] the kinds of fault on the live site that were mailed and are still there
 * @property {boolean} [diskLow] whether the disk running full was mailed, and it still is
 * @property {string} [loginWarnedOn] the UTC date the login warning was last mailed
 */

/** @typedef {{ subject: string, text: string }} Mail */

/**
 * The mails this cycle calls for, and the state to keep after they are sent.
 *
 * @param {object} seen
 * @param {import('./cycle-alert.js').CycleAlert | null} seen.alert the record on disk after this cycle
 * @param {MailState} seen.state
 * @param {string | undefined} seen.result systemd's `SERVICE_RESULT`; undefined outside systemd
 * @param {string | undefined} seen.loginWarning the CLI's warning that its login is ending, as the log printed it
 * @param {Record<string, string>} [seen.dataAlerts] what the cycle's log said is wrong with a data source, by source (`dataAlertsIn`)
 * @param {import('./cycle-edition.js').EditionReport | null} [seen.edition] what became of the new edition; null for a cycle that made none
 * @param {import('./live-check.js').LiveReport | null} [seen.live] what the cycle found when it opened the live site; null when it did not
 * @param {number} [seen.freeMb] megabytes free on the server's disk; left out when that could not be read
 * @param {string} seen.logTail the end of the cycle's log
 * @param {string | undefined} seen.log the cycle's log file
 * @param {number} seen.now
 * @returns {{ mails: Mail[], state: MailState }}
 */
export function decide({ alert, state, result, loginWarning, dataAlerts = {}, edition = null, live = null, freeMb, logTail, log, now }) {
  const at = new Date(now).toISOString()
  /** @type {Mail[]} */
  const mails = []
  /** @type {MailState} */
  let next = { ...state }
  // A cycle the unit stopped before the cycle could write a record (a timeout,
  // a kill, a crash in the wrapper) failed all the same.
  const stopped = !alert && result !== undefined && result !== 'success'
  if (alert || stopped) {
    const count = alert ? alert.consecutive : (state.count ?? 0) + 1
    const reason = alert?.reason ?? `the cycle service ended with "${result}" before the cycle could say why`
    const failure = { reason, count, since: state.since ?? alert?.since ?? at, log: alert?.log || log, logTail }
    // A cycle that ran cleanly and found nothing new to publish is not a
    // failure on its own; two in a row are worth a look.
    const quiet = Boolean(alert) && result === 'success'
    if (!state.since) {
      if (count >= (quiet ? 2 : 1)) {
        mails.push(failingMail(failure))
        next = { ...next, since: failure.since, count, mailedAt: count, reason }
      }
    } else {
      next.count = count
      if (count >= (state.mailedAt ?? 0) + REMIND_EVERY) {
        mails.push(failingMail({ ...failure, still: true }))
        next.mailedAt = count
        next.reason = reason
      }
    }
  } else if (state.since) {
    mails.push(recoveredMail({ since: state.since, count: state.count ?? 1, reason: state.reason, at }))
    delete next.since
    delete next.count
    delete next.mailedAt
    delete next.reason
  }
  const today = at.slice(0, 10)
  if (loginWarning && state.loginWarnedOn !== today) {
    mails.push(loginMail(loginWarning))
    next.loginWarnedOn = today
  }
  // A cycle that failed may have stopped before the data was fetched, and says
  // nothing about it either way.
  if (!alert && !stopped) {
    /** @type {NonNullable<MailState['data']>} */
    const data = {}
    /** @type {string[]} */
    const due = []
    for (const [source, wrong] of Object.entries(dataAlerts)) {
      const was = state.data?.[source]
      const count = (was?.count ?? 0) + 1
      const mail = count >= (was?.mailedAt === undefined ? DATA_AFTER : was.mailedAt + DATA_REMIND_EVERY)
      data[source] = { count, ...(mail ? { mailedAt: count } : was?.mailedAt === undefined ? {} : { mailedAt: was.mailedAt }) }
      if (mail) due.push(`${source}, ${count} cycles in a row: ${wrong}`)
    }
    if (due.length > 0) mails.push(dataMail(due, log))
    delete next.data
    if (Object.keys(data).length > 0) next.data = data
  }
  // A cycle that never came to the edition says nothing about it.
  if (edition?.outcome === 'new') delete next.edition
  else if (edition) {
    const was = state.edition
    const count = (was?.count ?? 0) + 1
    const mail = count >= (was?.mailedAt === undefined ? EDITION_AFTER : was.mailedAt + REMIND_EVERY)
    next.edition = { count, ...(mail ? { mailedAt: count } : was?.mailedAt === undefined ? {} : { mailedAt: was.mailedAt }) }
    if (mail) mails.push(editionMail(edition, count, log))
  }
  // Each kind of fault once for as long as it lasts: the next cycle looks again, and what is gone by then may be told
  // anew. What a second deploy put right is in the record and not worth a mail.
  if (live && live.outcome !== 'unmeasured') {
    const kinds = live.outcome === 'faulty' ? [...new Set(live.faults.map((f) => f.kind))] : live.outcome === 'back' ? [WENT_BACK] : []
    const unheard = kinds.filter((kind) => !state.live?.includes(kind))
    if (unheard.length > 0) mails.push(liveMail(live, unheard, log))
    delete next.live
    if (kinds.length > 0) next.live = kinds
  }
  if (freeMb !== undefined) {
    if (freeMb < DISK_LOW_MB && !state.diskLow) {
      mails.push(diskMail(freeMb))
      next.diskLow = true
    } else if (freeMb > DISK_FINE_MB) delete next.diskLow
  }
  return { mails, state: next }
}

/**
 * The end of a log, as a mail carries it.
 *
 * @param {string} text
 */
export function tailOf(text) {
  return text
    .trimEnd()
    .split('\n')
    .slice(-TAIL_LINES)
    .map((line) => (line.length > TAIL_WIDTH ? `${line.slice(0, TAIL_WIDTH)}…` : line))
    .join('\n')
}

/** The CLI's own line when its login is about to end, as the cycle's log printed it. */
export function loginWarningIn(text) {
  return /^Warning: this sign-in (?:ends|can end)[^\n]*/m.exec(text)?.[0]
}

/** The line a stage prints about a data source that has stopped answering. */
export const dataAlert = (/** @type {string} */ source, /** @type {string} */ wrong) => `DATA ALERT: ${source}: ${wrong}`

/** Those lines, as the cycle's log printed them: source to what is wrong. */
export function dataAlertsIn(/** @type {string} */ text) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const [, source, wrong] of text.matchAll(/^DATA ALERT: ([^:\n]+): ([^\n]+)$/gm)) out[source] = wrong
  return out
}

const AUTH_HINT =
  'The Claude login on the server has ended. Run `claude setup-token` on the server and put the token in /root/zuhd.news/.env as CLAUDE_CODE_OAUTH_TOKEN (or run `claude auth login`).'

/**
 * @param {{ reason: string, count: number, since: string, log: string | undefined, logTail: string, still?: boolean }} f
 * @returns {Mail}
 */
function failingMail({ reason, count, since, log, logTail, still }) {
  const cycles = `${count} cycle${count === 1 ? '' : 's'}`
  const lines = [
    still ? `Cycles are still not publishing: ${cycles} in a row since ${since}.` : `A cycle ended without publishing (${cycles} in a row since ${since}).`,
    '',
    `Why: ${reason}`,
  ]
  if (/authentication failed/i.test(reason)) lines.push('', AUTH_HINT)
  lines.push('', `Log: ${log || 'none'}`, 'Status: systemctl status zuhd-news-cycle', '', '--- end of the log ---', logTail || '(empty)')
  return { subject: `zuhd.news: ${still ? `still failing, ${cycles}` : 'a cycle failed'}: ${reason}`, text: lines.join('\n') }
}

/**
 * @param {{ since: string, count: number, reason: string | undefined, at: string }} r
 * @returns {Mail}
 */
function recoveredMail({ since, count, reason, at }) {
  const cycles = `${count} cycle${count === 1 ? '' : 's'}`
  return {
    subject: 'zuhd.news: cycles are publishing again',
    text: [`A cycle published at ${at}, after ${cycles} that did not (since ${since}).`, reason ? `The last reason given: ${reason}` : ''].filter(Boolean).join('\n'),
  }
}

/**
 * @param {string[]} due one line a source
 * @param {string | undefined} log
 * @returns {Mail}
 */
function dataMail(due, log) {
  return {
    subject: `zuhd.news: data has stopped arriving: ${due.map((d) => d.split(',')[0]).join(', ')}`,
    text: ['Cycles are publishing, and some of the data behind the charts is not arriving.', '', ...due, '', `Log: ${log || 'none'}`].join('\n'),
  }
}

/**
 * @param {import('./cycle-edition.js').EditionReport} edition
 * @param {number} count
 * @param {string | undefined} log
 * @returns {Mail}
 */
function editionMail({ state, outcome, why, missing }, count, log) {
  const stands =
    state === 'build'
      ? 'The switch is on build, so readers see nothing of this.'
      : outcome === 'kept'
        ? 'Readers see the last good edition. The stories, the apps and the briefing are published as usual.'
        : 'The stories, the apps and the briefing are published as usual.'
  return {
    subject: `zuhd.news: no new front page for ${count} cycles`,
    text: [
      `The last ${count} cycles that should have made a new edition did not.`, '', `Why, the last time: ${why ?? 'it did not say'}`, '', stands,
      ...(missing?.length ? ['', `Missing: ${missing.join('; ')}`] : []),
      '', `Log: ${log || 'none'}`, 'What each step said: edition/node_modules/.cache/edition-publish.log', 'How to go back to the old front page: edition/RUNBOOK.md',
    ].join('\n'),
  }
}

/** The kind a new edition is mailed under that had to make way for the one before it. */
const WENT_BACK = 'new front page'

/**
 * @param {import('./live-check.js').LiveReport} live
 * @param {string[]} kinds the kinds of fault not mailed before
 * @param {string | undefined} log
 * @returns {Mail}
 */
function liveMail({ outcome, tried, faults }, kinds, log) {
  const found = faults.map((f) => `- ${f.what}`)
  const only = (/** @type {string} */ part) => faults.every((f) => f.part === part)
  const done =
    outcome === 'back'
      ? 'Deploying it once more did not help, so the last edition that was sound is out again, with the newest stories and data under it. The next cycle makes a new one.'
      : only('silent')
        ? 'No deploy would help against that. Open the site from another connection, and look at https://www.cloudflarestatus.com.'
        : only('script')
          ? 'The pages and their pictures are there, and a script on them fails in a browser. Nothing was deployed for it.'
          : tried === 'back'
            ? 'Deploying the site once more did not help, nor did the last edition that was sound.'
            : tried === 'deploy'
              ? 'Deploying the site once more did not help.'
              : 'It was not deployed again, for too little of the cycle was left.'
  return {
    subject: outcome === 'back' ? 'zuhd.news: the new front page was at fault, and the one before it is back' : `zuhd.news: the live site is at fault: ${kinds.join(', ')}`,
    text: [
      `After the last deploy the cycle opened the live site and found ${outcome === 'back' ? 'the new front page at fault' : 'this'}:`, '', ...found, '', done, '',
      'Every cycle looks again. This is mailed once for each kind of fault while it lasts.', '',
      `Log: ${log || 'none'}`, 'To look yourself: node scripts/cycle/live-check.js .cache/site', 'How to go back to the old front page: edition/RUNBOOK.md',
    ].join('\n'),
  }
}

/**
 * @param {number} freeMb
 * @returns {Mail}
 */
function diskMail(freeMb) {
  return {
    subject: `zuhd.news: the server's disk is nearly full, ${(freeMb / 1000).toFixed(1)} GB left`,
    text: [
      `${Math.round(freeMb)} MB are free on the server, and under ${DISK_LOW_MB} it is time to make room: with a full disk no cycle can build the site.`, '',
      'What takes the room: du -xm --max-depth=3 /root /var | sort -n | tail -30', '',
      `This is mailed once, and again only after there were more than ${DISK_FINE_MB} MB free.`,
    ].join('\n'),
  }
}

/**
 * @param {string} warning
 * @returns {Mail}
 */
function loginMail(warning) {
  return {
    subject: 'zuhd.news: the Claude login on the server is ending',
    text: [`The last cycle's log says:`, '', warning, '', AUTH_HINT.replace('has ended', 'is about to end')].join('\n'),
  }
}
