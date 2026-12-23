# Inventory Control

[![CI](https://github.com/theozex4ever/InvSys/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/theozex4ever/InvSys/actions/workflows/ci.yml)
[![CodeQL](https://github.com/theozex4ever/InvSys/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/theozex4ever/InvSys/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/theozex4ever/InvSys/badge)](https://scorecard.dev/viewer/?uri=github.com/theozex4ever/InvSys)

A local-first desktop inventory management application: a TypeScript interface hosted by pywebview (Qt WebEngine) over a Python inventory core. Designed to replace scattered Excel sheets for small operations — parts tracking, stock movement, and shipping records in a single, auditable application.

---

## Overview

This application handles the core inventory workflows that matter most to operators:

- **Receive stock** — add incoming inventory with a full transaction record
- **Ship stock** — reduce inventory and generate a shipment record in one action
- **Nested BOM shipping** — ship an assembly/kit and automatically consume the required component parts
- **BOM authoring and explorer** — maintain direct components, follow nested assemblies to their materials, see how many final products current stock can build, and spot low capacity at 500 builds or critical capacity at 100 builds
- **Move stock** — relocate parts between locations with paired MOVE_OUT / MOVE_IN transactions
- **Adjust stock** — correct physical count discrepancies with a required reason field
- **Parts catalog** — searchable part master with active/inactive state, minimum quantities, and per-location balances
- **Transaction history** — every balance change is logged; nothing is ever deleted or silently overwritten
- **Dashboard** — low-stock alerts, recent activity, and quick-action buttons visible at a glance
- **Settings** — CSV exports, reviewed CSV imports, backups and access to the backup and export folders

The design philosophy is: **make the correct action obvious, make mistakes hard, and make recovery easy.**

The sidebar groups related work into **Catalog** (Parts, BOM and BOM explorer) and **Stock** (Receive, Ship, Move, and Adjust). Dashboard, History, and Settings remain separate destinations. Ctrl+1–9 (Cmd on macOS) open the numbered destinations and Ctrl+K searches Parts.

---

## Screenshots

The screenshots use sample inventory in a temporary database.

**Dashboard** — low-stock alerts, inventory summaries, and quick actions.

![Desktop frontend dashboard showing two low-stock alerts, inventory summaries, and quick actions](docs/screenshots/dashboard.png)

**Parts catalog** — searchable parts, stock balances, minimum quantities, and status filters.

![Desktop frontend parts catalog showing sample assemblies and components with stock levels and minimum quantities](docs/screenshots/parts-catalog.png)

**BOM explorer** — nested assembly structure, build capacity, and component shortages.

![Desktop frontend BOM explorer showing a sensor kit with 20 builds available and a cable shortage for 25 requested builds](docs/screenshots/bom-flowchart.png)

---

## Tech Stack

| Layer | Technology |
|---|---|
| Language | Python 3.12+ |
| UI | TypeScript (Vite build) in pywebview with Qt WebEngine (PySide6) |
| Data | SQLite + SQLAlchemy ORM |
| Packaging | PyInstaller standalone bundles: Windows 11 (primary target) and Linux |
| Tests | pytest |
| Lint / Format | ruff |

The store is SQLite-backed through SQLAlchemy while preserving a small UI-facing service API.

---

## Architecture

```
inventory_desktop.py        # The application launcher
inventory_control/
├── desktop.py              # Launch options, startup backup, logging, pywebview window
├── bridge.py               # InventoryBridge — narrow validated use cases for the frontend
├── utilities.py            # Launch-aware paths, file dialog and folder opening
├── desktop_smoke*.py       # Native desktop smoke check (--smoke-check)
├── backup.py               # SQLite backup helper with retention
├── import_export.py        # CSV export and validated import preview/commit
├── config.py               # Default path constants (data/, backups/, exports/, logs/)
├── db.py                   # SQLite engine/session setup and pragmas
├── migrations.py           # Lightweight schema bootstrap/version setting
├── models.py               # Detached dataclass DTOs returned by the store
├── orm.py                  # SQLAlchemy ORM tables
├── ledger.py               # Only writer of balance quantities and transaction rows
└── store.py                # InventoryStore — SQLite-backed service facade
frontend/                   # The user interface (Vite + TypeScript)
```

**Data flow:** the frontend gathers input → calls the typed bridge → the bridge validates and calls `InventoryStore` → the frontend displays the result. Inventory rules live in Python; the frontend never computes stock or reads the database.

---

## Key Design Decisions

**Transaction-first inventory.** Every balance change produces a transaction record. The balance table is for fast lookup; the transaction log is the source of truth. Balances can be recalculated from transactions at any time.

**No negative stock.** Shipping, moving, or scrapping beyond available quantity raises a `ValueError` with a plain-language message. The bridge returns it as a readable error — operators never see a stack trace.

**No hard deletes.** Parts and locations use `active = False`. Transaction and shipment records are never removed; mistakes are corrected with reversing transactions (e.g., `RETURN` corrects an erroneous `SHIP`).

**Business logic in services, not the frontend.** The frontend collects input and displays results. This boundary keeps the service layer independently testable.

**Move = two atomic transaction rows.** A stock move creates `MOVE_OUT` from the source and `MOVE_IN` to the destination inside a single database transaction — both succeed or both roll back.

**BOM parents are phantom assemblies in the current MVP.** If a shipped part has a BOM, the shipment is recorded for the parent part, while stock is deducted from the nested leaf components. Intermediate assemblies remain trace nodes unless they have no child BOM of their own.

**BOM shipments are all-or-nothing.** The app explodes the nested BOM first, validates every leaf component at the selected location, and blocks the shipment if any component is short. No partial deductions or shipment records are created on failure.

---

## Transaction Types

```
RECEIVE       Inbound stock
SHIP          Outbound — creates a linked shipment record
SHIP_BOM      Outbound parent shipment fulfilled by BOM component consumption
BOM_CONSUME   Leaf component deducted for a linked BOM shipment
MOVE_OUT      Source side of a location transfer
MOVE_IN       Destination side of a location transfer
ADJUST        Manual balance correction with required reason
COUNT_CORRECTION   Physical count reconciliation
SCRAP         Write-off with required reason
RETURN        Reversal of an erroneous outbound transaction
```

---

## Install and run

InvSys has one desktop application. It runs either from a source checkout or from
a standalone bundle.

**From source** — Python 3.12+, Node 22+ (22.12+ on the 22.x line) and a graphical
desktop:

```bash
pip install -r requirements-desktop.txt
npm ci --prefix frontend
npm run build --prefix frontend
python inventory_desktop.py
```

On Linux, Qt WebEngine needs a few shared system libraries; the list is
`QT_APT_PACKAGES` in [`ci.yml`](.github/workflows/ci.yml). Built assets load
offline over `file://`: no development server, CDN or HTTP service is involved.

**Standalone bundle** — Windows 11 (primary target) and Linux bundles are built from the
checkout with `scripts/package_bundle.py` and need no Python or Node on the
operator's machine. [Standalone offline bundle](docs/frontend/packaging.md) covers
build, install, prerequisites and the package smoke. Installers, code signing and
published releases do not exist.

## Choosing the data

| Launch | Database | Backups, exports, logs |
| --- | --- | --- |
| `python inventory_desktop.py` | `data/inventory.db` in the checkout | `backups/`, `exports/`, `logs/` in the checkout |
| the same with `INVSYS_HOME` set | `$INVSYS_HOME/data/inventory.db` | under `$INVSYS_HOME` |
| `python inventory_desktop.py --database <file>` | `<file>` | beside `<file>` |
| standalone bundle | `--database <file>` is **required** | beside `<file>` |

No database setup is required: default locations (`Receiving`, `Stock`,
`Shipping Bench`, `Scrap`) are created on first launch. Nothing is moved or copied
for you. To try the application without touching real inventory, pass a
disposable `--database`.

## Utilities, restore and rollback

- **Backups:** one is taken at every launch before the database is opened, and
  Settings > Create backup takes a verified one on demand. The newest 20 are kept.
- **CSV:** Settings exports Parts, Inventory, Transactions, Shipments and BOM
  definitions, and imports Parts, Inventory receipts and BOM definitions after a
  row-level preview and explicit confirmation.
- **Restore and rollback** are closed-application, operator-assisted file
  procedures; there is no in-app restore. Follow
  [cutover, restore and rollback](docs/frontend/cutover.md). A restored backup lacks
  every later stock change, so reconcile the ledger before resuming work.

See [desktop behaviour and the bridge contract](docs/frontend/desktop.md) and the
[roadmap](docs/frontend/roadmap.md).

---

## Continuous integration

Every pull request must pass one required check, **CI gate**, which succeeds
only when all of these do:

| Job | What it enforces |
| --- | --- |
| Workflow lint | actionlint + shellcheck and zizmor (pedantic) on the workflows themselves |
| Python static analysis | ruff lint and format, `mypy --strict` on the domain core, lock files in sync |
| Tests | Ubuntu (Python 3.12, 3.13, 3.14) and Windows (macOS paused); random order, warnings as errors, 85 % branch-coverage floor, no writes into the checkout |
| Frontend build | install without scripts, registry signatures, strict `tsc`, `node:test` unit tests, self-contained assets within size budgets, reproducible build |
| Desktop E2E | the native `--smoke-check` (pywebview + Qt WebEngine under Xvfb) against the exact assets built above, twice, with screenshots |
| Dependency audit / review | pip-audit and npm audit over the locked trees; PRs may not add vulnerable dependencies |

CodeQL (Python, TypeScript and the workflows), OpenSSF Scorecard and a weekly
newest-dependency canary run alongside. Actions are pinned to commit SHAs, jobs
get least-privilege tokens, and Python dependencies install from hash-pinned
universal lock files.

**[docs/ci.md](docs/ci.md)** explains each gate, the supply-chain hardening,
the branch ruleset, the trade-offs, and how to run every gate locally.

Agent validation follows [AGENTS.md](AGENTS.md): push and wait for green CI
on the latest commit. CI runs the tests; local test execution is optional.

```bash
git push
scripts/ci_wait.sh             # existing PR
# scripts/ci_wait.sh --dispatch # branch without a PR
```

On Ubuntu, Qt needs a few shared libraries; the list is `QT_APT_PACKAGES` in
[`ci.yml`](.github/workflows/ci.yml). Set `INVSYS_HOME` to keep the operational
database, backups, exports and logs outside the checkout (the test suite always
uses a throwaway one).

---

## Database

The app stores data locally in one SQLite file (see [choosing the data](#choosing-the-data)). Startup backups are written to `backups/inventory-YYYYMMDD-HHMMSS-startup.db`, with the latest 20 backups retained.

SQLite is opened with foreign keys, WAL mode, and a busy timeout enabled.

## Lot Tracking

Lot numbers are required when receiving stock. Opening inventory should be entered through **Receive Stock** with a real lot number and a reference such as `OPENING`.

Shipping a single part, moving, and adjusting stock operate against a selected lot. For BOM shipments, the app automatically allocates each required leaf material from positive-stock lots in lot-number order. The operator reviews those allocations before shipping; if they change before submission, the shipment is blocked until the updated allocation is reviewed.

Adjust Count includes existing zero-stock lots at the selected location, so found stock can be recorded as a count correction. Move Stock offers only lots with positive stock at the source.

## Database Schema

The core tables are:

| Table | Purpose |
|---|---|
| `parts` | Part master — number, description, min qty, default location, active |
| `locations` | Named stock locations — active flag, no hard deletes |
| `lots` | Lot master per part |
| `inventory_balances` | Current qty per part/location — fast lookup only |
| `inventory_transactions` | Immutable audit log — every balance change |
| `shipments` | Outbound shipment records — number, recipient, carrier, tracking |
| `bom_components` | Parent/component links — quantity per parent, recursive BOM structure |
| `shipment_components` | Snapshot of component consumption for BOM shipment traceability |
| `settings` | Key/value app preferences — last operator, backup count |

Shipment number format: `SHP-YYYYMMDD-0001` (counter resets per day).

---

## MVP Feature Scope

**Done**
- SQLite + SQLAlchemy persistence
- Persistent nested BOM tables and BOM shipment component snapshots
- Required lot tracking for stock-changing workflows
- Automatic startup backups and a manual backup button
- Standalone Windows 11 and Linux bundles (macOS validation is paused)
- CSV export (parts, inventory, transactions, shipments, BOM definitions)
- CSV import (parts, inventory receipts, BOM) with row-level preview and validation
- Service facade with regression and persistence tests

**Remaining**
- Installers, code signing and release publication
- MVP hardening

**Should-have**
- Barcode field on parts; barcode-compatible search input
- Recent parts quick-select

**Not in MVP**
- Purchase orders, sales orders, supplier/customer databases
- Role-based permissions, password login
- Cloud sync, carrier API integrations, label printing
- Serial / expiry tracking

---

## Development Roadmap

| Phase | Goal | Status |
|---|---|---|
| 0 | App skeleton + navigation | Done |
| 1 | Database + SQLAlchemy models | Done |
| 2 | Parts management + service facade | Done |
| 3 | Inventory core + service tests | Done |
| 3B | Nested BOM core + shipment explosion traceability | Done |
| 4 | Receive / Ship UI | Done |
| 5 | Move / Adjust UI | Done |
| 6 | Dashboard + History | Done |
| 7 | CSV import/export + backup | Done |
| 8 | MVP hardening (PyInstaller bundles delivered) | In Progress |

---

## Restoring a Backup

Short form; the [full procedure](docs/frontend/cutover.md#restore-from-a-backup-closed-application)
covers failures and reconciliation.

```
1. Close every InvSys program.
2. Move inventory.db and any inventory.db-wal / inventory.db-shm files from the
   database folder to a safe place. Never delete them, and never leave the -wal/-shm
   files beside the restored file.
3. Copy the chosen backup from that inventory's backups/ folder into the database
   folder as inventory.db.
4. Launch with the same data selection and check Parts, Lots and History.
5. Reconcile stock changes made after the backup before resuming work.
```

---

## License

MIT — see [LICENSE](LICENSE).
