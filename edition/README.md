# Zuhd edition

A static news site made from what the newsroom publishes, five times a day, with no one placing a story or a chart. The rules it follows are printed for readers at `/method`.

## Working on the website

Use Node 26 and run these commands from `edition/`. The site targets modern browsers with ESNext JavaScript and CSS. Development and static builds use the saved newsroom data.

```sh
npm ci
npm run dev                         # http://localhost:4331
npm run check                       # TypeScript, Astro, cleanup tests and Knip
npm run build                       # Static pages from the saved data
npm test -- --preview               # Start and stop a local preview of dist
npm test -- --preview --screenshots # Also capture four widths in node_modules/.cache/edition-screenshots
npm test -- --preview --firefox     # Requires Playwright Firefox
npm test -- --preview --perf        # Five fresh Chromium sessions per width
```

By default `npm test` uses the dev server. Set `EDITION_URL` to test another running preview and `CHROMIUM` to override `/usr/bin/chromium`. Performance results are local front page medians. The transfer estimate uses gzip for text, scripts, JSON and SVG and the response size for binary assets. Compare the same saved edition at both widths.

### Measuring reader performance

For a cold mobile comparison, run `npm test -- --preview --perf --mobile` after building. It uses five fresh Chromium sessions per route with a 390 × 900 viewport, 150 ms latency, 1.6 Mbit/s down and fourfold CPU throttling. Compare the same snapshot with no other builds or browser tests running.

- FCP and LCP are paint times since navigation in milliseconds. CLS measures unexpected movement before the test interacts.
- On Data and The world, the test waits 900 ms after load, then opens the first series or moves the year slider to its start. `chartMs` runs from the synthetic input to the frame after the updated chart is present. It measures the wait for the chart, including unfinished requests. It does not measure field INP.
- The initial transfer estimate includes chart requests started during that wait. Data prepares the series groups in view. The world prepares its timeline when the play control comes into view. Readers who act immediately can still wait for that request.
- Supporting browsers can prerender local articles on sustained headline hover or other signs of intent. This can spend bandwidth on a story that is never opened. Only activated pages record a visit.

### Automatic cleanup

**`npm run verify` edits source files.** It runs `npm run deadcode:fix`, checks the result, builds the static site and runs the Chromium tests. Knip deletes unreferenced modules and removes unused exports. TypeScript then identifies unused top-level functions, types and simple constants in `src/lib`. Imports, function parameters and initializers that could do work are left for review. Review the diff before committing.

Use `npm run check` for the read-only checks used in CI. Astro routes and npm scripts are discovered automatically. Register any new standalone script or browser entry loaded by URL in `knip.json` before running cleanup. Content, photos and dependencies are outside automatic deletion.

## How an edition is made

`npm run edition` runs every step below through `scripts/publish.mjs`. Each step begins as soon as those it needs are done, and waits for no other. Only the newsroom's data and the pages must succeed: any other step has a time limit, and its last good data stands if it fails or is stopped.

