// Browser side of the demo: plain fetch() calls to the Node.js API, and DOM rendering.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// tone: color of each design's outcome. 'good' = green, 'bad' = red, '' = neutral.
const SCENARIOS = [
  { id: 'mixed-feed',    tag: ['pro', 'PRO / CON'], title: 'Show all comments with names', desc: 'Three tables need a UNION ALL. One table needs a LEFT JOIN per kind.', tone: { separate: '', poly: '' } },
  { id: 'new-kind',      tag: ['pro', 'PRO'],       title: 'Add a 4th kind: seller',       desc: 'Separate: a new table. Polymorphic: one more label. (Rolled back.)', tone: { separate: '', poly: 'good' } },
  { id: 'orphan-insert', tag: ['con', 'CON'],       title: 'Comment on a missing product', desc: 'Insert a comment for product 99999, which does not exist.', tone: { separate: 'good', poly: 'bad' } },
  { id: 'delete-parent', tag: ['con', 'CON'],       title: 'Delete a product',             desc: 'Delete a product that still has comments.', tone: { separate: 'good', poly: 'bad' } },
  { id: 'race',          tag: ['con', 'CON'],       title: 'Two requests at once',         desc: 'A checks the product exists, B deletes it, then A inserts.', tone: { separate: 'good', poly: 'bad' } },
];

let type = 'product';
let state = null;
let seenIds = null;  // row ids already on screen, to flash new ones
let match = null;    // { type, id } rows to highlight after "Read its comments"

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
}

