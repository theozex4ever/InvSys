# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running and Validating

Python 3.12+. The application needs `requirements-desktop.txt` and built assets
(`npm ci --prefix frontend && npm run build --prefix frontend`), then
`python inventory_desktop.py --database /tmp/invsys-review/inventory.db`.

Omitting `--database` opens the existing operational database. For workflow smoke
checks, use an explicit disposable database; these checks perform real writes.
`docs/frontend/performance.md` defines the approved performance envelope and how
`scripts/package_perf.py` measures the packaged bundle (limits are never options).
See `docs/frontend/desktop.md` for smoke commands, platform requirements, the
bridge contract, and packaging limits; `docs/frontend/roadmap.md` for remaining
phases and frontend rules.

Follow `AGENTS.md` for validation: push the change and wait for green CI on
the latest commit before reporting completion. CI executes the tests, including
the four OS/Python legs (macOS is paused) and native desktop and package smoke checks.
See `docs/ci.md` for the wait helper, failure reporting, and optional local
debugging commands.

The standalone Linux and Windows bundles are built and smoke-tested (macOS CI legs are paused) with
`scripts/package_bundle.py` (locked `requirements-package.lock.txt`); see
`docs/frontend/packaging.md`. CI runs it as `package-build` and `package-smoke`.

Copied-data upgrade, closed-app restore and rollback are documented in
`docs/frontend/cutover.md` and rehearsed on disposable copies of a pre-migration
fixture by `scripts/upgrade_rehearsal.py` (also a `package-smoke` step); never
rehearse against operational data.

Gate rules to keep green:

- pytest config lives in `pyproject.toml`: random order, warnings are errors,
  85 % branch-coverage floor. Fix leaks and warnings; never filter them away or
  lower the floor.
- Tests must not write into the checkout. The root `conftest.py` points
  `INVSYS_HOME` at a temp dir; use `tmp_path` for any database you create.
- After editing `requirements-*.txt`, run `scripts/lock.sh` (needs uv) and
  commit both lock files.
- Every ruff/mypy suppression needs a reason in the comment or config.
- Pin new GitHub Actions to a full commit SHA with the version in a comment.

## Current Architecture

**Inventory authority** — `inventory_control.store.InventoryStore` is the
SQLite-backed service facade. SQLAlchemy rows live in `inventory_control.orm`;
`inventory_control.models` contains detached dataclass DTOs. Store properties
return database-backed reads, not mutable in-memory inventory. Database setup
and schema bootstrap live in `db.py` and `migrations.py`.

**Frontend** — the only user interface. `inventory_desktop.py` calls
`inventory_control.desktop.main()`. The launcher backs up the database, owns its
store and exposes narrow use cases through `InventoryBridge` in `bridge.py`. Built
Vite/TypeScript assets load offline through pywebview (Qt WebEngine) with no HTTP
server. `frontend/src/bridge.ts` defines the typed client and DTOs; `main.ts`,
`stock.ts`, and `history.ts` handle page and workflow state.
`mutationRecovery.ts` holds the Mutation recovery rule below as a state machine with
no DOM or imports; Receive, Ship, Move, Adjust and BOM authoring use it, and the other mutating pages
keep their own copy until issue #91 moves them. Other pages:
`partEdit.ts`, `move.ts`, `adjust.ts`, BOM authoring (`bom.ts`), the read-only BOM
explorer (`bom-explore.ts`) and Settings backups/folders, CSV exports and
Parts/Inventory receipt/BOM CSV imports (`settings.ts`, `imports.ts`).

**Utilities** — `backup.py` handles SQLite backups and retention;
`import_export.py` provides CSV export and validated import previews/commits;
`utilities.py` holds the launch-selected paths and native file operations.

The original PySide6 screens and launcher were removed (#58). Do not add a second
frontend or a compatibility layer. `scripts/last_known_good.py` unpacks the pinned
historical release from git history for the rollback rehearsal only.

## Key Design Rules

- **Transaction-first inventory**: every balance change must produce a transaction record. The balance table is for fast lookup; the transaction log is the source of truth. Never subtract from a balance without a transaction row. Store mutations post stock changes through `inventory_control/ledger.py`, the only writer of balance quantities and transaction rows; nothing outside `InventoryStore` imports it.
- **No negative stock**: block shipping/moving/scrapping beyond available quantity; raise `ValueError` with a human-readable message.
- **No hard deletes**: use `active = False` on parts and locations. Never delete transaction or shipment records; instead create reversing transactions.
- **Business logic in the store/services**: the frontend collects input and displays results. They call service methods rather than writing database rows or calculating inventory rules. Expected validation failures use human-readable `ValueError` messages. The desktop bridge validates request types and returns discriminated success/error responses; unexpected exceptions are logged and return safe messages.
- **Move creates two transaction rows**: `MOVE_OUT` from source and `MOVE_IN` to destination — both in one DB transaction so they succeed or fail together.
- **Lot traceability**: receipts require a real lot; standard shipments, moves, and adjustments act on a selected lot.
- **Phantom BOM assemblies**: nested BOM shipping consumes aggregated leaf materials only. Parent and intermediate stock stays unchanged. Allocate positive-stock lots deterministically in lot-number order using the existing store plan.
- **Reviewed, atomic BOM shipping**: shortages or changed allocations leave stock and audit records unchanged. The desktop bridge requires a matching session-local reviewed plan; changes require another explicit review and confirmation. Persist per-lot component snapshots and display them in History rather than recomputing old shipments from current BOM definitions.
- **Mutation recovery**: prevent duplicate in-flight submissions. After an ambiguous transport failure, preserve the draft and reconcile with authoritative stock/audit reads; require an explicit operator decision before resubmission.

## Testing Boundary

For desktop use cases, test the public bridge against a real temporary SQLite
database. Assert externally observable results and persistence, keeping the
existing service regressions and the native smoke probes. Strict TypeScript checking and production
builds complement the native desktop workflow and keyboard smoke checks.
Frontend modules without DOM access are tested with `node:test` in `frontend/tests`
(`npm test --prefix frontend`, Node 22.18+); page code has no unit tests.
Report only checks actually executed.

## Transaction Types

```
RECEIVE, SHIP, SHIP_BOM, BOM_CONSUME, MOVE_OUT, MOVE_IN,
ADJUST, COUNT_CORRECTION, SCRAP, RETURN
```

## Default Locations

```
Receiving, Stock, Shipping Bench, Scrap
```

Created at first launch; do not hard-code location names in business logic — look them up from the store/DB.

## Shipment Number Format

```
SHP-YYYYMMDD-0001
```

The counter resets per day.

## Agent skills

### Issue tracker

For issue and spec workflows, use GitHub Issues in
theozex4ever/InvSys. See `docs/agents/issue-tracker.md`.

### Triage labels

For triage, use the five default labels.
See `docs/agents/triage-labels.md`.

### Domain docs

Before domain exploration, follow the single-context layout
and consumer rules in `docs/agents/domain.md`.