| Step                                                                                   | Command                                    | Begins after                                                            | Takes from                                                                                    | If it fails                                                                                      |
| -------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Stories and datasets                                                                   | `node scripts/pull.mjs --from ../dist/api` | at once                                                                 | the build a cycle has just made; zuhd.news without `--from`                                   | no usable feed exits 1 and the last edition stands; any other dataset keeps its last good copy   |
| AI models                                                                              | `node scripts/ai.mjs`                      | at once                                                                 | Epoch AI, at most once in 20 hours                                                            | keeps the last copy                                                                              |
| What the outlets wrote                                                                 | `node scripts/pages.mjs`                   | pull                                                                    | the newsroom's own copies in `../.cache/source-pages`, then the outlets; for new stories only | the steps that need a page fetch it themselves                                                   |
| Headlines, front page order, running stories, what changed                             | `node scripts/edit.mjs`                    | pull                                                                    | the model                                                                                     | newsroom titles and the reported-widely order are used; running stories and changes are left out |
| Further facts, what is known and what is claimed, background, figures, what comes next | `node scripts/depth.mjs`                   | pull                                                                    | the model, the outlets' pages and the archive in `../content/articles`, for new stories only  | the story is printed without them and retried next time                                          |
| A chart for each story that gains from one                                             | `node scripts/chart.mjs`                   | pull; waits a moment for the order before it chooses for the front page | the model, the outlets' pages, the archive and our series, for new stories only               | the story is printed without one and retried next time                                           |
| Words, questions, pictures                                                             | `node scripts/learn.mjs`                   | pull; takes up the front page order when it is there                    | the model, the picture library, then Wikipedia and Wikimedia Commons, for new stories only    | the story is printed without them and retried next time                                          |
| What was said would happen, and what did                                               | `node scripts/record.mjs`                  | pull                                                                    | the model and the newsroom's promises that later reports answer, 24 at most, once a day       | the record stays as it was                                                                       |
| What is due                                                                            | `node scripts/ahead.mjs`                   | pull                                                                    | the model and the newsroom's list of promises, only when that list has changed                | the last calendar stays                                                                          |
| What happened in the last two weeks                                                    | `node scripts/since.mjs`                   | edit                                                                    | the model, the titles in the map data and the archive; the whole list is chosen once a day    | the last list stays                                                                              |
| The whole account of up to four running events                                         | `node scripts/event.mjs`                   | edit, depth                                                             | the model, today's stories and up to 24 archive reports, for events that have a new story     | that event has no page and nothing links to it                                                   |
| Proof-reading: wrong status, wrong party, claims said as facts                         | `node scripts/proof.mjs`                   | edit, depth, event, since                                               | the model, every new sentence beside the reports it was written from                          | sentences stay as written and are read next time                                                 |
| The question of the day                                                                | `node scripts/question.mjs`                | proof                                                                   | the model, the whole edition, the archive and our series, morning and evening                 | the last one stands for up to 20 hours, then the front page shows the day's measures             |
| The maps of new stories                                                                | a build that is thrown away                | edit                                                                    | the pages                                                                                     | the build at the end paints them itself                                                          |
| Earlier reports that today's pages cite                                                | `node scripts/cited.mjs`                   | all others                                                              | the archive                                                                                   | references lead to zuhd.news instead                                                             |
| Pages                                                                                  | `astro build`                              | all others                                                              | `src/data/`                                                                                   | exits 1, so nothing new is published                                                             |

The pages are built in a folder of their own and checked: the front page names the lead, every story has a page, no page is empty, no front page link is dead and the speed is within budget. Only then do they take the place of `dist/`, whose last copy stays as `dist.previous/`. Otherwise `dist/` is left alone and the command exits 1.

- **Order.** `STEPS` in `publish.mjs` says what each step needs. Steps that read a file while another may write it read it whole, as it was or as it is, and only for the order of the stories. Nothing that prints from what the proof-reader mends may be made before it. `publish.test.mjs` compares the list with what the steps read and write, so a new step or a new file that could clash fails the tests.
- **Time.** `--minutes 14` is the most the whole run may take. Kept back from it is what the build, the check, the speed test and the overlay took last time on this machine, and half as much again (`node_modules/.cache/edition-times.json`). The steps get the rest, and those before the proof-reader end early enough for it. Each step is told when it must be done (`EDITION_UNTIL`, see `scripts/ask.mjs`) and is stopped ten seconds later. One that could only be cut off is not begun. If the build itself runs out of time, the last good edition stands.
- **The model** is reached through the `claude` command, and only by `scripts/ask.mjs`: at most ten questions at once for all steps together (`EDITION_CALLS`), three of those places kept for the steps others wait for.
- **The report** of the last run is `node_modules/.cache/edition-report.json`: how it ended, each step, what it asked of the model, what the edition has and what it lacks. The same is printed in one line. `edition-publish.log` beside it has the full output of every step.

Options: `npm run edition -- --dry` prints the plan. `--skip-steps` builds and checks the saved data. `--skip-speed` leaves out the speed check, which is also passed over where Chrome is missing. `npm run drill -- --shots <folder>` rehearses the worst day on copies: once with nothing a model made and no photographs, once with another story in the lead and its photograph gone, once with a lead that has no picture, chart, series or place. `npm run speed` opens `dist/` cold on a slow phone and exits 1 over a budget: LCP 2 s, CLS 0.05, 60 KB of front page, 60 KB of scripts and 200 ms for one move along a chart. It first measures the processor and holds it back less on a slow machine, so that a small server judges the pages and not itself.

`src/data/edition/` and `public/photo/` hold the last good copies, and the build needs every file in the first to exist. Painted maps are kept in `node_modules/.cache/edition-maps` while builds use them, so the first build on a machine takes about seven times as long as those after it. Do it by hand before a cycle depends on it: `node scripts/publish.mjs --skip-steps`.

