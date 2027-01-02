// The cycles the harness runs (`cycle-harness.js`): a healthy one for each
// kind of cycle the schedule produces, and one for each way the script leaves
// its main path. A recorded run of each is in `fixtures/cycle/`.
//
// A scenario is a moment and a set of rules. The moment decides the kind: the
// script reads the hour and the weekday off `date` and nothing else. A rule
// names a call and says how the stub answers it; a rule with several answers
// gives them in turn, so "fails once, then works" is two answers.

import { lookLine, statusOf } from './live-check.js'

/** @typedef {import('./cycle-harness.js').Scenario} Scenario */
/** @typedef {Scenario['rules'][number]} Rule */
/** @typedef {Rule['answers'][number]} Answer */

const A = 'content/articles/2026-10-08-fed-raises-rates.md'
const B = 'content/articles/2026-10-08-hormuz-traffic-dips.md'

/** @param {string} title @param {string} city */
const article = (title, city) =>
  `---\ntitle: "${title}"\ndate: "2026-10-08T17:27:44Z"\ncategory: "economy"\nlocation: "${city}"\nsources:\n  - name: "Dawn"\n    url: "https://www.dawn.com/news/1"\n---\n\n${city} — One.\n\nTwo.\n\nThree.\n\nFour.\n`

const SELECTION = `${JSON.stringify([
  { suggestedSlug: '2026-10-08-fed-raises-rates', title: 'Fed Raises Rates', category: 'economy', sources: [{ name: 'Dawn', url: 'https://www.dawn.com/news/1' }] },
  { suggestedSlug: '2026-10-08-hormuz-traffic-dips', title: 'Hormuz Traffic Dips', category: 'economy', sources: [{ name: 'Dawn', url: 'https://www.dawn.com/news/2' }] },
])}\n`

const PUSH = '{"articles":[{"slug":"2026-10-08-fed-raises-rates","title":"Fed Raises Rates","category":"economy","body":"The Federal Reserve raised","eventCoverage":12,"importance":6}]}'
const PUSHED = '{"articles":[{"slug":"2026-10-08-fed-raises-rates","title":"Breaking News","category":"economy","body":"Fed raises interest rates by 25 basis points","eventCoverage":12,"importance":6}]}'
const BRIEFING_PUSH = '{"articles":[{"slug":"briefing-2026-10-08","title":"Today\'s Briefing","body":"Fed raises rates · Hormuz traffic dips","channelId":"briefing","priority":"normal","data":{"kind":"briefing","date":"2026-10-08"}}]}'

/** @param {string} id @param {string} cmd @param {string} match @param {...Answer} answers @returns {Rule} */
const rule = (id, cmd, match, ...answers) => ({ id, cmd, match, answers: answers.length ? answers : [{}] })
/** @param {string} out @param {Omit<Answer, 'out'>} [rest] @returns {Answer} */
const says = (out, rest = {}) => ({ out, ...rest })

/**
 * What a look at the live site says and ends with (`lib/live-check.js`).
 *
 * @param {import('./live-check.js').Fault[]} [faults]
 * @param {import('./live-check.js').Look['after']} [after]
 */
const looked = (faults = [], after = null) => {
  const look = { after, faults, seen: { 'front page': 1, pictures: 84 }, seconds: 6.2 }
  return says(`${lookLine(look)}\n`, { exit: statusOf(look) })
}
/** @type {Record<'page' | 'data' | 'host' | 'script', import('./live-check.js').Fault[]>} */
const WRONG = {
  page: [{ part: 'edition', kind: 'pictures', what: '/photo/a.webp answers 404' }],
  data: [{ part: 'rest', kind: "the apps' data", what: '/api/feed.json is not what was deployed' }],
  host: [{ part: 'silent', kind: 'no answer', what: '/ does not answer: nothing for 15 s' }],
  script: [{ part: 'script', kind: 'a script', what: '/: x is not defined' }],
}

