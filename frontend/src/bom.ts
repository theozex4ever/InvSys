import { esc, message, pair, partOptions } from './presentation';
import { allParts, read, type ready, type BOMDefinition, type BOMLink } from './bridge';
import { isBusy, isLocked, isUncertain, recovery } from './mutationRecovery';

type API = Awaited<ReturnType<typeof ready>>;
type Change = { kind: 'save'; parent: string; component: string; quantity_per: number } | { kind: 'remove'; parent: string; component: string };

// BOM authoring: direct components of nested definitions. Python owns every rule; this module collects input and shows
// results. `mutationRecovery.ts` keeps one change at a time and locks the page after an Uncertain outcome.
export function bomWorkflow(getAPI: () => API) {
  let parent = '';
  let definition: BOMDefinition | null = null;
  const flow = recovery<Change>({ draw: lock, reread: () => { void loadDefinition(true); }, explain: () => feedback('Verify the uncertain change before starting another.', true) });
  const locked = () => isLocked(flow.state);
  let removeTrigger: HTMLElement | null = null;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const control = <T extends HTMLElement>(name: string) => $<T>(`#bom-${name}`);
  const field = (name: string, label: string, full: boolean, select: boolean) => `<div class="field ${full ? 'full' : ''}"><label for="bom-${name}">${label} <span class="required">*</span></label>${select ? `<select id="bom-${name}" name="${name}" required><option value="">Select…</option></select>` : `<input id="bom-${name}" name="${name}" type="number" min="1" max="2147483647" step="1" required>`}</div>`;
  $('main').insertAdjacentHTML('beforeend', `<section id="bom" hidden><div class="page-heading"><div><h1>BOM</h1><p>Add, update and remove the direct components of nested bills of material.</p></div><button class="btn" id="bom-refresh" disabled>Refresh</button></div><div id="bom-result" role="status" aria-live="polite"></div><div class="stock-layout"><form id="bom-form" class="panel panel-body"><h2>Edit definition</h2><div class="form-grid">${field('parent', 'Parent part', true, true)}${field('component', 'Component part', false, true)}${field('quantity', 'Quantity per parent', false, false)}</div><p id="bom-hint" class="help">Saving an existing component updates its quantity. Stock is never changed here.</p><div id="bom-error" role="alert" aria-live="polite"></div><button id="bom-submit" class="btn primary" disabled>Add component</button></form><div class="panel"><div class="panel-head"><h2>Current definition</h2></div><div id="bom-definition" class="panel-body">Select a parent part to read its definition.</div><div id="bom-recovery" class="panel-body" hidden></div></div></div></section>`);
  $('#app').insertAdjacentHTML('afterend', `<dialog id="bom-remove" aria-labelledby="bom-remove-title"><div class="dialog-heading"><h2 id="bom-remove-title">Remove component</h2><button id="bom-remove-cancel" class="btn">Cancel</button></div><div id="bom-remove-data" class="dialog-body"></div><div class="panel-body"><button id="bom-remove-confirm" class="btn primary">Remove component</button></div></dialog>`);
  const dialog = () => $<HTMLDialogElement>('#bom-remove');
  const select = (name: string) => control<HTMLSelectElement>(name);
  const feedback = (text: string, error = false) => { const element = control('error'); element.textContent = text; element.className = error ? 'status error' : 'status'; };
  const result = (text: string) => { control('result').innerHTML = text ? `<div class="status success">${esc(text)}</div>` : ''; };

  function lock() {
    const blocked = locked();
    for (const name of ['parent', 'component', 'quantity']) control<HTMLInputElement | HTMLSelectElement>(name).disabled = blocked;
    control<HTMLButtonElement>('refresh').disabled = blocked;
    control<HTMLButtonElement>('submit').disabled = blocked || !parent;
    document.querySelectorAll<HTMLButtonElement>('#bom-definition button').forEach(button => { button.disabled = blocked; });
    control<HTMLButtonElement>('remove-confirm').disabled = control<HTMLButtonElement>('remove-cancel').disabled = isBusy(flow.state);
  }
  function link(item: BOMLink, editable: boolean) {
    const state = item.active ? '' : ' <span class="badge neutral">Inactive</span>';
    return `<tr><td><button class="part-id" data-bom-open="${esc(item.part_number)}">${esc(item.part_number)}</button>${item.has_bom ? ' <span class="badge neutral">Assembly</span>' : ''}${state}<div class="description">${esc(item.description)}</div></td><td class="num">${item.quantity_per}</td>${editable ? `<td><button class="btn small" data-bom-edit="${esc(item.part_number)}" data-quantity="${item.quantity_per}" aria-label="Edit quantity of ${esc(item.part_number)}">Edit</button> <button class="btn small" data-bom-remove="${esc(item.part_number)}" aria-label="Remove ${esc(item.part_number)}">Remove</button></td>` : ''}</tr>`;
  }
  function render() {
    const view = control('definition');
    if (!definition) { view.textContent = parent ? 'Reading current definition…' : 'Select a parent part to read its definition.'; return; }
    const { part, components, used_in: usedIn } = definition;
    view.innerHTML = `<div class="review-part">${esc(part.part_number)}</div><p class="description help">${esc(part.description)}</p>`
      + `<h3>Direct components</h3>${components.length ? `<div class="table-wrap"><table><thead><tr><th>Component</th><th class="num">Per parent</th><th>Actions</th></tr></thead><tbody>${components.map(c => link(c, true)).join('')}</tbody></table></div>` : '<p class="help">No components. This part is not an assembly.</p>'}`
      + `<h3>Used in</h3>${usedIn.length ? `<div class="table-wrap"><table><thead><tr><th>Parent assembly</th><th class="num">Per parent</th></tr></thead><tbody>${usedIn.map(u => link(u, false)).join('')}</tbody></table></div>` : '<p class="help">Not used in another BOM.</p>'}`
      + '<p class="help">Changing a definition never changes stock or past shipment snapshots. A reviewed BOM shipment that no longer matches must be reviewed again.</p>';
    lock(); hint();
  }
  function hint() {
    const number = select('component').value;
    const existing = definition?.part.part_number === parent ? definition.components.find(c => c.part_number === number) : undefined;
    const known = definition?.part.part_number === parent;
    control('submit').textContent = existing ? 'Update quantity' : known ? 'Add component' : 'Save component';
    control('hint').textContent = existing ? `${number} is already on this BOM at ${existing.quantity_per} per parent. Saving updates that quantity instead of adding a second link.` : 'Saving an existing component updates its quantity. Stock is never changed here.';
  }
  async function loadDefinition(keep = false) {
    if (!keep) definition = null; render();
    const number = parent;
    if (!number) return;
    const outcome = await flow.read(() => read(getAPI().bom_definition(number)));
    if (outcome.kind === 'fresh') { definition = outcome.value; render(); }
    if (outcome.kind !== 'failed') return;
    if (keep) feedback(`${message(outcome.error)} The displayed definition may be out of date. Use Refresh.`, true);
    else control('definition').innerHTML = `<div class="status error" role="alert">${esc(message(outcome.error))} Use Refresh to try again.</div>`;
  }
  async function refresh() {
    const parts = await flow.read(() => allParts(getAPI()));
    if (parts.kind === 'failed') feedback(`${message(parts.error)} Use Refresh to try again.`, true);
    if (parts.kind !== 'fresh') return;
    const options = partOptions(parts.value);
    for (const name of ['parent', 'component']) { const element = select(name); const saved = element.value; element.innerHTML = options; element.value = saved; }
    parent = select('parent').value;
    feedback(''); await loadDefinition();
  }
  function showRecovery(change: Change) {
    const recovery = control('recovery'); recovery.hidden = false;
    recovery.innerHTML = `<h3>Verify uncertain change</h3>${pair('Submitted change', change.kind === 'save' ? `Set ${change.component} to ${change.quantity_per} per ${change.parent}` : `Remove ${change.component} from ${change.parent}`)}<p class="help">Your entries are preserved. Read the authoritative definition before deciding.</p><button class="btn" data-bom-recovery="read">Read current definition</button><div class="recovery-records" role="status" aria-live="polite"></div>`;
    recovery.querySelector<HTMLElement>('[data-bom-recovery=read]')!.focus();
  }
  const clearEntry = () => { select('component').value = ''; control<HTMLInputElement>('quantity').value = ''; };
  async function mutate(change: Change) {
    if (locked()) return;
    const { parent, component } = change; let text = `Removed ${component} from ${parent}.`;
    result(''); feedback(change.kind === 'save' ? 'Saving…' : 'Removing…');
    const outcome = await flow.submit(change, async () => {
      if (change.kind === 'remove') return read(getAPI().remove_bom_component({ parent, component, confirmed: true }));
      return read(getAPI().save_bom_component({ parent, component, quantity_per: change.quantity_per }));
    });
    dialog().close();
    if (outcome.kind === 'done') {
      definition = outcome.value.definition;
      if (change.kind === 'save') { text = `${'action' in outcome.value && outcome.value.action === 'added' ? 'Added' : 'Updated'} ${component} at ${change.quantity_per} per ${parent}.`; clearEntry(); }
      feedback(''); result(text); render();
      if (change.kind === 'save') select('component').focus();
    } else if (outcome.kind === 'rejected' || outcome.kind === 'uncertain') {
      const uncertain = outcome.kind === 'uncertain';
      feedback(message(outcome.error) + (uncertain ? ' Completion is uncertain. Do not repeat this change. Read the current definition below and verify whether it was applied.' : ''), true);
      if (uncertain) showRecovery(change);
    }
  }
  async function reconcile() {
    if (isBusy(flow.state)) return;
    const records = control('recovery').querySelector<HTMLElement>('.recovery-records')!;
    records.textContent = 'Reading authoritative definition…';
    const outcome = await flow.reconcile(change => read(getAPI().bom_definition(change.parent)));
    if (outcome.kind === 'failed') records.textContent = `${message(outcome.error)} Completion remains uncertain. Read again before taking action.`;
    if (outcome.kind !== 'fresh') return;
    const change = flow.state.sent!;
    definition = outcome.value; parent = change.parent; select('parent').value = parent;
    const current = definition.components.find(c => c.part_number === change.component);
    const matches = change.kind === 'save' ? current?.quantity_per === change.quantity_per : current === undefined;
    records.innerHTML = `${pair('Current definition', matches ? 'Matches the submitted change' : 'Does not match the submitted change')}${pair(`${change.component} per ${change.parent}`, current ? current.quantity_per : 'Not on this BOM')}<p class="help">Confirm what the authoritative read shows. Nothing is retried automatically.</p>${matches ? '<button class="btn" data-bom-recovery="applied">Confirm the change is applied</button>' : '<button class="btn" data-bom-recovery="absent">Confirm the change was not applied</button>'}`;
    render();
  }
  control('form').addEventListener('input', hint); control('form').addEventListener('change', hint);
  control('parent').addEventListener('change', () => { parent = select('parent').value; clearEntry(); result(''); feedback(''); void loadDefinition(); });
  control('refresh').onclick = () => { void refresh(); };
  control('form').addEventListener('submit', event => {
    event.preventDefault();
    if (locked() || !parent) return;
    const quantity = control<HTMLInputElement>('quantity');
    if (!quantity.validity.valid || !Number.isSafeInteger(quantity.valueAsNumber)) { feedback('Quantity per parent must be a whole number between 1 and 2147483647.', true); return; }
    if (!select('component').value) { feedback('Select a component part.', true); return; }
    void mutate({ kind: 'save', parent, component: select('component').value, quantity_per: quantity.valueAsNumber });
  });
  control('definition').addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button || locked()) return;
    if (button.dataset.bomOpen) { select('parent').value = button.dataset.bomOpen; select('parent').dispatchEvent(new Event('change')); }
    if (button.dataset.bomEdit) { select('component').value = button.dataset.bomEdit; control<HTMLInputElement>('quantity').value = button.dataset.quantity ?? ''; hint(); control('quantity').focus(); }
    if (button.dataset.bomRemove) {
      removeTrigger = button; const number = button.dataset.bomRemove;
      const item = definition?.components.find(c => c.part_number === number);
      control('remove-data').innerHTML = pair('Parent', parent) + pair('Component', number) + pair('Quantity per parent', item?.quantity_per ?? '') + '<p class="help">Only this link is removed. Stock and past shipment snapshots are not changed. A reviewed BOM shipment that depends on it must be reviewed again.</p>';
      dialog().showModal(); control('remove-cancel').focus();
    }
  });
  control('recovery').onclick = event => {
    const action = (event.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.bomRecovery;
    if (action === 'read') void reconcile();
    if (action !== 'applied' && action !== 'absent') return;
    const decided = flow.decide(action);
    if (!decided) return;
    const change = decided.sent;
    control('recovery').hidden = true;
    if (action === 'applied') {
      clearEntry(); feedback(''); result(`Verified ${change.kind === 'save' ? 'update of' : 'removal of'} ${change.component} on ${change.parent}.`);
    } else feedback('You verified the change was not applied. Review the preserved draft before submitting again.');
    render();
  };
  control('remove-cancel').onclick = () => dialog().close();
  dialog().addEventListener('cancel', event => { if (isBusy(flow.state)) event.preventDefault(); });
  dialog().addEventListener('close', () => { const target = isUncertain(flow.state) ? $('[data-bom-recovery=read]') : removeTrigger?.isConnected ? removeTrigger : control('component'); target.focus({ preventScroll: true }); });
  control('remove-confirm').onclick = () => { const number = removeTrigger?.dataset.bomRemove; if (number && parent) void mutate({ kind: 'remove', parent, component: number }); };

  return {
    async open() { flow.enter(); await refresh(); lock(); },
    leave() { flow.leave(); if (dialog().open && !isBusy(flow.state)) dialog().close(); },
  };
}
