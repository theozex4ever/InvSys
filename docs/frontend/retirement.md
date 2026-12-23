# Retirement of the original UI

Ticket #58 (parent #39, which this record does not edit or close).

> **Status: accepted by the repository owner on 2026-12-23**
> ([record](#sign-off-record)). It is a blanket sign-off without itemized
> observations. It publishes no release and cuts over no operational inventory.

**Platforms.** #58 asks for acceptance "on all platforms". On 2026-12-23 the owner was
asked whether it can be accepted on Windows and Linux only, because macOS is not a
target and its CI is [paused](../ci.md#shape), with the recommendation "yes", and
answered the whole list of recommendations with "Go". This record therefore covers
Windows and Linux. The spec #39 is not edited; its macOS wording stays as written.

## What was removed and what stays

Removed: `inventory_visualizer.py`, `inventory_control/app.py`,
`inventory_control/ui/` (screens, widgets, BOM flowchart, styling, shared UI store),
their widget tests, the test-only `qtbot` fixture, the now unused
`config.APP_NAME`, and their mypy and Ruff configuration entries.

Kept:

- the Python inventory authority (`store.py`, `ledger.py`, services), the typed
  `InventoryBridge`, data selection and operator-assisted recovery;
- `PySide6`, `QtPy` and `pywebview`: the frontend runs in Qt WebEngine. `pytest-qt`
  is still used by the native import probe tests. No dependency became unused, so no
  requirement or lock file changes beyond a comment;
- the rollback rehearsal: `scripts/last_known_good.py` unpacks the pinned historical
  release from git history; it is not a maintained second application;
- historical records and evidence files;
- the store's `subscribe` observer hook and its tests. Only the removed screens
  subscribed to it; removing service behaviour is outside this ticket.

## Replacement coverage for removed widget tests

"Bridge" tests use the public API on real temporary SQLite. "Native" steps run in
`--smoke-check` on CI's Desktop E2E job and on every frozen bundle.

| Removed test | Required behaviour | Replacement |
| --- | --- | --- |
| blocked BOM draft does not fail a receipt | an ineligible component blocks BOM review only; receipt still records; reactivation restores review | `test_bridge_bom.py::test_inactive_component_blocks_review_but_not_the_parents_receipt` |
| Part selector starts unselected | no Part is chosen for the operator | native: Receive and Ship open with no Part and submit disabled |
| Part selector never returns a stale item for unmatched text | a request cannot name a Part that does not exist | the frontend uses a closed list, which cannot hold typed text; unknown Parts are rejected (`test_bridge_stock.py`, `test_bridge_reviews.py`) |
| Part selector hides inactive Parts | no stock activity on inactive Parts | **different presentation:** inactive Parts are listed as inactive, submit is disabled (native, on Receive, Ship and Move) and Python rejects the request (`test_bridge_stock.py`, `test_bridge_move.py`) |
| views scroll at laptop heights | actions stay reachable in small windows | native: ten pages and four dialogs at four sizes in both themes |
| BOM shipping allocates across Lots | deterministic multi-Lot allocation | `test_bridge_bom.py`, `test_bom.py`; native BOM smoke |
| BOM shipping needs a new review when Lots change | stale plan rejects without writes | `test_bridge_bom.py`; native changed-plan step |
| Receive adopts the default Location | same | native: "default location" step |
| Move and Adjust are separate tabs | separate destinations | native: Ctrl+6 and Ctrl+9 |
| Adjust corrects a fully shipped Lot | zero-stock Lot can be counted, not moved; reason required | `test_bridge_adjust.py`; native Adjust smoke, and the native stock-eligibility step for the Move Lot list |
| History filters by operator and type | same | `test_bridge_history.py` |
| Dashboard items open their record | same | native dashboard and activity steps |
| global search opens filtered Parts | Ctrl+K reaches Part search | native: Ctrl+K step; `test_bridge.py` search |
| sidebar groups route to views | every destination reachable | native navigation smoke |
| BOM row selection enters update mode | an existing component's quantity can be updated | `test_bridge_bom_authoring.py`; native authoring smoke |
| flowchart capacity thresholds and boundaries | critical ≤ 100, low 101–500 | `test_bridge_bom_explore.py::test_capacity_warning_boundaries` (0, 100, 101, 500, 501) |
| Part creation needs required fields; required highlighting (3 tests) | blank number or description cannot create a Part | `test_bridge.py::test_creation_errors_and_restart`; the red highlight is replaced by persistent labels, `*` markers and browser `required` validation |
| standard shipping hides the allocation table | standard review shows the selected Lot, not BOM allocations | `test_bridge_reviews.py`; native standard and BOM ship steps |
| numeric table sorting (`test_ui_numeric_sort.py`) | quantities sort as numbers | `test_bridge.py::test_catalog_sorts_quantities_as_numbers`; `test_bridge_history.py` signed Qty sort |
| toast lifecycle (`test_ui_toasts.py`) | success feedback appears and clears; results stay readable | native: the stock toast appears and is removed while the persistent result stays. The old stacking cap and positioning belonged to the removed widget |

## Observable changes covered by the renewed sign-off

The [#57 sign-off](signoff.md#operator-sign-off-record) carries forward only for
behaviour unchanged since candidate `ec8bc4f`. The renewed sign-off
covers these:

| Change | What the operator should observe |
| --- | --- |
| PR #93, operator name | Change the header operator while Adjust or Receive is reading before submission: nothing is sent, the entry is kept and a message asks to check it |
| Numeric sorting (commit `8740206`) | That fix changed only the original screens' table cells and **no longer ships**. Listed because the #57 record names it: confirm the Parts sort by Stock and Minimum and the History sort by Qty order numbers correctly |
| PR #94 (#91), Create Part lock | After an uncertain Create Part outcome the fields stay locked until the operator reads the Part and decides |
| PR #105 (#91), Move recovery | Refresh availability is disabled while a move is uncertain; opening Move from a Part meanwhile says why it is locked; a failure without a response code also locks; a rejected move re-reads stock and keeps the entry |
| #58, single application | `python inventory_visualizer.py` no longer exists; every workflow is done in `inventory_desktop.py` or the bundle, with the same data selection |
| #58, inactive Part notice | Receive, Ship and Move tell the operator to reactivate the Part from its details on the Parts page (previously "use the original application") |
| #58, BOM rejection message | A standard shipment request for a Part with a BOM says to review it as a BOM shipment (previously pointed to the original application) |

Dependency updates since `ec8bc4f` (PRs #89, #90, #101, #107, #108) change the build inputs
and packaged assets without an intended behaviour change; the automated and package
checks had to be repeated for that reason ([record below](#post-removal-run)).

**Difference to judge before the fallback goes.** The original Part selectors
accepted typing and matched any part of a number or description. The frontend's
Receive, Ship, Move and Adjust selectors are plain lists; searching by substring is
done on the Parts page, whose Part details open Receive, Ship, Move and Adjust with
the Part selected. The frontend already behaved this way at the #57 sign-off, but the
[register](acceptance.md#required-capability-register) does not name the difference
and the sign-off did not itemize it. Nothing was added here. The owner
accepted it on 2026-12-23. PR #100 holds a deferred plan for a searchable Part picker.

**Known defects in the candidate**, found while walking the checklist. Neither records
anything wrong. Both are fixed in PR #109, which merges after this change:

- Adjust: going from Reason straight to **Record count correction** discards the count
  review, so the first click only asks to submit again, or is lost if the page scrolled.
  This was already so at the #57 sign-off.
- Move: after the operator name changes during a review read, "Reading move review…"
  stays on screen although the review was dropped (since PR #105).

## Candidate and automated evidence

### Candidate identity

**Tested commit: `991778ef406922574db1be7c463188853a55e4ec`.** Every
`bundle-manifest.json` below names it, with `uncommitted_changes: false`. Later
documentation commits, including the one adding this record, are not built or named by
any record here. They are offered as the same candidate only while this command prints
nothing:

```bash
git diff --stat 991778ef406922574db1be7c463188853a55e4ec HEAD -- \
  inventory_control frontend inventory_desktop.py \
  requirements-package.txt requirements-package.lock.txt requirements.lock.txt \
  requirements-desktop.txt scripts .github pyproject.toml tests/fixtures
```

If it prints anything, repeat the affected checks and add a new record. The pull
request's required checks still have to be green on its latest commit. An earlier
candidate, `118dbbf` ([run 47160118340](https://github.com/theozex4ever/InvSys/actions/runs/47160118340),
2026-12-03, three platforms), predates PRs #104 to #108 and is superseded.

### Post-removal run

[CI run 51418089245](https://github.com/theozex4ever/InvSys/actions/runs/51418089245),
a `workflow_dispatch` of the branch at the tested commit, one attempt, 2026-12-23.
Python static analysis, the four OS/Python test legs, Frontend build, Desktop E2E
native smoke, Package build on two platforms, Package smoke, upgrade and performance
on two platforms (six jobs), Workflow lint, Dependency audit and **CI gate** all
succeeded. Dependency review was skipped (pull-request only). The pull-request
[CI run 51418107450](https://github.com/theozex4ever/InvSys/actions/runs/51418107450)
(including Dependency review) and CodeQL succeeded for the same head. A pull-request
run builds GitHub's integration merge commit, so none of its records is retained here.

[`evidence/candidate-991778e/`](evidence/candidate-991778e/) holds the six JSON records
from the dispatch run's `package-evidence-*` artifacts, byte for byte, and
[`SHA256SUMS`](evidence/candidate-991778e/SHA256SUMS) for them and the two archives.
From inside that directory, `sha256sum -c --ignore-missing SHA256SUMS` checks the JSON
files. No automated test reads this directory (`tests/test_candidate_evidence.py`
covers only `ec8bc4f`).

| | Linux | Windows |
| --- | --- | --- |
| Runner | `ubuntu-24.04`, Ubuntu 24.04.5, x86_64, Python 3.12.16 | `windows-2025`, Windows 10.0.26100 Server, AMD64, Python 3.12.10 |
| Records | [smoke](evidence/candidate-991778e/package-linux.json), [upgrade](evidence/candidate-991778e/upgrade-linux.json), [performance](evidence/candidate-991778e/performance-linux.json) | [smoke](evidence/candidate-991778e/package-windows.json), [upgrade](evidence/candidate-991778e/upgrade-windows.json), [performance](evidence/candidate-991778e/performance-windows.json) |
| Archive | `invsys-desktop-linux-x86_64.tar.gz` | `invsys-desktop-win32-amd64.zip` |
| Archive SHA-256 | `1ee5510d4bfad68e9ae26da8f9cb6ebfe5aa1210dffc9488e295d2e31f6c2d18` | `abd68efd0746a26f32a02a42ff63ba7685a4714cc9385ebccd76bce8d3871b44` |
| Bundle | 3,063 files, 634,381,637 B | 3,025 files, 595,785,945 B |
| Smoke | passed; runs exit 0 / 0 (87.6 / 83.7 s); six failure checks passed | passed; exit 0 / 0 (130.7 / 118.9 s); seven, including an unmapped drive |
| Network | empty network namespace | outbound blocked by firewall for the launcher and `QtWebEngineProcess.exe` |
| Upgrade rehearsal | nine of nine steps passed | nine of nine |
| Performance | passed; 29 steps, none failed or missing | same |

The digests are of the archive files themselves, not of the ZIP that GitHub wraps
around an artifact. All three package jobs on a platform recorded the same value, and
the archives downloaded from the run hashed to it again. Asset digests are identical on
both platforms.

- **Smoke:** the second run's startup backup held the first run's 45 ledger rows; SQLite
  integrity was `ok` after both. Windows opened the backups and exports folders in real
  Explorer windows in both runs.
- **Upgrade:** fixture SHA-256
  `3dac3ae7e53c9f38a525ae89c828bbc433ab38d9fb905a727763a455ec188a9d`, rollback to the
  source tree of pinned commit `a03c887dd76056695f81e55d0ff1cac4315ee444`; ten restore
  failure probes per platform passed.

Performance, median / slowest of five measured repeats in milliseconds (selected
steps; the records have all 29):

| Step | Limit | Linux | Windows |
| --- | ---: | ---: | ---: |
| `P01.search` | 2,000 | 364 / 443 | 444 / 557 |
| `P01.sort` | 2,000 | 261 / 271 | 385 / 408 |
| `P02.search` | 2,000 | 272 / 290 | 452 / 470 |
| `P02.open_record` | 2,000 | 108 / 188 | 292 / 572 |
| `P03.open_ship` | 2,000 | 631 / 664 | 777 / 840 |
| `P03.review_standard` | 2,000 | 190 / 262 | 314 / 322 |
| `P03.review_kit` | 2,000 | 279 / 298 | 391 / 407 |
| `P03.review_root` | 2,000 | 529 / 580 | 740 / 799 |
| `P04.explore` | 5,000 | 536 / 590 | 809 / 852 |
| `P04.labels` | 2,000 | 133 / 141 | 241 / 259 |
| `P05.launch` | 10,000 | 1,384 / 1,456 | 1,484 / 1,875 |

These are scripted results on shared virtual machines, not operator observations.

**No production writes.** Every job ran on a GitHub-hosted runner against disposable
inventories. The smoke records pass `no_writes_outside_selected_inventory` and the
upgrade records pass `nothing-written-outside-the-selected-inventory`; the performance
records carry no separate confinement check. Nothing was published. A search of the
retained records for email addresses, credential patterns and personal account names
found none.

**Retention.** Evidence artifacts, with captures and logs, expire on 2027-03-23; the
`package-archive-*` artifacts on 2026-12-24. After that, build the tested commit with
[packaging.md](packaging.md#build) and record the new archive's own SHA-256.

### Checklist walk by the agent

On 2026-12-23 an agent (Claude Code) drove the extracted Linux archive above (CachyOS,
offscreen Qt, a disposable `inventory_control.acceptance` inventory) with real mouse
and keyboard input, stubbing single bridge calls to delay or lose an answer. It is
scripted evidence for the owner to judge, **not operator acceptance**.

| Item | Observed |
| --- | --- |
| Operator name changed during the pre-submit read | Receive, Adjust and Move sent nothing (ledger row count unchanged) and kept the entry |
| Numeric order | Parts by Stock 4, 9, 10, 10, 10, 18, 21, 100; by Minimum 0, 0, 0, 5, 9, 10, 20, 100; History by Qty 100, 30, 12, 10 … -2, -5, -9 |
| Uncertain Create Part | fields and Create stayed locked through closing and reopening, until the decision |
| Uncertain Move | draft and Refresh locked, contextual entry explained the lock, exactly one pair of rows recorded |
| Inactive Part | Receive, Ship and Move: "This part is inactive. Reactivate it from its details on the Parts page.", submit disabled; reactivated from Parts, then Receive accepted it |
| BOM rejection | "This part has a BOM. Review it as a BOM shipment to see component lot allocations." |
| Finding a Part | a substring typed after Ctrl+K found it in Parts; its details opened Ship with it selected |

## Operator checklist

Use a bundle (or source build) of the candidate and a **disposable or copied**
inventory, never operational data. None of these is checked until a person reports it.

- [ ] Platform, OS version, candidate commit, archive SHA-256 and database path noted
- [ ] Operator-name change during Adjust and during Receive sends nothing
- [ ] An uncertain Move stays locked, with Refresh disabled, until a decision
- [ ] Acceptance on Windows and Linux only, and the two known defects above, are agreed
- [ ] Parts Stock/Minimum sort and History Qty sort are numeric
- [ ] Create Part stays locked after an uncertain outcome until a decision (may rest
      on the native smoke if the operator accepts that explicitly)
- [ ] Inactive Part notice on Receive, Ship and Move is understandable, and
      reactivation from Parts works
- [ ] Daily workflows are complete without the original application
- [ ] Finding a Part is acceptable, or a follow-up ticket is requested: the original
      Part selectors matched typed substrings; Receive, Ship, Move and Adjust have
      closed lists, and substring search is on the Parts page, whose Part details
      open those workflows with the Part selected
- [ ] BOM rejection message accepted (it is reached only through a race or the API;
      `test_bridge_stock.py` asserts it)
- [ ] Unresolved objections listed, or stated as none

## Sign-off record

| Field | Entry |
| --- | --- |
| Who | The repository owner (theozex4ever) |
| Date | 2026-12-23 |
| Statement, verbatim | "I'm off on # 58.", in an agent chat session, not a GitHub comment. Asked whether that meant a sign-off, the owner chose the offered answer "Yes, I sign off on #58" |
| What the answer said it covers | "No objections. You accept one app, plain Part lists in Receive/Ship/Move/Adjust, Windows and Linux only, and the two small known bugs until #109 merges." |
| Candidate commit | `991778ef406922574db1be7c463188853a55e4ec`, the only candidate offered |
| Workstation and archive | Asked "Did you try the new version yourself?", the owner chose "Yes, on Windows 11". They did not name the Windows edition or build, the archive used or its SHA-256, the database, or what they did |
| Unresolved objections | None |

The checklist above stays unticked: the owner accepted the change as a whole and
reported no result per item.

## After acceptance

Stories 1 and 50 of the [register](acceptance.md#required-capability-register) are
reclassified and roadmap phase 11 is complete. Later observable changes, starting with
PR #109 (#91), are not part of this sign-off.

Still not established, as in the [#57 record](signoff.md#what-remains-before-retirement):
a human screen-reader session, operator-designated workstation timings, an
operator-run restore, a real historical inventory, rollback to a packaged earlier
release, installers, signing and release publication.