/**
 * A cycle in which everything works. Only what the script parses, branches
 * on or commits by has a rule; every other call is named by the stub
 * (`node:merge-feeds`, `git:push`) and succeeds.
 *
 * @returns {Rule[]}
 */
const healthy = () => [
  // The small programs the script once carried inline, now `scripts/cycle/`
  // and `scripts/body-lengths.js`: what each prints is what bash acts on.
  rule('api-stats', 'node', '^scripts/cycle/tally\\.js feed-api$', says('80 stories from 50 events\n')),
  rule('rss-stats', 'node', '^scripts/cycle/tally\\.js feed-rss$', says('77\n')),
  rule('feed-stats', 'node', '^scripts/cycle/tally\\.js feed$', says('13 multi + 47 niche\n')),
  rule('selection-count', 'node', '^scripts/cycle/tally\\.js selection$', says('2\n')),
  rule('body-lengths', 'node', '^scripts/body-lengths\\.js$', says(`ok 452 chars  4 blocks  ${A}\nOVER 571 chars  5 blocks  ${B}\n`)),
  // The pull, install and push, one call (`lib/git-sync.js`): it reports and never fails.
  rule('sync', 'node', '^scripts/cycle/sync\\.js$'),
  // The new front page, reached only with its switch on.
  rule('edition-lay', 'node', '^scripts/cycle/edition\\.js lay$'),
  rule('edition-make', 'node', '^scripts/cycle/edition\\.js make$', says('Edition report: {"state":"live","outcome":"new","why":null,"seconds":611}\n')),
  rule('edition-save', 'node', '^scripts/cycle/edition\\.js save$'),
  rule('edition-back', 'node', '^scripts/cycle/edition\\.js back$'),
  rule('live-check', 'node', '^scripts/cycle/live-check\\.js ', looked()),
  rule('edition-stock', 'node', '^scripts/cycle/edition\\.js stock$'),
  rule('breaking-pick', 'node', '^scripts/cycle/breaking-push\\.js pick$', says(`${PUSH}\n`)),
  rule('push-slug', 'node', '^scripts/cycle/push-payload\\.js slug$', says('2026-10-08-fed-raises-rates\n')),
  rule('push-inject', 'node', '^scripts/cycle/push-payload\\.js inject$', says(PUSHED)),
  rule('push-log', 'node', '^scripts/cycle/breaking-push\\.js sent$', says('')),
  rule('briefing-top', 'node', '^scripts/cycle/push-payload\\.js briefing-top$', says('[{"label":"Fed Raises Rates","category":"economy","arc":"breaking"}]')),
  rule('briefing-payload', 'node', '^scripts/cycle/push-payload\\.js briefing$', says(BRIEFING_PUSH)),
  rule('alert', 'node', '/scripts/cycle/alert\\.js$', says('ALERT: no articles published (1 cycle(s) in a row since 2026-10-08T18:04:59.000Z)\n')),

  // The stages whose outcome the script acts on.
  rule('fetch-api', 'node', '^scripts/fetch-news-api\\.js$'),
  rule('fetch-rss', 'node', '^scripts/fetch-news\\.js$'),
  rule('enrich', 'node', '^scripts/enrich-selection\\.js$'),
  rule('validate', 'node', '^scripts/validate-articles\\.js$', says('Validated 2 articles, 0 removed\n')),
  rule('build', 'node', '^scripts/publish-edition\\.js$', says('Built 812 pages.\n')),
  rule('briefing', 'node', '^scripts/generate-briefing\\.js$', says('Briefing written.\n')),
  rule('metrics', 'node', '^scripts/compute-metrics\\.js$', says('{"date":"2026-10-08"}\n')),

  // The six sessions, told apart by what each is allowed to do or is asked.
  rule('selector', 'claude', '--allowedTools Read,Write,Edit,Glob,Grep ', says('Selected 2 stories.\n', { writes: { '/tmp/zuhd-selection.json': SELECTION } })),
  rule('writer', 'claude', '--allowedTools Read,Write,Edit --add-dir', says('Wrote 2 articles.\n')),
  rule('editor', 'claude', '--allowedTools Read,Edit,Glob,Grep ', says('Trimmed one, left one.\n')),
  rule('tuner', 'claude', '--allowedTools Read,Write,Edit,Glob,Grep,Bash ', says('All metrics within targets. No experiment.\n')),
  rule('push-body', 'claude', 'Write ONE push notification body for this article', says('Fed raises interest rates by 25 basis points\n')),
  rule('briefing-body', 'claude', 'daily news briefing audio is ready', says('Fed raises rates · Hormuz traffic dips\n')),

  rule('head', 'git', 'rev-parse HEAD$', says('0123456789abcdef0123456789abcdef01234567\n')),
  rule('new-articles', 'git', '^ls-files --others --exclude-standard content/articles/$', says(`${A}\n${B}\n`)),
  rule('edited-articles', 'git', '^diff --name-only content/articles/$', says('')),
  rule('audit-changed', 'git', '^diff --name-only content/\\.experiments\\.json', says('content/.daily-audit.json\n')),
  rule('audit-new', 'git', '^ls-files --others --exclude-standard content/\\.daily-audit\\.json$', says('')),
  // Reached only for a path that is not on disk: not known to git either.
  rule('known-to-git', 'git', '^ls-files --error-unmatch ', { exit: 1 }),
  rule('commit', 'git', '^commit ', says('[master 1234567] committed\n')),

  rule('deploy', 'npx', '^wrangler pages deploy ', says('Deployment complete.\n')),
  rule('push', 'curl', '', says('{"pushed":1,"skipped":0,"tokens":5}')),
]

