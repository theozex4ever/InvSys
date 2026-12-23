"""Opt-in native smoke probe. Only use it with an explicit disposable database."""

import logging
import time
from pathlib import Path
from typing import Any


class DesktopSmoke:
    # The explorer smoke receives this much extra Leaf stock to prove refreshed capacity.
    explore_receipt = 70

    def __init__(self, captures: Path) -> None:
        self.error: str | None = None
        self.stock_result: dict[str, Any] | None = None
        self.bom_authoring: dict[str, Any] | None = None
        self.adjust_part = ""
        self.adjust_result: dict[str, Any] | None = None
        self.captures = captures
        self.opened_folders: list[Path] = []
        self.backup_path: Path | None = None
        self.imported_part = ""
        self.receipt_import: dict[str, Any] | None = None
        self.bom_import: dict[str, Any] | None = None
        self.export_paths: list[Path] = []
        self.navigation: dict[str, Any] | None = None
        self.created_part = ""

    def run(self, window: Any) -> None:
        def wait(script: str, timeout: float = 20) -> None:
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if window.evaluate_js(script):
                    return
                time.sleep(0.1)
            # Report where the page and keyboard focus were, so timeouts explain themselves.
            state = window.evaluate_js(
                "JSON.stringify({page: document.querySelector('[aria-current=page]')?.dataset.page, theme: document.documentElement.dataset.theme, size: innerWidth + 'x' + innerHeight, active: document.activeElement?.outerHTML.slice(0, 120), focused: document.hasFocus(), dialogs: Array.from(document.querySelectorAll('dialog[open]')).map(d => d.id), buttons: Array.from(document.querySelectorAll('dialog[open] button')).map(b => b.id + (b.disabled ? ':disabled' : '')), settings: document.querySelector('#settings-result')?.innerText, messages: Array.from(document.querySelectorAll('[id$=-error], [id$=-result]')).filter(e => e.textContent.trim()).map(e => e.id + '=' + e.textContent.trim().slice(0, 80))})"
            )
            raise RuntimeError(f"Desktop smoke timed out: {script} {state}")

        try:
            if not window.events.loaded.wait(60):
                raise RuntimeError("Desktop assets failed to load.")
            wait("document.querySelector('#dashboard-data').textContent.includes('Active parts')")
            if window.evaluate_js("location.protocol") != "file:":
                raise RuntimeError("Assets did not load from file://.")
            if not window.evaluate_js("document.styleSheets.length > 0"):
                raise RuntimeError("Built CSS failed to load.")
            window.evaluate_js(
                "document.querySelector('#operator').value='Desktop smoke'; document.querySelector('#operator-form').requestSubmit()"
            )
            wait("document.querySelector('#notice').textContent === 'Operator saved.'")
            window.evaluate_js(
                "document.querySelector('#global-search').click(); document.querySelector('#query').value='DESKTOP-SMOKE'; document.querySelector('#query').dispatchEvent(new Event('input'))"
            )
            wait("!document.querySelector('#parts-data').textContent.includes('Loading')")
            exists = window.evaluate_js("!!document.querySelector('[data-part=\"DESKTOP-SMOKE\"]')")
            if not exists:
                window.evaluate_js(
                    "document.querySelector('#add-part').click(); document.querySelector('#number').value='DESKTOP-SMOKE'; document.querySelector('#description').value='Disposable desktop smoke part'; document.querySelector('#minimum').value='5'; document.querySelector('#new-part').requestSubmit()"
                )
            else:
                window.evaluate_js(
                    "document.querySelector('[data-part=\"DESKTOP-SMOKE\"]').click()"
                )
            wait("document.querySelector('#drawer-data').textContent.includes('DESKTOP-SMOKE')")
            window.evaluate_js("document.querySelector('#close-drawer').click()")
            if not window.evaluate_js("document.documentElement.scrollWidth <= innerWidth"):
                raise RuntimeError("Desktop page overflows horizontally.")
            from inventory_control.desktop_smoke_ui import check_stock_presentation

            self._unselected_parts(window, wait)
            check_stock_presentation(window, wait)
            self._stock_workflows(window, wait)
            from inventory_control.desktop_smoke_move import check_move

            check_move(window, wait)
            self._bom_history_workflows(window, wait)
            self._history_read_recovery(window, wait)
            self._part_history_navigation(window, wait)
            from inventory_control.desktop_smoke_parts import check_part_editing

            check_part_editing(window, wait)
            from inventory_control.desktop_smoke_parts import check_part_creation_recovery

            self.created_part = check_part_creation_recovery(window, wait)
            self._refresh_reads(window, wait)
            self._bom_transport_recovery(window, wait)
            self._bom_explore(window, wait)
            from inventory_control.desktop_smoke_bom import check_bom_authoring

            self.bom_authoring = check_bom_authoring(window, wait)
            self._settings_utilities(window, wait)
            from inventory_control.desktop_smoke_export import check_exports

            self.export_paths = check_exports(window, wait)
            from inventory_control.desktop_smoke_ui import check_ui

            check_ui(window, wait, self.captures, self.bom_part)

            # Last: it adds newer activity that earlier History checks must not see.
            from inventory_control.desktop_smoke_adjust import adjust_part_name, check_adjust

            self.adjust_part = adjust_part_name()
            self.adjust_result = check_adjust(window, wait, self.adjust_part)
            from inventory_control.desktop_smoke_imports import (
                check_bom_import,
                check_inventory_import,
                check_parts_import,
            )

            self.imported_part = check_parts_import(window, wait, self.captures.parent)
            self.receipt_import = check_inventory_import(
                window, wait, self.captures.parent, self.imported_part
            )
            self.bom_import = check_bom_import(window, wait, self.captures.parent)
            # After every workflow, so each page renders real data for the audit.
            from inventory_control.desktop_smoke_navigation import check_navigation

            self.navigation = check_navigation(window, wait)
            from inventory_control.desktop_smoke_paging import check_catalog_paging

            check_catalog_paging(window, wait)
            from inventory_control.desktop_smoke_parts import check_stock_eligibility

            check_stock_eligibility(window, wait)
            print(
                "Desktop smoke: built file assets, real bridge, operator save, catalog and drawer passed.",
                flush=True,
            )
        except Exception as error:
            logging.getLogger(__name__).exception("Desktop smoke failed")
            self.error = str(error)
        finally:
            window.destroy()

    def _unselected_parts(self, window: Any, wait: Any) -> None:
        """Every stock page opens with no Part chosen and nothing to submit."""
        for page in ("receive", "ship", "move", "adjust"):
            window.evaluate_js(f"document.querySelector('[data-page={page}]').click()")
            wait(f"!!document.querySelector('#{page}-part_number option[value=DESKTOP-SMOKE]')")
            if not window.evaluate_js(
                f"document.querySelector('#{page}-part_number').value === '' && document.querySelector('#{page}-submit').disabled"
            ):
                raise RuntimeError(f"Desktop smoke failed: {page} opened with a Part selected.")
        window.evaluate_js("document.querySelector('[data-page=dashboard]').click()")

    def _settings_utilities(self, window: Any, wait: Any) -> None:
        """Manual backup, latest-backup status and folder access for the selected database."""
        from inventory_control.desktop_smoke_windows import folder_wait_seconds

        run = window.evaluate_js
        # Settings locks its buttons while a request runs and re-renders when it settles.
        idle = "document.querySelectorAll('#settings-data button:disabled, #settings-refresh:disabled').length === 0"
        run("document.querySelector('[data-page=settings]').click()")
        wait("document.querySelector('#settings-data').textContent.includes('Latest backup')")
        run("""
            window.smokeBackup = window.smokeAPI.create_backup; window.smokeBackupCalls = 0;
            window.smokeAPI.create_backup = async () => { window.smokeBackupCalls++; return await window.smokeBackup(); };
            document.querySelector('[data-backup-create]').click(); document.querySelector('[data-backup-create]').click();
        """)
        wait(
            f"document.querySelector('#settings-result').textContent.includes('Backup created') && {idle}"
        )
        if run("window.smokeBackupCalls") != 1:
            raise RuntimeError("A double click created more than one backup.")
        run("window.smokeAPI.utility_context().then(r => { window.smokeSettings = r.data; })")
        wait("window.smokeSettings")
        latest = run("window.smokeSettings.latest_backup")
        if not latest or not latest["name"].endswith("-manual.db"):
            raise RuntimeError("Manual backup is not the latest backup.")
        if not run(
            "document.querySelector('#settings-data').textContent.includes(window.smokeSettings.latest_backup.name) && !!document.querySelector('[data-backup-create]:not(:disabled)')"
        ):
            raise RuntimeError("Settings did not show the latest backup after creating it.")
        self.backup_path = Path(latest["path"])
        run("document.querySelector('[data-open-folder=backups]').click()")
        wait(
            f"document.querySelector('#settings-result').textContent.startsWith('Opened ') && {idle}",
            timeout=folder_wait_seconds(),
        )
        run("document.querySelector('[data-open-folder=exports]').click()")
        wait(
            f"document.querySelector('#settings-result').textContent.includes(window.smokeSettings.export_dir) && {idle}",
            timeout=folder_wait_seconds(),
        )
        expected = [
            Path(run("window.smokeSettings.backup_dir")),
            Path(run("window.smokeSettings.export_dir")),
        ]
        if self.opened_folders != expected:
            raise RuntimeError(f"Folder access opened {self.opened_folders}, not {expected}.")
        run("""
            window.smokeOpenFolder = window.smokeAPI.open_folder;
            window.smokeAPI.open_folder = async () => ({ok:false, error:{code:'FILE_ERROR', message:'Folder unavailable'}});
            document.querySelector('[data-open-folder=exports]').click();
        """)
        wait(
            "document.querySelector('#settings-result').textContent.includes('Folder unavailable')"
        )
        if not run(
            "!document.querySelector('#settings-result').textContent.includes('Opened') && document.querySelector('#settings-result [role=alert]')"
        ):
            raise RuntimeError("A failed folder request was not reported as an error.")
        run("window.smokeAPI.open_folder = window.smokeOpenFolder")
        # Lost (committed) and unsent backup responses lock Create backup until a
        # read that lists the backups and an explicit decision; a failed read or a
        # context reporting backup_error keeps the lock.
        locked = "!!document.querySelector('[data-backup-create]:disabled')"
        for committed in (True, False):
            send = "await window.smokeBackup(); " if committed else ""
            # The previous request re-enables actions only after its follow-up read.
            wait("!!document.querySelector('[data-backup-create]:not(:disabled)')")
            run(f"""
                window.smokeAPI.create_backup = async () => {{ window.smokeBackupCalls++; {send}throw new Error('Lost response'); }};
                document.querySelector('[data-backup-create]').click(); document.querySelector('[data-backup-create]').click();
            """)
            wait(
                f"document.querySelector('#settings-result').textContent.includes('Completion is uncertain') && !!document.querySelector('[data-backup-resolve]') && {locked}"
            )
            run("""
                window.smokeAPI.create_backup = window.smokeBackup;
                window.smokeContext = window.smokeAPI.utility_context;
                window.smokeAPI.utility_context = async () => ({ok:false, error:{code:'INTERNAL', message:'Backup read unavailable'}});
                document.querySelector('#settings-refresh').click();
            """)
            wait(
                "document.querySelector('#settings-data').textContent.includes('Backup read unavailable')"
            )
            if run(
                "!!document.querySelector('[data-backup-resolve]') || !!document.querySelector('[data-backup-create]:not(:disabled)')"
            ):
                raise RuntimeError("A failed backup recovery read released the lock.")
            # A context that cannot list the backups is not a reconciliation either.
            run("""
                window.smokeAPI.utility_context = async () => {
                    const result = await window.smokeContext();
                    return {ok: true, data: {...result.data, latest_backup: null, backup_count: 0, backup_error: 'Backups could not be read: Permission denied'}};
                };
                document.querySelector('[data-settings-retry]').click();
            """)
            wait(
                "document.querySelector('#settings-data').textContent.includes('Backups could not be read')"
            )
            if run(
                "!!document.querySelector('[data-backup-resolve]') || !!document.querySelector('[data-backup-create]:not(:disabled)')"
            ):
                raise RuntimeError("A backup read without a listing released the lock.")
            run(
                "window.smokeAPI.utility_context = window.smokeContext; window.smokeSettings = null; window.smokeAPI.utility_context().then(r => { window.smokeSettings = r.data; }); document.querySelector('#settings-refresh').click();"
            )
            wait(
                f"window.smokeSettings && !!document.querySelector('[data-backup-resolve]') && {locked}"
            )
            if not run(
                "document.querySelector('#settings-data').textContent.includes(window.smokeSettings.latest_backup.name)"
            ):
                raise RuntimeError("Backup reconciliation did not show the authoritative backups.")
            run("document.querySelector('[data-backup-resolve]').click()")
            wait("!!document.querySelector('[data-backup-create]:not(:disabled)')")
        if run("window.smokeBackupCalls") != 3:
            raise RuntimeError("An uncertain backup was retried or double-submitted.")
        print(
            "Desktop smoke: manual backup with duplicate click, lost and unsent responses, failed and unlisted recovery reads and explicit decision, latest-backup status and folder access passed.",
            flush=True,
        )

    def _history_read_recovery(self, window: Any, wait: Any) -> None:
        """A failed immutable read must offer recovery inside the open drawer."""
        run = window.evaluate_js
        run("document.querySelector('#dashboard-data [data-history-id]').click()")
        wait(
            "document.querySelector('#history-detail').textContent.includes(window.smokeBOMNumber)"
        )
        run("""
            // Reopen before the previous dialog's queued close event is delivered.
            window.smokeHistoryClosed = false;
            document.querySelector('#history-drawer').addEventListener('close', () => { window.smokeHistoryClosed = true; }, {once:true});
            document.querySelector('#history-close').click();
            window.smokeHistoryDetail = window.smokeAPI.history_detail;
            window.smokeAPI.history_detail = async () => ({ok:false, error:{code:'INTERNAL', message:'Read unavailable'}});
            document.querySelector('#dashboard-data [data-history-id]').click();
        """)
        wait("document.querySelector('#history-detail').textContent.includes('Read unavailable')")
        wait("window.smokeHistoryClosed")
        if not run("!!document.querySelector('#history-detail [data-retry-detail]')"):
            raise RuntimeError("Failed History detail has no explicit retry action.")
        run("""
            window.smokeAPI.history_detail = window.smokeHistoryDetail;
            document.querySelector('#history-detail [data-retry-detail]').click();
        """)
        wait(
            "document.querySelector('#history-detail').textContent.includes(window.smokeBOMNumber)"
        )
        run("document.querySelector('#history-close').click()")
        print(
            "Desktop smoke: failed History read and explicit drawer retry passed.",
            flush=True,
        )

    def _part_history_navigation(self, window: Any, wait: Any) -> None:
        run = window.evaluate_js
        run("""
            document.querySelector('#global-search').click();
            document.querySelector('#query').value='DESKTOP-SMOKE';
            document.querySelector('#query').dispatchEvent(new Event('input'));
        """)
        wait("!!document.querySelector('#parts-data [data-part=DESKTOP-SMOKE]')")
        run("document.querySelector('#parts-data [data-part=DESKTOP-SMOKE]').click()")
        wait("document.querySelector('#drawer-data').textContent.includes('Lot balances')")
        if not run("!!document.querySelector('#drawer-data [data-part-history]')"):
            raise RuntimeError("Part details have no contextual History action.")
        run("document.querySelector('#drawer-data [data-part-history]').click()")
        wait(
            "!document.querySelector('#history').hidden && document.querySelector('#history-data tbody')"
        )
        if not run(
            "document.querySelector('#history-query').value==='DESKTOP-SMOKE' && document.querySelector('#history-type').value==='' && !document.querySelector('#drawer').open"
        ):
            raise RuntimeError(
                "Part History action did not adopt the part and clear prior filters."
            )
        print(
            "Desktop smoke: part details open current filtered History passed.",
            flush=True,
        )

    def _refresh_reads(self, window: Any, wait: Any) -> None:
        """Explicit refresh observes writes from another operator without losing filters."""
        run = window.evaluate_js
        run("""
            window.smokeAPI.receive({part_number:'DESKTOP-SMOKE', quantity:1, location:'Stock', lot_number:'REFRESH', operator:'Other', reference:'REFRESH', notes:''}).then(r => { window.smokeRefreshResult=r.data; });
        """)
        wait("window.smokeRefreshResult")
        run("document.querySelector('#history-refresh').click()")
        wait("document.querySelector('#history-data').textContent.includes('REFRESH')")
        if not run("document.querySelector('#history-query').value==='DESKTOP-SMOKE'"):
            raise RuntimeError("History refresh lost the part filter.")
        run("document.querySelector('[data-page=parts]').click()")
        wait("document.querySelector('#parts-data [data-part=DESKTOP-SMOKE]')")
        run("document.querySelector('#parts .refresh').click()")
        wait("document.querySelector('#parts-data [data-part=DESKTOP-SMOKE]')")
        if not run(
            "Number(document.querySelector('#parts-data tbody tr td.num').textContent)===window.smokeRefreshResult.part.quantity && document.querySelector('#query').value==='DESKTOP-SMOKE'"
        ):
            raise RuntimeError("Catalog refresh did not show current stock and retain search.")
        run(
            "document.querySelector('[data-page=dashboard]').click(); document.querySelector('#dashboard .refresh').click()"
        )
        wait(
            "document.querySelector('#dashboard-data').textContent.includes('Other · Lot REFRESH')"
        )
        self.stock_result = run("window.smokeRefreshResult")
        print(
            "Desktop smoke: explicit History/catalog/dashboard refresh after external receipt passed.",
            flush=True,
        )

    def _bom_transport_recovery(self, window: Any, wait: Any) -> None:
        run = window.evaluate_js
        run("""
            window.smokeAPI.receive({part_number:window.smokeBOMLeaf, quantity:7, location:'Stock', lot_number:'RECOVERY', operator:'Desktop smoke', reference:'RECOVERY', notes:''}).then(r => { window.smokeRecoveryMaterial=r.ok; });
            document.querySelector('[data-page=ship]').click(); document.querySelector('#ship-result [data-another]').click();
        """)
        wait("window.smokeRecoveryMaterial && !document.querySelector('#ship-submit').disabled")
        run(
            "document.querySelector('#ship-quantity').value='1'; document.querySelector('#ship-recipient').value='Uncertain BOM customer'; document.querySelector('#ship-form').requestSubmit()"
        )
        wait("document.querySelector('#ship-confirmation').open")
        run("""
            window.smokeShipBOM=window.smokeAPI.ship_bom; window.smokeBOMCalls=0;
            window.smokeAPI.ship_bom=async fields => { window.smokeBOMCalls++; await window.smokeShipBOM(fields); throw new Error('Lost BOM response'); };
            document.querySelector('#ship-confirm-submit').click(); document.querySelector('#ship-confirm-submit').click();
        """)
        wait(
            "document.querySelector('#ship-error').textContent.includes('Completion is uncertain') && !document.querySelector('#ship-confirmation').open"
        )
        if not run(
            "window.smokeBOMCalls===1 && document.querySelector('#ship-submit').disabled && document.querySelector('#ship-recipient').value==='Uncertain BOM customer'"
        ):
            raise RuntimeError(
                "Uncertain BOM did not lock its preserved draft or suppress duplicate clicks."
            )
        run("""
            window.smokeAPI.ship_bom=window.smokeShipBOM;
            window.smokeRecoveryContext=window.smokeAPI.stock_context;
            window.smokeAPI.stock_context=async () => { throw new Error('Recovery read unavailable'); };
            document.querySelector('#ship-recovery [data-recovery=read]').click();
        """)
        wait(
            "document.querySelector('#ship-recovery').textContent.includes('Completion remains uncertain')"
        )
        if not run(
            "document.querySelector('#ship-submit').disabled && !document.querySelector('#ship-recovery [data-recovery=completed]')"
        ):
            raise RuntimeError("Failed reconciliation unlocked uncertain BOM submission.")
        run("""
            window.smokeAPI.stock_context=window.smokeRecoveryContext;
            document.querySelector('[data-page=parts]').click(); document.querySelector('[data-page=ship]').click();
            document.querySelector('#ship-recovery [data-recovery=read]').click();
        """)
        wait("document.querySelector('#ship-recovery [data-recovery=completed]')")
        if not run(
            "document.querySelector('#ship-recovery').textContent.includes('component snapshots') && document.querySelector('#ship-recovery').textContent.includes('Consumed 7') && window.smokeBOMCalls===1"
        ):
            raise RuntimeError(
                "BOM reconciliation did not expose persisted consumption without retrying."
            )
        run("document.querySelector('#ship-recovery [data-recovery=completed]').click()")
        wait(
            "document.querySelector('#ship-result').textContent.includes('Verified shipment of 1')"
        )
        run(
            "window.smokeAPI.stock_context(window.smokeBOMPart).then(r => { return window.smokeAPI.shipment_detail(r.data.shipments[0].shipment_number); }).then(r => { window.smokeRecoveredBOM=r.data; });"
        )
        wait("window.smokeRecoveredBOM")
        self.recovered_bom_result = run("window.smokeRecoveredBOM")
        print(
            "Desktop smoke: uncertain BOM response, failed recovery read, preserved draft and snapshot reconciliation without retry passed.",
            flush=True,
        )

    def _stock_workflows(self, window: Any, wait: Any) -> None:
        """Exercise real writes, drafts, review, and lost-response recovery."""

        def run(script: str) -> Any:
            return window.evaluate_js(script)

        def require(script: str, label: str) -> None:
            if not run(script):
                raise RuntimeError(f"Desktop stock smoke failed: {label}")

        run("""
            window.smokeAPI = window.pywebview.api;
            window.smokeAPI.stock_context('DESKTOP-SMOKE').then(r => {
                window.smokeBefore = r.data;
            });
            document.querySelector('[data-page=receive]').click();
        """)
        wait(
            "window.smokeBefore && document.querySelector('#receive-part_number option[value=DESKTOP-SMOKE]')"
        )
        run("""
            document.querySelector('#receive-part_number').value='DESKTOP-SMOKE';
            document.querySelector('#receive-part_number').dispatchEvent(new Event('change'));
        """)
        wait("!document.querySelector('#receive-submit').disabled")
        require(
            "document.querySelector('#receive-location').value === 'Stock'",
            "default location",
        )
        run("""
            document.querySelector('#receive-quantity').value='8';
            document.querySelector('#receive-lot_number').value='SMOKE-A';
            document.querySelector('#receive-reference').value='SMOKE-RECEIVE';
            document.querySelector('#receive-notes').value='Inspected';
            document.querySelector('[data-page=dashboard]').click();
            document.querySelector('[data-page=receive]').click();
        """)
        wait("!document.querySelector('#receive-submit').disabled")
        require(
            "document.querySelector('#receive-quantity').value === '8' && document.querySelector('#receive-lot_number').value === 'SMOKE-A' && document.querySelector('#receive-reference').value === 'SMOKE-RECEIVE' && document.querySelector('#receive-notes').value === 'Inspected'",
            "receipt draft retention",
        )
        # Whitespace passes HTML required validation but is rejected by Python.
        run(
            "document.querySelector('#receive-lot_number').value='   '; document.querySelector('#receive-form').requestSubmit()"
        )
        wait(
            "document.querySelector('#receive-error').textContent.includes('Lot required.') && !document.querySelector('#receive-submit').disabled"
        )
        require(
            "document.querySelector('#receive-quantity').value === '8' && document.querySelector('#receive-lot_number').value === '   ' && document.querySelector('#receive-reference').value === 'SMOKE-RECEIVE' && document.querySelector('#receive-notes').value === 'Inspected' && document.querySelector('#receive-recovery').hidden",
            "receipt validation failure preserves draft",
        )
        run("document.querySelector('#receive-lot_number').value='SMOKE-A'")
        run(
            "document.querySelector('#receive-form').requestSubmit(); document.querySelector('#receive-form').requestSubmit()"
        )
        wait(
            "document.querySelector('#receive-result').textContent.includes('Received 8') && !document.querySelector('#receive-submit').disabled"
        )
        require(
            "document.querySelector('#receive-part_number').value === 'DESKTOP-SMOKE' && document.querySelector('#receive-location').value === 'Stock' && document.querySelector('#receive-quantity').value === '' && document.querySelector('#receive-lot_number').value === '' && document.querySelector('#receive-reference').value === '' && document.querySelector('#receive-notes').value === ''",
            "receipt repeat-entry reset",
        )
        require("!!document.querySelector('.stock-toast')", "receipt toast appears")
        wait(
            "!document.querySelector('.stock-toast') && document.querySelector('#receive-result').textContent.includes('Received 8')"
        )
        run("""
            document.querySelector('#receive-quantity').value='12';
            document.querySelector('#receive-lot_number').value='SMOKE-B';
            document.querySelector('#receive-form').requestSubmit();
        """)
        wait(
            "document.querySelector('#receive-result').textContent.includes('Received 12') && !document.querySelector('#receive-submit').disabled"
        )
        run("document.querySelector('[data-page=ship]').click()")
        wait("document.querySelector('#ship-part_number option[value=DESKTOP-SMOKE]')")
        run(
            "document.querySelector('#ship-part_number').value='DESKTOP-SMOKE'; document.querySelector('#ship-part_number').dispatchEvent(new Event('change'))"
        )
        wait("!document.querySelector('#ship-submit').disabled")
        run("""
            window.smokeContext = window.smokeAPI.stock_context;
            window.smokeAPI.stock_context = async part => {
                const result = await window.smokeContext(part);
                return await new Promise(resolve => { window.smokeReleaseContext = () => resolve(result); });
            };
            document.querySelector('#ship-refresh').click();
        """)
        wait("typeof window.smokeReleaseContext === 'function'")
        run("""
            document.querySelector('#operator').value='Desktop smoke edited';
            document.querySelector('#operator').dispatchEvent(new Event('input'));
            window.smokeReleaseContext(); window.smokeAPI.stock_context = window.smokeContext;
        """)
        wait("!document.querySelector('#ship-submit').disabled")
        require(
            "document.querySelector('#ship-review').textContent.includes('DESKTOP-SMOKE')",
            "operator edit preserves pending availability read",
        )
        run(
            "document.querySelector('#operator').value='Desktop smoke'; document.querySelector('#operator').dispatchEvent(new Event('input'))"
        )
        run("""
            document.querySelector('#ship-lot_number').value='SMOKE-A';
            document.querySelector('#ship-quantity').value='2147483647';
            document.querySelector('#ship-recipient').value='Smoke customer';
            document.querySelector('#ship-form').requestSubmit();
        """)
        wait("document.querySelector('#ship-error').textContent.includes('Not enough stock')")
        require(
            "document.querySelector('#ship-recipient').value === 'Smoke customer' && !document.querySelector('#ship-confirmation').open",
            "shortage preserves draft",
        )
        run("""
            document.querySelector('#ship-quantity').value='3';
            document.querySelector('[data-page=parts]').click();
            document.querySelector('[data-page=ship]').click();
        """)
        wait("!document.querySelector('#ship-submit').disabled")
        require(
            "document.querySelector('#ship-quantity').value === '3' && document.querySelector('#ship-lot_number').value === 'SMOKE-A'",
            "ship draft retention",
        )
        run("""
            window.smokePreview = window.smokeAPI.preview_ship;
            window.smokeAPI.preview_ship = async fields => {
                const result = await window.smokePreview(fields);
                return await new Promise(resolve => { window.smokeReleasePreview = () => resolve(result); });
            };
            document.querySelector('#ship-form').requestSubmit();
        """)
        wait("typeof window.smokeReleasePreview === 'function'")
        run("""
            document.querySelector('#operator').value='Desktop smoke edited';
            document.querySelector('#operator').dispatchEvent(new Event('input'));
            window.smokeReleasePreview(); window.smokeReleasePreview = null;
        """)
        wait("!document.querySelector('#ship-submit').disabled")
        require(
            "!document.querySelector('#ship-confirmation').open",
            "operator edit invalidates pending shipment preview",
        )
        run(
            "document.querySelector('#operator').value='Desktop smoke'; document.querySelector('#operator').dispatchEvent(new Event('input'))"
        )
        run("document.querySelector('#ship-form').requestSubmit()")
        wait("typeof window.smokeReleasePreview === 'function'")
        run("""
            document.querySelector('[data-page=dashboard]').click();
            document.querySelector('[data-page=ship]').click();
            window.smokeReleasePreview(); window.smokeAPI.preview_ship = window.smokePreview;
        """)
        wait("!document.querySelector('#ship-submit').disabled")
        require(
            "!document.querySelector('#ship-confirmation').open",
            "late preview invalidated on navigation",
        )
        run("document.querySelector('#ship-form').requestSubmit()")
        wait("document.querySelector('#ship-confirmation').open")
        require(
            "document.querySelector('#ship-confirm-data').textContent.includes('SMOKE-A') && document.querySelector('#ship-confirm-data').textContent.includes('Smoke customer') && document.querySelector('#ship-confirm-data').textContent.includes('Lot remaining')",
            "real shipment confirmation",
        )
        run(
            "document.querySelector('#ship-confirm-submit').click(); document.querySelector('#ship-confirm-submit').click()"
        )
        wait("document.querySelector('#ship-result').textContent.includes('Shipment SHP-')")
        require(
            "document.querySelector('#ship-submit').disabled && !!document.querySelector('#ship-result [data-another]')",
            "explicit ship another",
        )
        run("""
            window.smokeAPI.stock_context('DESKTOP-SMOKE').then(r => { window.smokeAfter = r.data; });
        """)
        wait("window.smokeAfter")
        require(
            "(() => { const receipts = window.smokeAfter.transactions.slice(0, window.smokeAfter.transactions.length - window.smokeBefore.transactions.length).filter(tx => tx.tx_type === 'RECEIVE'); return receipts.length === 2 && receipts.find(tx => tx.lot_number === 'SMOKE-A')?.notes === 'Inspected' && receipts.find(tx => tx.lot_number === 'SMOKE-B')?.notes === ''; })()",
            "receipt notes belong only to their own persisted audit record",
        )
        require(
            "window.smokeAfter.part.quantity === window.smokeBefore.part.quantity + 17 && window.smokeAfter.transactions.length === window.smokeBefore.transactions.length + 3 && window.smokeAfter.shipments.length === window.smokeBefore.shipments.length + 1",
            "one receipt/shipment per double click",
        )

        # An operator change during the pre-submit read sends nothing and keeps the draft.
        run("""
            document.querySelector('[data-page=receive]').click();
            window.smokeOpBefore = null;
            window.smokeAPI.stock_context('DESKTOP-SMOKE').then(r => { window.smokeOpBefore = r.data.transactions.length; });
        """)
        wait("!document.querySelector('#receive-submit').disabled && window.smokeOpBefore !== null")
        run("""
            document.querySelector('#receive-quantity').value='1';
            document.querySelector('#receive-lot_number').value='SMOKE-OPERATOR';
            document.querySelector('#receive-reference').value='OPERATOR-SWAP';
            document.querySelector('#receive-notes').value='Operator swap draft';
            window.smokeOpReceive = window.smokeAPI.receive; window.smokeOpCalls = 0;
            window.smokeAPI.receive = async fields => { window.smokeOpCalls++; return await window.smokeOpReceive(fields); };
            window.smokeOpContext = window.smokeAPI.stock_context; window.smokeOpRelease = null;
            window.smokeAPI.stock_context = async part => {
                const result = await window.smokeOpContext(part);
                return await new Promise(resolve => { window.smokeOpRelease = () => resolve(result); });
            };
            document.querySelector('#receive-form').requestSubmit();
        """)
        wait("typeof window.smokeOpRelease === 'function'")
        run("""
            document.querySelector('#operator').value='Desktop smoke edited';
            document.querySelector('#operator').dispatchEvent(new Event('input'));
            window.smokeOpRelease(); window.smokeAPI.stock_context = window.smokeOpContext;
        """)
        wait(
            "document.querySelector('#receive-error').textContent.includes('Operator changed') && !document.querySelector('#receive-submit').disabled"
        )
        run("""
            window.smokeAPI.receive = window.smokeOpReceive;
            document.querySelector('#operator').value='Desktop smoke';
            document.querySelector('#operator').dispatchEvent(new Event('input'));
            window.smokeOpAfter = null;
            window.smokeAPI.stock_context('DESKTOP-SMOKE').then(r => { window.smokeOpAfter = r.data.transactions.length; });
        """)
        wait("window.smokeOpAfter !== null")
        require(
            "window.smokeOpCalls === 0 && window.smokeOpAfter === window.smokeOpBefore && document.querySelector('#receive-quantity').value === '1' && document.querySelector('#receive-lot_number').value === 'SMOKE-OPERATOR' && document.querySelector('#receive-notes').value === 'Operator swap draft' && document.querySelector('#receive-recovery').hidden",
            "operator change during the receipt read sends nothing and keeps the draft",
        )

        # Leaving during the pre-submit read sends nothing, and the page recovers on return.
        run("""
            window.smokeAPI.receive = async fields => { window.smokeOpCalls++; return await window.smokeOpReceive(fields); };
            window.smokeOpRelease = null;
            window.smokeAPI.stock_context = async part => {
                const result = await window.smokeOpContext(part);
                return await new Promise(resolve => { window.smokeOpRelease = () => resolve(result); });
            };
            document.querySelector('#receive-form').requestSubmit();
        """)
        wait("!!window.smokeOpRelease")
        run("""
            window.smokeAPI.stock_context = window.smokeOpContext;
            document.querySelector('[data-page=dashboard]').click(); document.querySelector('[data-page=receive]').click();
            window.smokeOpRelease();
        """)
        wait(
            "document.querySelector('#receive-error').textContent.includes('No receipt was sent.') && !document.querySelector('#receive-submit').disabled"
        )
        run("window.smokeAPI.receive = window.smokeOpReceive")
        require(
            "window.smokeOpCalls === 0 && document.querySelector('#receive-lot_number').value === 'SMOKE-OPERATOR'",
            "leaving during the receipt read sends nothing and keeps the draft",
        )

        # Lose a transport response after a real receipt has committed.
        run("""
            window.smokeReceive = window.smokeAPI.receive;
            window.smokeCalls = 0;
            window.smokeAPI.receive = async fields => { window.smokeCalls++; await window.smokeReceive(fields); throw new Error('Lost response'); };
            document.querySelector('[data-page=receive]').click();
        """)
        wait("!document.querySelector('#receive-submit').disabled")
        run("""
            document.querySelector('#receive-quantity').value='2';
            document.querySelector('#receive-lot_number').value='SMOKE-LOST';
            document.querySelector('#receive-reference').value='LOST-RECEIVE';
            document.querySelector('#receive-notes').value='Inspected after transport loss';
            document.querySelector('#receive-form').requestSubmit(); document.querySelector('#receive-form').requestSubmit();
        """)
        wait(
            "document.querySelector('#receive-error').textContent.includes('Completion is uncertain')"
        )
        require(
            "window.smokeCalls === 1 && document.querySelector('#receive-quantity').value === '2' && document.querySelector('#receive-notes').value === 'Inspected after transport loss' && document.querySelector('#receive-submit').disabled",
            "lost receipt response preserves and blocks draft",
        )
        run(
            "document.querySelector('[data-page=dashboard]').click(); const entry = document.createElement('button'); entry.dataset.stock = 'receive'; entry.dataset.number = 'DESKTOP-SMOKE'; document.body.append(entry); entry.click(); entry.remove()"
        )
        require(
            "document.querySelector('#receive-error').textContent.includes('Verify the uncertain receipt before starting another.') && document.querySelector('#receive-submit').disabled && document.querySelector('#receive-refresh').disabled && document.querySelector('#receive-quantity').value === '2'",
            "contextual entry while uncertain explains the receipt lock",
        )
        run("""
            window.smokeAPI.receive = window.smokeReceive;
            document.querySelector('[data-page=parts]').click(); document.querySelector('[data-page=receive]').click();
            document.querySelector('#receive-recovery [data-recovery=read]').click();
        """)
        wait("document.querySelector('#receive-recovery [data-recovery=completed]')")
        require(
            "document.querySelector('#receive-recovery').textContent.includes('SMOKE-LOST') && document.querySelector('#receive-recovery .recovery-records').textContent.includes('Inspected after transport loss') && document.querySelector('#receive-notes').value === 'Inspected after transport loss' && document.querySelector('#receive-submit').disabled",
            "authoritative receipt reconciliation",
        )
        run("document.querySelector('#receive-recovery [data-recovery=completed]').click()")
        require(
            "!document.querySelector('#receive-submit').disabled && document.querySelector('#receive-part_number').value === 'DESKTOP-SMOKE' && document.querySelector('#receive-location').value === 'Stock' && document.querySelector('#receive-quantity').value === '' && document.querySelector('#receive-lot_number').value === '' && document.querySelector('#receive-reference').value === '' && document.querySelector('#receive-notes').value === ''",
            "verified receipt completion",
        )

        require(
            "document.querySelector('#receive-result').textContent.includes('Verified receipt of 2') && document.querySelector('#receive-result').textContent.includes('Current location stock')",
            "persistent recovered receipt result",
        )

        # Lost response after a real shipment; reconcile without retrying.
        run("""
            document.querySelector('[data-page=ship]').click();
            document.querySelector('#ship-result [data-another]').click();
        """)
        wait("!document.querySelector('#ship-submit').disabled")
        run("""
            document.querySelector('#ship-lot_number').value='SMOKE-B';
            document.querySelector('#ship-quantity').value='1';
            document.querySelector('#ship-recipient').value='Lost response customer';
            document.querySelector('#ship-form').requestSubmit();
        """)
        wait("document.querySelector('#ship-confirmation').open")
        run("""
            window.smokeShip = window.smokeAPI.ship; window.smokeShipCalls = 0;
            window.smokeAPI.ship = async fields => { window.smokeShipCalls++; await window.smokeShip(fields); throw new Error('Lost response'); };
            document.querySelector('#ship-confirm-submit').click(); document.querySelector('#ship-confirm-submit').click();
        """)
        wait(
            "document.querySelector('#ship-error').textContent.includes('Completion is uncertain')"
        )
        require(
            "window.smokeShipCalls === 1 && document.querySelector('#ship-recipient').value === 'Lost response customer'",
            "lost shipment response preserves draft",
        )
        run(
            "document.querySelector('[data-page=dashboard]').click(); const entry = document.createElement('button'); entry.dataset.stock = 'ship'; entry.dataset.number = 'DESKTOP-SMOKE'; document.body.append(entry); entry.click(); entry.remove()"
        )
        require(
            "document.querySelector('#ship-error').textContent.includes('Verify the uncertain shipment before starting another.') && document.querySelector('#ship-submit').disabled && document.querySelector('#ship-refresh').disabled && document.querySelector('#ship-quantity').value === '1'",
            "contextual entry while uncertain explains the shipment lock",
        )
        run(
            "window.smokeAPI.ship = window.smokeShip; document.querySelector('#ship-recovery [data-recovery=read]').click()"
        )
        wait("document.querySelector('#ship-recovery [data-recovery=completed]')")
        require(
            "document.querySelector('#ship-recovery').textContent.includes('Lost response customer')",
            "shipment reconciliation exposes number and recipient",
        )
        run("document.querySelector('#ship-recovery [data-recovery=completed]').click()")
        require(
            "document.querySelector('#ship-submit').disabled && !!document.querySelector('#ship-result [data-another]')",
            "verified shipment requires ship another",
        )

        require(
            "document.querySelector('#ship-result').textContent.includes('Verified shipment of 1') && document.querySelector('#ship-result').textContent.includes('SHP-')",
            "persistent recovered shipment number",
        )

        # Failure before sending a mutation: authoritative reads permit explicit unlock.
        run("""
            window.smokeAPI.receive = async () => { throw new Error('Not sent'); };
            document.querySelector('[data-page=receive]').click();
        """)
        wait("!document.querySelector('#receive-submit').disabled")
        run(
            "document.querySelector('#receive-quantity').value='4'; document.querySelector('#receive-lot_number').value='SMOKE-NOT-SENT'; document.querySelector('#receive-notes').value='Preserve unsent receipt notes'; document.querySelector('#receive-form').requestSubmit()"
        )
        wait(
            "document.querySelector('#receive-error').textContent.includes('Completion is uncertain')"
        )
        run(
            "window.smokeAPI.receive = window.smokeReceive; document.querySelector('#receive-recovery [data-recovery=read]').click()"
        )
        wait("document.querySelector('#receive-recovery [data-recovery=absent]')")
        require(
            "document.querySelector('#receive-recovery .recovery-records').textContent.includes('No new audit records')",
            "absent mutation reconciliation",
        )
        require(
            "document.querySelector('#receive-notes').value === 'Preserve unsent receipt notes' && document.querySelector('#receive-submit').disabled",
            "reconciliation without a decision preserves and locks notes",
        )
        run("document.querySelector('#receive-recovery [data-recovery=absent]').click()")
        require(
            "!document.querySelector('#receive-submit').disabled && document.querySelector('#receive-quantity').value === '4' && document.querySelector('#receive-notes').value === 'Preserve unsent receipt notes'",
            "explicit recovery preserves unsent draft",
        )
        run(
            "window.smokeAPI.stock_context('DESKTOP-SMOKE').then(r => { window.smokeFinal = r.data; });"
        )
        wait("window.smokeFinal")
        self.stock_result = run("window.smokeFinal")
        print(
            "Desktop smoke: receipt repeat entry, drafts, shipment confirmation/shortage, double clicks and transport reconciliation passed.",
            flush=True,
        )

    def prepare_bom(self, store: Any) -> None:
        """Prepare existing definitions through InventoryStore in the disposable smoke DB."""
        suffix = str(time.time_ns())
        self.bom_part = f"DESKTOP-BOM-{suffix}"
        self.bom_sub = f"DESKTOP-SUB-{suffix}"
        self.bom_leaf = f"DESKTOP-LEAF-{suffix}"
        for number in (self.bom_part, self.bom_sub, self.bom_leaf):
            store.add_part(number, "Disposable nested BOM smoke", minimum_quantity=20)
        store.add_bom_component(self.bom_part, self.bom_sub, 2)
        store.add_bom_component(self.bom_sub, self.bom_leaf, 3)
        store.add_bom_component(self.bom_part, self.bom_leaf, 1)
        store.receive(self.bom_part, 10, "Stock", "PARENT", "Setup")
        store.receive(self.bom_sub, 10, "Stock", "INTERMEDIATE", "Setup")
        store.receive(self.bom_leaf, 5, "Stock", "A", "Setup")
        store.receive(self.bom_leaf, 15, "Stock", "B", "Setup")
        self.bom_result: dict[str, Any] | None = None

    def _bom_history_workflows(self, window: Any, wait: Any) -> None:
        import json

        run = window.evaluate_js

        def require(script: str, label: str) -> None:
            if not run(script):
                raise RuntimeError(f"Desktop BOM/History smoke failed: {label}")

        run(
            f"window.smokeBOMPart={json.dumps(self.bom_part)}; window.smokeBOMLeaf={json.dumps(self.bom_leaf)};"
        )
        run(
            "document.querySelector('[data-page=ship]').click(); document.querySelector('#ship-result [data-another]').click()"
        )
        wait("!document.querySelector('#ship-submit').disabled")
        run(
            "document.querySelector('#ship-part_number').value=window.smokeBOMPart; document.querySelector('#ship-part_number').dispatchEvent(new Event('change'))"
        )
        wait(
            "!document.querySelector('#ship-submit').disabled && document.querySelector('#ship-lot_number').disabled"
        )
        run(
            "document.querySelector('#ship-quantity').value='3'; document.querySelector('#ship-recipient').value='BOM customer'; document.querySelector('#ship-form').requestSubmit()"
        )
        wait("document.querySelector('#ship-error').textContent.includes('Component shortage')")
        require(
            "!document.querySelector('#ship-confirmation').open && document.querySelector('#ship-review').textContent.includes('Blocked')",
            "shortage does not submit",
        )
        run(
            "document.querySelector('#ship-quantity').value='2'; document.querySelector('#ship-form').requestSubmit()"
        )
        wait("document.querySelector('#ship-confirmation').open")
        require(
            "document.querySelector('#ship-confirm-data').textContent.includes('14') && document.querySelector('#ship-confirm-data').textContent.includes('Leaf lot allocations') && document.querySelectorAll('#ship-confirm-data tbody').item(1).children.length === 2",
            "shared leaf and multiple lots review",
        )
        run(
            "window.smokeAPI.receive({part_number: window.smokeBOMLeaf, quantity:2, location:'Stock', lot_number:'0', operator:'Other', reference:'STALE', notes:''}).then(r=>{window.smokeBOMChanged=r.ok;});"
        )
        wait("window.smokeBOMChanged")
        run(
            "document.querySelector('#ship-confirm-submit').click(); document.querySelector('#ship-confirm-submit').click()"
        )
        wait(
            "document.querySelector('#ship-error').textContent.includes('Allocation changed. Nothing was shipped.') && !document.querySelector('#ship-confirmation').open"
        )
        require(
            "document.querySelector('#ship-quantity').value === '2' && document.querySelector('#ship-recipient').value === 'BOM customer' && document.querySelectorAll('#ship-review tbody').item(1).children.length === 3",
            "stale rejection retains draft and refreshes allocations",
        )
        run(
            "window.smokeAPI.history({query:window.smokeBOMPart,tx_type:'SHIP_BOM'}).then(r=>{window.smokeBOMRejected=r.data.records.length===0;});"
        )
        wait("window.smokeBOMRejected")
        run("document.querySelector('#ship-form').requestSubmit()")
        wait("document.querySelector('#ship-confirmation').open")
        run(
            "document.querySelector('#ship-confirm-submit').click(); document.querySelector('#ship-confirm-submit').click()"
        )
        wait(
            "document.querySelector('#ship-result').textContent.includes('BOM customer') && !document.querySelector('#ship-confirmation').open"
        )
        run(
            "window.smokeBOMNumber=document.querySelector('#ship-result [data-shipment]').dataset.shipment; document.querySelector('#ship-result [data-shipment]').click()"
        )
        wait(
            "document.querySelector('#history-detail').textContent.includes('Persisted component consumption')"
        )
        require(
            "document.querySelector('#history-detail').textContent.includes(window.smokeBOMPart) && document.querySelector('#history-detail tbody').children.length === 3",
            "success immediately exposes persisted snapshots",
        )
        run(
            "document.querySelector('#history-close').click(); document.querySelector('[data-page=history]').click(); document.querySelector('#history-query').value=window.smokeBOMNumber; document.querySelector('#history-query').dispatchEvent(new Event('input'))"
        )
        wait("document.querySelectorAll('#history-data tbody tr').length === 4")
        run(
            "document.querySelector('#history-type').value='BOM_CONSUME'; document.querySelector('#history-type').dispatchEvent(new Event('change'))"
        )
        wait("document.querySelectorAll('#history-data tbody tr').length === 3")
        run(
            "window.smokeHistoryButton=document.querySelector('#history-data [data-history-id]'); window.smokeHistoryButton.focus(); window.smokeHistoryY=scrollY; window.smokeHistoryButton.click()"
        )
        wait("document.querySelector('#history-detail').textContent.includes('BOM_CONSUME')")
        require(
            "document.querySelector('#history-detail').textContent.includes('Desktop smoke') && document.querySelector('#history-detail').textContent.includes('Used by')",
            "read-only record contains operator and notes",
        )
        run(
            "document.querySelector('#history-close').focus(); document.querySelector('#history-drawer').dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}))"
        )
        require(
            "document.querySelector('#history-drawer').contains(document.activeElement)",
            "drawer focus trap",
        )
        run(
            "document.querySelector('#history-drawer').dispatchEvent(new Event('cancel',{cancelable:true})); document.querySelector('#history-drawer').close()"
        )
        require(
            "document.querySelector('#history-query').value===window.smokeBOMNumber && document.querySelector('#history-type').value==='BOM_CONSUME' && document.activeElement===window.smokeHistoryButton && scrollY===window.smokeHistoryY",
            "drawer preserves filters, position and focus",
        )
        run("document.querySelector('[data-page=dashboard]').click()")
        wait("document.querySelector('#dashboard-data [data-history-id]')")
        run(
            "window.smokeDashboardID=document.querySelector('#dashboard-data [data-history-id]').dataset.historyId; document.querySelector('#dashboard-data [data-history-id]').click()"
        )
        wait("document.querySelector('#history-detail').textContent.includes('SHIP_BOM')")
        require(
            "document.querySelector('#history-detail').textContent.includes(window.smokeBOMNumber)",
            "dashboard opens matching history record",
        )
        run(
            "document.querySelector('#history-close').click(); window.smokeAPI.shipment_detail(window.smokeBOMNumber).then(r=>{window.smokeBOMFinal=r.data;});"
        )
        wait("window.smokeBOMFinal")
        self.bom_result = run("window.smokeBOMFinal")
        print(
            "Desktop smoke: BOM shortage, multi-lot review, stale rejection/reconfirmation, snapshots, History search/type/drawer and dashboard links passed.",
            flush=True,
        )

    def _bom_explore(self, window: Any, wait: Any) -> None:
        """The explorer shows Python's graph truth, navigates the view, and never writes."""
        run = window.evaluate_js

        def require(script: str, label: str) -> None:
            if not run(script):
                raise RuntimeError(f"Desktop BOM explorer smoke failed: {label}")

        run("""
            window.smokeExploreRequest = {part_number: window.smokeBOMPart, quantity: 2, location: 'Stock'};
            Promise.all([window.smokeAPI.stock_context(window.smokeBOMLeaf), window.smokeAPI.history({})]).then(([stock, history]) => {
                window.smokeExploreBefore = JSON.stringify([stock.data, history.data.total]);
            });
            window.smokeAPI.explore_bom(window.smokeExploreRequest).then(r => { window.smokeExploreTruth = r.data; });
        """)
        wait("window.smokeExploreBefore && window.smokeExploreTruth")
        run("""
            document.querySelector('[data-page=bom-explore]').click();
        """)
        wait("document.querySelector('#bomx-location').value === 'Stock'")
        run("""
            document.querySelector('#bomx-part').value = window.smokeBOMPart;
            document.querySelector('#bomx-quantity').value = '2';
            document.querySelector('#bomx-form').requestSubmit();
        """)
        wait("document.querySelectorAll('#bomx-canvas .bomx-node').length === 4")
        require(
            "document.querySelector('#bomx-location').value === 'Stock' && document.querySelector('#bomx-result .bomx-figure strong').textContent === window.smokeExploreTruth.buildable.toLocaleString()",
            "capacity matches Python",
        )
        require(
            "document.querySelector('#bomx-result').textContent.includes(window.smokeExploreTruth.level === 'critical' ? 'Critical capacity' : window.smokeExploreTruth.level === 'low' ? 'Low capacity' : 'Ready capacity') && document.querySelectorAll('#bomx-result tbody tr').length === window.smokeExploreTruth.requirements.length",
            "capacity text and aggregated Leaf requirements",
        )
        # Fit, zoom and pan change only the view transform.
        run(
            "window.smokeFitted = document.querySelector('#bomx-canvas').getAttribute('transform'); document.querySelector('[data-bomx=in]').click();"
        )
        require(
            "document.querySelector('#bomx-canvas').getAttribute('transform') !== window.smokeFitted",
            "zoom in changes the view",
        )
        run("document.querySelector('[data-bomx=fit]').click()")
        require(
            "document.querySelector('#bomx-canvas').getAttribute('transform') === window.smokeFitted",
            "fit restores the fitted view",
        )
        run(
            "document.querySelector('#bomx-canvas [data-id=\"1\"]').dispatchEvent(new MouseEvent('click', {bubbles: true}))"
        )
        require(
            "document.querySelector('#bomx-inspector').textContent.includes(window.smokeExploreTruth.tree.children[0].part_number)",
            "node selection fills the inspector",
        )
        # A failed read must not leave a stale graph looking current.
        run("""
            window.smokeExploreAPI = window.smokeAPI.explore_bom;
            window.smokeAPI.explore_bom = async () => ({ok: false, error: {code: 'INTERNAL', message: 'BOM read unavailable'}});
            document.querySelector('#bomx-refresh').click();
        """)
        wait("document.querySelector('#bomx-result').textContent.includes('BOM read unavailable')")
        require("!document.querySelector('#bomx-canvas')", "failed read removes the stale graph")
        run("""
            window.smokeAPI.explore_bom = window.smokeExploreAPI;
            document.querySelector('#bomx-refresh').click();
        """)
        wait("document.querySelectorAll('#bomx-canvas .bomx-node').length === 4")
        # Changed inventory is refreshed from Python, not cached.
        run(f"window.smokeExploreReceipt = {self.explore_receipt};")
        run("""
            window.smokeAPI.receive({part_number: window.smokeBOMLeaf, quantity: window.smokeExploreReceipt, location: 'Stock', lot_number: 'EXPLORE', operator: 'Other', reference: 'EXPLORE', notes: ''})
                .then(r => window.smokeAPI.explore_bom(window.smokeExploreRequest))
                .then(r => { window.smokeExploreChanged = r.data; });
        """)
        wait("window.smokeExploreChanged")
        run("document.querySelector('#bomx-refresh').click()")
        wait(
            "document.querySelector('#bomx-result .bomx-figure strong')?.textContent === window.smokeExploreChanged.buildable.toLocaleString() && window.smokeExploreChanged.buildable !== window.smokeExploreTruth.buildable"
        )
        # A superseded Refresh whose Location read finishes late must not erase the newer graph.
        run("""
            window.smokeLocations = window.smokeAPI.locations; window.smokeLocationCalls = 0;
            window.smokeAPI.locations = () => {
                if (++window.smokeLocationCalls === 1) {
                    return new Promise(resolve => { window.smokeReleaseLocations = () => resolve(window.smokeLocations()); });
                }
                return window.smokeLocations();
            };
            document.querySelector('#bomx-refresh').click();
            document.querySelector('#bomx-refresh').click();
        """)
        wait("document.querySelectorAll('#bomx-canvas .bomx-node').length === 4")
        run("window.smokeReleaseLocations(); window.smokeAPI.locations = window.smokeLocations;")
        time.sleep(0.5)
        require(
            "document.querySelectorAll('#bomx-canvas .bomx-node').length === 4 && !document.querySelector('#bomx-result').textContent.includes('Loading')",
            "stale Location read kept the newer graph",
        )
        run("""
            Promise.all([window.smokeAPI.stock_context(window.smokeBOMLeaf), window.smokeAPI.history({})]).then(([stock, history]) => {
                window.smokeExploreAfter = JSON.stringify([stock.data, history.data.total]);
            });
        """)
        wait("window.smokeExploreAfter")
        # Only the explicit receipt above may differ: exploring added no transactions.
        require(
            "JSON.parse(window.smokeExploreAfter)[1] === JSON.parse(window.smokeExploreBefore)[1] + 1",
            "exploring wrote no transaction records",
        )
        print(
            "Desktop smoke: BOM explorer graph truth, fit/zoom, selection, failed read and refreshed inventory passed.",
            flush=True,
        )
