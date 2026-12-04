# Retirement of the original UI

Ticket #58 (parent #39, which this record does not edit or close).

> **Status: removal implemented, not accepted.** The code is gone from the candidate,
> but the owner has **not** signed off the observable changes below. Authorizing the
> implementation work is not operator acceptance. Stories 1 and 50 of the
> [register](acceptance.md#required-capability-register) stay **Missing**, and the
> change must not merge until the sign-off record below is filled in by a person.
> Nothing here publishes a release or cuts over operational inventory.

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

## Observable changes needing renewed sign-off

The [#57 sign-off](signoff.md#operator-sign-off-record) carries forward only for
behaviour unchanged since candidate `ec8bc4f`. These are not covered:

| Change | What the operator should observe |
| --- | --- |
| PR #93, operator name | Change the header operator while Adjust or Receive is reading before submission: nothing is sent, the entry is kept and a message asks to check it |
| Numeric sorting (commit `8740206`) | That fix changed only the original screens' table cells and **no longer ships**. Listed because the #57 record names it: confirm the Parts sort by Stock and Minimum and the History sort by Qty order numbers correctly |
| PR #94 (#91), Create Part lock | After an uncertain Create Part outcome the fields stay locked until the operator reads the Part and decides |
| #58, single application | `python inventory_visualizer.py` no longer exists; every workflow is done in `inventory_desktop.py` or the bundle, with the same data selection |
| #58, inactive Part notice | Receive, Ship and Move tell the operator to reactivate the Part from its details on the Parts page (previously "use the original application") |
| #58, BOM rejection message | A standard shipment request for a Part with a BOM says to review it as a BOM shipment (previously pointed to the original application) |

Dependency updates since `ec8bc4f` (PRs #89, #90, #101) change the build inputs
and packaged assets without an intended behaviour change; the automated and package
checks had to be repeated for that reason ([record below](#post-removal-run)).

**Difference to judge before the fallback goes.** The original Part selectors
accepted typing and matched any part of a number or description. The frontend's
Receive, Ship, Move and Adjust selectors are plain lists; searching by substring is
done on the Parts page, whose Part details open Receive, Ship, Move and Adjust with
the Part selected. The frontend already behaved this way at the #57 sign-off, but the
[register](acceptance.md#required-capability-register) does not name the difference
and the sign-off did not itemize it. Nothing was added here. The owner should accept
it or ask for a follow-up ticket.

## Candidate and automated evidence

### Candidate identity

| Commit | Role |
| --- | --- |
| `96334d4c02d43bd63e91503b382b90a74affe20a` | The removal. Last commit that changes application, build or test code |
| `118dbbfbef926485f18f110129e00e0a68f9a6a4` | **Tested commit**: a documentation-only descendant of `96334d4`. Every `bundle-manifest.json` below names it, with `uncommitted_changes: false` |
| Later documentation commits, including the one adding this record | Not built or named by any record here |

A later commit is offered as the same candidate only while this command prints
nothing. It printed nothing between `96334d4` and `118dbbf`.

```bash
git diff --stat 118dbbfbef926485f18f110129e00e0a68f9a6a4 HEAD -- \
  inventory_control frontend inventory_desktop.py \
  requirements-package.txt requirements-package.lock.txt requirements.lock.txt \
  requirements-desktop.txt scripts .github pyproject.toml tests/fixtures
```

While it does, this record stands: a documentation-only commit does not need to be
recorded again for its own CI run. If it prints anything, repeat the affected checks
and add a new record. The pull request's required checks still have to be green on
its latest commit; GitHub holds that result.

### Post-removal run

[CI run 47160118340](https://github.com/theozex4ever/InvSys/actions/runs/47160118340),
a `workflow_dispatch` of the branch at the tested commit, one attempt, 2026-12-03.
Python static analysis, the five OS/Python test legs, Frontend build, Desktop E2E
native smoke, Package build on three platforms, Package smoke, upgrade and
performance on three platforms (nine jobs), Workflow lint, Dependency audit and
**CI gate** all succeeded. Dependency review was skipped (pull-request only).

For the same branch head, the pull-request
[CI run 47159937490](https://github.com/theozex4ever/InvSys/actions/runs/47159937490)
(including Dependency review) and
[CodeQL run 47159937657](https://github.com/theozex4ever/InvSys/actions/runs/47159937657)
succeeded. A pull-request run builds GitHub's integration merge commit, so none of
its package records is retained here.

[`evidence/candidate-118dbbf/`](evidence/candidate-118dbbf/) holds the nine JSON
records from the dispatch run's `package-evidence-*` artifacts, byte for byte, and
[`SHA256SUMS`](evidence/candidate-118dbbf/SHA256SUMS) for them and the three
archives. From inside that directory, `sha256sum -c --ignore-missing SHA256SUMS`
checks the JSON files. No automated test reads this directory
(`tests/test_candidate_evidence.py` covers only `ec8bc4f`).

| | Linux | Windows | macOS |
| --- | --- | --- | --- |
| Runner | `ubuntu-24.04`, Ubuntu 24.04.5, x86_64, Python 3.12.16 | `windows-2025`, Windows 10.0.26100 Server, AMD64, Python 3.12.10 | `macos-15`, macOS 15.8.2, Apple M1 virtual, arm64, Python 3.12.10 |
| Jobs | [smoke](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110560), [upgrade](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110807), [performance](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110592) | [smoke](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110709), [upgrade](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110862), [performance](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110778) | [smoke](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110593), [upgrade](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110785), [performance](https://github.com/theozex4ever/InvSys/actions/runs/47160118340/job/144454110742) |
| Records | [smoke](evidence/candidate-118dbbf/package-linux.json), [upgrade](evidence/candidate-118dbbf/upgrade-linux.json), [performance](evidence/candidate-118dbbf/performance-linux.json) | [smoke](evidence/candidate-118dbbf/package-windows.json), [upgrade](evidence/candidate-118dbbf/upgrade-windows.json), [performance](evidence/candidate-118dbbf/performance-windows.json) | [smoke](evidence/candidate-118dbbf/package-macos.json), [upgrade](evidence/candidate-118dbbf/upgrade-macos.json), [performance](evidence/candidate-118dbbf/performance-macos.json) |
| Archive | `invsys-desktop-linux-x86_64.tar.gz` | `invsys-desktop-win32-amd64.zip` | `invsys-desktop-darwin-arm64.tar.gz` |
| Archive SHA-256 | `b308a8cbc831b8cd716b35479a7b65046d0c06108082c9f0552296afa492970b` | `cd6533327a04a3781bab4c3068999cabd49c40b73a70011928f1f9939dcaa2ca` | `23b8537e9b83ddd7068b00b8cdaa5d300797ee4bcbc1d80dec19a9b9d4fc8a6e` |
| Bundle | 3,063 files, 634,379,965 B | 3,026 files, 593,982,136 B | 3,314 files, 534,954,050 B |
| Smoke | passed; runs exit 0 / 0 (81.7 / 80.5 s); six failure checks passed | passed; exit 0 / 0 (127.4 / 117.6 s); seven, including an unmapped drive | passed; exit 0 / 0 (108.1 / 110.8 s); six |
| Network | empty network namespace | outbound blocked by firewall for the launcher and `QtWebEngineProcess.exe` | **not isolated** |
| Upgrade rehearsal | nine of nine steps passed | nine of nine | nine of nine |
| Performance | passed; 29 steps, none failed or missing | same | same |

The archive digests are of the archive files themselves, not of the ZIP that GitHub
wraps around an artifact (the digest the artifacts API reports). All three package
jobs on a platform recorded the same value, and the archives downloaded from the run
on 2026-12-03 hashed to it again. Asset digests are identical across the three
platforms, and each smoke record verified them against the run's `frontend-dist`.

- **Smoke:** the second run's startup backup held the first run's 45 ledger rows;
  SQLite integrity was `ok` after both. The macOS bundle's ad-hoc seal verified and
  Gatekeeper rejected it, as expected for an unsigned build.
- **Upgrade:** fixture SHA-256
  `3dac3ae7e53c9f38a525ae89c828bbc433ab38d9fb905a727763a455ec188a9d`, rollback to the
  source tree of pinned commit `a03c887dd76056695f81e55d0ff1cac4315ee444`; ten restore
  failure probes per platform passed, one of them marked not applicable on each.

Performance, median / slowest of five measured repeats in milliseconds (selected
steps; the records have all 29):

| Step | Limit | Linux | Windows | macOS |
| --- | ---: | ---: | ---: | ---: |
| `P01.search` | 2,000 | 412 / 452 | 495 / 657 | 428 / 477 |
| `P01.sort` | 2,000 | 315 / 329 | 375 / 387 | 366 / 403 |
| `P02.search` | 2,000 | 360 / 378 | 782 / 793 | 491 / 639 |
| `P02.open_record` | 2,000 | 160 / 280 | 927 / 930 | 76 / 90 |
| `P03.open_ship` | 2,000 | 727 / 740 | 966 / 1,144 | 726 / 810 |
| `P03.review_standard` | 2,000 | 244 / 296 | 566 / 688 | 371 / 526 |
| `P03.review_kit` | 2,000 | 258 / 381 | 599 / 615 | 359 / 451 |
| `P03.review_root` | 2,000 | 653 / 771 | 1,351 / 1,441 | 801 / 994 |
| `P04.explore` | 5,000 | 627 / 636 | 1,290 / 1,391 | 599 / 641 |
| `P04.labels` | 2,000 | 141 / 160 | 503 / 517 | 202 / 261 |
| `P05.launch` | 10,000 | 1,472 / 1,539 | 2,000 / 2,453 | 1,738 / 2,211 |

These are scripted results on shared virtual machines, not operator observations.

**No production writes.** Every job ran on a GitHub-hosted runner against disposable
inventories (smoke data, a copy of the committed fixture, a generated performance
fixture). The smoke records pass `no_writes_outside_selected_inventory` and the
upgrade records pass `nothing-written-outside-the-selected-inventory`; the
performance records carry no separate confinement check. Nothing was published
and no operational inventory was involved.

**Contents of the retained files.** The nine records were inspected before check-in:
a search for email addresses, credential patterns and personal account names found no
address or credential; the only name match is the application's public bundle
identifier, `io.github.theozex4ever.invsys`, in the macOS smoke record. They do contain hosted-runner paths and account names (`runner`,
`runneradmin`), machine descriptions and synthetic test values. Bundles, databases,
screenshots and logs are not checked in.

**Retention.** The run's evidence artifacts, with captures and logs, expire on
2027-03-03. The `package-archive-*` artifacts expire on 2026-12-04, and
`macos-standalone-bundle` (the same macOS archive) on 2026-12-10. After that, build
the tested commit with [packaging.md](packaging.md#build) and record the new
archive's own SHA-256; it is not the archive tested above.

## Operator checklist

Use a bundle (or source build) of the candidate and a **disposable or copied**
inventory, never operational data. None of these is checked until a person reports it.

- [ ] Platform, OS version, candidate commit, archive SHA-256 and database path noted
- [ ] Operator-name change during Adjust and during Receive sends nothing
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
| Who | _not given_ |
| Date | _not given_ |
| Statement, verbatim | _not given_ |
| Candidate commit | _not given_ |
| Workstation and archive | _not given_ |
| Unresolved objections | _not given_ |

## What still blocks acceptance

1. Renewed owner or designated-operator sign-off for the changes above. The
   [post-removal automated record](#post-removal-run) does not stand in for it.
2. After it: reclassify stories 1 and 50 in the register, and update the roadmap.

Still not established, as in the [#57 record](signoff.md#what-remains-before-retirement):
a human screen-reader session, operator-designated workstation timings, an
operator-run restore, a real historical inventory, rollback to a packaged earlier
release, installers, signing and release publication.
