# DEV.md — Developer & Operator Reference

**Live:** https://zuhd.news

## Key Documents

| Document | Location |
|----------|----------|
| Foundation manifesto | `foundation.md` |
| Foundation (Notion) | [Notion](https://www.notion.so/Foundation-Manifesto-307e4123a255814cb5d5fac97ac210ac) |
| Project tasks | [Notion DB](https://www.notion.so/307e4123a25581759d59ee259ae389ac) |
| Build retrospective | [Notion](https://www.notion.so/Build-Retrospective-307e4123a255812ebdd3e3201536be52) |

## Sources

Two halves, merged by `merge-feeds.js`:

- **By RSS** (42 outlets and Hacker News, `scripts/lib/rss-sources.js`): 404 Media, Bellingcat, Mada Masr, Salaam Gateway, InSight Crime, Declassified UK, Responsible Statecraft, Drop Site News, SMEX, SciDev.Net, The Record, Phys.org, Quanta Magazine, Carbon Brief, New Lines Magazine, The War Zone, European Spaceflight, Inkstick, Rest of World, The Diplomat, Lowy Interpreter, Dialogue Earth, Global Voices, Payload, C4ISRNET, TechNode, Latin America Reports, Mondoweiss, Pekingnology, Myanmar Now, The Haitian Times, Zitamar News, TechCabal, gCaptain, and eight read in their own language: netzpolitik.org (German), Agência Pública (Portuguese), Contracorriente and Focos (Spanish), Kloop (Russian), Studio Tamani (French), TMTPost and Zhidx (Chinese)
- **By NewsAPI.ai**: the wires and the large outlets, from `CURATED_SOURCES` and the queries in `scripts/fetch-news-api.js`, with the economy and technology desks, science, the trade press, investigations, the Muslim world, and Africa and South-East Asia asked for by themselves (`scripts/lib/desk-feed.js`). A cycle uses at most 30 tokens, and no more than its share of what the month has left (`scripts/lib/token-plan.js`); a new query takes the place of another

## Hosting & Deploy

- **Cloudflare Pages**, direct upload via `wrangler pages deploy dist --branch master`
- Production branch: `master` (custom domain `zuhd.news` only serves production deployments)
- **Cycle:** systemd timer (`zuhd-news-cycle.timer`) 5x daily (05:00, 10:00, 14:00, 18:00, 22:00 UTC — timed to when news is published; 05:00 runs the daily jobs, `DAILY_HOUR` in `scripts/lib/cycle-run.js`)
- **Manual run:** `env -u CLAUDECODE bash scripts/run-cycle.sh`
- **Design:** Source Sans 3, 20px base, 80ch measure, no decoration
- **Logs:** `logs/cycle-YYYY-MM-DD_HHMM.log` (kept 7 days)
- **How a cycle went:** `node scripts/cycle/report.js [2027-01-02_1402]` reads one out beside what its numbers usually are: the stories by category and by the search that found them, what each search gave for its tokens, the model calls, the slowest commands, what was left out and why, the front page and the live site. It is made from `logs/runs/<id>/`: `run.json` (also a line in `logs/cycles.jsonl`, kept for good), `timeline.json` (every command with its start, seconds and exit), `stages.jsonl` (each stage's own counts and dropped stories), `edition.txt` (what each step of the front page said) and `report.txt`
- **Social (X/Twitter):** after the breaking-news push, `scripts/post-to-twitter.js` posts the same story as a single **image tweet** — the **4:5 card** Instagram gets, rendered by `scripts/lib/ig-image.js`, uploaded via v1.1 `media/upload` (OAuth 1.0a) and tweeted **image-only** (a Claude-condensed text tweet is only a fallback if the image can't post). Requires `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` in server-side `.env` (git-ignored); skips with one line if unset. A post X refuses is logged, exits 1, and the cycle prints `⚠ tweet step failed (non-fatal)`. Deduped via committed `content/.tweet-log.json`. The X app must have **Read+Write** permission and access tokens regenerated *after* enabling write.
- **Social (Instagram):** after the tweet, `scripts/post-to-instagram.js` publishes the same story as a single **dark 4:5 card** — the article headline + story lead (dek) over a delicate orthographic globe, with a soft text shadow, rendered at build time to `dist/api/ig/{slug}.jpg` (+ a 9:16 `.story.jpg`) by `scripts/lib/ig-image.js`. It posts the feed image with a Claude-written wire caption (no hashtags), drops the article URL as the first comment, and cross-posts the Story. Uses the Instagram Graph API (container → publish, plain fetch). Requires `IG_USER_ID`, `IG_ACCESS_TOKEN` in server-side `.env` (git-ignored); skips silently if unset. Deduped via committed `content/.instagram-log.json`. Setup: an IG **Business/Creator** account (@zuhdnews) linked to the *Zuhd News* Facebook Page, a token with `instagram_basic` + `instagram_content_publish` (a non-expiring **system-user** token is best for the unattended cron; Development-mode publishing needs no App Review for your own account), and the IG numeric user id from `GET /{page-id}?fields=instagram_business_account`. Set the IG bio link to marketer's `instagram-bio` link (`./m link create zuhd-news --channel instagram --campaign instagram-bio --destination download` in `~/Work/marketer`), not the bare `/get`, so the stores can tell Instagram apart from X and Facebook. `/get` hands the link's tags to Play's referrer, and its campaign to the App Store as `ct` beside the provider token `pt`. Note: Instagram's publish API needs a **public JPEG URL**, which is why the card is a build artifact (deployed before the post runs) and PNG isn't used. Preview any card without credentials: `node scripts/post-to-instagram.js --slug <slug> --dry-run` (writes to `.cache/ig-preview/`).

## Environment

What the pipeline reads from its environment. A missing key skips its source with one line; it never fails a cycle, except `NEWSAPI_KEY`, without which the API half of the feed is empty and the cycle runs on RSS alone.

| Key | Read by | Without it |
|-----|---------|------------|
| `NEWSAPI_KEY` | `fetch-news-api.js` | no API feed |
| `FRED_API_KEY`, `OER_APP_ID` | `fetch-trends.js` (`lib/trends-registry.js`) | that source's rows are carried from the last snapshot |
| `COINGECKO_API_KEY` | `lib/trends-sources/crypto.js` | the shared, rate-limited pool |
| `FIRMS_MAP_KEY` | `fetch-firms.js` | the thermal layer keeps its previous snapshot |
| `CLOUDFLARE_API_TOKEN` | `fetch-analytics.js`, `wrangler` | no analytics; no deploy |
| `GEMINI` or `GEMINI_API_KEY` | `lib/gemini-tts.js` | the briefing is read by Chirp 3 HD |
| `GOOGLE_APPLICATION_CREDENTIALS` | the Google TTS client in `generate-briefing.js` | no fallback voice |
| `PUSH_SECRET` | `lib/cycle-steps.js` | no push notifications |
| `X_*`, `IG_*` | the two posters | no post |
| `CLAUDE_CODE_OAUTH_TOKEN` | every `claude` call (the CLI reads it) | the interactive login in `~/.claude/.credentials.json`, which expires |
| `SMTP_USER`, `SMTP_PASS` (`SMTP_HOST`, `SMTP_PORT`, `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM`) | `scripts/cycle/notify.js` (`lib/mail.js`) | no alert mail; Gmail on 587 (STARTTLS; this server cannot reach 25 or 465) and `support@zuhd.news` by default |

`notify.js` runs after every cycle from systemd, not from the cycle: `ExecStopPost=` in `/etc/systemd/system/zuhd-news-cycle.service.d/notify.conf`. It mails when a cycle fails (after two quiet ones in a row), about daily while the failure lasts, when cycles publish again, once a day while the CLI warns that its login is ending, once for each kind of fault the cycle found on the live site and could not put right, and once when the server's disk has less than 1.5 GB free. `--dry-run` prints what it would send; `--test` sends one mail now.

The new front page (`edition/`) is made by the cycle only when a file named `.cycle-edition` in the root says `build` or `live`. How to prepare the server, turn it on and go back: `edition/RUNBOOK.md`.

Knobs for a run by hand. The unit file and `.env` set none of them.

| Variable | Default | Effect |
|----------|---------|--------|
| `ZUHD_MODEL`, `ZUHD_SELECTOR_MODEL`, `ZUHD_BRIEFING_MODEL`, `ZUHD_DISPATCH_MODEL`, `ZUHD_EVENTS_MODEL`, `ZUHD_SV_MODEL`, `ZUHD_SOCIAL_PICK_MODEL`, `PM_TITLE_MODEL` | the pins in `scripts/lib/models.js` | one caller's model |
| `ZUHD_EDITOR_EFFORT`, `ZUHD_SV_EFFORT`, `PM_TITLE_EFFORT` | `low`, `high`, `low` | that caller's effort |
| `NARRATE_INDICATORS_FORCE`, `NARRATE_EVENTS_FORCE`, `NARRATE_GDACS_FORCE`, `ZUHD_SV_FORCE` | off; `1` to set | write again what the cache already holds |
| `NARRATE_INDICATORS_MAX`, `NARRATE_EVENTS_MAX`, `NARRATE_GDACS_MAX` | no limit | at most this many items written in one run |
| `NARRATE_GDACS_INCLUDE_GREEN` | off | narrate Green alerts too |
| `FORCE`, `WINDOW_DAYS` | off, `7` | `fetch-conflict.js`: fetch although the six-hour cache is fresh; the days of the dataset kept |
| `IODA_RECENT_DAYS`, `IODA_BASELINE_DAYS` | `2`, `90` | `fetch-ioda.js`: the window scored, and what it is scored against |
| `PM_HAIKU_TIMEOUT_MS` | `100000` | the Polymarket title call's deadline |
| `SKIP_OG` | off (`1` under `npm run dev`) | build without share cards |
| `ZUHD_BUILD_VERBOSE` | off; `1` to set | one `Built:` line per article in the build's output |
| `ZUHD_EDITION_NODE` | the newest Node 26 or later that mise has | the Node the new front page is made with (`lib/cycle-edition.js`) |
| `ZUHD_UNIT_SECONDS` | `3600` | how long systemd lets a cycle run, by which the new front page is given its time; change it with `TimeoutStartSec` |
