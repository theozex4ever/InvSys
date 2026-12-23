"""Parts, Inventory receipt and BOM CSV review and recovery through real Qt dialogs."""

import json
import sys
import time
from pathlib import Path
from typing import Any

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QFileDialog, QLineEdit

from inventory_control import desktop_smoke_windows
from inventory_control.desktop_smoke_ui import _GuiActions


def use_scriptable_file_dialogs(app: Any, platform: str = sys.platform) -> None:
    """Let the probe drive the file dialog the bridge opens.

    macOS shows NSOpenPanel for Qt's static dialogs, which no program can choose a file
    in; there the probe switches Qt to its own dialog. The bridge, pywebview and Qt
    file selection path is unchanged; only the Cocoa panel itself is not exercised.
    """
    if platform == "darwin":
        app.setAttribute(Qt.ApplicationAttribute.AA_DontUseNativeDialogs, True)


class _ImportSmoke:
    """Drives one Settings import panel through the real Qt file dialog."""

    def __init__(self, window: Any, wait: Any, directory: Path, kind: str, name: str) -> None:
        self.run = window.evaluate_js
        self.wait = wait
        self.directory = directory
        self.kind = kind
        self.path = directory / name
        self.actions = _GuiActions()
        app = QApplication.instance()
        if app is None:
            raise RuntimeError("Native import smoke requires the Qt application.")
        use_scriptable_file_dialogs(app)
        self.actions.moveToThread(app.thread())

    def q(self, part: str) -> str:
        """Selector for this kind's panel element: review, result, confirm or an action."""
        if part in {"select", "commit", "recover", "resolve"}:
            return f"#{self.kind}-import-actions [data-import={part}]"
        return f"#{self.kind}-import-{part}"

    def el(self, part: str) -> str:
        return f"document.querySelector('{self.q(part)}')"

    def require(self, script: str, label: str) -> None:
        if not self.run(script):
            # The visible panel text is what an operator would have seen; keep it with the failure.
            panel = self.run(
                "['actions', 'review', 'result'].map(part => "
                f"document.querySelector('#{self.kind}-import-' + part)?.innerText).join(' | ')"
            )
            raise RuntimeError(f"Desktop {self.kind} import smoke failed: {label}. Panel: {panel}")

    def select(self, cancel: bool = False) -> None:
        # Results render before the panel's refresh settles; a click while pending is ignored.
        self.wait(f"!{self.el('select')}.disabled")
        self.run(f"{self.el('select')}.click()")
        deadline = time.monotonic() + 10
        selected = False
        pressed = False

        def finish() -> None:
            nonlocal selected, pressed
            for widget in QApplication.topLevelWidgets():
                if isinstance(widget, QFileDialog) and widget.isVisible():
                    if Path(widget.directory().absolutePath()) != self.directory:
                        raise RuntimeError(
                            "Import dialog opened outside the selected database folder."
                        )
                    if sys.platform == "win32" and not widget.testOption(
                        QFileDialog.Option.DontUseNativeDialog
                    ):
                        # The widget is only a shell around the system dialog: press its buttons.
                        pressed = desktop_smoke_windows.press(None if cancel else self.path)
                        return
                    if cancel:
                        widget.reject()
                    else:
                        widget.selectFile(str(self.path))
                        # selectFile() leaves the name field alone once it has focus.
                        name = widget.findChild(QLineEdit, "fileNameEdit")
                        if name is not None:
                            name.setText(self.path.name)
                        widget.accept()
                    # QFileDialog.accept() can leave the dialog open; retry until dismissal.
                    # Only wait for the bridge once selection really dismissed it.
                    selected = not widget.isVisible()
                    return

        def system_dialog_closed() -> None:
            nonlocal selected
            selected = desktop_smoke_windows.find_file_dialog() is None

        while not selected and time.monotonic() < deadline:
            self.actions.run(finish)
            if pressed:
                self.actions.run(system_dialog_closed)
            time.sleep(0.1)
        if not selected:
            widgets: list[str] = []
            self.actions.run(
                lambda: widgets.extend(
                    f"{type(w).__name__}:{w.isVisible()}" for w in QApplication.topLevelWidgets()
                )
            )
            panel = self.run(
                f"{self.el('actions')}?.innerText + ' | ' + {self.el('result')}?.innerText"
            )
            raise RuntimeError(f"Native import file dialog was not dismissed. {widgets} {panel}")
        self.wait(f"!{self.el('select')}.disabled")

    def confirm_and_commit(self) -> None:
        self.run(f"{self.el('confirm')}.click(); {self.el('commit')}.click()")

    def lost_response_recovery(self, rows: int) -> None:
        """A lost commit response locks the panel until an explicit recovered decision."""
        self.run(f"""
            window.smokeCommitImport = window.smokeAPI.commit_import;
            window.smokeImportCalls = 0;
            window.smokeAPI.commit_import = async request => {{
                window.smokeImportCalls++;
                await window.smokeCommitImport(request);
                throw new Error('Lost response');
            }};
            {self.el("confirm")}.click();
            {self.el("commit")}.click();
            {self.el("commit")}?.click();
        """)
        self.wait(f"{self.el('result')}.textContent.includes('Completion is uncertain')")
        self.require(
            f"window.smokeImportCalls === 1 && {self.el('select')}.disabled",
            "duplicate and uncertain submission lock",
        )
        # Only the inventory import changes stock, so only it warns the other pages.
        self.require(
            f"!!document.querySelector('#uncertain [data-uncertain=settings]') === {json.dumps(self.kind == 'inventory')}",
            "an uncertain inventory import warns the other pages",
        )
        # A failed status read, a failed History read that renders reconciliation data
        # (after a successful status read), and a failed repeat read each keep the lock.
        for method, label in (
            ("import_status", "Recovery unavailable"),
            ("history", "History reconciliation unavailable"),
            ("import_status", "Second recovery unavailable"),
        ):
            self.run(f"""
                window.smokeOriginal = window.smokeAPI.{method};
                window.smokeAPI.{method} = async () => ({{ok:false, error:{{code:'INTERNAL', message:'{label}'}}}});
                {self.el("recover")}.click();
            """)
            self.wait(f"{self.el('result')}.textContent.includes('{label}')")
            self.require(
                f"{self.el('select')}.disabled && !{self.el('resolve')}",
                "failed recovery keeps the lock and clears any prior decision",
            )
            if method == "history":
                self.require(
                    f"document.querySelector('#history-data').textContent.includes('{label}')",
                    "the failed read is the one rendering History",
                )
            self.run(
                f"window.smokeAPI.{method} = window.smokeOriginal; {self.el('recover')}.click()"
            )
            self.wait(f"!!{self.el('resolve')}")
            self.require(
                f"{self.el('result')}.textContent.includes('{rows} rows imported')",
                "accurate recovered result",
            )
        self.run(
            f"{self.el('resolve')}.click(); window.smokeAPI.commit_import = window.smokeCommitImport;"
        )


