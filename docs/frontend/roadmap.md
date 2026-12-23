# Desktop frontend roadmap

The pywebview frontend is the only InvSys user interface. It replaced the PySide6
screens one workflow at a time; #58 removed the original screens and launcher, which the
owner [accepted](retirement.md#sign-off-record) on 2026-12-23.

For delivered behavior, launch, and the bridge contract, see [desktop.md](desktop.md).
The approved visual reference is [layout A](phase0-design.md).

The [frozen capability register and executable acceptance fixtures](acceptance.md)
track every required migration workflow, deferred enhancement, native/operator
scenario, approved workload and retirement evidence gate from tickets #39/#40.

## Progress

| Phase | Goal | Status |
|---|---|---|
| 0 | Static visual prototype | Complete |
| 1 | pywebview + typed bridge, local assets, basic Linux package proof | Complete |
| 2 | Live Attention first dashboard and workspace links | Complete |
| 3 | Parts search/create/details, editing and deactivation/reactivation | Complete |
| 4 | Searchable, sortable immutable History and persisted shipment/component trace | Complete |
| 5 | Real lot receiving, drafts, refresh, and recovery | Complete |
| 6 | Move + Adjust | Complete |
| 7 | Standard and nested BOM review/shipment with recovery | Complete |
| 8 | Read-only BOM explorer with pan/zoom/fit delivered; subtree focus, breadcrumbs deferred | In Progress |
| 9 | Ctrl+K Part search and original Ctrl+1–9 destinations delivered; command search deferred | In Progress |
| 10 | Operator/theme, startup/manual backup, five CSV exports, folder access and Parts, Inventory receipt and BOM CSV imports delivered | In Progress |
| 11 | PySide6 retirement: original screens, widgets, launcher and widget tests removed (#58); post-removal automated evidence and the owner's sign-off of 2026-12-23 recorded ([retirement.md](retirement.md)) | Complete |
| 12 | Scripted native navigation/safety/layout acceptance, rendered contrast/name audit and the packaged performance envelope on Windows, Linux and macOS ([performance.md](performance.md)) delivered; Candidate package evidence and the repository owner's blanket sign-off of #57 (2026-11-05, no itemized observations) are recorded in [signoff.md](signoff.md). The human screen-reader review and operator-designated workstation timings have no recorded observation and are owner-accepted by that sign-off for behavior unchanged since `ec8bc4f`; changes after it up to `991778e` are covered by the #58 sign-off ([retirement.md](retirement.md#sign-off-record)); release hardening (installers, signing, publication) remains | In Progress |

The documented [cutover, restore and rollback](cutover.md) procedure and its copied-data
upgrade/restore rehearsal (ticket #56) are retirement gates for phase 11; their evidence
is recorded in [packaging.md](packaging.md#recorded-copied-data-upgrade-and-restore-evidence).

Update this table when a phase meaningfully changes.

## Deferred UI SDK integration

A selective [UI SDK integration pilot](ui-sdk-integration.md) for searchable Part and
Lot selectors is deferred until #58 and #91 are finished. It would use
`vercel-labs/ui` Web Components with the existing TypeScript/CSS frontend, and needs
its own JavaScript budget decision first. Nothing has been implemented.

## Frontend rules

- Maintain one frontend: no second UI and no compatibility layer.
- Do not change inventory rules as a side effect of a UI change.
- Python calculates stock, BOM structure, availability, allocation, and
  eligibility. The frontend never computes them or reads the database.
- Add narrow bridge use cases rather than generic data or settings access.
- Test each use case through the public bridge against real temporary SQLite.
- Usability and data readability take precedence over visual effects. Keep data
  tables and long forms opaque; reserve glass for navigation and overlays.
- Use the CSS tokens in `frontend/src/styles.css`; themes swap token values.
- Never communicate status by color alone. Keep visible focus, persistent labels,
  and `prefers-reduced-motion` support.

## Remaining phases

### 8. Interactive BOM Explorer

BOM authoring (add/update/remove direct components) is delivered on its own BOM
page; exploration below sits beside it and does not replace it.

Nested BOM graph with pan/zoom/fit, node selection, an inspector (required,
available, build capacity, locations, status, links to Part and History),
subtree collapse/focus, breadcrumbs, and a build quantity input. Distinguish
build-capacity warnings from shipment shortages. Python supplies graph truth;
graph interaction never mutates inventory. Large BOMs must stay responsive.

### 9. Command search

Extend Ctrl+K from part search to high-value actions (Receive/Ship/Move/View
history for a part), shipments, references, locations, and recent items. Keyboard
selection, Enter, Escape, and focus behavior must be predictable.

### 10. Settings, import/export, backup

Backup, latest-backup status, folder opening, the five CSV exports and reviewed
Parts, Inventory receipt and BOM imports are delivered in Settings through the same
select → preview → row errors → backup → commit lifecycle (see `desktop.md`).
Never silently import malformed data. Include only meaningful settings.

### 11. PySide6 retirement

The original views, widgets, styling, shared UI store, launcher and widget tests are
removed (#58); [retirement.md](retirement.md) lists the replacement coverage, the
observable changes and the owner's sign-off. Evidence gaps the repository owner
accepted on 2026-11-05 through the blanket sign-off of #57 stay classed Missing
(row 49, and the Missing portions of rows 37, 38, 47 and 48) and did not by
themselves block removal for behavior unchanged since candidate `ec8bc4f`
([acceptance.md](acceptance.md#required-capability-register)). The renewed
sign-off for later observable changes was given on 2026-12-23
([record](retirement.md#sign-off-record)), which completes the phase.

### 12. Hardening

Performance with large catalogs, histories, and BOMs; screen-reader and contrast
review; failure cases (database errors, missing files, failed imports, bridge
errors, stale state); macOS native file-operation acceptance and installers; human operator
acceptance. The human review and acceptance items have no recorded observation; the owner
accepted that gap in the blanket #57 sign-off of 2026-11-05 ([signoff.md](signoff.md)), and
later changes up to `991778e` in the #58 sign-off of 2026-12-23
([retirement.md](retirement.md#sign-off-record)).
