# Manual desktop checks

CI executes the automated tests with `pyproject.toml` configuration. Follow
[AGENTS.md](../AGENTS.md) to push and wait for green CI; local test execution
is optional. See [CI guidance](../docs/ci.md) for failure reporting and optional
local commands. When manual verification of the application is requested, launch it
with a disposable `--database` (see [desktop.md](../docs/frontend/desktop.md)) and
check:

- Creating a Part succeeds with readable feedback; creating it again shows a duplicate-part error.
- Receive with a blank Lot shows an error and keeps the entry.
- Ship with insufficient stock shows an error with available and requested quantities.
- Move to the same Location shows an error.
- Adjust Count without a reason shows an error.
- Dashboard, Parts, BOM, BOM explorer, Receive, Ship, Move, Adjust, History and Settings
  navigation still works after those errors.