def check_parts_import(window: Any, wait: Any, directory: Path) -> str:
    smoke = _ImportSmoke(window, wait, directory, "parts", "parts-import.csv")
    run, require, select, path, el = smoke.run, smoke.require, smoke.select, smoke.path, smoke.el
    number = f"DESKTOP-IMPORT-{time.time_ns()}"

    run("document.querySelector('[data-page=settings]').click()")
    select(cancel=True)
    wait(f"{el('result')}.textContent.includes('cancelled')")
    path.write_text(f"part_number,description\n{number},\n", encoding="utf-8")
    select()
    require(
        f"{el('review')}.textContent.includes('Description required') && {el('confirm')}.disabled",
        "invalid row and blocked confirmation",
    )
    path.write_text(
        f"part_number,description,minimum_quantity,barcode\n{number},Imported bearing,8,ignored\n",
        encoding="utf-8",
    )
    select()
    require(
        f"{el('review')}.textContent.includes('barcode') && {el('commit')}.disabled",
        "warning and explicit confirmation",
    )
    run(
        "document.querySelector('[data-page=dashboard]').click(); document.querySelector('[data-page=settings]').click()"
    )
    require(
        f"{el('review')}.textContent.includes('parts-import.csv')",
        "review preserved across navigation",
    )
    path.write_text(f"part_number,description\n{number},Changed\n", encoding="utf-8")
    smoke.confirm_and_commit()
    wait(f"{el('result')}.textContent.includes('CSV changed')")
    select()
    smoke.lost_response_recovery(1)
    wait(f"{el('result')}.textContent.includes('Parts import completed')")
    run(
        f"window.smokeAPI.part_detail({json.dumps(number)}).then(r => window.smokeImportedPart = r.data)"
    )
    wait("window.smokeImportedPart")
    require("window.smokeImportedPart.description === 'Changed'", "persisted import")
    # A second review commits an update with a normal response and refreshes cached pages.
    path.write_text(
        f"part_number,description,minimum_quantity\n{number},Reviewed bearing,8\n", encoding="utf-8"
    )
    select()
    smoke.confirm_and_commit()
    wait(f"{el('result')}.textContent.includes('Parts import completed')")
    require(
        "document.querySelector('#dashboard-data').textContent.includes('Reviewed bearing')",
        "dashboard refreshed",
    )
    path.unlink()
    print(
        "Desktop smoke: native import selection/cancellation, row issues, stale file, confirmation, duplicate clicks and lost-response recovery passed.",
        flush=True,
    )
    return number


