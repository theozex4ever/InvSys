import { pair, esc, message, lotOptions, partOptions, setOptions, readRecords, reconciled, unfinished, newest, warnElsewhere } from './presentation';
import { allParts, read, RequestError, type ready, type Receipt, type ShipmentRequest, type ShipmentPreview, type BOMPreview, type StockContext } from './bridge';
import { isBusy, isLocked, isUncertain, recovery } from './mutationRecovery';

type Mode = 'receive' | 'ship';
type API = Awaited<ReturnType<typeof ready>>;
// `before` and `shipments` count the Part's records at review, so Reconciliation can show the newer ones.
type Sent = { request: Receipt | ShipmentRequest; before: number; shipments: number };

// Receive and Ship. `mutationRecovery.ts` keeps one request at a time per page and locks its form after an
// Uncertain outcome until Reconciliation; `completed` is Ship's own lock until Ship another.
export function stockWorkflows(getAPI: () => API, operator: () => string, changed: () => Promise<void>, toast: (text: string, summary?: string) => void) {
  const page = (mode: Mode) => ({
    flow: recovery<Sent>({ draw: () => lock(mode), operator, reread: () => { void refresh(mode); }, explain: () => feedback(mode, `Verify the uncertain ${noun(mode)} before starting another.`, true) }),
    completed: false, context: null as StockContext | null,
  });
  const noun = (mode: Mode) => mode === 'receive' ? 'receipt' : 'shipment';
  const states = { receive: page('receive'), ship: page('ship') };
  let preview: ShipmentPreview | BOMPreview | null = null;
  let bomReview: BOMPreview | null = null;
  let active: Mode = 'receive';
  const control = <T extends HTMLElement>(mode: Mode, name: string) => document.querySelector<T>(`#${mode}-${name}`)!;
  const form = (mode: Mode) => control<HTMLFormElement>(mode, 'form');
  const value = (mode: Mode, name: string) => control<HTMLInputElement | HTMLSelectElement>(mode, name).value;
  const dialog = () => document.querySelector<HTMLDialogElement>('#ship-confirmation')!;
  const feedback = (mode: Mode, text: string, error = false) => {
    const element = control<HTMLElement>(mode, 'error');
    element.textContent = text; element.className = error ? 'status error' : 'status';
  };
  const closeDialog = () => {
    if (!dialog().open || isBusy(states.ship.flow.state)) return false;
    dialog().close(); return true;
  };
  // A confirmation dialog must never outlive the review it shows: Confirm would do nothing.
  const dropReview = () => {
    preview = null; bomReview = null;
    if (closeDialog()) feedback('ship', 'The shipment review is no longer current. Review the shipment again.', true);
  };
  const field = (mode: Mode, name: string, label: string, required = false, select = false, number = false) => `<div class="field ${name === 'part_number' || name === 'lot_number' || name === 'recipient' || name === 'notes' ? 'full' : ''}"><label for="${mode}-${name}">${label}${required ? ' <span class="required">*</span>' : ''}</label>${select ? `<select id="${mode}-${name}" name="${name}" ${required ? 'required' : ''}><option value="">Select…</option></select>` : `<input id="${mode}-${name}" name="${name}" ${required ? 'required' : ''} ${number ? 'type="number" min="1" max="2147483647" step="1"' : ''}>`}</div>`;
  for (const mode of ['receive', 'ship'] as const) {
    document.querySelector('main')!.insertAdjacentHTML('beforeend', `<section id="${mode}" hidden><div class="page-heading"><div><h1>${mode === 'receive' ? 'Receive' : 'Ship'} stock</h1><p>${mode === 'receive' ? 'Record a receipt. Keep every lot traceable.' : 'Review stock or component lot allocations before inventory leaves.'}</p></div><button class="btn" id="${mode}-refresh" disabled>Refresh availability</button></div><div id="${mode}-result" role="status" aria-live="polite"></div><div class="stock-layout"><form id="${mode}-form" class="panel panel-body"><h2>Select inventory</h2><div class="form-grid">${field(mode, 'part_number', 'Part', true, true)}${field(mode, 'location', mode === 'receive' ? 'Receive into' : 'Ship from', true, true)}${field(mode, 'quantity', 'Quantity', true, false, true)}${field(mode, 'lot_number', 'Lot number', true, mode === 'ship')}</div><h2>${mode === 'receive' ? 'Receipt' : 'Shipment'} details</h2><div class="form-grid">${mode === 'receive' ? field(mode, 'reference', 'Reference') + field(mode, 'notes', 'Notes') : field(mode, 'recipient', 'Recipient / project', true) + field(mode, 'carrier', 'Carrier') + field(mode, 'tracking', 'Tracking number') + field(mode, 'reference', 'Reference')}</div><p class="help">Operator identity comes from the visible header. Enter your name before submitting.</p><div id="${mode}-error" role="alert" aria-live="polite"></div><button id="${mode}-submit" class="btn primary" disabled>${mode === 'receive' ? 'Receive stock' : 'Review shipment'}</button></form><div class="panel"><div class="panel-head"><h2>Current stock and review</h2></div><div id="${mode}-review" class="panel-body">Select a part to read current inventory.</div><div id="${mode}-recovery" class="panel-body" hidden></div></div></div></section>`);
    form(mode).addEventListener('submit', event => { event.preventDefault(); void submit(mode); });
    const edited = () => { if (mode === 'ship') dropReview(); renderReview(mode); };
    form(mode).addEventListener('input', edited); form(mode).addEventListener('change', edited);
    control<HTMLSelectElement>(mode, 'part_number').addEventListener('change', () => { void refresh(mode, true, true); });
    control<HTMLSelectElement>(mode, 'location').addEventListener('change', () => { renderLots(mode); renderReview(mode); });
    control<HTMLButtonElement>(mode, 'refresh').onclick = () => { void refresh(mode); };
    control<HTMLElement>(mode, 'result').onclick = event => {
      if ((event.target as HTMLElement).closest('[data-another]')) { states[mode].completed = false; clearEntry(mode); lock(mode); void refresh(mode); }
    };
    control<HTMLElement>(mode, 'recovery').onclick = event => {
      const action = (event.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.recovery;
      if (action === 'read') void reconcile(mode);
      if (action !== 'completed' && action !== 'absent') return;
      const decided = states[mode].flow.decide(action);
      if (!decided) return;
      control<HTMLElement>(mode, 'recovery').hidden = true;
      feedback(mode, action === 'completed' ? 'Completion verified. Start another entry when ready.' : 'You verified no matching operation. Review the preserved draft before submitting.');
      if (action === 'completed') {
        const submitted = decided.sent.request; const context = states[mode].context!;
        const text = `Verified ${noun(mode)} of ${submitted.quantity} × ${submitted.part_number}, ${submitted.lot_number ? `lot ${submitted.lot_number}` : 'automatic component lots'}, at ${submitted.location}. Current location stock: ${context.part.location_balances[submitted.location] ?? 0}; total stock: ${context.part.quantity}.${mode === 'ship' ? ` Shipment numbers reviewed: ${newShipments(context, decided.sent).join(', ') || 'No new shipment records; investigate in History.'}` : ''}`;
        control<HTMLElement>(mode, 'result').innerHTML = `<div class="status success">${esc(text)}${mode === 'ship' ? ' <button class="btn" data-another>Ship another</button>' : ''}</div>`;
        if (mode === 'receive') clearEntry(mode); else states[mode].completed = true;
        toast(text, `${mode === 'receive' ? 'Receipt' : 'Shipment'} completion verified for ${submitted.part_number}.`);
      }
      lock(mode); renderReview(mode); void changed();
    };
  }
  document.querySelector('#app')!.insertAdjacentHTML('afterend', `<dialog id="ship-confirmation" aria-labelledby="ship-confirm-title"><div class="dialog-heading"><h2 id="ship-confirm-title">Confirm shipment</h2><button id="ship-cancel" class="btn">Cancel</button></div><div id="ship-confirm-data" class="dialog-body"></div><div class="panel-body"><button id="ship-confirm-submit" class="btn primary">Confirm shipment</button></div></dialog>`);
  document.querySelector<HTMLButtonElement>('#ship-cancel')!.onclick = () => dialog().close();
  dialog().addEventListener('cancel', event => { if (isBusy(states.ship.flow.state)) event.preventDefault(); });
  dialog().addEventListener('close', () => {
    // A queued close event can arrive after the dialog has already reopened for a new review.
    if (dialog().open) return;
    preview = null;
    const focus = states.ship.completed ? control<HTMLElement>('ship', 'result').querySelector<HTMLButtonElement>('[data-another]') : isUncertain(states.ship.flow.state) ? control<HTMLElement>('ship', 'recovery').querySelector<HTMLButtonElement>('[data-recovery=read]') : control<HTMLButtonElement>('ship', 'submit');
    focus?.focus();
  });
  document.querySelector<HTMLButtonElement>('#ship-confirm-submit')!.onclick = () => { void confirmShipment(); };

  function lock(mode: Mode) {
    const state = states[mode], sent = state.flow.state.sent?.request;
    warnElsewhere(mode, isUncertain(state.flow.state) && `${noun(mode)} of ${sent!.quantity} × ${sent!.part_number}, ${sent!.lot_number ? `lot ${sent!.lot_number}` : 'automatic component lots'}`);
    const blocked = isLocked(state.flow.state) || state.completed;
    form(mode).querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach(field => { field.disabled = blocked; });
    control<HTMLButtonElement>(mode, 'submit').disabled = blocked || !state.context || !state.context.part.active;
    control<HTMLButtonElement>(mode, 'refresh').disabled = isLocked(state.flow.state);
    if (mode === 'ship') {
      const lot = control<HTMLSelectElement>(mode, 'lot_number');
      lot.disabled = blocked || !!state.context?.has_bom; lot.required = !state.context?.has_bom;
      lot.closest<HTMLElement>('.field')!.hidden = !!state.context?.has_bom;
      for (const id of ['#ship-confirm-submit', '#ship-cancel']) document.querySelector<HTMLButtonElement>(id)!.disabled = isBusy(state.flow.state);
    }
  }
  function renderLots(mode: Mode) {
    if (mode !== 'ship') return;
    const lots = states[mode].context?.part.balances.filter(b => b.location === value(mode, 'location') && b.quantity > 0) ?? [];
    setOptions(control(mode, 'lot_number'), lotOptions(lots));
  }
  // The page keeps the plan beside the form while the dialog shows it in full: a large plan is
  // collapsed on the page so each plan is not laid out twice.
  function allocations(review: BOMPreview, compact = false) {
    const fold = (rows: string) => compact && review.plan.lines.length > 100 ? `<details><summary>Show ${review.plan.lines.length} lot allocations</summary>${rows}</details>` : rows;
    return `<div class="readiness"><span class="badge ${review.plan.ready ? 'good' : 'bad'}">${review.plan.ready ? 'Ready to ship' : 'Blocked — component shortage'}</span></div>` + pair('BOM build capacity at this location', review.buildable) + fold(`<h3>Aggregated leaf requirements</h3><div class="table-wrap"><table><thead><tr><th>Material</th><th class="num">Required</th><th class="num">Available</th><th class="num">Shortage</th></tr></thead><tbody>${review.plan.requirements.map(r => `<tr><td>${esc(r.part_number)}<br>${esc(r.description)}</td><td class="num">${r.quantity_required}</td><td class="num">${r.stock_available}</td><td class="num">${r.shortage > 0 ? `<span class="badge bad">${r.shortage} short</span>` : '0'}</td></tr>`).join('')}</tbody></table></div><h3>Leaf lot allocations</h3><div class="table-wrap"><table><thead><tr><th>Material</th><th>Lot / Location</th><th class="num">Consume</th><th class="num">Lot stock</th></tr></thead><tbody>${review.plan.lines.map(line => `<tr><td>${esc(line.part_number)}</td><td>${esc(line.lot_number)}<br>${esc(line.location)}</td><td class="num">${line.quantity_allocated}</td><td class="num">${line.lot_stock}</td></tr>`).join('')}</tbody></table></div>`) + `<p class="help">Parent and intermediate assembly stock stays unchanged. Only these leaf lots are consumed.</p>`;
  }
  function impact(title: string, before: number, quantity: number | null, after: number | null, receiving = false) {
    const blocked = after !== null && after < 0;
    return `<div class="stock-impact ${blocked ? 'blocked' : ''}"><div class="review-title">${esc(title)}</div><div class="review-row"><span>Before</span><strong>${before}</strong></div><div class="review-row"><span>${receiving ? 'Adding' : 'Shipping'}</span><strong>${quantity ?? 'Enter a valid quantity'}</strong></div><div class="review-row total"><span>${receiving ? 'Expected after' : 'Lot remaining after shipment'}</span><strong>${blocked ? `${-after} short` : after ?? '—'}</strong></div>${blocked ? '<span class="badge bad">Blocked — selected-lot shortage</span>' : ''}</div>`;
  }
  function renderReview(mode: Mode) {
    const context = states[mode].context;
    const location = value(mode, 'location'), lot = value(mode, 'lot_number');
    const lotStock = context?.part.balances.find(b => b.location === location && b.lot_number === lot)?.quantity ?? 0;
    const quantityInput = control<HTMLInputElement>(mode, 'quantity');
    const entered = quantityInput.valueAsNumber;
    const quantity = quantityInput.validity.valid && Number.isSafeInteger(entered) && entered > 0 ? entered : null;
    const locationStock = context?.part.location_balances[location] ?? 0;
    const state = states[mode];
    let stockImpact = '';
    if (context && !state.completed && !isUncertain(state.flow.state) && (mode === 'receive' || !context.has_bom)) {
      stockImpact = mode === 'receive' ? impact('Location stock preview', locationStock, quantity, quantity === null ? null : locationStock + quantity, true)
        : lot ? impact('Selected-lot stock preview', lotStock, quantity, quantity === null ? null : lotStock - quantity) : '<p class="help">Select a lot to preview its stock impact.</p>';
      stockImpact += '<p class="help">Preview based on the last availability read. Python validates current stock at submission.</p>';
    }
    const health = context?.part.low_stock ? `<span class="badge warn">${context.part.quantity === 0 ? 'Low stock · No stock' : 'Low stock'}</span>` : `<span class="badge ${context?.part.active ? 'good' : 'neutral'}">${context?.part.active ? 'Above minimum' : 'Inactive'}</span>`;
    control<HTMLElement>(mode, 'review').innerHTML = context ? `<div class="review-part">${esc(context.part.part_number)}</div><p class="description help">${esc(context.part.description)}</p><div class="readiness">${health}</div>${pair('Location', location)}${stockImpact}${pair('Total location stock', locationStock)}${mode === 'ship' && !context.has_bom ? pair('Selected lot', lot || 'Select a lot') + pair('Selected-lot availability', lotStock) : ''}${pair('Quantity requested', value(mode, 'quantity') || 'Enter quantity')}${pair('Operator', operator() || 'Name required in header')}<p class="help">${mode === 'ship' ? 'Review shipment reads current stock and shows the exact stock impact before confirmation.' : 'Enter a lot number to keep this receipt traceable.'}</p>${!context.part.active ? '<div class="status error">This part is inactive. Reactivate it from its details on the Parts page.</div>' : ''}${mode === 'ship' && context.has_bom ? states.ship.completed ? '<p class="help">Shipment complete. Inspect shipment for consumed leaf lots, or use Ship another.</p>' : bomReview ? allocations(bomReview, true) : '<p class="help">BOM parent selected. Review shipment to read current leaf requirements, build capacity, and lot allocations.</p>' : ''}` : 'Select a part to read current inventory.';
  }
  async function refresh(mode: Mode, adoptLocation = false, keepLists = false) {
    const state = states[mode];
    if (isLocked(state.flow.state)) return;
    if (mode === 'ship') dropReview();
    state.context = null; lock(mode);
    control<HTMLElement>(mode, 'review').textContent = 'Reading current stock…';
    const unavailable = (error: unknown) => {
      state.context = null; feedback(mode, `${message(error)} Use Refresh availability to try again.`, true); lock(mode);
      control<HTMLElement>(mode, 'review').textContent = 'Current availability is unavailable.';
    };
    // Choosing a part in the list keeps the lists already shown: re-reading and rebuilding every part
    // option for each selection is the cost of a large catalog (Refresh availability reloads them).
    if (!keepLists) {
      const lists = await state.flow.read(() => Promise.all([allParts(getAPI()), read(getAPI().locations())]));
      if (lists.kind === 'failed') unavailable(lists.error);
      if (lists.kind !== 'fresh') return;
      const [parts, locations] = lists.value;
      setOptions(control(mode, 'part_number'), partOptions(parts));
      const location = value(mode, 'location');
      control<HTMLSelectElement>(mode, 'location').innerHTML = locations.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
      control<HTMLSelectElement>(mode, 'location').value = locations.includes(location) ? location : locations[0] ?? '';
    }
    const part = value(mode, 'part_number');
    if (part) {
      const stock = await state.flow.read(() => read(getAPI().stock_context(part)));
      if (stock.kind === 'failed') unavailable(stock.error);
      if (stock.kind !== 'fresh') return;
      state.context = stock.value;
      if (adoptLocation) control<HTMLSelectElement>(mode, 'location').value = stock.value.part.location;
    }
    renderLots(mode); renderReview(mode); lock(mode);
  }
  function request(mode: Mode): Receipt | ShipmentRequest {
    const common = { part_number: value(mode, 'part_number'), quantity: Number(value(mode, 'quantity')), location: value(mode, 'location'), lot_number: value(mode, 'lot_number'), operator: operator(), reference: value(mode, 'reference') };
    if (!common.operator.trim()) throw new Error('Enter your operator name in the header before submitting.');
    return mode === 'receive' ? { ...common, notes: value(mode, 'notes') } : { ...common, recipient: value(mode, 'recipient'), carrier: value(mode, 'carrier'), tracking: value(mode, 'tracking') };
  }
  function clearEntry(mode: Mode) {
    for (const name of mode === 'receive' ? ['quantity', 'lot_number', 'reference', 'notes'] : ['quantity', 'lot_number', 'reference', 'recipient', 'carrier', 'tracking']) control<HTMLInputElement | HTMLSelectElement>(mode, name).value = '';
    if (mode === 'ship') { preview = null; bomReview = null; } renderReview(mode);
  }
  const newShipments = (context: StockContext, sent: Sent) => newest(context.shipments, sent.shipments).map(s => s.shipment_number);
  // Says why a sent request did not complete, and opens Reconciliation when nobody knows whether it did.
  function failed(mode: Mode, submitted: Receipt | ShipmentRequest, uncertain: boolean, error: unknown) {
    feedback(mode, unfinished(error, uncertain), true);
    if (!uncertain) return;
    const recovery = control<HTMLElement>(mode, 'recovery'); recovery.hidden = false;
    recovery.innerHTML = `<h3>Verify uncertain ${noun(mode)}</h3>${pair('Submitted part', submitted.part_number)}${pair('Lot / location', `${submitted.lot_number || 'Automatic component lots'} / ${submitted.location}`)}${mode === 'ship' && bomReview ? allocations(bomReview) : ''}${pair('Quantity / operator', `${submitted.quantity} / ${submitted.operator}`)}${pair('Reference', submitted.reference || '—')}${'notes' in submitted ? pair('Notes', submitted.notes || '—') : pair('Recipient', submitted.recipient) + pair('Carrier', submitted.carrier || '—') + pair('Tracking', submitted.tracking || '—')}${readRecords}`;
    renderReview(mode);
  }
  // The held read before every submission. A dropped one sent nothing; the page says why.
  async function hold<T>(mode: Mode, fields: Receipt | ShipmentRequest, run: () => Promise<T>) {
    const reading = states[mode].flow.read(run, true);
    feedback(mode, mode === 'receive' ? 'Receiving…' : 'Reading shipment review…');
    const outcome = await reading;
    if (outcome.kind === 'fresh') return outcome.value;
    if (outcome.kind === 'failed') feedback(mode, `${message(outcome.error)} No stock submission was sent.`, true);
    if (outcome.kind === 'dropped') dropped(mode, fields);
    return null;
  }
  function dropped(mode: Mode, fields: Receipt | ShipmentRequest) {
    const renamed = operator().trim() !== fields.operator.trim();
    feedback(mode, `${renamed ? 'Operator changed.' : `No ${noun(mode)} was sent.`} ${mode === 'receive' ? 'Check the entry and submit again.' : 'Review the shipment again.'}`, renamed);
  }
  async function submit(mode: Mode) {
    const state = states[mode];
    if (isLocked(state.flow.state) || state.completed || !state.context) return;
    let fields: Receipt | ShipmentRequest;
    try { fields = request(mode); } catch (error) { feedback(mode, message(error), true); return; }
    await (mode === 'receive' ? receive(fields as Receipt) : reviewShipment(fields as ShipmentRequest, state.context.has_bom));
  }
  async function receive(fields: Receipt) {
    const state = states.receive;
    const before = await hold('receive', fields, () => read(getAPI().stock_context(fields.part_number)));
    if (!before) return;
    const outcome = await state.flow.submit({ request: fields, before: before.transactions.length, shipments: 0 }, () => read(getAPI().receive(fields)));
    if (outcome.kind === 'dropped') dropped('receive', fields);
    if (outcome.kind === 'rejected' || outcome.kind === 'uncertain') failed('receive', fields, outcome.kind === 'uncertain', outcome.error);
    if (outcome.kind !== 'done') return;
    const context = state.context = outcome.value;
    const locationStock = context.part.location_balances[fields.location] ?? 0;
    const text = `Received ${fields.quantity} × ${context.part.part_number} into ${fields.location}, lot ${fields.lot_number.trim().toUpperCase()}. Updated location stock: ${locationStock}; total stock: ${context.part.quantity}.`;
    control<HTMLElement>('receive', 'result').innerHTML = `<div class="status success">${esc(text)}</div>`;
    clearEntry('receive'); lock('receive'); feedback('receive', 'Ready for the next receipt.'); toast(text, `Received ${fields.quantity} × ${context.part.part_number}. Ready for the next lot.`); void changed();
  }
  async function reviewShipment(fields: ShipmentRequest, hasBOM: boolean) {
    const { lot_number: _lot, ...bomFields } = fields;
    const result = await hold<ShipmentPreview | BOMPreview>('ship', fields, () => hasBOM ? read(getAPI().preview_bom_ship(bomFields)) : read(getAPI().preview_ship(fields)));
    if (!result) return;
    states.ship.context = result.context; bomReview = 'plan' in result ? result : null;
    lock('ship'); renderReview('ship');
    if (bomReview && !bomReview.plan.ready) { feedback('ship', 'Component shortage. No shipment was sent. Replenish stock and review again.', true); return; }
    preview = result;
    const r = result.request;
    document.querySelector('#ship-confirm-data')!.innerHTML = pair('Part', r.part_number) + pair('Location / lot', `${r.location} / ${'lot_number' in r ? r.lot_number : 'Automatic component lots'}`) + ('plan' in result ? allocations(result) : impact('Reviewed lot impact', result.lot_stock, r.quantity, result.remaining) + pair('Total location stock', result.location_stock)) + pair('Quantity', r.quantity) + pair('Recipient', r.recipient) + pair('Operator', r.operator) + pair('Carrier', r.carrier || '—') + pair('Tracking', r.tracking || '—') + pair('Reference', r.reference || '—') + '<p class="help">Confirmation creates a real shipment. Python rechecks available stock at submission.</p>';
    feedback('ship', 'Current shipment review is ready. Confirm or cancel.'); dialog().showModal();
  }
  async function confirmShipment() {
    const state = states.ship;
    if (isLocked(state.flow.state) || state.completed) return;
    if (!preview) { dropReview(); return; }
    const reviewed = preview;
    const fields: ShipmentRequest = { ...reviewed.request, lot_number: 'lot_number' in reviewed.request ? reviewed.request.lot_number : '' };
    const outcome = await state.flow.submit({ request: fields, before: reviewed.context.transactions.length, shipments: reviewed.context.shipments.length }, () => 'plan' in reviewed ? read(getAPI().ship_bom({ ...reviewed.request, review_id: reviewed.review_id })) : read(getAPI().ship(fields)));
    if (outcome.kind === 'dropped') dropped('ship', fields);
    if (outcome.kind === 'done') {
      const result = outcome.value; state.context = result.context; state.completed = true;
      const text = `Shipped ${fields.quantity} × ${fields.part_number} to ${fields.recipient}. Shipment ${result.shipment_number}. ${'plan' in reviewed ? 'Parent stock unchanged; leaf consumption recorded in History.' : `Updated total stock: ${result.context.part.quantity}.`}`;
      bomReview = null;
      control<HTMLElement>('ship', 'result').innerHTML = `<div class="status success">${esc(text)} <button class="btn" data-another>Ship another</button> <button class="btn" data-shipment="${esc(result.shipment_number)}">Inspect shipment</button></div>`;
      lock('ship'); renderReview('ship');
      feedback('ship', 'Shipment complete. Use Ship another to begin the next entry.'); toast(text, `Shipment ${result.shipment_number} recorded.`); void changed();
    }
    if (outcome.kind === 'rejected' || outcome.kind === 'uncertain') failed('ship', fields, outcome.kind === 'uncertain', outcome.error);
    closeDialog();
    if (outcome.kind === 'rejected' && outcome.error instanceof RequestError && outcome.error.code === 'PLAN_CHANGED') await showChangedPlan(fields, outcome.error);
  }
  // Replaces the plain re-read of a rejection: the operator sees the new allocations, but must review them again.
  async function showChangedPlan({ lot_number: _lot, ...draft }: ShipmentRequest, rejection: RequestError) {
    const outcome = await states.ship.flow.read(() => read(getAPI().preview_bom_ship(draft)), true);
    if (outcome.kind === 'fresh') {
      bomReview = outcome.value; states.ship.context = bomReview.context; lock('ship'); renderReview('ship');
      feedback('ship', 'Allocation changed. Nothing was shipped. Updated allocations are shown below. Review shipment again to confirm the new plan.', true);
      return;
    }
    if (outcome.kind === 'failed') feedback('ship', `${message(rejection)} ${message(outcome.error)} Refresh availability and review again.`, true);
    void refresh('ship');
  }
  async function reconcile(mode: Mode) {
    const state = states[mode];
    if (isBusy(state.flow.state)) return;
    const records = control<HTMLElement>(mode, 'recovery').querySelector<HTMLElement>('.recovery-records')!;
    records.textContent = 'Reading authoritative stock and audit…';
    const outcome = await state.flow.reconcile(async sent => {
      const context = await read(getAPI().stock_context(sent.request.part_number));
      const details = mode === 'ship' ? await Promise.all(newShipments(context, sent).map(number => read(getAPI().shipment_detail(number)))) : [];
      return { context, details, before: sent.before };
    });
    if (outcome.kind === 'failed') records.textContent = `${message(outcome.error)} Completion remains uncertain. Read again before taking action.`;
    if (outcome.kind !== 'fresh') return;
    const { context, details, before } = outcome.value; state.context = context;
    const snapshots = details.map(s => `<h3>${esc(s.shipment_number)} component snapshots</h3>${s.consumed_components.map(c => `<div class="status">${esc(c.part_number)} · ${esc(c.lot_number)} · ${esc(c.location)} · Consumed ${c.quantity}</div>`).join('')}<button class="btn" data-shipment="${esc(s.shipment_number)}">Inspect shipment</button>`).join('');
    records.innerHTML = `${pair('Current total stock', context.part.quantity)}${reconciled(context.transactions, before, `<h3>Recent shipments for this part</h3>${context.shipments.slice(0, 10).map(s => `<div class="status">${esc(s.shipment_number)} · ${esc(s.timestamp)} · ${s.quantity} · ${esc(s.recipient)} · ${esc(s.carrier)} · ${esc(s.tracking_number)}</div>`).join('') || '<p>No shipments.</p>'}${snapshots}`)}`;
    renderReview(mode);
  }
  return {
    async open(mode: Mode, number?: string) {
      active = mode;
      const state = states[mode];
      state.flow.enter(!!number);
      closeDialog(); preview = null;
      if (isLocked(state.flow.state) || state.completed) return;
      if (number && value(mode, 'part_number') !== number) {
        const select = control<HTMLSelectElement>(mode, 'part_number');
        if (!Array.from(select.options).some(o => o.value === number)) select.insertAdjacentHTML('beforeend', `<option value="${esc(number)}">${esc(number)}</option>`);
        select.value = number; control<HTMLInputElement | HTMLSelectElement>(mode, 'lot_number').value = '';
      }
      await refresh(mode, !!number);
    },
    leave() { states[active].flow.leave(); closeDialog(); preview = null; },
    operatorChanged() { closeDialog(); preview = null; renderReview('receive'); renderReview('ship'); },
  };
}