When three or more of the day's stories belong to one running matter near the top, the weightiest of them leads the front page with the others and their figure beneath it. Only a picture of the very thing a story is about is shown; otherwise its chart or map stands instead, or nothing. If no answer to the question of the day passes the checks, the last one stays for up to 20 hours and says when it was written.

The steps that search the archive read `../content/articles`, or the folder in `EDITION_ARCHIVE`. A copy that is weeks behind gives thinner background and may leave no question of the day.

## The picture library

Wikimedia Commons answers about ten questions a minute, and the news returns to the same people and places. So `library/index.json` keeps a line for the pictures offered to the picture editor, with maker and licence, `library/files/` keeps those that were printed, and `library/small/` the copies others were judged by. All are searched before anybody else is asked. The folder is not in git and should outlive a deploy; `EDITION_LIBRARY` puts it elsewhere. It is held to 600 MB (`EDITION_LIBRARY_MB`): what was never printed goes first.

No picture is printed that shows a woman without hijab, or anything indecent (`scripts/screen.mjs`). Haiku looks at every picture before it is offered to the picture editor, and Sonnet at the chosen file as it will be printed. Both answers are kept in the library. Without both the page leaves the picture out, and the story gets another, a map or a chart. After a change to the question, raise `RULE` in that file: everything is looked at again.

`npm run stock` fills it between editions, for twelve minutes unless told otherwise (`-- --minutes 5`), with pictures for the people, places and events the last two weeks return to and for what is due in the next days. It asks no model, and stops when an edition begins. The cycle starts it when an edition is out.

By hand, rarely: `npm run world` refreshes the long World Bank series (`src/data/world.json`); `node scripts/relief.mjs <tif>` rebuilds the terrain (`assets/relief.webp`).

## In the cycle

The newsroom's cycle can run this, and does nothing with it until somebody turns it on: `RUNBOOK.md` says how, and how to go back. No cycle has made an edition on the server yet. What the cycle runs, from `edition/`, is

```sh
node scripts/publish.mjs --over ../dist --out ../.cache/site --minutes 30
```

Exit 0 means that `../.cache/site` may be deployed in place of `../dist`. If the new edition fails, the last good one is laid over the newest build, so the apps still get their fresh data, and the last line starts with `WARNING`. It exits 1 when there is no good edition yet or the two cannot be joined: deploy `../dist` then. With `--reuse` it only lays the last good edition over the build, in seconds, and leaves the report of the last making alone.

## Taking the place of zuhd.news

The apps, widgets, feeds and shared links all live on the present site, so this one is laid over the present build and does not replace it. Never deploy `edition/dist` alone.

- `--over ../dist` lays the edition over `../dist` in a new folder. Only `/`, `/404`, `/about`, `/contact`, `/privacy`, the favicon, `/a/*` and `/country/*` may be replaced. It fails if any other path there would change, and it builds with `EDITION_LIVE=1`.
- Nothing is copied: a file in `../.cache/site` is the very file of the build or of the edition under a second name. So the site takes no room of its own and is laid in a second. Replace or remove files there, but never write into one.
- What stays on disk is the last good edition and the one before it (`../.cache/site.edition` and `.edition.previous`, about 110 MB each), and the last build as long as `../.cache/site` names its files.
- Story addresses are the same, `/a/{slug}`, one file each, so they replace the old pages one for one. Each carries its own card, description and structured data, which `functions/s/[slug].js` reads.
- `/s/{slug}` opens the old front page as a map. That page is kept as `/globe`, where `functions/s/[slug].js` looks first. `--over` refuses to run beside a function that does not.
- Country pages use capital codes, as the apps do: `/country/SE`. Taiwan and Western Sahara have none here, so the old ones must stay.
- `/c/*`, `/e/*`, `/t/*`, `/day/*`, `/explore`, `/subjects`, `/get`, `/mcp`, `/api/*`, `/feed.xml`, the sitemaps and `/.well-known/*` are not built here and must stay. A page here under one of those addresses fails the tests (`RESERVED` in `publish.mjs`).
- Scripts are separate files, as the policy in `../public/_headers` demands. That file also has the caching for `/_astro/*` and `/photo/*`.
- `../scripts/build.js` lists the new pages in the sitemap while the switch says `live`. A page that is new there has to be added. A build without `EDITION_LIVE=1` tells search engines to stay away.

## Sources beyond the newsroom's own API

Epoch AI (CC BY), Wikipedia and Wikimedia Commons (each picture's own licence, printed with it), World Bank (CC BY), Natural Earth (public domain).