def check_inventory_import(window: Any, wait: Any, directory: Path, part: str) -> dict[str, Any]:
    """Receipts post through the reviewed lifecycle and refresh Stock, History and dashboard."""
    smoke = _ImportSmoke(window, wait, directory, "inventory", "receipts-import.csv")
    run, require, select, path, el = smoke.run, smoke.require, smoke.select, smoke.path, smoke.el
    lot = f"SMOKE-RCV-{time.time_ns()}"
    header = "part_number,location,lot_number,quantity,reference,notes"

    # Filter History to the new Lot so a refreshed list proves the receipts appeared.
    run(
        f"document.querySelector('[data-page=history]').click(); document.querySelector('#history-query').value={json.dumps(lot)}; document.querySelector('#history-query').dispatchEvent(new Event('input'))"
    )
    wait("!document.querySelector('#history-data').textContent.includes('Connecting')")
    run("document.querySelector('[data-page=settings]').click()")
    select(cancel=True)
    wait(f"{el('result')}.textContent.includes('cancelled')")
    path.write_text(f"{header}\n{part},Stock,,4,PO-SMOKE,\n", encoding="utf-8")
    select()
    require(
        f"{el('review')}.textContent.includes('Lot number required') && {el('confirm')}.disabled",
        "missing Lot is a blocking row error",
    )
    path.write_text(
        f"{header}\n{part},Stock,{lot}-A,4,PO-SMOKE,Dock\n{part},Receiving,{lot}-B,3,,\n",
        encoding="utf-8",
    )
    select()
    require(
        f"{el('review')}.textContent.includes('receipts-import.csv') && {el('commit')}.disabled",
        "explicit confirmation required",
    )
    operator = run("document.querySelector('#operator').value")
    run(
        f"document.querySelector('#operator').value=''; document.querySelector('#operator').dispatchEvent(new Event('input')); {el('confirm')}.click()"
    )
    require(
        f"{el('commit')}.disabled && {el('actions')}.textContent.includes('operator name')",
        "receipts require operator attribution",
    )
    run(
        f"document.querySelector('#operator').value={json.dumps(operator)}; document.querySelector('#operator').dispatchEvent(new Event('input'))"
    )
    require(f"!{el('commit')}.disabled", "operator restores eligibility")
    path.write_text(f"{header}\n{part},Stock,{lot}-A,400,,\n", encoding="utf-8")
    run(f"{el('commit')}.click()")
    wait(f"{el('result')}.textContent.includes('CSV changed')")
    path.write_text(
        f"{header}\n{part},Stock,{lot}-A,4,PO-SMOKE,Dock\n{part},Receiving,{lot}-B,3,,\n",
        encoding="utf-8",
    )
    select()
    smoke.lost_response_recovery(2)
    wait(f"{el('result')}.textContent.includes('Inventory import completed')")
    require(
        f"document.querySelector('#history-data').textContent.includes('{lot}-A') && document.querySelector('#history-data').textContent.includes('{lot}-B')",
        "History refreshed with both receipts",
    )
    require(
        f"document.querySelector('#dashboard-data').textContent.includes({json.dumps(part)})",
        "dashboard activity refreshed",
    )
    run(
        f"window.smokeAPI.stock_context({json.dumps(part)}).then(r => window.smokeReceiptContext = r.data)"
    )
    wait("window.smokeReceiptContext")
    context = run("window.smokeReceiptContext")
    balances = {
        (b["location"], b["lot_number"]): b["quantity"] for b in context["part"]["balances"]
    }
    if balances.get(("Stock", f"{lot}-A")) != 4 or balances.get(("Receiving", f"{lot}-B")) != 3:
        raise RuntimeError(f"Desktop inventory import smoke failed: balances {balances}")
    path.unlink()
    print(
        "Desktop smoke: native receipt import selection/cancellation, Lot errors, operator attribution, stale file, duplicate clicks, lost-response recovery and refreshed Stock/History passed.",
        flush=True,
    )
    return {"part": part, "lot": lot, "context": context}


