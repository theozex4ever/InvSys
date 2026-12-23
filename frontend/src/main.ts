import { $, esc, status, message } from './presentation';
import { isLocked, isUncertain, recovery } from './mutationRecovery';
import './styles.css';
import { bomWorkflow } from './bom';
import { historyWorkflow } from './history';
import { settingsWorkflow } from './settings';
import { importWorkflow } from './imports';
import { stockWorkflows } from './stock';
import { bomExploreWorkflow } from './bom-explore';
import { adjustWorkflow } from './adjust';
import { partEditor } from './partEdit';
import { moveWorkflow } from './move';
import { Boxes, LayoutDashboard, Package, Moon, Sun, Plus, X, RefreshCw, ArrowDownToLine, ArrowUpFromLine, ArrowRight, ArrowLeftRight, TriangleAlert, Search as SearchIcon, Check, History, ListTree, Network, Settings, ClipboardCheck } from 'lucide';
import { expected, ready, read, RequestError, type Search, type Part, type PartDetail, type Dashboard } from './bridge';

const icons = { boxes: Boxes, 'layout-dashboard': LayoutDashboard, package: Package, moon: Moon, sun: Sun, plus: Plus, x: X, 'refresh-cw': RefreshCw, 'arrow-down-to-line': ArrowDownToLine, 'arrow-up-from-line': ArrowUpFromLine, 'arrow-right': ArrowRight, 'arrow-left-right': ArrowLeftRight, 'triangle-alert': TriangleAlert, search: SearchIcon, check: Check, history: History, 'list-tree': ListTree, network: Network, settings: Settings, 'clipboard-check': ClipboardCheck };
// Lucide's shapes as inline SVG: its createIcons() would rescan the document after every render.
const icon = (name: keyof typeof icons) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name].map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${value}"`).join(' ')}/>`).join('')}</svg>`;
const badges = (part: Part) => `<span class="badge ${part.active ? 'good' : 'neutral'}">${part.active ? 'Active' : 'Inactive'}</span> ${part.low_stock ? `<span class="badge warn">${part.quantity === 0 ? 'Low stock · No stock' : 'Low stock'}</span>` : ''}`;
const search: Search = { query: '', status: 'all', low_stock: false, sort: 'part_number', descending: false };
let api: Awaited<ReturnType<typeof ready>>;
type Page = 'dashboard' | 'parts' | 'bom' | 'bom-explore' | 'receive' | 'ship' | 'move' | 'adjust' | 'history' | 'settings';
let page: Page = 'dashboard';
let searchVersion = 0;
// Rendering every Part of a large catalog exhausts the web view: show one page of the result.
const PAGE = 100;
let catalog: Part[] = [];
let partsPage = 0;
const pageCount = () => Math.max(1, Math.ceil(catalog.length / PAGE));
const pageText = () => `Page ${partsPage + 1} of ${pageCount()}`;
let dashboardVersion = 0;
let detailVersion = 0;
let selected = '';
let currentPart: PartDetail | null = null;
let returnFocus: HTMLElement | null = null;
let drawerScroll = { x: 0, y: 0 };
let createReturnFocus: HTMLElement | null = null;
let theme: 'light' | 'dark' = 'light';