// ---------------------------------------------------------------- tabs
// The two design panels are shared: move them into whichever tab is open.
function showTab(name) {
  document.querySelectorAll('[role="tab"]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== 'tab-' + name));
  const tab = $('#tab-' + name);
  tab.querySelector('.slot-d1')?.append($('#d1'));   // the trade-offs tab has no panels
  tab.querySelector('.slot-d2')?.append($('#d2'));
  setOutcome(null);
}

// The short result of a scenario, shown in each design's header. null = hide.
function setOutcome(verdict, tone = {}) {
  for (const [panel, key] of [['#d1', 'separate'], ['#d2', 'poly']]) {
    const el = $(panel + ' .outcome');
    el.hidden = !verdict;
    el.className = 'outcome ' + (tone[key] ?? '');
    el.textContent = verdict?.[key] ?? '';
  }
}
document.querySelectorAll('[role="tab"]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// Each design panel switches between its tables and its own queries.
function setView(panel, view) {
  panel.querySelectorAll('.switch button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === view));
  panel.querySelectorAll('.view').forEach((v) => (v.hidden = v.dataset.view !== view));
}
document.querySelectorAll('.panel .switch').forEach((sw) => sw.addEventListener('click', (e) => {
  if (e.target.dataset.view) setView(sw.closest('.panel'), e.target.dataset.view);
}));

// ---------------------------------------------------------------- rendering
function entryHtml(e) {
  const actor = `<span class="actor ${esc(e.actor.split(' ')[0])}">${esc(e.actor || '·')}</span>`;
  if (e.note) return `<div class="entry note">${actor}${esc(e.note)}</div>`;
  const params = e.params?.length ? `   -- params: ${esc(JSON.stringify(e.params))}` : '';
  const res = e.ok
    ? `<span class="res ok">✓ ${e.rowCount == null ? 'done' : e.rowCount + ' row(s)'} · ${e.ms} ms</span>`
    : `<span class="res err">✗ ${esc(e.error.code)} ${esc(e.error.message)}</span>`;
  return `<div class="entry">${actor}${res}<pre>${esc(e.sql)}${params}</pre></div>`;
}

// title: first line. entries: the SQL. Each design panel gets only its own queries,
// plus unlabeled ones (shared setup like BEGIN).
function renderLog(title, entries) {
  const head = `<div class="entry note title">▶ ${esc(title)}</div>`;
  for (const [id, actor] of [['#log-d1', 'SEPARATE'], ['#log-d2', 'POLY']]) {
    const mine = entries.filter((e) => e.actor.startsWith(actor) || e.actor === '' || e.actor === 'API');
    $(id).innerHTML = head + (mine.length ? mine.map(entryHtml).join('') : '<div class="entry note">No queries for this design.</div>');
    $(id).scrollTop = 0;
  }
}

function renderParents() {
  const rows = state.parents[type];
  const prev = $('#parent').value;
  $('#parent').innerHTML = rows.map((r) => `<option value="${r.id}">${type} ${r.id}: ${esc(r.label)}</option>`).join('');
  if (rows.some((r) => String(r.id) === prev)) $('#parent').value = prev;
  document.querySelectorAll('#types button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.type === type));
  $('#hint-type').textContent = type;
}

function renderTables() {
  const isNew = (key) => seenIds && !seenIds.has(key);
  const rowClass = (key, kind, parentId, orphan) =>
    orphan ? 'orphan'
    : match && match.type === kind && String(match.id) === String(parentId) ? 'match'
    : isNew(key) ? 'fresh' : '';

  // Design 1: one table per kind
  for (const kind of ['product', 'post', 'video']) {
    const rows = state.separate.filter((r) => r.kind === kind);
    $('#t-' + kind).innerHTML =
      `<tr><th>id</th><th class="key">${kind}_id <span class="fk yes">FK</span></th><th>body</th></tr>` +
      (rows.length ? rows.map((c) => `<tr class="${rowClass(kind + c.id, kind, c.parent_id, false)}">
          <td>${c.id}</td><td>${c.parent_id}</td><td>${esc(c.body)}</td></tr>`).join('')
        : '<tr class="empty-row"><td colspan="3">empty</td></tr>');
  }

  // Design 2: the polymorphic table
  $('#t-poly').innerHTML =
    `<tr><th>id</th><th class="key">commentable_type</th><th class="key">commentable_id <span class="fk no">NO FK</span></th><th>body</th><th>points at</th></tr>` +
    state.polymorphic.map((c) => {
      const orphan = c.parent_name === null;
      return `<tr class="${rowClass('p' + c.id, c.commentable_type, c.commentable_id, orphan)}">
        <td>${c.id}</td>
        <td><span class="chip ${esc(c.commentable_type)}">${esc(c.commentable_type)}</span></td>
        <td>${c.commentable_id}</td>
        <td>${esc(c.body)}</td>
        <td>${orphan ? '⚠ missing: orphan' : esc(c.parent_name)}</td></tr>`;
    }).join('');

  seenIds = new Set([
    ...state.polymorphic.map((c) => 'p' + c.id),
    ...state.separate.map((c) => c.kind + c.id),
  ]);
}

async function refresh() {
  state = (await api('GET', '/api/state')).data;
  renderParents();
  renderTables();
}

// ---------------------------------------------------------------- actions
async function busy(fn) {
  document.querySelectorAll('button').forEach((b) => (b.disabled = true));
  try { await fn(); } catch (e) { renderLog('Error: ' + e.message, []); }
  finally {
    document.querySelectorAll('button').forEach((b) => (b.disabled = false));
    await refresh();
  }
}

$('#types').addEventListener('click', (e) => {
  if (!e.target.dataset.type) return;
  type = e.target.dataset.type;
  renderParents();
});

// Post a comment -> POST /api/:type/:id/comments
$('#post').addEventListener('click', () => busy(async () => {
  const id = $('#parent').value;
  const url = `/api/${type}/${id}/comments`;
  const { status, data } = await api('POST', url, { body: $('#body').value });
  match = null;
  renderLog(`POST ${url} → ${status}${data.error ? ' ' + data.error : ''}`, data.log ?? []);
}));

// Read comments -> GET /api/:type/:id/comments (matching rows get highlighted)
$('#read').addEventListener('click', () => busy(async () => {
  const id = $('#parent').value;
  const url = `/api/${type}/${id}/comments`;
  const { status, data } = await api('GET', url);
  match = { type, id };
  renderLog(`GET ${url} → ${status} · ${data.separate?.length ?? 0} comment(s) in each design`, data.log ?? []);
}));

$('#reset').addEventListener('click', () => busy(async () => {
  await api('POST', '/api/reset');
  seenIds = null; match = null;
  setOutcome(null);
  renderLog('Reset: schema.sql + seed.sql re-applied', []);
}));

async function runScenario(s) {
  document.querySelectorAll('.scen').forEach((b) => b.setAttribute('aria-current', b.dataset.run === s.id));
  const { data } = await api('POST', `/api/scenarios/${s.id}`);
  match = null;
  renderLog(data.title ?? data.error, data.log ?? []);
  setOutcome(data.verdict, s.tone);
}

$('#scenarios').innerHTML = SCENARIOS.map((s) => `
  <button class="scen" data-run="${s.id}" id="${s.id}">
    <span class="tag ${s.tag[0]}">${s.tag[1]}</span>
    <b>${esc(s.title)}</b>
    <small>${esc(s.desc)}</small>
  </button>`).join('');
$('#scenarios').addEventListener('click', (e) => {
  const s = SCENARIOS.find((x) => x.id === e.target.closest('.scen')?.dataset.run);
  if (s) busy(() => runScenario(s));
});

// Slides link here as index.html#race etc.: open the pros & cons tab and run it.
function fromHash() {
  const s = SCENARIOS.find((x) => '#' + x.id === location.hash);
  if (!s) return;
  showTab('pros');
  busy(() => runScenario(s));
}

showTab('comment');
refresh().then(fromHash);
window.addEventListener('hashchange', fromHash);