// What a cycle's commits name, present as they are on the server: a path
// that is neither on disk nor known to git is dropped from its commit.
const STATE = Object.fromEntries(
  [
    '.market-signals.json', '.market-signal-state.json', '.last-cycle.json', '.story-ledger.json', '.context-briefs.json',
    '.sv.json', '.push-log.json', '.tweet-log.json', '.instagram-log.json', '.rvs-trend.json', '.indicator-dispatch.json',
    '.events-dispatch.json', '.experiments.json', '.daily-audit.json', '.daily-audit.md', 'audio/briefing-meta.json',
  ].map((f) => [`content/${f}`, '{}\n']),
)

/**
 * A rule for a call that has none, from the name the stub gives it unasked
 * (`node:translate-swedish`, `git:pull`, `npm:typecheck`). Under that name its
 * healthy answer is what the stub says anyway, so naming a call here to make
 * it fail in one scenario changes no other recording.
 *
 * @param {string} id
 * @param {Answer[]} answers
 * @returns {Rule}
 */
function named(id, answers) {
  const m = id.match(/^(node|git|npm):([\w-]+)$/)
  if (!m) throw new Error(`cycle-scenarios: no rule named ${id}`)
  const match = { node: `^scripts/${m[2]}\\.js( |$)`, git: `^${m[2]}( |$)`, npm: `^(run )?${m[2]}( |$)` }[m[1]]
  return { id, cmd: m[1], match, answers }
}

/**
 * @param {string} now
 * @param {{ answers?: Record<string, Answer[]>, env?: Record<string, string>, lockHeld?: boolean, without?: string[], files?: Record<string, string> }} [change]
 *   `without` names files the repository does not hold in this scenario, `files` ones it holds besides
 * @returns {Scenario}
 */
function cycle(now, { answers = {}, env = { PUSH_SECRET: 'not-a-secret' }, lockHeld = false, without = [], files: more = {} } = {}) {
  const rules = healthy().map((r) => (answers[r.id] ? { ...r, answers: answers[r.id] } : r))
  for (const id of Object.keys(answers)) if (!rules.some((r) => r.id === id)) rules.push(named(id, answers[id]))
  /** @type {Record<string, string>} */
  const files = { ...STATE, [A]: article('Fed Raises Rates', 'Washington'), [B]: article('Hormuz Traffic Dips', 'Dubai'), ...more }
  for (const path of without) delete files[path]
  return { now, rules, files, env, lockHeld }
}

