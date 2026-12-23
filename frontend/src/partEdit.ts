import { optionalPair as pair, $, esc, status, message } from './presentation';
import { expected, read, RequestError, type ready, type PartDetail, type UpdatePart } from './bridge';
import { isBusy, isLocked, isUncertain, recovery } from './mutationRecovery';

type API = Awaited<ReturnType<typeof ready>>;

interface Hooks {
  show(part: PartDetail): void;
  refresh(): Promise<void>;
  notice(text: string, error?: boolean): void;
}
// What an unconfirmed outcome should look like once the operator reads it back.
interface Pending { title: string; submitted: string; resumeLabel: string; applied(part: PartDetail): boolean; resume(part: PartDetail): void; accept(part: PartDetail): void }

/** Edit, deactivate and reactivate Parts inside the Part drawer. Python stays the authority. */
export function partEditor(getAPI: () => API, hooks: Hooks) {
  $('#app').insertAdjacentHTML('afterend', `<dialog id="confirm-dialog" aria-labelledby="confirm-title"><div class="dialog-heading"><h2 id="confirm-title"></h2></div><div class="dialog-body"><p id="confirm-body" class="description"></p><div class="dialog-actions"><button id="confirm-cancel" class="btn" type="button"></button><button id="confirm-accept" class="btn primary" type="button"></button></div></div></dialog>`);
  let editing: PartDetail | null = null;
  let shown = '';
  // One per drawer session: leaving the edit drops its reads and forgets an Uncertain outcome.
  // The edit form always shows why it is locked, so there is no contextual entry to explain.
  const session = () => recovery<Pending>({ draw: lock, reread: () => { void reread(); }, explain: () => {} });
  let flow = session();
  const drawer = () => $('#drawer-data');
  const form = () => document.querySelector<HTMLFormElement>('#part-edit');
  const values = () => ({
    description: $<HTMLInputElement>('#edit-description').value,
    minimum_quantity: Number($<HTMLInputElement>('#edit-minimum').value),
    location: $<HTMLSelectElement>('#edit-location').value,
  });
  const isDirty = () => {
    // Recovery-only views (an uncertain deactivation) have a form element but no fields.
    if (!editing || !document.querySelector('#edit-description')) return false;
    const now = values();
    return now.description !== editing.description || now.minimum_quantity !== editing.minimum_quantity || now.location !== editing.location;
  };

  function confirm(title: string, body: string, accept: string, cancel: string): Promise<boolean> {
    const dialog = $<HTMLDialogElement>('#confirm-dialog');
    $('#confirm-title').textContent = title; $('#confirm-body').textContent = body;
    $('#confirm-accept').textContent = accept; $('#confirm-cancel').textContent = cancel;
    return new Promise(resolve => {
      const finish = (answer: boolean) => { dialog.removeEventListener('close', dismissed); resolve(answer); dialog.close(); };
      // Escape keeps the safe state. Close events are queued, so a stale one can arrive after reopening.
      const dismissed = () => { if (!dialog.open) resolve(false); };
      $('#confirm-accept').onclick = () => finish(true);
      $('#confirm-cancel').onclick = () => finish(false);
      dialog.addEventListener('close', dismissed, { once: true });
      dialog.showModal();
      $('#confirm-cancel').focus();
    });
  }

  function lock() {
    const locked = isLocked(flow.state);
    drawer().querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button').forEach(control => { if (!control.closest('#part-recovery')) control.disabled = locked; });
    syncSave();
  }
  function syncSave() { const save = document.querySelector<HTMLButtonElement>('#part-save'); if (save) save.disabled = isLocked(flow.state) || !isDirty(); }
  // After a rejection: compare the kept draft with the current part, or show it again.
  async function reread() {
    const mine = flow, number = shown;
    const outcome = await mine.read(() => read(getAPI().part_detail(number)));
    if (outcome.kind !== 'fresh' || mine !== flow) return;
    if (editing) { editing = outcome.value; syncSave(); } else hooks.show(outcome.value);
  }

  async function edit(part: PartDetail) {
    if (isLocked(flow.state) || editing) return;
    // A held read keeps the drawer from closing or re-entering while locations load.
    const mine = flow;
    const outcome = await mine.read(() => read(getAPI().locations()), true);
    if (mine !== flow) return;
    if (outcome.kind === 'failed') hooks.notice(message(outcome.error), true);
    if (outcome.kind !== 'fresh') return;
    let locations = outcome.value;
    shown = part.part_number;
    editing = part;
    if (!locations.includes(part.location)) locations = [part.location, ...locations];
    drawer().innerHTML = `<form id="part-edit" class="dialog-body" novalidate><div class="review-part">${esc(part.part_number)}</div><p class="help">The part number cannot be changed.</p><div class="form-grid" style="margin-top:16px">
<div class="field full"><label for="edit-description">Description <span class="required">*</span></label><input id="edit-description" required value="${esc(part.description)}"></div>
<div class="field"><label for="edit-minimum">Minimum quantity <span class="required">*</span></label><input id="edit-minimum" type="number" min="0" max="2147483647" step="1" required value="${part.minimum_quantity}"></div>
<div class="field"><label for="edit-location">Default location <span class="required">*</span></label><select id="edit-location" required>${locations.map(l => `<option ${l === part.location ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div></div>
<div id="part-edit-feedback" role="alert"></div><div class="dialog-actions"><button id="part-cancel" class="btn" type="button">Cancel</button><button id="part-save" class="btn primary" disabled>Save changes</button></div><div id="part-recovery" hidden></div></form>`;
    form()!.addEventListener('input', syncSave);
    form()!.addEventListener('submit', event => { event.preventDefault(); void save(); });
    $('#part-cancel').onclick = () => void discard();
    $('#edit-description').focus();
  }

  // Resolves true when there is nothing to lose or the operator agrees to lose it.
  async function mayDiscard() {
    if (isBusy(flow.state)) return false;
    const uncertain = isUncertain(flow.state);
    return (!isDirty() && !uncertain) || confirm('Discard unsaved edits?', uncertain ? 'The outcome of your last change is unconfirmed. Discarding forgets your entries; reopen the part to read its current values.' : 'Your changes to this part have not been saved.', 'Discard edits', 'Keep editing');
  }
  async function discard() {
    if (!await mayDiscard()) return;
    const last = editing!; leave();
    // A held read keeps the drawer open while the authoritative part is re-read.
    const mine = flow, outcome = await mine.read(() => read(getAPI().part_detail(last.part_number)), true);
    if (mine !== flow) return;
    if (outcome.kind === 'failed') hooks.notice(`${message(outcome.error)} Showing the last loaded values.`, true);
    leave(); hooks.show(outcome.kind === 'fresh' ? outcome.value : last);
  }
  function leave() { editing = null; flow = session(); }

  async function save() {
    const f = form();
    if (isLocked(flow.state) || !f || !editing) return;
    if (!f.reportValidity()) return;
    const request: UpdatePart = { part_number: editing.part_number, ...values() };
    $('#part-edit-feedback').innerHTML = '';
    const pending: Pending = {
      title: 'Verify uncertain save',
      submitted: pair('Description', request.description) + pair('Minimum quantity', request.minimum_quantity) + pair('Default location', request.location),
      applied: part => part.description === request.description.trim() && part.minimum_quantity === request.minimum_quantity && part.location === request.location,
      resumeLabel: 'Edit again',
      resume: () => { $('#part-recovery').hidden = true; $('#part-edit-feedback').innerHTML = status('Review your preserved entries, then save again.'); $('#edit-description').focus(); },
      accept,
    };
    const outcome = await flow.submit(pending, () => read(getAPI().update_part(request)));
    if (outcome.kind === 'done') {
      const part = outcome.value;
      leave(); hooks.show(part); hooks.notice(`Saved ${part.part_number}.`);
      await hooks.refresh();
    }
    if (outcome.kind === 'rejected') $('#part-edit-feedback').innerHTML = status(message(outcome.error), true);
    if (outcome.kind === 'uncertain') {
      $('#part-edit-feedback').innerHTML = status(`${message(outcome.error)} The save may or may not have completed. Your entries are preserved and locked. Read the current part before deciding.`, true);
      showRecovery(pending);
    }
  }
  const accept = (part: PartDetail) => { leave(); hooks.show(part); void hooks.refresh(); };

  // The draft stays locked until the operator reads authoritative state and explicitly decides.
  function showRecovery(pending: Pending) {
    const panel = $('#part-recovery'); panel.hidden = false;
    panel.innerHTML = `<h3>${esc(pending.title)}</h3>${pending.submitted}<button class="btn" type="button" data-recovery="read">Read current part</button><div class="recovery-records" role="status" aria-live="polite"></div>`;
    panel.querySelector<HTMLButtonElement>('[data-recovery=read]')!.onclick = () => void reconcile();
    panel.querySelector<HTMLButtonElement>('[data-recovery=read]')!.focus();
  }
  async function reconcile() {
    const mine = flow, number = shown;
    const outcome = await mine.reconcile(() => read(getAPI().part_detail(number)));
    if (outcome.kind === 'locked' || mine !== flow) return;
    const records = $('#part-recovery .recovery-records');
    if (outcome.kind === 'failed') records.textContent = `${message(outcome.error)} The outcome is still uncertain and your entries stay locked. Read again.`;
    if (outcome.kind !== 'fresh') return;
    const part = outcome.value, pending = mine.state.sent!;
    const done = pending.applied(part);
    records.innerHTML = `${status(done ? 'The change was saved.' : 'The change was not applied.')}${pair('Current description', part.description)}${pair('Current minimum', part.minimum_quantity)}${pair('Current default location', part.location)}${pair('State', part.active ? 'Active' : 'Inactive')}<div class="dialog-actions">${done ? '<button class="btn primary" type="button" data-decision="accept">Use saved part</button>' : `<button class="btn primary" type="button" data-decision="resume">${esc(pending.resumeLabel)}</button><button class="btn" type="button" data-decision="accept">Discard my entries</button>`}</div>`;
    records.querySelectorAll<HTMLButtonElement>('[data-decision]').forEach(button => { button.onclick = () => { const verdict = button.dataset.decision as 'accept' | 'resume'; if (mine.decide(verdict)) pending[verdict](part); }; });
    records.querySelector<HTMLButtonElement>('.btn')!.focus();
  }

  async function setActive(part: PartDetail, active: boolean) {
    if (isLocked(flow.state) || editing) return;
    shown = part.part_number;
    const pending: Pending = {
      title: `Verify uncertain ${active ? 'reactivation' : 'deactivation'}`,
      submitted: pair('Requested state', active ? 'Active' : 'Inactive'),
      resumeLabel: 'Back to part',
      applied: latest => latest.active === active,
      resume: latest => { leave(); hooks.show(latest); },
      accept,
    };
    // Asking for confirmation is an answer, not a rejection: nothing needs reading again.
    const change = (confirm_stock: boolean) => flow.submit(pending, () => read(getAPI().set_part_active({ part_number: part.part_number, active, confirm_stock })).catch(expected('CONFIRMATION_REQUIRED')));
    let outcome = await change(false);
    if (outcome.kind === 'done' && outcome.value instanceof RequestError) {
      if (!await confirm('Deactivate part with stock?', outcome.value.message, 'Deactivate part', 'Keep active')) { hooks.show(part); return; }
      outcome = await change(true);
    }
    if (outcome.kind === 'done' && !(outcome.value instanceof RequestError)) {
      const updated = outcome.value;
      hooks.show(updated); hooks.notice(`${updated.part_number} ${active ? 'reactivated' : 'deactivated'}.`);
      await hooks.refresh();
    }
    if (outcome.kind === 'rejected') hooks.notice(message(outcome.error), true);
    if (outcome.kind === 'uncertain') {
      editing = part;
      drawer().innerHTML = `<form id="part-edit" class="dialog-body"><div class="review-part">${esc(part.part_number)}</div><div id="part-edit-feedback" role="alert">${status(`${message(outcome.error)} The change may or may not have completed. Read the current part before deciding.`, true)}</div><div id="part-recovery" hidden></div></form>`;
      showRecovery(pending);
    }
  }

  return {
    edit, setActive,
    /** True while the drawer holds a form, unsaved edits, an unconfirmed outcome or an in-flight request. */
    active: () => !!editing || isBusy(flow.state),
    /** Asks before the drawer closes over unsaved work; resolves true when it may close. */
    mayClose: mayDiscard,
    reset: leave,
  };
}