$('#app').innerHTML = `<div class="app-shell"><aside class="sidebar" aria-label="Main navigation">
<div class="brand"><div class="brand-mark">${icon('boxes')}</div><div><strong>INVSYS</strong><small>INVENTORY CONTROL</small></div></div>
<nav><button class="nav-button active" data-page="dashboard" aria-label="Dashboard" aria-current="page">${icon('layout-dashboard')}<span>Dashboard</span></button><div class="nav-group eyebrow">Catalog</div><button class="nav-button" data-page="parts" aria-label="Parts">${icon('package')}<span>Parts</span></button><button class="nav-button" data-page="bom" aria-label="BOM">${icon('list-tree')}<span>BOM</span></button><button class="nav-button" data-page="bom-explore" aria-label="BOM explorer">${icon('network')}<span>BOM explorer</span></button><div class="nav-group eyebrow">Stock</div><button class="nav-button" data-page="receive" aria-label="Receive stock">${icon('arrow-down-to-line')}<span>Receive</span></button><button class="nav-button" data-page="ship" aria-label="Ship stock">${icon('arrow-up-from-line')}<span>Ship</span></button><button class="nav-button" data-page="move" aria-label="Move stock">${icon('arrow-left-right')}<span>Move</span></button><button class="nav-button" data-page="adjust" aria-label="Adjust count">${icon('clipboard-check')}<span>Adjust</span></button><button class="nav-button" data-page="history" aria-label="History">${icon('history')}<span>History</span></button><div class="nav-group eyebrow">System</div><button class="nav-button" data-page="settings" aria-label="Settings">${icon('settings')}<span>Settings</span></button></nav>

<div class="sidebar-bottom"><button id="theme" class="nav-button" disabled aria-label="Switch to dark mode">${icon('moon')}<span>Dark mode</span></button><div class="local-status">STORED ON THIS DEVICE</div></div></aside>
<div class="workspace"><header class="topbar"><div class="breadcrumb">Workspace / <strong id="page-name">Dashboard</strong></div>
<div class="header-actions"><button id="global-search" class="global-search">${icon('search')}Search parts <kbd>Ctrl K</kbd></button><form id="operator-form" class="operator"><div><label for="operator">Operator</label><input id="operator" name="operator" placeholder="Your name" disabled></div><button id="save-operator" class="btn small" disabled>Save</button></form></div></header>
<div id="notice" role="status" aria-live="polite"></div><div id="uncertain" role="status" aria-live="polite"></div><main>
<section id="dashboard"><div class="page-heading"><div><h1>Dashboard</h1><p>Attention first. Current inventory, at a glance.</p></div><button class="btn refresh" disabled>${icon('refresh-cw')}Refresh</button></div><div id="dashboard-data">${status('Connecting to the desktop…')}</div></section>
<section id="parts" hidden><div class="page-heading"><div><h1>Parts</h1><p>Search the catalog and inspect stock by location and lot.</p></div><button id="add-part" class="btn primary" disabled>${icon('plus')}New part</button></div>
<div class="panel"><div class="toolbar"><label class="search-input"><span class="sr-only">Search by number or description</span><input id="query" placeholder="Search number or description"></label>
<label>Status <select id="filter-status" class="select-input"><option value="all">All parts</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label><label><input id="filter-low" type="checkbox">Low stock only</label>
<label>Sort <select id="sort" class="select-input"><option value="part_number">Part number</option><option value="description">Description</option><option value="quantity">Stock</option><option value="minimum_quantity">Minimum</option></select></label><label><input id="descending" type="checkbox">Descending</label><button id="clear" class="btn small">Clear filters</button><button class="btn small refresh" disabled>Refresh</button></div><div id="filter-state" class="filter-chips" role="status"></div><div id="parts-data">${status('Connecting to the desktop…')}</div></div></section>
</main></div></div>
<dialog id="drawer" class="drawer" aria-labelledby="drawer-title"><div class="dialog-heading"><h2 id="drawer-title">Part details</h2><button id="close-drawer" class="icon-btn" aria-label="Close part details">${icon('x')}</button></div><div id="drawer-data"></div></dialog>
<dialog id="create-dialog" aria-labelledby="create-title"><div class="dialog-heading"><h2 id="create-title">New part</h2><button id="close-create" class="icon-btn" aria-label="Close new part">${icon('x')}</button></div><form id="new-part" class="dialog-body"><div class="form-grid">
<div class="field"><label for="number">Part number <span class="required">*</span></label><input id="number" name="part_number" required></div>
<div class="field"><label for="minimum">Minimum quantity <span class="required">*</span></label><input id="minimum" name="minimum_quantity" type="number" min="0" max="2147483647" step="1" value="0" required></div>
<div class="field full"><label for="description">Description <span class="required">*</span></label><input id="description" name="description" required></div>
<div class="field full"><label for="location">Default location <span class="required">*</span></label><select id="location" name="location" required></select></div></div>
<div id="create-error" role="alert"></div><button id="create-submit" class="btn primary">Create part</button></form></dialog>`;
const history = historyWorkflow(() => api);
const bomExplore = bomExploreWorkflow(() => api, part => { navigate('history', false); void history.open(part); $('#history-query').focus(); });
const bom = bomWorkflow(() => api);
const settings = settingsWorkflow(() => api);
// Imports change catalog fields, Stock ledger rows or BOM definitions; refresh every page showing them.
// BOM, BOM explorer and Ship re-read their definitions and availability whenever they are opened.
// Strict loads reject unless they render current data, so import recovery keeps its lock.
const importChanged = async () => {
  await Promise.all([loadParts(true), loadDashboard(true), history.load(undefined, true), settings.open()]);
  if (currentPart) {
    currentPart = await read(api.part_detail(currentPart.part_number));
    $('#drawer-data').innerHTML = detailHTML(currentPart);
  }
};
const imports = (['parts', 'inventory', 'bom'] as const).map(kind => importWorkflow(() => api, () => $<HTMLInputElement>('#operator').value, importChanged, kind));
const stockChanged = async () => { await Promise.all([loadParts(), loadDashboard(), history.load()]); };
const stockToast = (text: string, summary?: string) => { notice(text); const element = document.createElement('div'); element.className = 'stock-toast'; element.setAttribute('role', 'status'); element.innerHTML = `${icon('check')}<span>${esc(summary ?? text)}</span>`; document.body.append(element); setTimeout(() => element.remove(), 5000); };
const stock = stockWorkflows(() => api, () => $<HTMLInputElement>('#operator').value, stockChanged, stockToast);
const move = moveWorkflow(() => api, () => $<HTMLInputElement>('#operator').value, stockChanged, stockToast);

