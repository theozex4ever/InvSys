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
