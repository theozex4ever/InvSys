# Retirement of the original UI

Ticket #58 (parent #39, which this record does not edit or close).

> **Status: removal implemented, not accepted.** The code is gone from the candidate,
> but the owner has **not** signed off the observable changes below. Authorizing the
> implementation work is not operator acceptance. Story 50 of the
> [register](acceptance.md#required-capability-register) stays **Missing**, and the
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
checks must be repeated on the candidate for that reason.

**Difference to judge before the fallback goes.** The original Part selectors
accepted typing and matched any part of a number or description. The frontend's
Receive, Ship, Move and Adjust selectors are plain lists; searching by substring is
done on the Parts page, whose Part details open Receive, Ship, Move and Adjust with
the Part selected. The frontend already behaved this way at the #57 sign-off, but the
[register](acceptance.md#required-capability-register) does not name the difference
and the sign-off did not itemize it. Nothing was added here. The owner should accept
it or ask for a follow-up ticket.

## Candidate and automated evidence

The candidate is the latest commit of the #58 change that touches application or
build inputs. This command must print nothing between the commit that was accepted
and any later commit offered as the same candidate:

```bash
git diff --stat <candidate> HEAD -- \
  inventory_control frontend inventory_desktop.py \
  requirements-package.txt requirements-package.lock.txt requirements.lock.txt \
  requirements-desktop.txt scripts .github pyproject.toml tests/fixtures
```

CI repeats everything on Windows, Linux and macOS for each pushed commit: static
checks, the five OS/Python test legs, frontend build, desktop smoke, package build,
the twice-run package smoke, the copied-data upgrade rehearsal and the performance
run, all on disposable inventories. A pull-request run builds GitHub's integration
merge commit; a `workflow_dispatch` run of the branch names the candidate commit
itself in each `bundle-manifest.json`. No post-removal result is recorded in this
repository yet: record the run link, commit and `package-evidence-*` records after a
green run. CI artifacts expire (Linux and Windows archives after one day, the macOS
archive after seven, evidence after 90 days). For a later operator session, build
the candidate commit with [packaging.md](packaging.md#build).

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
- [ ] Daily workflows are complete without the original application, including
      finding a Part for Receive, Ship, Move and Adjust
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

1. Renewed owner or designated-operator sign-off for the changes above.
2. A green CI run on the candidate, recorded here with its three-platform package,
   upgrade and performance evidence.
3. After both: update story 50, and story 1, in the register, and the roadmap.

Still not established, as in the [#57 record](signoff.md#what-remains-before-retirement):
a human screen-reader session, operator-designated workstation timings, an
operator-run restore, a real historical inventory, rollback to a packaged earlier
release, installers, signing and release publication.