const editor = partEditor(() => api, { show: part => { currentPart = part; $('#drawer-data').innerHTML = detailHTML(part); $('#drawer-data').querySelector<HTMLElement>('[data-edit]')?.focus(); }, refresh: async () => { await Promise.all([loadParts(), loadDashboard()]); }, notice });

const adjust = adjustWorkflow(() => api, () => $<HTMLInputElement>('#operator').value, stockChanged, stockToast);

// Native dialog focus can otherwise escape into the Qt browser chrome on Tab.
for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog')) {
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]')).filter(element => element.getClientRects().length > 0);
    const first = controls[0]; const last = controls.at(-1);
    if (!first) { event.preventDefault(); return; }
    if (!dialog.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
      event.preventDefault(); (event.shiftKey ? last : first)?.focus();
    }
  });
}

// Ctrl+1–9 destinations, in the numbering operators already use.
const destinations: Page[] = ['dashboard', 'parts', 'bom', 'receive', 'ship', 'move', 'history', 'settings', 'adjust'];
// Shortcut navigation focuses each page's primary input.
const primaryInputs: Partial<Record<Page, string>> = { dashboard: '#dashboard-data .attention-row [data-part]', parts: '#query', bom: '#bom-parent', receive: '#receive-part_number', ship: '#ship-part_number', move: '#move-part_number', adjust: '#adjust-part_number', history: '#history-query' };
destinations.forEach((name, index) => {
  const button = $(`.nav-button[data-page="${name}"]`);
  button.setAttribute('aria-keyshortcuts', `Control+${index + 1} Meta+${index + 1}`);
  button.insertAdjacentHTML('beforeend', `<kbd class="nav-key" aria-hidden="true">Ctrl ${index + 1}</kbd>`);
});
function focusPrimary(target: Page) {
  const selector = primaryInputs[target];
  const input = selector ? document.querySelector<HTMLInputElement>(selector) : null;
  if (input && !input.disabled && input.getClientRects().length) { input.focus(); return; }
  // Locked or empty pages fall back to the heading so the page change is announced.
  const heading = $(`#${target} h1`); heading.tabIndex = -1; heading.focus();
}
async function jump(target: Page) {
  await navigate(target);
  // Like the original shortcuts, land on the primary input once the page has loaded.
  if (page === target && !document.querySelector('dialog[open]')) focusPrimary(target);
}