/** The new front page's switch, and the folder its state is committed from. @param {string} word */
const switched = (word) => ({ '.cycle-edition': `${word}\n`, 'content/edition/learn.json': '{}\n' })

/** Every answer of a call the same failure. @param {number} [exit] @returns {Answer[]} */
const fails = (exit = 1) => [{ exit }]

// 2026-10-08 is a Thursday.
const REGULAR = '2026-10-08T18:04:59Z'
const DAILY = '2026-10-08T05:01:52Z'
const TUNING = '2026-10-08T22:03:05Z'

/** The healthy cycles, recorded in full: prompts, log and journal. */
export const FULL = ['regular', 'daily', 'tuning', 'sunday-tuning', 'off-schedule', 'handed-back-by-flag', 'edition-live-daily']

/** @type {Record<string, Scenario>} */
export const SCENARIOS = {
  // ── Each kind of cycle, with everything working ──────────────────────
  regular: cycle(REGULAR),
  daily: cycle(DAILY),
  tuning: cycle(TUNING),
  'sunday-tuning': cycle('2026-10-11T22:03:05Z'),
  // A catch-up run after the machine was off: no hour the schedule knows.
  'off-schedule': cycle('2026-10-08T07:40:00Z'),
  // The way back: with this file in the repository, the wrapper hands the
  // cycle to the shell script the runner replaced. The same cycle either way.
  'handed-back-by-flag': cycle(REGULAR, { files: { '.cycle-legacy': '' } }),

  // ── The exits that end the whole script ──────────────────────────────
  'lock-held': cycle(REGULAR, { lockHeld: true }),
  'both-fetches-fail': cycle(REGULAR, { answers: { 'fetch-api': [{ exit: 1 }], 'fetch-rss': [{ exit: 1 }] } }),
  'selector-fails': cycle(REGULAR, { answers: { selector: [says('Failed to authenticate: OAuth session expired and could not be refreshed\n', { exit: 1 })] } }),
  // 2026-07-26: "what would you like me to do?", exit 0, both times.
  'selector-writes-nothing': cycle(REGULAR, { answers: { selector: [says('I see the project context loaded but no actual request yet.\n')] } }),
  'selection-empty': cycle(REGULAR, { answers: { selector: [says('Nothing new.\n', { writes: { '/tmp/zuhd-selection.json': '[]\n' } })], 'selection-count': [says('0\n')] } }),
  'enrich-matches-none': cycle(REGULAR, { answers: { 'selection-count': [says('2\n'), says('0\n')] } }),
  'all-deduped': cycle(REGULAR, { answers: { 'selection-count': [says('2\n'), says('2\n'), says('0\n')] } }),
  // The same exits on the daily and the tuning cycle, which is where they
  // cost the most: everything after them is skipped with the editorial path.
  'selector-fails-daily': cycle(DAILY, { answers: { selector: [says('Failed to authenticate\n', { exit: 1 })] } }),
  'selector-fails-tuning': cycle(TUNING, { answers: { selector: [says('Failed to authenticate\n', { exit: 1 })] } }),

  // ── Retries ───────────────────────────────────────────────────────────
  'selector-recovers': cycle(REGULAR, { answers: { selector: [says('What would you like me to do?\n'), says('Selected 2 stories.\n', { writes: { '/tmp/zuhd-selection.json': SELECTION } })] } }),
  'writer-recovers': cycle(REGULAR, { answers: { 'new-articles': [says(''), says(`${A}\n${B}\n`)] } }),
  'editor-times-out-once': cycle(REGULAR, { answers: { editor: [{ exit: 124 }, says('Trimmed one, left one.\n')] } }),
  'build-lock-clears': cycle(REGULAR, { answers: { build: [says('Another build is already running (lock: .build.lock) — exiting.\n', { exit: 1 }), says('Built 812 pages.\n')] } }),

  // ── Paths that skip part of the cycle and carry on ────────────────────
  // A stage on the way to the writer dies, and the writer is handed whatever
  // the file held before it.
  'enrich-crashes': cycle(REGULAR, { answers: { enrich: [says('SyntaxError: Unexpected end of JSON input\n', { exit: 1 })] } }),
  'writer-writes-nothing': cycle(REGULAR, { answers: { 'new-articles': [says('')] } }),
  'writer-writes-nothing-daily': cycle(DAILY, { answers: { 'new-articles': [says('')] } }),
  'validator-crashes': cycle(REGULAR, { answers: { validate: [says('TypeError: Cannot read properties of undefined\n', { exit: 1 })] } }),
  'validator-incomplete': cycle(REGULAR, { answers: { validate: [says('Stopped before the final tally\n')] } }),
  'quarantine-fails': cycle(REGULAR, { answers: { validate: [says(`SKIP (dateline mismatch): ${B}\nQUARANTINE FAILED: ${B}\n`, { exit: 1 })] } }),
  'validator-quarantines-one': cycle(REGULAR, { answers: { validate: [says(`SKIP (6 blocks): ${B}\nValidated 2 articles, 1 removed\n`)] } }),
  'build-fails': cycle(REGULAR, { answers: { build: [says('YAMLException: bad indentation of a mapping entry (2:48)\n', { exit: 1 })] } }),
  'deploy-fails': cycle(REGULAR, { answers: { deploy: [says('Received a malformed response from the API\n', { exit: 1 })] } }),
  'no-breaking-story': cycle(REGULAR, { answers: { 'breaking-pick': [says('')] } }),
  'no-push-secret': cycle(REGULAR, { env: {} }),
  'push-body-empty': cycle(REGULAR, { answers: { 'push-body': [says('')] } }),
  'briefing-fails': cycle(DAILY, { answers: { briefing: [says('TTS: 3 INVALID_ARGUMENT\n', { exit: 1 })] } }),
  'metrics-fail': cycle(TUNING, { answers: { metrics: [{ exit: 1 }] } }),
  'tuner-times-out': cycle(TUNING, { answers: { tuner: [{ exit: 124 }] } }),

  // ── What a stage's failure costs: a line in the log, and no more ──────
  // Every stage the cycle only reports on fails at once, and the cycle still
  // builds and deploys. Each warning and each exit line is in this recording.
  'advisory-stages-fail': cycle(REGULAR, {
    answers: {
      'node:merge-feeds': fails(), 'node:prefilter-feed': fails(), 'node:update-ledger': fails(2), 'node:attach-indicators': fails(), 'node:scaffold-articles': fails(),
      'node:fetch-trends': fails(124), 'node:fetch-chokepoints': fails(), 'node:fetch-markets': fails(), 'node:fetch-companies': fails(), 'node:fetch-ai-models': fails(),
      'node:fetch-gdacs': fails(), 'node:fetch-conflict': fails(), 'node:fetch-ioda': fails(), 'node:fetch-firms': fails(137), 'node:fetch-ipc': fails(), 'node:narrate-gdacs': fails(124),
      'node:extract-entities': fails(), 'node:pick-charts': fails(), 'node:extract-source-angles': fails(124), 'node:translate-swedish': fails(), 'node:narrate-indicators': fails(),
      'node:write-last-cycle': fails(), 'node:pick-breaking-social': fails(124),
      'npm:typecheck': [says('scripts/x.js(1,1): error TS2304: Cannot find name\n', { exit: 2 })], 'git:add': fails(128), commit: [says('nothing to commit, working tree clean\n', { exit: 1 })],
      sync: [says('WARNING: git pull --rebase failed: error: cannot pull with rebase: You have unstaged changes.\nWARNING: npm install after pull failed\nWARNING: git push failed: ! [rejected] master -> master (fetch first); 3 commit(s) here are not on origin\n')],
      'node:post-to-twitter': fails(), 'node:post-to-instagram': fails(124), 'node:score-production-cycle': fails(),
    },
  }),
  'advisory-stages-fail-daily': cycle(DAILY, {
    answers: {
      'node:narrate-indicators': fails(124), 'node:narrate-events': fails(), 'node:fetch-analytics': fails(),
      // The sync crashed, each time: the cycle says so and goes on.
      sync: fails(),
      // The cycle's own build works; the rebuild with the audio does not.
      build: [says('Built 812 pages.\n'), says('ENOSPC: no space left on device\n', { exit: 1 })],
    },
  }),
  'api-fetch-fails': cycle(REGULAR, { answers: { 'fetch-api': fails() } }),
  'selector-fails-on-retry': cycle(REGULAR, { answers: { selector: [says('What would you like me to do?\n'), says('API Error: 529 overloaded\n', { exit: 1 })] } }),
  // Articles on disk and a non-zero exit: no retry, and the cycle goes on with what there is.
  'writer-fails-with-output': cycle(REGULAR, { answers: { writer: [says('Wrote 2 of 13, then the tool call could not be parsed.\n', { exit: 1 })] } }),
  'editor-times-out-twice': cycle(REGULAR, { answers: { editor: fails(124) } }),
  'build-lock-never-clears': cycle(REGULAR, { answers: { build: [says('Another build is already running (lock: .build.lock) — exiting.\n', { exit: 1 })] } }),
  // A cycle with nothing of its own to commit: the files a commit names are neither on disk nor known to git.
  'nothing-to-commit': cycle(REGULAR, { without: ['content/.rvs-trend.json', 'content/.market-signals.json', 'content/.market-signal-state.json', 'content/.indicator-dispatch.json'] }),
  'audit-unchanged': cycle(TUNING, { answers: { 'audit-changed': [says('')] } }),

  // ── The pushes, where they stop short ────────────────────────────────
  'push-injection-fails': cycle(REGULAR, { answers: { 'push-inject': [says('', { exit: 2 })] } }),
  'push-slug-missing': cycle(REGULAR, { answers: { 'push-slug': [says('\n')] } }),
  'push-article-missing': cycle(REGULAR, { answers: { 'push-slug': [says('2026-10-08-not-on-disk\n')] } }),
  'briefing-no-top-stories': cycle(DAILY, { answers: { 'briefing-top': [says('[]')] } }),
  'briefing-top-fails': cycle(DAILY, { answers: { 'briefing-top': [says('')] } }),
  'briefing-body-empty': cycle(DAILY, { answers: { 'briefing-body': [says('\n\n')] } }),
  'briefing-body-two-lines': cycle(DAILY, { answers: { 'briefing-body': [says('Fed raises rates · Hormuz traffic dips\nAnd a second line it was not asked for\n')] } }),
  'briefing-payload-fails': cycle(DAILY, { answers: { 'briefing-payload': [says('', { exit: 2 })] } }),
  'briefing-no-push-secret': cycle(DAILY, { env: {} }),

  // ── Stopped from outside ─────────────────────────────────────────────
  // systemd ends a cycle that outlives its hour by signalling it. The stage
  // that was running is cut short, and the way out still happens: the funnel,
  // the alert, the record. One for each way a stage is waited for.
  'stopped-in-the-writer': cycle(REGULAR, { answers: { writer: [says('Wrote 1 of 13 so far.\n', { kill: 'SIGTERM', exit: 143 })] } }),
  'stopped-in-a-snapshot': cycle(REGULAR, { answers: { 'node:fetch-markets': [{ kill: 'SIGTERM', exit: 143 }] } }),
  'stopped-in-a-count': cycle(REGULAR, { answers: { 'node:coverage-map': [says('', { kill: 'SIGTERM', exit: 143 })] } }),
  'stopped-in-the-build': cycle(REGULAR, { answers: { build: [says('Building 400 of 812 pages...\n', { kill: 'SIGTERM', exit: 143 })] } }),
  'stopped-after-publishing': cycle(TUNING, { answers: { tuner: [says('Reading the audit...\n', { kill: 'SIGTERM', exit: 143 })] } }),

  // ── The new front page ───────────────────────────────────────────────
  // With the switch off there is nothing to record: every scenario above is that.
  // `build` makes it after everything else and deploys nothing of it.
  'edition-build': cycle(REGULAR, { files: switched('build') }),
  // `live` lays the last good edition under the cycle's own deploy, and deploys once more when the new one is made.
  'edition-live': cycle(REGULAR, { files: switched('live') }),
  // The briefing's deploy carries the edition too, and the day's state is committed.
  'edition-live-daily': cycle(DAILY, { files: switched('live') }),
  'edition-live-tuning': cycle(TUNING, { files: switched('live') }),
  // What can fail costs the edition and nothing else: the build is deployed as it is.
  'edition-lay-fails': cycle(DAILY, { files: switched('live'), answers: { 'edition-lay': fails() } }),
  'edition-make-fails': cycle(REGULAR, { files: switched('live'), answers: { 'edition-make': fails() } }),
  // A first deploy that failed is made good by the edition's, which carries the whole site.
  'edition-deploys-what-failed': cycle(REGULAR, { files: switched('live'), answers: { deploy: [says('Received a malformed response from the API\n', { exit: 1 }), says('Deployment complete.\n')] } }),
  'edition-deploy-fails': cycle(REGULAR, { files: switched('live'), answers: { deploy: [says('Deployment complete.\n'), says('Received a malformed response from the API\n', { exit: 1 })] } }),
  // No edition over a build that failed, the cycle's or the briefing's, and none for a cycle with nothing new.
  'edition-build-fails': cycle(REGULAR, { files: switched('live'), answers: { build: [says('YAMLException: bad indentation\n', { exit: 1 })] } }),
  'edition-audio-rebuild-fails': cycle(DAILY, { files: switched('live'), answers: { build: [says('Built 812 pages.\n'), says('ENOSPC: no space left on device\n', { exit: 1 })] } }),
  'edition-nothing-new': cycle(REGULAR, { files: switched('live'), answers: { 'new-articles': [says('')] } }),
  // The unit's hour runs out while it is made: the stories are out and the record says so.
  'edition-stopped': cycle(REGULAR, { files: switched('live'), answers: { 'edition-make': [says('pull         0.1 s  ok\n', { kill: 'SIGTERM', exit: 143 })] } }),
  // The live site is opened when everything is out. What is wrong there is deployed once more, and that is mostly enough.
  'edition-live-site-healed': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.page), looked([], 'deploy')] } }),
  // A fault in the edition's own pages that stays brings back the last edition that had none,
  'edition-live-site-back': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.page), looked(WRONG.page, 'deploy'), looked([], 'back')] } }),
  // and nothing is tried a third time, whatever that came to.
  'edition-live-site-stays-wrong': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.page), looked(WRONG.page, 'deploy'), looked(WRONG.page, 'back')] } }),
  'edition-live-site-none-to-go-back-to': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.page), looked(WRONG.page, 'deploy')], 'edition-back': fails() } }),
  // Another edition would not mend the apps' data, nor any deploy a site that does not answer or a script that fails.
  'edition-live-site-data': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.data), looked(WRONG.data, 'deploy')] } }),
  'edition-live-site-silent': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.host)] } }),
  'edition-live-site-script': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': [looked(WRONG.script)] } }),
  // A look that broke says nothing of the site. With little of the hour left nothing is begun.
  'edition-live-site-not-looked-at': cycle(REGULAR, { files: switched('live'), answers: { 'live-check': fails(124) } }),
  'edition-live-site-no-time': cycle(REGULAR, { files: switched('live'), env: { PUSH_SECRET: 'not-a-secret', ZUHD_UNIT_SECONDS: '300' }, answers: { 'live-check': [looked(WRONG.page)] } }),
  // A word it does not know is off, and the log says so.
  'edition-switch-unclear': cycle(REGULAR, { files: switched('on') }),
}

/** The scenarios the shell script is not held to: it never heard of the new front page, and deploys the build as it is. */
export const RUNNER_ONLY = Object.keys(SCENARIOS).filter((name) => name.startsWith('edition-'))
