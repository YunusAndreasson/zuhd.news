# Running the edition on the server

The cycle can make this site and give it the front page of zuhd.news. One file decides, `/root/zuhd.news/.cycle-edition`, with one word in it. It is not in git.

| The file says   | What a cycle does                                                                                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| it is not there | What it always did. Nothing of the edition runs.                                                                                                                                                                            |
| `build`         | Everything as always. Last of all it makes an edition and writes in its log how that went. Readers see nothing of it.                                                                                                       |
| `live`          | The cycle deploys when it always did, with the last good edition over the new build, so the apps get their data on time. Pushes, posts and the briefing follow. Last of all it makes the new edition and deploys once more. |

Afterwards a small job of its own, `zuhd-edition-stock`, looks for pictures for up to 12 minutes. It asks no model and stops when the next edition begins.

If the edition fails, the last good one stays over the new build. If that cannot be done either, the old front page is deployed. Neither stops the news. Until the new edition is made, 10 to 20 minutes after the first deploy and up to 40 at 05:00, a story from this cycle has its old page.

All commands below are run as root in `/root/zuhd.news`, unless they say otherwise.

## Prepare, once

```sh
mise install node@26
cd edition && PATH="$HOME/.local/share/mise/installs/node/26/bin:$PATH" npm ci && cd ..
```

`mise install` does not change which Node the cycle uses. On the laptop, in the repository, copy the pictures, which are not in git:

```sh
rsync -a edition/library/ hetzner:/root/zuhd.news/edition/library/
rsync -a edition/public/photo/ hetzner:/root/zuhd.news/edition/public/photo/
```

Then on the server:

```sh
node scripts/cycle/edition.js restore
node scripts/cycle/edition.js check
```

`restore` puts the data that models wrote back in its place. `check` changes nothing and says what is still missing: Node 26, packages, Chrome, data, pictures, disk, time. All of it takes about 1.3 GB on a new machine, and 1 GB should stay free.

## Rehearse

```sh
echo build > .cycle-edition
```

Leave it for a whole day, so that the 05:00 cycle (the longest) and the 22:00 cycle are among them. After each cycle:

```sh
grep -A40 "Stage 7: Edition" "$(ls logs/cycle-*.log | tail -1)"
```

The line that starts with `Edition report:` has the outcome (`new`, `kept` or `failed`), the reason, the seconds, the model calls and what is missing. The same is in `logs/cycles.jsonl` and on the dashboard. What each step said, such as which pictures were refused and why, is in `logs/runs/<id>/edition.txt`, and `node scripts/cycle/report.js` reads the whole cycle out. The finished site is in `.cache/site`.

## Go live

When a day's rehearsals have all said `new`, and `check` says `Ready.`:

```sh
echo live > .cycle-edition
```

The next cycle does the rest. Then look at `/`, `/globe`, a link that starts with `/s/`, and the app.

## The look at the live site

While the switch says `live`, every cycle that deployed something ends by opening zuhd.news and holding it against the folder that was deployed. It takes about five seconds and asks no model. It looks at:

- the front page: its first story, the list of its stories, and every picture, style, script and font it and the three top stories need
- every other page at the root: the sections, `/globe`, and the pages of the present site
- a shared link (`/s/…`), the apps' data, the data for islam.se, and the briefing with its sound
- the front page and the top story in Chrome, for scripts that fail

Something wrong is looked at again half a minute later. What is still wrong gets the same folder deployed once more. If the fault is in the edition's own pages and stays, the last edition that was seen to be sound is laid over the newest data and deployed. Nothing is tried a third time, and nothing of this ends a cycle or holds back the news. A script that fails is only mailed, and a site that does not answer at all is not deployed to.

The log has a line that starts with `Live check:` for each look, the record in `logs/cycles.jsonl` has the outcome under `live` (`sound`, `healed` by the second deploy, `back` to the last sound edition, `faulty`, or `unmeasured`), and the dashboard has a light. To look by hand, which deploys nothing:

```sh
node scripts/cycle/live-check.js .cache/site
```

To put the last sound edition back by hand, when no cycle is running:

```sh
flock /tmp/zuhd-cycle.lock bash -c 'set -a; . /etc/zuhd-news.env; . ./.env; set +a; node scripts/cycle/edition.js back && npx wrangler pages deploy .cache/site --project-name zuhd-news --branch master --commit-dirty=true'
```

## Go back

```sh
rm -f .cycle-edition && flock /tmp/zuhd-cycle.lock bash -c 'set -a; . /etc/zuhd-news.env; . ./.env; set +a; npm run deploy'
```

This deploys the present site as the last cycle built it, with the newest data. If a cycle is running, it waits for it. That cycle no longer deploys the edition. Do not run it in the first minutes of 05, 10, 14, 18 or 22 UTC: a cycle that finds the lock taken does not run.

With `rm` alone the old front page comes back with the next cycle. `.cycle-legacy` also brings it back, since the old shell script knows nothing of the edition.

## When it goes wrong

A mail comes when two cycles in a row made no new edition, and then about once a day. One is not mailed: the last good edition stands. A fault on the live site that a second deploy did not put right is mailed at once, and once for each kind while it lasts. So is a disk with less than 1.5 GB free. What each step said is in `edition/node_modules/.cache/edition-publish.log`.

- **No time left.** systemd ends a cycle after 3600 seconds. The edition gets what is left of them, less five minutes for its deploy, and is not begun with less than eight. To give it more, set `TimeoutStartSec=5400` and `Environment=ZUHD_UNIT_SECONDS=5400` together in the unit.
- **Packages.** When a pull changes `package-lock.json`, the next cycle installs what differs.
- **Another Node.** `ZUHD_EDITION_NODE` names the file to use. Without it, the newest 26 or later that mise has is used.

## What is kept where

| What                                                 | Where                                                         | In git     | If the server is lost                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------- |
| Copies of the newsroom's data, and the reports cited | `edition/src/data/edition`                                    | no         | made again by the next edition                                             |
| What the models wrote                                | the same folder, and `content/edition`                        | the second | `restore`. The 05:00 cycle commits it, so at most a day is asked for again |
| Photographs in the present edition                   | `edition/public/photo`                                        | no         | `restore` takes them from the library or from zuhd.news                    |
| The picture library                                  | `edition/library`                                             | no         | the copy on the laptop; without one it fills again, slowly                 |
| The last good edition                                | `.cache/site.edition`                                         | no         | the next edition                                                           |
| The last edition seen live and sound                 | `.cache/site.edition.good`, the same files under second names | no         | the next look at the live site                                             |

Only the server writes `content/edition`, so a pull never meets a change to it from the other side. Making an edition also changes `content/.block-cache.json`, which is in git. Every cycle already does that, and its pull sets the file aside and puts it back. Copy the library to the laptop now and then:

```sh
rsync -a hetzner:/root/zuhd.news/edition/library/ edition/library/
```