function notice(text: string, error = false) {
  $('#notice').textContent = text;
  $('#notice').className = error ? 'alert error' : 'alert success';
}
function navigate(next: Page, refresh = true): Promise<unknown> {
  // A queued dialog close must not restore focus after navigation has moved it.
  createReturnFocus = null;
  if (page === 'history' && page !== next) history.leave();
  if (page === 'bom-explore' && page !== next) bomExplore.leave();
  if (page === 'bom' && page !== next) bom.leave();
  if ((page === 'receive' || page === 'ship') && page !== next) stock.leave();
  if (page === 'adjust' && page !== next) adjust.leave();
  if (page === 'move' && page !== next) move.leave();
  page = next; $('#uncertain').dataset.at = next;
  for (const name of ['dashboard', 'parts', 'bom', 'bom-explore', 'receive', 'ship', 'move', 'adjust', 'history', 'settings']) $(`#${name}`).hidden = name !== next;
  $('#page-name').textContent = next === 'bom' ? 'BOM' : next === 'bom-explore' ? 'BOM explorer' : next.charAt(0).toUpperCase() + next.slice(1);
  document.querySelectorAll<HTMLElement>('[data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === next);
    if (button.dataset.page === next) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  if (!api || !refresh) return Promise.resolve();
  return next === 'receive' || next === 'ship' ? stock.open(next) : next === 'adjust' ? adjust.open() : next === 'bom' ? bom.open() : next === 'settings' ? settings.open() : next === 'move' ? move.open() : next === 'history' ? history.open() : next === 'bom-explore' ? Promise.resolve(bomExplore.open()) : next === 'dashboard' ? loadDashboard() : loadParts();
}
async function loadDashboard(strict = false) {
  const version = ++dashboardVersion;
  $('#dashboard-data').innerHTML = status('Loading current dashboard…');
  try {
    const data: Dashboard = await read(api.dashboard());
    if (version !== dashboardVersion) { if (strict) throw new Error('Another refresh started while reconciling. Check the outcome again.'); return; }
    $('#dashboard-data').innerHTML = `<div class="dashboard-grid"><div class="panel"><div class="panel-head"><div class="attention-heading"><span class="icon-tile">${icon('triangle-alert')}</span><div><h2>Needs attention</h2><p>Active parts at or below their minimum stock.</p></div></div><span class="badge warn">${data.low_stock.length} low</span></div>
${data.low_stock.length ? data.low_stock.slice(0, 5).map(p => `<div class="attention-row"><div><button class="part-id" data-part="${esc(p.part_number)}">${esc(p.part_number)}</button><div class="part-description description">${esc(p.description)}</div></div><div><div class="stock-meter"><strong>${p.quantity}</strong> / ${p.minimum_quantity} min</div><div class="meter" aria-hidden="true"><span style="width:${Math.min(100, p.minimum_quantity > 0 ? p.quantity / p.minimum_quantity * 100 : 0)}%"></span></div>${p.quantity === 0 ? '<span class="stock-label">No stock</span>' : ''}</div><button class="icon-btn" data-stock="receive" data-number="${esc(p.part_number)}" aria-label="Receive ${esc(p.part_number)}">${icon('arrow-right')}</button></div>`).join('') : status('No low-stock parts.')}<div class="table-footer"><button class="text-link" data-low-stock>View all low-stock parts ${icon('arrow-right')}</button></div></div>
<div class="panel"><div class="panel-head"><h2>Quick actions</h2></div><div class="panel-body"><div class="quick-actions"><button class="action-tile" data-page="receive">${icon('arrow-down-to-line')}<strong>Receive stock</strong><small>Record incoming inventory</small></button><button class="action-tile" data-page="ship">${icon('arrow-up-from-line')}<strong>Ship stock</strong><small>Review lots and send</small></button><button class="action-tile" data-page="move">${icon('arrow-left-right')}<strong>Move stock</strong><small>Transfer a lot between locations</small></button><button class="action-tile" data-new>${icon('plus')}<strong>Create a part</strong><small>Add to your catalog</small></button></div><p class="help migration-note">CSV exports and Parts, Inventory receipt and BOM CSV imports are in Settings.</p></div></div></div>
<div class="stats dashboard-stats"><div class="panel stat"><div class="stat-title">Active parts ${icon('package')}</div><div class="stat-value">${data.active_parts}</div><div class="stat-foot">In your catalog</div></div><button class="panel stat stat-button warning" data-low-stock aria-label="View low-stock parts"><span class="stat-title">Low-stock parts ${icon('triangle-alert')}</span><span class="stat-value">${data.low_stock.length}</span><span class="stat-foot">At or below minimum · View parts</span></button><div class="panel stat"><div class="stat-title">Recorded shipments ${icon('arrow-up-from-line')}</div><div class="stat-value">${data.shipment_count}</div><div class="stat-foot">Tracked in History</div></div></div>
<div class="panel activity-panel"><div class="panel-head"><h2>Recent activity</h2><button class="text-link" data-page="history">View History ${icon('arrow-right')}</button></div>${data.activity.length ? data.activity.map(tx => `<div class="activity-item ${tx.tx_type === 'RECEIVE' ? 'receive' : tx.tx_type.startsWith('SHIP') ? 'ship' : 'other'}"><span class="icon-tile">${icon(tx.tx_type === 'RECEIVE' ? 'arrow-down-to-line' : tx.tx_type.startsWith('SHIP') ? 'arrow-up-from-line' : 'arrow-left-right')}</span><div><button class="text-link" data-history-id="${tx.transaction_id}">${esc(tx.part_number)} · ${tx.quantity_change > 0 ? '+' : ''}${tx.quantity_change}</button><p>${esc(tx.tx_type)} · ${esc(tx.operator)} · Lot ${esc(tx.lot_number || '—')} · ${esc(tx.location_from || tx.location_to)}</p></div><time>${esc(tx.timestamp)}</time></div>`).join('') : status('No inventory activity yet.')}</div>`;
  } catch (error) { if (version === dashboardVersion) $('#dashboard-data').innerHTML = status(message(error), true); if (strict) throw error; }
}
function renderParts() {
  $('#parts-data').innerHTML = catalog.length ? `<div class="table-wrap"><table><thead><tr><th>Part</th><th>Description</th><th class="num">Stock</th><th class="num">Minimum</th><th>State</th></tr></thead><tbody>${catalog.slice(partsPage * PAGE, (partsPage + 1) * PAGE).map(p => `<tr ${selected === p.part_number ? 'class="selected"' : ''}><td><button class="part-id" data-part="${esc(p.part_number)}">${esc(p.part_number)}</button></td><td class="description">${esc(p.description)}</td><td class="num">${p.quantity}</td><td class="num">${p.minimum_quantity}</td><td>${badges(p)}</td></tr>`).join('')}</tbody></table></div><div class="table-footer">${catalog.length} parts · ${pageText()}<div><button class="btn small" data-pg="${partsPage - 1}" ${partsPage ? '' : 'disabled'}>Previous</button> <button class="btn small" data-pg="${partsPage + 1}" ${(partsPage + 1) * PAGE >= catalog.length ? 'disabled' : ''}>Next</button></div></div>` : status('No parts match these filters. Clear filters or create a part.');
}
async function loadParts(strict = false) {
  const version = ++searchVersion;
  $('#filter-state').textContent = `Status: ${search.status} · ${search.low_stock ? 'Low stock only' : 'All stock levels'} · Search: ${search.query || 'Any'} · Sort: ${search.sort.replaceAll('_', ' ')} ${search.descending ? 'descending' : 'ascending'}`;
  $('#parts-data').innerHTML = status('Loading parts…');
  try {
    const parts = await read(api.search_parts({ ...search }));
    if (version !== searchVersion) { if (strict) throw new Error('Another refresh started while reconciling. Check the outcome again.'); return; }
    if (isUncertain(creation.state) && !$<HTMLDialogElement>('#create-dialog').open) await reconcileCreation();
    if (version !== searchVersion) { if (strict) throw new Error('Another refresh started while reconciling. Check the outcome again.'); return; }
    catalog = parts; partsPage = Math.min(partsPage, pageCount() - 1); renderParts();
  } catch (error) { if (version === searchVersion) $('#parts-data').innerHTML = status(message(error), true); if (strict) throw error; }
}
// Create Part: what is sent is its number. The form always shows why it is locked, so nothing needs explaining on entry.
const creation = recovery<string>({ draw: lockCreate, reread: () => { void loadParts(); }, explain: () => {} });
// Entries stay disabled during a submission and, if its outcome is uncertain, until the operator decides.
function lockCreate() {
  $<HTMLFormElement>('#new-part').querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, #create-submit').forEach(field => { field.disabled = isLocked(creation.state); });
  $<HTMLButtonElement>('#close-create').disabled = submitting();
}
const submitting = () => creation.state.phase === 'submitting';
// Reads the submitted Part, then waits for the operator's explicit decision.
// A failed read withdraws any earlier decision and keeps the form locked.
async function reconcileCreation() {
  $('#create-error').innerHTML = status('Completion is uncertain. Refresh the catalog to read the current part. Your entries are preserved and locked.', true);
  const outcome = await creation.reconcile(number => read(api.part_detail(number)).catch(expected('NOT_FOUND')));
  if (outcome.kind !== 'fresh') return;
  const created = !(outcome.value instanceof RequestError), number = creation.state.sent;
  const text = created ? `${number} was created.` : `${number} was not created. Your preserved entries can be corrected and submitted.`;
  notice(`${text} Open New part to confirm the outcome.`);
  $('#create-error').innerHTML = `${status(text)}<button type="button" class="btn" data-create-decision="${created ? 'created' : 'absent'}">${created ? 'Accept created part' : 'Allow resubmission'}</button>`;
}
$('#create-error').onclick = event => {
  const decision = (event.target as HTMLElement).closest<HTMLElement>('[data-create-decision]')?.dataset.createDecision;
  const decided = decision && creation.decide(decision);
  if (!decided) return;
  $('#create-error').textContent = '';
  if (decided.verdict === 'absent') { $('#number').focus(); return; }
  $<HTMLFormElement>('#new-part').reset(); $<HTMLDialogElement>('#create-dialog').close();
  void openPart(decided.sent, $('#add-part'));
};
function detailHTML(part: PartDetail) {
  return `<div class="dialog-body"><div class="review-part">${esc(part.part_number)}</div><p class="description">${esc(part.description)}</p><p style="margin-top:16px">${badges(part)}</p>
${[['Total stock', part.quantity], ['Minimum quantity', part.minimum_quantity], ['Default location', part.location]].map(([label, value]) => `<div class="detail-pair"><span>${label}</span><strong>${esc(value)}</strong></div>`).join('')}
<h3>Stock by location</h3>${Object.entries(part.location_balances).map(([location, qty]) => `<div class="detail-pair"><span>${esc(location)}</span><strong>${qty}</strong></div>`).join('') || status('No locations.')}
<h3>Lot balances</h3>${part.balances.length ? `<div class="table-wrap"><table><thead><tr><th>Lot</th><th>Location</th><th class="num">Stock</th></tr></thead><tbody>${part.balances.map(b => `<tr><td>${esc(b.lot_number)}</td><td>${esc(b.location)}</td><td class="num">${b.quantity}</td></tr>`).join('')}</tbody></table></div>` : status('No lots received yet.')}
<div class="stock-context-actions"><button class="btn primary" data-stock="receive" data-number="${esc(part.part_number)}">Receive stock</button> <button class="btn" data-stock="ship" data-number="${esc(part.part_number)}">Ship stock</button> <button class="btn" data-stock="move" data-number="${esc(part.part_number)}">Move stock</button> <button class="btn" data-adjust="${esc(part.part_number)}">Adjust count</button> <button class="btn" data-part-history="${esc(part.part_number)}">View History</button></div><div class="stock-context-actions"><button class="btn" data-edit="${esc(part.part_number)}">Edit part</button> <button class="btn" data-active="${part.active ? 'off' : 'on'}" data-number="${esc(part.part_number)}">${part.active ? 'Deactivate part' : 'Reactivate part'}</button></div></div>`;
}
async function openPart(number: string, focus: HTMLElement | null = document.activeElement as HTMLElement) {
  selected = number;
  returnFocus = focus;
  document.querySelectorAll('#parts-data tr').forEach(row => row.classList.toggle('selected', row.querySelector<HTMLElement>('[data-part]')?.dataset.part === number));
  const version = ++detailVersion;
  $('#drawer-data').innerHTML = status('Loading part…');
  if (!$<HTMLDialogElement>('#drawer').open) { editor.reset(); drawerScroll = { x: scrollX, y: scrollY }; $<HTMLDialogElement>('#drawer').showModal(); }
  try { const part = await read(api.part_detail(number)); if (version === detailVersion) { currentPart = part; $('#drawer-data').innerHTML = detailHTML(part); } }
  catch (error) { if (version === detailVersion) $('#drawer-data').innerHTML = `${status(message(error), true)}<button id="retry-detail" class="btn">Retry</button>`; }
}
function restoreFocus() {
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  else Array.from(document.querySelectorAll<HTMLElement>('[data-part]')).find(b => b.dataset.part === selected && b.getClientRects().length > 0)?.focus({ preventScroll: true });
}
function openCreate(trigger: HTMLElement = document.activeElement as HTMLElement) {
  if (!api) return;
  createReturnFocus = trigger;
  $<HTMLDialogElement>('#create-dialog').showModal();
  $<HTMLInputElement>('#number').focus();
}
// The close event is queued and can arrive after a contextual action has navigated
// away and back; only an ordinary close returns focus and scroll to the catalog.
let leftDrawer = false;
const leaveDrawer = () => { leftDrawer = true; $<HTMLDialogElement>('#drawer').close(); };
$<HTMLDialogElement>('#drawer').addEventListener('close', () => {
  const left = leftDrawer; leftDrawer = false;
  // It can also arrive after the drawer has reopened: dropping that Part's read would leave it loading forever.
  if ($<HTMLDialogElement>('#drawer').open) return;
  ++detailVersion; editor.reset();
  if (!left) { restoreFocus(); window.scrollTo(drawerScroll.x, drawerScroll.y); }
});
$('#close-drawer').onclick = async () => { if (await editor.mayClose()) $<HTMLDialogElement>('#drawer').close(); };
$<HTMLDialogElement>('#drawer').addEventListener('cancel', event => { if (editor.active()) { event.preventDefault(); $('#close-drawer').click(); } });
$('#add-part').onclick = () => openCreate($('#add-part'));
$<HTMLDialogElement>('#create-dialog').addEventListener('close', () => { createReturnFocus?.focus({ preventScroll: true }); });
$('#close-create').onclick = () => { if (!submitting()) $<HTMLDialogElement>('#create-dialog').close(); };
$<HTMLDialogElement>('#create-dialog').addEventListener('cancel', event => { if (submitting()) event.preventDefault(); });
document.addEventListener('click', event => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('button');
  if (!target) return;
  if (target.dataset.historyId && api) { void history.inspect(Number(target.dataset.historyId), target); }
  if (target.dataset.shipment && api) { void history.inspect(target.dataset.shipment, target); }
  if (target.dataset.page) navigate(target.dataset.page as Page);
  if (target.dataset.part && api) void openPart(target.dataset.part, target);
  const mode = target.dataset.adjust ? 'adjust' : target.dataset.stock as 'receive' | 'ship' | 'move' | undefined;
  if (mode && api) {
    const number = target.dataset.adjust ?? target.dataset.number;
    if (target.closest('#drawer-data')) leaveDrawer();
    navigate(mode, false); void (mode === 'move' ? move.open(number) : mode === 'adjust' ? adjust.open(number) : stock.open(mode, number));
  }
  if (target.hasAttribute('data-new')) openCreate(target);
  if (target.hasAttribute('data-low-stock')) {
    search.query = ''; search.status = 'all'; search.low_stock = true;
    $<HTMLInputElement>('#query').value = ''; $<HTMLSelectElement>('#filter-status').value = 'all';
    $<HTMLInputElement>('#filter-low').checked = true; partsPage = 0; navigate('parts');
  }
  if (target.classList.contains('refresh') && api) void (page === 'dashboard' ? loadDashboard() : loadParts());
});
$('#parts-data').addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-pg]');
  if (!button) return;
  const target = Number(button.dataset.pg), forward = target > partsPage;
  partsPage = target; renderParts();
  // The pager is rebuilt: keep focus on the same direction, or on the other button at either end.
  Array.from($('#parts-data').querySelectorAll<HTMLButtonElement>('[data-pg]:not(:disabled)')).at(forward ? -1 : 0)?.focus();
  notice(pageText());
});
$('#drawer-data').onclick = event => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('button');
  if (target?.id === 'retry-detail') void openPart(selected, returnFocus);
  if (target?.dataset.edit) void editor.edit(currentPart!);
  if (target?.dataset.active) void editor.setActive(currentPart!, target.dataset.active === 'on');
  if (target?.dataset.partHistory && api) {
    leaveDrawer(); navigate('history', false);
    void history.open(target.dataset.partHistory);
    $('#history-query').focus();
  }
};
$('#operator').addEventListener('input', () => { stock.operatorChanged(); move.operatorChanged(); adjust.operatorChanged(); imports.forEach(item => item.operatorChanged()); });
// Select the kept query so typing replaces it.
$('#global-search').onclick = () => { navigate('parts'); $('#query').focus(); $<HTMLInputElement>('#query').select(); };
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
  if (event.key.toLowerCase() === 'k') { event.preventDefault(); $('#global-search').click(); return; }
  // Synthetic native key events may lack a physical code; fall back to the typed digit.
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : '');
  if (!digit || event.shiftKey) return;
  event.preventDefault();
  if (api) void jump(destinations[Number(digit) - 1]!);
});
let debounce: ReturnType<typeof setTimeout>;
$('#query').addEventListener('input', () => {
  partsPage = 0; search.query = $<HTMLInputElement>('#query').value; ++searchVersion;
  clearTimeout(debounce); debounce = setTimeout(() => { if (api) void loadParts(); }, 150);
});
for (const id of ['filter-status', 'filter-low', 'sort', 'descending']) {
  $(`#${id}`).addEventListener('change', () => {
    partsPage = 0; search.status = $<HTMLSelectElement>('#filter-status').value as Search['status'];
    search.low_stock = $<HTMLInputElement>('#filter-low').checked;
    search.sort = $<HTMLSelectElement>('#sort').value as Search['sort'];
    search.descending = $<HTMLInputElement>('#descending').checked;
    if (api) void loadParts();
  });
}
$('#clear').onclick = () => {
  partsPage = 0; Object.assign(search, { query: '', status: 'all', low_stock: false, sort: 'part_number', descending: false });
  $<HTMLInputElement>('#query').value = ''; $<HTMLSelectElement>('#filter-status').value = 'all';
  $<HTMLInputElement>('#filter-low').checked = false; $<HTMLSelectElement>('#sort').value = 'part_number';
  $<HTMLInputElement>('#descending').checked = false;
  if (api) void loadParts();
};
$('#operator-form').addEventListener('submit', async event => {
  event.preventDefault(); if ($<HTMLButtonElement>('#save-operator').disabled) return;
  $<HTMLButtonElement>('#save-operator').disabled = true;
  try { const preferences = await read(api.save_operator($<HTMLInputElement>('#operator').value)); $<HTMLInputElement>('#operator').value = preferences.operator; notice('Operator saved.'); }
  catch (error) { notice(message(error), true); }
  finally { $<HTMLButtonElement>('#save-operator').disabled = false; }
});
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  $('#theme').innerHTML = `${icon(theme === 'light' ? 'moon' : 'sun')}<span>${theme === 'light' ? 'Dark' : 'Light'} mode</span>`;
  $('#theme').setAttribute('aria-label', `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`);
}
$('#theme').onclick = async () => {
  $<HTMLButtonElement>('#theme').disabled = true;
  try { const preferences = await read(api.save_theme(theme === 'light' ? 'dark' : 'light')); theme = preferences.theme; applyTheme(); }
  catch (error) { notice(message(error), true); }
  finally { $<HTMLButtonElement>('#theme').disabled = false; }
};
$('#new-part').addEventListener('submit', async event => {
  event.preventDefault(); if (isLocked(creation.state)) return;
  $('#create-error').textContent = '';
  const form = $<HTMLFormElement>('#new-part');
  const fields = new FormData(form), number = String(fields.get('part_number'));
  const outcome = await creation.submit(number, () => read(api.create_part({ part_number: number, description: String(fields.get('description')), minimum_quantity: Number(fields.get('minimum_quantity')), location: String(fields.get('location')) })));
  if (outcome.kind === 'rejected' || outcome.kind === 'uncertain') $('#create-error').innerHTML = status(message(outcome.error) + (outcome.kind === 'uncertain' ? ' Completion is uncertain. Close this form and refresh the catalog to read the current part. Your entries are preserved and locked.' : ''), true);
  if (outcome.kind !== 'done') return;
  const part = outcome.value;
  form.reset(); $<HTMLDialogElement>('#create-dialog').close();
  notice(`Created ${part.part_number}.`);
  await Promise.all([loadParts(), loadDashboard()]);
  navigate('parts', false);
  await openPart(part.part_number, $('#add-part'));
});
async function start() {
  try {
    api = await ready();
    const [preferences, locations] = await Promise.all([read(api.preferences()), read(api.locations())]);
    $<HTMLInputElement>('#operator').value = preferences.operator;
    theme = preferences.theme; applyTheme();
    $('#location').innerHTML = locations.map(l => `<option ${l === 'Stock' ? 'selected' : ''}>${esc(l)}</option>`).join('');
    document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button[disabled], input[disabled]').forEach(control => { control.disabled = false; });
    await Promise.all([loadDashboard(), loadParts(), history.load()]);
    if (page === 'receive' || page === 'ship') await stock.open(page);
    if (page === 'settings') await settings.open();
  } catch (error) {
    notice(message(error), true);
    $('#dashboard-data').innerHTML = status(message(error), true);
    $('#parts-data').innerHTML = status(message(error), true);
    $('#notice').insertAdjacentHTML('beforeend', ' <button id="reconnect" class="btn small">Reconnect</button>');
    $('#reconnect').onclick = () => { $('#notice').textContent = ''; void start(); };
  }
}
void start();
