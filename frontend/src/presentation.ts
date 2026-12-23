import type { Activity } from './bridge';
export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const status = (text: string, error = false) => `<div class="status ${error ? 'error' : ''}" role="${error ? 'alert' : 'status'}">${esc(text)}</div>`;
export const message = (error: unknown, fallback = 'Unable to complete the request.') => error instanceof Error ? error.message : fallback;
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
export const pair = (label: string, value: unknown) => `<div class="detail-pair"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
export const optionalPair = (label: string, value: unknown) => pair(label, value || '—');
export const partOptions = (parts: { part_number: string; description: string; active: boolean }[]) => '<option value="">Select a part…</option>' + parts.map(p => `<option value="${esc(p.part_number)}">${esc(p.part_number)} · ${esc(p.description)}${p.active ? '' : ' (inactive)'}</option>`).join('');
export const lotOptions = (lots: { lot_number: string; quantity: number }[]) => '<option value="">Select an available lot…</option>' + lots.map(b => `<option value="${esc(b.lot_number)}">${esc(b.lot_number)} · ${b.quantity} available</option>`).join('');
// Replaces the options and keeps the selection, marked unavailable when it is no longer offered.
export function setOptions(select: HTMLSelectElement, options: string) {
  const saved = select.value;
  select.innerHTML = options; select.value = saved;
  if (select.value === saved) return;
  select.insertAdjacentHTML('beforeend', `<option value="${esc(saved)}">${esc(saved)} · unavailable</option>`);
  select.value = saved;
}
// The records added since `before` of them existed; lists are newest first.
export const newest = <T>(records: T[], before: number) => records.slice(0, Math.max(0, records.length - before));
// Why a submitted stock entry did not complete.
export const unfinished = (error: unknown, uncertain: boolean) => message(error) + (uncertain ? ' Completion is uncertain. Do not repeat this entry. Read current audit records below and verify whether it completed.' : '');
export const readRecords = '<button class="btn" data-recovery="read">Read current stock and audit</button><div class="recovery-records"></div>';
// What Reconciliation shows for a stock entry: the newer audit records, then the operator's decision.
export function reconciled(transactions: Activity[], before: number, more = '') {
  const rows = newest(transactions, before).map(tx => `<div class="status">${esc([tx.timestamp, tx.tx_type, (tx.quantity_change > 0 ? '+' : '') + tx.quantity_change, tx.lot_number, [tx.location_from, tx.location_to].filter(Boolean).join(' → '), tx.operator, tx.reference, tx.notes].filter(Boolean).join(' · '))}</div>`).join('');
  return `<h3>Audit records added since review</h3>${rows || '<p>No new audit records were found.</p>'}${more}<p class="help">Other operators may also have recorded stock. Compare the submitted entry with the records; stock totals alone cannot prove completion. No request is retried automatically.</p><button class="btn" data-recovery="completed">I verified completion</button> <button class="btn" data-recovery="absent">I verified it did not complete — unlock draft</button>`;
}
// While a stock change is uncertain, every other page says so: a second change could count the same stock twice.
// `what` names the change, or is false once it is decided. styles.css hides the line on its own page.
export function warnElsewhere(page: string, what: string | false) {
  const shown = document.querySelector(`[data-uncertain=${page}]`);
  if (!what) shown?.remove();
  else if (!shown) $('#uncertain').insertAdjacentHTML('beforeend', `<div class="alert error" data-uncertain="${page}"><span>Uncertain ${esc(what)}. Verify it before changing this stock.</span><button class="btn small" data-page="${page}">Open ${page}</button></div>`);
}