def check_bom_import(window: Any, wait: Any, directory: Path) -> dict[str, Any]:
    """Nested/shared definitions import through the reviewed lifecycle on a disposable BOM."""
    smoke = _ImportSmoke(window, wait, directory, "bom", "bom-import.csv")
    run, require, select, path, el = smoke.run, smoke.require, smoke.select, smoke.path, smoke.el
    suffix = str(time.time_ns())
    parent, sub, leaf = (f"DESKTOP-BOMIMP-{kind}-{suffix}" for kind in ("PARENT", "SUB", "LEAF"))
    header = "parent_part_number,component_part_number,quantity_per"

    def api(call: str) -> Any:
        run(
            f"window.smokeValue=undefined; Promise.resolve({call}).then(r=>{{window.smokeValue=r;}});"
        )
        wait("window.smokeValue!==undefined")
        return run("window.smokeValue")

    def need(response: Any, label: str) -> Any:
        if not response["ok"]:
            raise RuntimeError(f"Desktop BOM import smoke could not {label}: {response}")
        return response["data"]

    for number in (parent, sub, leaf):
        need(
            api(
                f"window.smokeAPI.create_part({{part_number:'{number}', description:'Disposable BOM import smoke', minimum_quantity:0, location:'Stock'}})"
            ),
            "create its parts",
        )
    need(
        api(
            f"window.smokeAPI.receive({{part_number:'{leaf}', quantity:40, location:'Stock', lot_number:'IMPORT', operator:'Desktop smoke', reference:'', notes:''}})"
        ),
        "receive component stock",
    )
    # An existing definition and a ready review that the import will make incompatible.
    need(
        api(
            f"window.smokeAPI.save_bom_component({{parent:'{parent}', component:'{leaf}', quantity_per:1}})"
        ),
        "author the starting definition",
    )
    draft = (
        f"{{part_number:'{parent}', quantity:1, location:'Stock', operator:'Desktop smoke', "
        "recipient:'Import customer', carrier:'', tracking:'', reference:''}"
    )
    stale = need(api(f"window.smokeAPI.preview_bom_ship({draft})"), "review a BOM shipment")
    if not stale["plan"]["ready"]:
        raise RuntimeError("Desktop BOM import smoke: starting shipment review was not ready.")

    run("document.querySelector('[data-page=settings]').click()")
    select(cancel=True)
    wait(f"{el('result')}.textContent.includes('cancelled')")
    path.write_text(f"{header}\n{parent},{parent},1\n{parent},{sub},0\n{sub},{leaf},2\n")
    select()
    require(
        f"{el('review')}.textContent.includes('cannot contain itself') && {el('review')}.textContent.includes('Quantity per') && {el('confirm')}.disabled",
        "self-reference and quantity errors block confirmation",
    )
    path.write_text(f"{header}\n{sub},{leaf},1\n{leaf},{sub},1\n")
    select()
    require(
        f"{el('review')}.textContent.includes('circular BOM') && {el('confirm')}.disabled",
        "cycle blocks confirmation",
    )
    path.write_text(
        f"{header},notes\n{parent},{sub},2,x\n{sub},{leaf},3,\n{parent},{leaf},5,\n",
        encoding="utf-8",
    )
    select()
    require(
        f"{el('review')}.textContent.includes('notes') && {el('review')}.textContent.includes('from 1 to 5') && {el('commit')}.disabled",
        "warnings and explicit confirmation",
    )
    run(
        "document.querySelector('[data-page=dashboard]').click(); document.querySelector('[data-page=settings]').click()"
    )
    require(
        f"{el('review')}.textContent.includes('bom-import.csv')",
        "review preserved across navigation",
    )
    path.write_text(f"{header}\n{parent},{sub},9\n", encoding="utf-8")
    smoke.confirm_and_commit()
    wait(f"{el('result')}.textContent.includes('CSV changed')")
    unchanged = need(api(f"window.smokeAPI.bom_definition('{parent}')"), "read definition")
    if [(c["part_number"], c["quantity_per"]) for c in unchanged["components"]] != [(leaf, 1)]:
        raise RuntimeError("Desktop BOM import smoke: a rejected review changed a definition.")
    path.write_text(
        f"{header}\n{parent},{sub},2\n{sub},{leaf},3\n{parent},{leaf},5\n", encoding="utf-8"
    )
    select()
    smoke.lost_response_recovery(3)
    wait(f"{el('result')}.textContent.includes('BOM import completed')")

    # Definitions, availability and the BOM pages are refreshed without a restart.
    run("document.querySelector('[data-page=bom]').click()")
    wait(
        f"document.querySelector('#bom-parent option[value=\"{parent}\"]') !== null && document.querySelector('#bom-parent option[value=\"{sub}\"]') !== null"
    )
    run(
        f"document.querySelector('#bom-parent').value='{parent}'; document.querySelector('#bom-parent').dispatchEvent(new Event('change'))"
    )
    wait(
        f"document.querySelector('#bom-definition').textContent.includes('{sub}') && !document.querySelector('#bom-definition').textContent.includes('Reading')"
    )
    explored = need(
        api(
            f"window.smokeAPI.explore_bom({{part_number:'{parent}', quantity:2, location:'Stock'}})"
        ),
        "explore the imported BOM",
    )
    if [(r["part_number"], r["quantity_required"]) for r in explored["requirements"]] != [
        (leaf, 22)
    ]:
        raise RuntimeError("Desktop BOM import smoke: nested requirements are wrong.")

    # The shipment reviewed before the import cannot confirm; a fresh review ships.
    rejected = api(f"window.smokeAPI.ship_bom({{...{draft}, review_id:'{stale['review_id']}'}})")
    if rejected["ok"] or rejected["error"]["code"] != "PLAN_CHANGED":
        raise RuntimeError("Desktop BOM import smoke: an incompatible review confirmed.")
    fresh = need(api(f"window.smokeAPI.preview_bom_ship({draft})"), "review again")
    shipped = need(
        api(f"window.smokeAPI.ship_bom({{...{draft}, review_id:'{fresh['review_id']}'}})"),
        "ship the fresh review",
    )
    before = need(
        api(f"window.smokeAPI.shipment_detail('{shipped['shipment_number']}')"), "read shipment"
    )
    if [c["quantity"] for c in before["consumed_components"]] != [11]:
        raise RuntimeError("Desktop BOM import smoke: shipment did not use imported definitions.")

    # A second import with a normal response updates the link; history keeps its snapshot.
    run("document.querySelector('[data-page=settings]').click()")
    path.write_text(f"{header}\n{parent},{leaf},7\n", encoding="utf-8")
    select()
    smoke.confirm_and_commit()
    wait(f"{el('result')}.textContent.includes('BOM import completed')")
    after = need(
        api(f"window.smokeAPI.shipment_detail('{shipped['shipment_number']}')"), "read shipment"
    )
    if after != before:
        raise RuntimeError("Desktop BOM import smoke: an import rewrote a shipment snapshot.")
    definition = need(api(f"window.smokeAPI.bom_definition('{parent}')"), "read definition")
    if {c["part_number"]: c["quantity_per"] for c in definition["components"]} != {
        sub: 2,
        leaf: 7,
    }:
        raise RuntimeError(f"Desktop BOM import smoke: definition is {definition}")
    require("document.documentElement.scrollWidth <= innerWidth", "Settings overflows")
    path.unlink()
    print(
        "Desktop smoke: native BOM import selection/cancellation, row and cycle errors, warnings, stale file, duplicate clicks, lost-response recovery, refreshed definitions and review invalidation passed.",
        flush=True,
    )
    return {"parent": parent, "definition": definition, "shipment": before}
