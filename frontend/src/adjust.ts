import { esc, message, pair, partOptions, setOptions } from './presentation';
import { allParts, read, type ready, type CountDraft, type CountReview, type CountSubmission, type StockContext } from './bridge';
import { isBusy, isLocked, isUncertain, recovery } from './mutationRecovery';

type API = Awaited<ReturnType<typeof ready>>;
const signed = (value: number) => `${value > 0 ? '+' : ''}${value}`;

// Adjust Count is self-contained: Python owns expected stock, the large-correction threshold and the ledger.
// `mutationRecovery.ts` keeps one request at a time and locks the form after an Uncertain outcome until Reconciliation.
export function adjustWorkflow(getAPI: () => API, operator: () => string, changed: () => Promise<void>, toast: (text: string, summary?: string) => void) {
  // `before` counts the Part's audit records at submission, so Reconciliation can show the newer ones.
  const flow = recovery<{ request: CountSubmission; before: number }>({ draw: lock, operator, reread: () => { void refresh(); }, explain: () => feedback('Verify the uncertain count correction before starting another.', true) });
  const blocked = () => isLocked(flow.state);
  let context: StockContext | null = null;
  let review: CountReview | null = null;
  let reviewing = false;
  let reviewTimer: ReturnType<typeof setTimeout> | undefined;
  let proposal: CountSubmission | null = null;
  let active = false;
  const control = <T extends HTMLElement>(name: string) => document.querySelector<T>(`#adjust-${name}`)!;
  const value = (name: string) => control<HTMLInputElement | HTMLSelectElement>(name).value;
  const dialog = () => document.querySelector<HTMLDialogElement>('#adjust-confirmation')!;
  const feedback = (text: string, error = false) => { const element = control<HTMLElement>('error'); element.textContent = text; element.className = error ? 'status error' : 'status'; };
  const field = (name: string, label: string, kind: 'select' | 'number' | 'text', full = false) => `<div class="field ${full ? 'full' : ''}"><label for="adjust-${name}">${label} <span class="required">*</span></label>${kind === 'select' ? `<select id="adjust-${name}" name="${name}" required><option value="">Select…</option></select>` : `<input id="adjust-${name}" name="${name}" required ${kind === 'number' ? 'type="number" min="0" max="2147483647" step="1"' : ''}>`}</div>`;
  document.querySelector('main')!.insertAdjacentHTML('beforeend', `<section id="adjust" hidden><div class="page-heading"><div><h1>Adjust count</h1><p>Reconcile a counted Lot total with the ledger. Every correction is recorded with its reason.</p></div><button class="btn" id="adjust-refresh" disabled>Refresh availability</button></div><div id="adjust-result" role="status" aria-live="polite"></div><div class="stock-layout"><form id="adjust-form" class="panel panel-body"><h2>Select Lot</h2><div class="form-grid">${field('part_number', 'Part', 'select', true)}${field('location', 'Location', 'select')}${field('lot_number', 'Lot', 'select')}</div><h2>Count</h2><div class="form-grid">${field('counted', 'Counted total', 'number')}${field('reason', 'Reason', 'text', true)}</div><p class="help">Enter the total physically counted in this Lot at this Location. Operator identity comes from the visible header.</p><div id="adjust-error" role="alert" aria-live="polite"></div><button id="adjust-submit" class="btn primary" disabled>Record count correction</button></form><div class="panel"><div class="panel-head"><h2>Expected and counted</h2></div><div id="adjust-review" class="panel-body">Select a part to read current inventory.</div><div id="adjust-recovery" class="panel-body" hidden></div></div></div></section>`);
  document.querySelector('#app')!.insertAdjacentHTML('afterend', `<dialog id="adjust-confirmation" aria-labelledby="adjust-confirm-title"><div class="dialog-heading"><h2 id="adjust-confirm-title">Confirm large count correction</h2><button id="adjust-cancel" class="btn">Cancel</button></div><div id="adjust-confirm-data" class="dialog-body"></div><div class="panel-body"><button id="adjust-confirm-submit" class="btn primary">Confirm count correction</button></div></dialog>`);
  const form = control<HTMLFormElement>('form');
  form.addEventListener('submit', event => { event.preventDefault(); void submit(); });
  // Not `change`: leaving a field to press the button would discard the review it submits.
  form.addEventListener('input', event => { if ((event.target as HTMLElement).id === 'adjust-reason') renderReview(); else scheduleReview(); });
  control<HTMLSelectElement>('part_number').addEventListener('change', () => { control<HTMLSelectElement>('lot_number').value = ''; void refresh(true); });
  control<HTMLSelectElement>('location').addEventListener('change', () => { control<HTMLSelectElement>('lot_number').value = ''; renderLots(); scheduleReview(); });
  control<HTMLButtonElement>('refresh').onclick = () => { void refresh(); };
  control<HTMLElement>('recovery').onclick = event => {
    const action = (event.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.recovery;
    if (action === 'read') void reconcile();
    if (action !== 'completed' && action !== 'absent') return;
    const decided = flow.decide(action);
    if (!decided) return;
    control<HTMLElement>('recovery').hidden = true;
    feedback(action === 'completed' ? 'Completion verified. Start another count when ready.' : 'You verified no matching correction. Review the preserved draft before submitting.');
    if (action === 'completed') {
      const s = decided.sent.request;
      const text = `Verified count correction of ${s.part_number} lot ${s.lot_number} at ${s.location}: expected ${s.expected}, counted ${s.counted}. Current total stock: ${context!.part.quantity}.`;
      control<HTMLElement>('result').innerHTML = `<div class="status success">${esc(text)}</div>`;
      clearEntry(); toast(text, `Count correction verified for ${s.part_number}.`); void changed();
    }
    scheduleReview();
  };
  document.querySelector<HTMLButtonElement>('#adjust-cancel')!.onclick = () => dialog().close();
  dialog().addEventListener('cancel', event => { if (isBusy(flow.state)) event.preventDefault(); });
  // A queued close event can arrive after the dialog has already reopened for a new review.
  dialog().addEventListener('close', () => { if (dialog().open) return; if (proposal) feedback('Count correction cancelled. Nothing was recorded.'); proposal = null; (isUncertain(flow.state) ? control<HTMLElement>('recovery').querySelector<HTMLButtonElement>('[data-recovery=read]') : control<HTMLButtonElement>('submit'))?.focus(); });
  document.querySelector<HTMLButtonElement>('#adjust-confirm-submit')!.onclick = () => { void confirm(); };

  const lots = () => context?.part.balances.filter(b => b.location === value('location')) ?? [];
  function draft(): CountDraft | null {
    const input = control<HTMLInputElement>('counted'); const counted = input.valueAsNumber;
    const part = value('part_number'), location = value('location'), lot = value('lot_number');
    if (!part || !location || !lot || !input.validity.valid || !Number.isSafeInteger(counted) || counted < 0) return null;
    return { part_number: part, location, lot_number: lot, counted };
  }
  function lock() {
    form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach(element => { element.disabled = blocked(); });
    control<HTMLButtonElement>('submit').disabled = blocked() || !context;
    control<HTMLButtonElement>('refresh').disabled = blocked();
  }
  function renderLots() {
    setOptions(control('lot_number'), '<option value="">Select a lot…</option>' + lots().map(b => `<option value="${esc(b.lot_number)}">${esc(b.lot_number)} · ${b.quantity} in system</option>`).join(''));
  }
  function scheduleReview() {
    clearTimeout(reviewTimer); review = null;
    const requested = draft();
    reviewing = !!requested && !!context && active && !blocked(); renderReview();
    if (!reviewing) return;
    const timer = reviewTimer = setTimeout(async () => {
      const outcome = await flow.read(() => read(getAPI().preview_count(requested!)));
      // An edit since then has scheduled its own review.
      if (timer !== reviewTimer || outcome.kind === 'dropped' || outcome.kind === 'locked') return;
      reviewing = false;
      if (outcome.kind === 'fresh') { review = outcome.value; context = review.context; }
      renderReview(outcome.kind === 'failed' ? message(outcome.error) : '');
    }, 150);
  }
  function renderReview(problem = '') {
    if (!context) { control<HTMLElement>('review').textContent = 'Select a part to read current inventory.'; return; }
    const selected = lots().find(b => b.lot_number === value('lot_number'));
    let figures = '<p class="help">Select a lot and enter the counted total to review the correction.</p>';
    if (problem) figures = `<div class="status error">${esc(problem)}</div>`;
    else if (reviewing) figures = '<p class="help">Reading the authoritative expected count…</p>';
    else if (review) {
      const trend = review.difference === 0 ? 'No change' : review.difference > 0 ? 'Increase' : 'Decrease';
      figures = `<div class="stock-impact"><div class="review-title">Count review</div><div class="review-row"><span>Expected in system</span><strong>${review.expected}</strong></div><div class="review-row"><span>Counted total</span><strong>${review.counted}</strong></div><div class="review-row total"><span>Difference</span><strong>${signed(review.difference)} · ${trend}</strong></div></div>${review.requires_confirmation ? '<span class="badge warn">Large correction — confirmation required</span>' : ''}<p class="help">Python validates the current count again at submission.</p>`;
    } else if (selected) figures = `<div class="stock-impact"><div class="review-title">Last read</div><div class="review-row"><span>Expected in system</span><strong>${selected.quantity}</strong></div></div><p class="help">Enter the counted total to review the correction.</p>`;
    control<HTMLElement>('review').innerHTML = `<div class="review-part">${esc(context.part.part_number)}</div><p class="description help">${esc(context.part.description)}</p>${pair('Location', value('location') || 'Select a location')}${pair('Lot', value('lot_number') || 'Select a lot')}${figures}${pair('Reason', value('reason') || 'Required')}${pair('Operator', operator() || 'Name required in header')}${!context.part.active ? '<div class="status">This part is inactive. Counts can still be corrected.</div>' : ''}`;
  }
  async function refresh(adoptLocation = false) {
    if (blocked()) return;
    // A review still waiting to be read would replace this read.
    clearTimeout(reviewTimer); context = null; lock();
    control<HTMLElement>('review').textContent = 'Reading current stock…';
    const unavailable = (error: unknown) => {
      feedback(`${message(error)} Use Refresh availability to try again.`, true); lock();
      control<HTMLElement>('review').textContent = 'Current availability is unavailable.';
    };
    const lists = await flow.read(() => Promise.all([allParts(getAPI()), read(getAPI().locations())]));
    if (lists.kind === 'failed') unavailable(lists.error);
    if (lists.kind !== 'fresh') return;
    const [parts, locations] = lists.value;
    setOptions(control('part_number'), partOptions(parts));
    const part = value('part_number');
    const location = value('location');
    control<HTMLSelectElement>('location').innerHTML = locations.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
    control<HTMLSelectElement>('location').value = locations.includes(location) ? location : locations[0] ?? '';
    if (part) {
      const stock = await flow.read(() => read(getAPI().stock_context(part)));
      if (stock.kind === 'failed') unavailable(stock.error);
      if (stock.kind !== 'fresh') return;
      context = stock.value;
      if (adoptLocation) control<HTMLSelectElement>('location').value = context.part.location;
    }
    renderLots(); lock(); scheduleReview();
  }
  function clearEntry() { control<HTMLInputElement>('counted').value = ''; control<HTMLInputElement>('reason').value = ''; }
  async function submit() {
    if (blocked() || !context) return;
    const requested = draft(); const name = operator().trim(); const reason = value('reason');
    if (!requested) { feedback('Select a lot and enter a whole-number counted total of 0 or more.', true); return; }
    if (!name) { feedback('Enter your operator name in the header before submitting.', true); return; }
    const shown = review; clearTimeout(reviewTimer); reviewing = false;
    feedback('Reading the current count…');
    const outcome = await flow.read(() => read(getAPI().preview_count(requested)), true);
    if (outcome.kind === 'dropped') {
      // Navigation also drops the read; then there is nothing left to say.
      const renamed = operator().trim() !== name;
      feedback(renamed ? 'Operator changed. Review the count again.' : '', renamed);
    }
    if (outcome.kind === 'failed') feedback(`${message(outcome.error)} No count correction was sent.`, true);
    if (outcome.kind !== 'fresh') return;
    review = outcome.value; context = review.context; renderLots(); renderReview(); lock();
    if (!shown || shown.expected !== review.expected || shown.counted !== review.counted) { feedback('Expected count refreshed. Check the review below, then submit again.', true); return; }
    const next = { ...requested, expected: review.expected, operator: name, reason, confirmed: false };
    if (review.requires_confirmation) {
      proposal = next;
      document.querySelector('#adjust-confirm-data')!.innerHTML = pair('Part', requested.part_number) + pair('Location / lot', `${requested.location} / ${requested.lot_number}`) + pair('Expected in system', review.expected) + pair('Counted total', review.counted) + pair('Difference', signed(review.difference)) + pair('Reason', reason) + pair('Operator', name) + '<p class="help">This is a large correction. Confirmation records a real count correction. Python rechecks the current count at submission.</p>';
      feedback('Large correction. Confirm or cancel.'); dialog().showModal();
    } else await send(next);
  }
  async function confirm() {
    if (!proposal) return;
    const request = { ...proposal, confirmed: true };
    proposal = null; dialog().close(); await send(request);
  }
  async function send(request: CountSubmission) {
    feedback('Recording count correction…'); control<HTMLElement>('result').textContent = '';
    const outcome = await flow.submit({ request, before: context!.transactions.length }, () => read(getAPI().adjust_count(request)));
    if (outcome.kind === 'locked') return;
    if (outcome.kind === 'dropped') { feedback('Operator changed. Review the count again.', true); return; }
    if (outcome.kind === 'done') {
      const result = outcome.value;
      context = result.context; renderLots();
      const text = `Corrected ${request.part_number} lot ${request.lot_number} at ${request.location} from ${request.expected} to ${request.counted} (${signed(result.difference)}). Updated total stock: ${result.context.part.quantity}.`;
      control<HTMLElement>('result').innerHTML = `<div class="status success">${esc(text)}</div>`;
      clearEntry(); feedback('Ready for the next count.'); toast(text, `Count corrected for ${request.part_number}.`); void changed();
    } else {
      const uncertain = outcome.kind === 'uncertain';
      feedback(message(outcome.error) + (uncertain ? ' Completion is uncertain. Do not repeat this entry. Read current audit records below and verify whether it completed.' : ' No count correction was recorded.'), true);
      if (uncertain) showRecovery(request);
    }
    // A rejected correction wrote nothing and is being re-read.
    if (outcome.kind !== 'rejected') { lock(); scheduleReview(); }
  }
  function showRecovery(s: CountSubmission) {
    const recovery = control<HTMLElement>('recovery'); recovery.hidden = false;
    recovery.innerHTML = `<h3>Verify uncertain count correction</h3>${pair('Submitted lot / location', `${s.lot_number} / ${s.location}`)}${pair('Expected / counted', `${s.expected} / ${s.counted}`)}${pair('Reason / operator', `${s.reason} / ${s.operator}`)}<button class="btn" data-recovery="read">Read current stock and audit</button><div class="recovery-records"></div>`;
  }
  async function reconcile() {
    if (isBusy(flow.state)) return;
    const records = control<HTMLElement>('recovery').querySelector<HTMLElement>('.recovery-records')!;
    records.textContent = 'Reading authoritative stock and audit…';
    const outcome = await flow.reconcile(({ request }) => read(getAPI().stock_context(request.part_number)));
    if (outcome.kind === 'failed') records.textContent = `${message(outcome.error)} Completion remains uncertain. Read again before taking action.`;
    if (outcome.kind !== 'fresh') return;
    const stock = context = outcome.value;
    const { request: submitted, before } = flow.state.sent!;
    const current = stock.part.balances.find(b => b.location === submitted.location && b.lot_number === submitted.lot_number)?.quantity ?? 0;
    const recent = stock.transactions.slice(0, Math.max(0, stock.transactions.length - before));
    records.innerHTML = `${pair('Current lot stock', current)}<h3>Audit records added since review</h3>${recent.length ? recent.map(tx => `<div class="status">${esc(tx.timestamp)} · ${esc(tx.tx_type)} · ${signed(tx.quantity_change)} · ${esc(tx.part_number)} · ${esc(tx.lot_number)} · ${esc(tx.location_from || tx.location_to)} · ${esc(tx.operator)} · ${esc(tx.reference)}</div>`).join('') : '<p>No new audit records were found.</p>'}<p class="help">Other operators may also have recorded stock. Compare the submitted entry with the records; a stock total alone cannot prove completion. No request is retried automatically.</p><button class="btn" data-recovery="completed">I verified completion</button> <button class="btn" data-recovery="absent">I verified it did not complete — unlock draft</button>`;
  }
  return {
    async open(number?: string) {
      active = true; flow.enter(!!number);
      if (dialog().open && !isBusy(flow.state)) dialog().close();
      if (blocked()) return;
      if (number && value('part_number') !== number) {
        const select = control<HTMLSelectElement>('part_number');
        if (!Array.from(select.options).some(o => o.value === number)) select.insertAdjacentHTML('beforeend', `<option value="${esc(number)}">${esc(number)}</option>`);
        select.value = number; control<HTMLSelectElement>('lot_number').value = '';
      }
      await refresh(!!number);
    },
    leave() { active = false; flow.leave(); clearTimeout(reviewTimer); reviewing = false; if (dialog().open && !isBusy(flow.state)) dialog().close(); },
    operatorChanged() { proposal = null; if (dialog().open && !isBusy(flow.state)) dialog().close(); renderReview(); },
  };
}
