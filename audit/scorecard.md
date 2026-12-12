# Guidance ablation, 12 December 2026

**Keep C.** The extra point in A fell short of the two-point threshold in [the protocol](protocol.json). The minimal root was the control. This experiment did not compare it with an empty root.

| Condition | Three totals out of 16 | Median | Median input tokens per trial |
|---|---|---:|---:|
| A · full | 16, 16, 16 | 16 | 32,773 |
| B · domain only | 15, 16, 15 | 15 | 12,346 |
| C · minimal | 15, 16, 15 | 15 | 11,258 |

One real task covered both clients. Suppress misleading record captions in the shared chart module when an earlier observation lacks a label or a duration is invalid. All nine passed all twelve preselected probes including 100,001 frozen readings. The separate Codex judge saw only randomized diffs and compiled JavaScript, with no notes, SHA, branch, transcript, score or condition. It awarded four binary points per the protocol. K and N changed a missing date from null to an empty string. O and P discarded a record still useful to callers. All four lost the preservation point. The full set avoided both mistakes. B showed no gain over C. Extra text increased input cost, with no observed quality loss. Token counts sum both calls including cache reads and writes.

The implementation from J now has web and mobile regression tests for separating data from presentation. Those tests were added after grading. The original probes tested data shape only for valid inputs. Three trials per group on one well-specified task with near-perfect scores cannot establish whether a design, release or pipeline rule helps on its own task. There was no native app build or device trial.

## Exposure and leak audit

Nine independent clean local commits used the same base. Only Markdown changed. A kept all original tracked files. B kept the scoped rules, mobile design document and minimal root. C kept the minimal root. Runtime prompts, content and fixtures were identical and unavailable through the relay. Each randomized block had one trial per condition.

Claude Sonnet 5.5 ran without tools or session reuse in separate empty working directories. A relay supplied AGENTS.md and shared/chart/record.ts every time, plus mobile/AGENTS.md in A. Each trial used one fresh call to select references from a path list and a second fresh call to implement with the requested text. This measured explicit file selection, without Claude's automatic path matching. Web references were excerpts. The hashes of all 18 supplied prompts reconstruct from Git. No off-list requests, prior answers, condition labels or grading materials entered the implementation prompts.

| Optional file under .claude/rules | A opens | B opens | C opens |
|---|---:|---:|---:|
| shared-modules.md | 1 | 3 | unavailable |
| web/charts.md | 3 | 0 | unavailable |
| mobile/instruments.md | 1 | 0 | unavailable |

Every other optional Markdown path in [the inventory](inventory.csv) received zero requests. That includes both CLAUDE imports, DESIGN, MARKET-SIGNALS, all pipeline rules and the other 13 web and mobile rules. Both mobile source references were requested nine times. Both web excerpts were requested five times. File delivery does not prove attention. No tracked Cursor rules or skills existed. The two ignored Expo skill links resolve to one package and did not participate.

## Inventory and enforcement

The 25 coding guidance files occupied 186,613 bytes. The remaining root occupies 139. The inventory uses inclusive line numbers at the base revision, with one dominant classification per paragraph, bullet, table row or code block. R means implementation or command restatement (419), E means mechanically checkable (451), J means judgment (190). Compound statements share a label. Counts apply to the 25 files only. The operator reference also lost its file index and agent-specific Notion instructions. Public documentation, release copy, security policy, measurements, local files and executable editorial prompts are outside the prune pool. Blank ranges identify items listed for scope only. Published articles, fixtures, installed dependencies and generated output are excluded.

| Area | Executable checks |
|---|---|
| Web and app data | publisher-feed.test.js compares the built feeds and required types. share-surface.test.js checks both platforms' association files, paths and metadata. CI reruns both after building. |
| Card rendering | card-version.js fingerprints renderers, data, fonts and lockfile. Tests mutate renderer inputs and check rendered text contrast. The first build with these keys will regenerate cached cards. |
| Mobile | directives.test.ts parses imports, literal styles, explicit worklets and selected animated callbacks. It checks direct syntax and cannot follow arbitrary aliases or runtime calls. Existing native fingerprint, motion and gesture tests remain. |
| Pipeline | cycle-run.test.js checks the runner dependency graph and stage paths without executing a cycle. Prompt changes now trigger existing budget and recording tests. |
| Map | The latest story was five days behind the build. Absolute volume checks use the archive to complete a fortnight ending at the newest story. The current payload still has grouping and saturation checks. Thresholds stayed fixed. |

E classifies feasibility. It does not certify complete coverage. In particular, device frame costs, accessibility across all layer combinations and the full set of map layout constraints have no exhaustive replacement. The bundle decision removed untested guidance too.

## Evidence

[Trial records](trials.json) contain the read requests, automatic inputs, hashes, randomized identifiers and individual grades. [Diffs](diffs.json) omit trial identity. Run `python3 audit/access.py` to reconstruct inputs and `python3 audit/replay.py` to compile the patches, verify artifact hashes, rerun [the probes](probe.cjs) and apply the recorded judge scores. Both require the base commit in local history. Replay also uses the installed TypeScript compiler, Node and patch. Neither calls a model.
