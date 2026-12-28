/* ==========================================================================
   Bookreel — one screen, a real shelf.
   Books come from the folder scan, from GitHub/Drive, or are added by name
   ("manual"). Every book can carry real cover artwork; the spine colour is
   sampled from that artwork in the browser and saved back to the server.
   ========================================================================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const PALETTE = [
  { c1: '#8c2f39', c2: '#5b1d24', c3: '#3a1114', ink: '#f6e7c9' },
  { c1: '#2f5d50', c2: '#1d3f36', c3: '#102620', ink: '#eaf3e2' },
  { c1: '#2b3f6b', c2: '#1b2a4a', c3: '#111c33', ink: '#e8edf8' },
  { c1: '#c8892a', c2: '#956217', c3: '#5e3d0e', ink: '#2a1a05' },
  { c1: '#3f6f7d', c2: '#284a56', c3: '#152e37', ink: '#eaf6f8' },
  { c1: '#5b3a63', c2: '#3d2645', c3: '#26162c', ink: '#f3e9f7' },
  { c1: '#b4593a', c2: '#843c25', c3: '#522415', ink: '#fdeee5' },
  { c1: '#4a5d6b', c2: '#2f3d48', c3: '#1b242b', ink: '#e9f0f4' },
  { c1: '#d8cbb2', c2: '#b8a888', c3: '#8b7b5c', ink: '#241d10' },
  { c1: '#26313a', c2: '#161e24', c3: '#0b1114', ink: '#e2ecf2' },
  { c1: '#7a8450', c2: '#565e35', c3: '#343a1f', ink: '#f4f6e4' },
  { c1: '#96305c', c2: '#6b1f41', c3: '#421227', ink: '#fbe8f1' },
];

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const state = {
  books: [],
  cfg: null,
  doc: { profile: { name: 'reader' }, shelf: {}, diary: [], lists: [] },
  filter: 'all',
  sort: 'title',
  query: '',
  currentId: null,
  ai: {},
  aiLoading: false,
  panel: null,
  busy: false,
};

/* ───────────────────────────── small utilities ───────────────────────────── */

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return { r: parseInt(v.slice(0, 2), 16), g: parseInt(v.slice(2, 4), 16), b: parseInt(v.slice(4, 6), 16) };
}
const rgbToHex = (r, g, b) => '#' + [r, g, b].map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')).join('');

function shade(hex, amount) {
  // amount < 0 darkens, > 0 lightens
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => (amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  return rgbToHex(f(r), f(g), f(b));
}

function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** The three spine tones + ink for a book (sampled colour, else palette). */
function spineVars(book) {
  if (book.spine && /^#[0-9a-f]{6}$/i.test(book.spine)) {
    let base = book.spine.toLowerCase();
    // artwork that is almost black or almost white still has to read as a spine
    const lum = luminance(base);
    if (lum < 0.18) base = shade(base, 0.34);
    else if (lum > 0.88) base = shade(base, -0.3);
    return {
      sp1: shade(base, 0.16),
      sp2: base,
      sp3: shade(base, -0.4),
      ink: luminance(base) > 0.62 ? '#221a10' : '#f7f1e6',
    };
  }
  const p = PALETTE[(book.color ?? hash(book.id)) % PALETTE.length];
  return { sp1: p.c1, sp2: p.c2, sp3: p.c3, ink: p.ink };
}

function varsFor(book) {
  const s = spineVars(book);
  return `--sp1:${s.sp1};--sp2:${s.sp2};--sp3:${s.sp3};--ink-c:${s.ink}`;
}

function paletteOf(book) {
  return PALETTE[(book.color ?? hash(book.id)) % PALETTE.length];
}

/* ───────────────────────────── api ───────────────────────────── */

async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

function toast(msg, bad = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ───────────────────────────── state helpers ───────────────────────────── */

const shelfEntry = (id) => state.doc.shelf[id] || null;
const statusOf = (id) => (shelfEntry(id) ? shelfEntry(id).status : 'unlogged');
const ratingOf = (id) => (shelfEntry(id) ? shelfEntry(id).rating || 0 : 0);
const bookById = (id) => state.books.find((b) => b.id === id) || null;

function ratingWord(r) {
  if (!r) return 'Not rated';
  const v = r / 2;
  return (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)) + ' ★';
}

function starsHTML(rating, cls = '') {
  let html = `<span class="stars ${cls}">`;
  for (let i = 1; i <= 5; i++) {
    const full = rating >= i * 2;
    const half = !full && rating >= i * 2 - 1;
    html += `<span class="st ${full ? 'full' : half ? 'half' : ''}">
      <svg viewBox="0 0 24 24"><path class="bg" d="M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.06 6.05L12 17.1l-5.41 2.85 1.06-6.05L3.2 9.65l6.1-.85z"/>
      <path class="fg" d="M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.06 6.05L12 17.1l-5.41 2.85 1.06-6.05L3.2 9.65l6.1-.85z"/></svg></span>`;
  }
  return html + '</span>';
}

function shortDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function fmtBytes(n) {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/* ───────────────────────────── boot ───────────────────────────── */

async function boot() {
  try {
    const [cfg, lib, doc] = await Promise.all([api('/config'), api('/library'), api('/state')]);
    state.cfg = cfg;
    state.books = lib.books || [];
    state.doc = doc;
    if (lib.error) toast(lib.error, true);
  } catch (e) {
    toast(e.message, true);
  }
  renderAll();
  wireEvents();
  syncColors();
  // first run against a folder of plain files: nudge towards the cover fetcher
  if (state.books.length && !state.books.some((b) => b.cover) && state.cfg && !state.cfg.withCovers) {
    setTimeout(() => toast('Tip: Settings → “Fetch missing covers” gives every spine its real artwork and colour'), 1400);
  }
}

async function refresh() {
  try {
    const [lib, doc, cfg] = await Promise.all([api('/library'), api('/state'), api('/config')]);
    state.books = lib.books || [];
    state.doc = doc;
    state.cfg = cfg;
    renderAll();
    if (state.panel) renderPanel(state.panel);
    if (state.currentId && !$('#book-scrim').hidden) paintBook(state.currentId);
  } catch (e) { toast(e.message, true); }
}

function renderAll() {
  renderHud();
  renderRoom();
  const shown = visibleBooks().length > 0;
  const empty = $('#empty-state');
  empty.hidden = shown;
  if (!shown) {
    // "nothing matches your search" is not the same message as "you own no books"
    const searching = !!state.query.trim() || state.filter !== 'all';
    const ownsBooks = state.books.length > 0;
    const narrowed = searching && ownsBooks;
    $('#empty-title').textContent = narrowed
      ? (state.query.trim() ? `Nothing matched “${state.query.trim()}”` : 'Nothing on this shelf yet')
      : 'The shelf is empty';
    $('#empty-text').textContent = narrowed
      ? 'Try fewer words, a different spelling, or add the book by name.'
      : 'Add a book by name and it arrives with its cover, its colour and a description — or point Bookreel at your documents folder.';
    $('#empty-add').hidden = narrowed;
    $('#empty-clear').hidden = !narrowed;
    $('[data-panel="settings"]', empty).hidden = narrowed;
  }
}

/* ───────────────────────────── the shelf ───────────────────────────── */

function visibleBooks() {
  let list = [...state.books];
  const q = state.query.trim().toLowerCase();
  if (q) list = list.filter((b) => `${b.title} ${b.author} ${b.subtitle}`.toLowerCase().includes(q));
  if (state.filter !== 'all') {
    list = list.filter((b) => {
      const s = statusOf(b.id);
      return state.filter === 'unlogged' ? s === 'unlogged' : s === state.filter;
    });
  }
  switch (state.sort) {
    case 'author': list.sort((a, b) => (a.author || 'zzz').localeCompare(b.author || 'zzz')); break;
    case 'rating': list.sort((a, b) => ratingOf(b.id) - ratingOf(a.id)); break;
    case 'recent': {
      const last = (id) => { const e = state.doc.diary.find((d) => d.bookId === id); return e ? e.createdAt : 0; };
      list.sort((a, b) => last(b.id) - last(a.id)); break;
    }
    case 'thick': list.sort((a, b) => pagesOf(b) - pagesOf(a)); break;
    case 'colour': list.sort((a, b) => spineVars(a).sp2.localeCompare(spineVars(b).sp2)); break;
    case 'shuffle': list.sort(() => Math.random() - 0.5); break;
    default: list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }
  return list;
}

function pagesOf(book) {
  const n = parseInt(book.pages, 10);
  if (Number.isFinite(n) && n > 0) return clamp(n, 60, 1400);
  if (book.size) return clamp(120 + book.size / 9000, 90, 900);
  return 300;
}

/** Build the bookcase so the shelves are actually full, like a real library. */
function renderRoom() {
  const caseEl = $('#case');
  const lib = $('#library');
  const books = visibleBooks();
  caseEl.innerHTML = '';
  if (!books.length) return;

  const W = lib.clientWidth || window.innerWidth;
  const H = lib.clientHeight || window.innerHeight - 58;
  const caseW = Math.min(W - 56, 1340);

  const frameH = 26 + 16;          // top board + base
  const hudH = 44;
  const availH = H - frameH - hudH - 26;

  const minSpine = 22;
  const targetSpine = caseW < 520 ? 34 : 52;   // aim for readable spines per row
  const gap = 2;
  const inset = 46;                             // room for the case's side posts
  const usableW = caseW - inset;
  const maxPerRow = Math.max(3, Math.floor((usableW + gap) / (targetSpine + gap)));
  const rows = Math.max(1, Math.ceil(books.length / maxPerRow));
  const perRow = Math.ceil(books.length / rows);
  const slotH = availH / rows;
  const bookH = Math.round(clamp((slotH - 15 - 22) * 0.94, 130, 580));
  const d = Math.round(bookH * 0.63);

  const top = document.createElement('div');
  top.className = 'case-top';
  caseEl.appendChild(top);

  for (let i = 0; i < books.length; i += perRow) {
    const rowBooks = books.slice(i, i + perRow);
    const unit = document.createElement('div');
    unit.className = 'shelf-unit';
    unit.style.setProperty('--row-h', `${bookH + 22}px`);

    const back = document.createElement('div');
    back.className = 'shelf-back';

    const row = document.createElement('div');
    row.className = 'row';

    // spine widths: a blend of "every book gets the same slot" and "thicker books get
    // more room", then nudged until the row is exactly as wide as the case
    const n = rowBooks.length;
    const weights = rowBooks.map((b) => Math.pow(pagesOf(b), 0.62));
    const totalW = weights.reduce((a, w) => a + w, 0) || 1;
    const usable = usableW - (n - 1) * gap;
    let widths = weights.map((w) => usable * (0.5 / n + 0.5 * (w / totalW)));
    for (let pass = 0; pass < 4; pass++) {
      let deficit = 0;
      let flex = 0;
      widths.forEach((w) => { if (w < minSpine) { deficit += minSpine - w; } else { flex += w; } });
      if (deficit <= 0.01 || flex <= 0) break;
      widths = widths.map((w) => (w < minSpine ? minSpine : w - deficit * (w / flex)));
    }
    widths = widths.map((w) => Math.max(minSpine, Math.round(w)));
    let residual = Math.round(usable) - widths.reduce((a, w) => a + w, 0);
    while (residual !== 0) {
      const step = residual > 0 ? 1 : -1;
      const idx = widths.indexOf(step > 0 ? Math.min(...widths) : Math.max(...widths));
      if (widths[idx] + step < minSpine) break;
      widths[idx] += step;
      residual -= step;
    }

    rowBooks.forEach((book, idx) => row.appendChild(bookEl(book, widths[idx], bookH, d)));

    const plank = document.createElement('div');
    plank.className = 'plank';
    plank.innerHTML = '<div class="plank-top"></div>';

    unit.append(back, row, plank);
    caseEl.appendChild(unit);
  }

  const base = document.createElement('div');
  base.className = 'case-base';
  caseEl.appendChild(base);
}

function spineAuthor(author) {
  const a = (author || '').trim();
  if (!a) return '';
  if (a.length <= 16) return a;
  const parts = a.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return a;
  const last = parts[parts.length - 1];
  // "Ursula K. Le Guin" -> "Le Guin", "Michel de Montaigne" -> "Montaigne"
  return last.length <= 4 && parts.length > 2 ? `${parts[parts.length - 2]} ${last}` : last;
}

function bookHeight(book, h) {
  let x = 0;
  for (const ch of String(book.id)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.round(h * (0.91 + (x % 10) / 110));
}

function bookEl(book, w, h, d) {
  h = bookHeight(book, h);
  const vars = varsFor(book);
  const fs = Math.round(clamp(w * 0.24 + 6, 11, 23));
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'book';
  el.dataset.id = book.id;
  el.dataset.status = statusOf(book.id);
  el.style.cssText = `${vars};--w:${w}px;--h:${h}px;--d:${d}px;--fs:${fs}px;--ry:0deg`;
  el.setAttribute('aria-label', `${book.title}${book.author ? ' by ' + book.author : ''}`);

  const art = book.cover
    ? `<img class="art" src="${esc(book.cover)}" alt="" loading="lazy" />
       <div class="art-shade"></div>`
    : '';
  const rating = ratingOf(book.id);
  const liked = shelfEntry(book.id)?.liked;

  el.innerHTML = `
    <span class="face spine">
      <span class="spine-title">${esc(book.title)}</span>
      <span class="spine-author">${esc(spineAuthor(book.author))}</span>
    </span>
    <span class="face cover ${book.cover ? 'has-art' : ''}">
      ${art}
      <span class="cover-text">
        <em>${esc(book.author || '&nbsp;')}</em>
        <b>${esc(book.title)}</b>
      </span>
    </span>
    <span class="face pages"></span>
    <span class="face topedge"></span>
    <span class="cap">${esc(book.title)}${liked ? ' <span class="liked-mark">♥</span>' : ''}
      <small>${esc(book.author || 'unknown')}${rating ? ' · ' + ratingWord(rating) : ''}</small></span>`;

  el.addEventListener('click', () => openBook(book.id));
  return el;
}

function renderHud() {
  const shelf = Object.values(state.doc.shelf);
  const read = shelf.filter((e) => e.status === 'read').length;
  const reading = shelf.filter((e) => e.status === 'reading').length;
  const withArt = state.books.filter((b) => b.cover).length;
  const total = state.books.length;
  $('#hud-left').innerHTML = `
    <span><span class="dot"></span> <b>${visibleBooks().length}</b> on the shelf</span>
    <span><b>${read}</b> read</span>
    <span><b>${reading}</b> reading</span>
    <span><b>${state.doc.diary.length}</b> logged</span>
    <span class="hud-covers"><b>${withArt}/${total}</b> with covers</span>`;
  $('#hud-right').textContent = state.cfg?.llm?.configured
    ? `${state.cfg.llm.provider} clerk · drag to look around`
    : 'drag to look around · click a spine to open it';
}

/* ───────────────────────────── cover colour sampling ───────────────────────────── */

function dominantColor(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const W = 44;
        const H = Math.max(24, Math.round((W * img.height) / (img.width || 1)));
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, W, H);
        const data = ctx.getImageData(0, 0, W, H).data;

        // bucket by 4-bit colour, weight saturated mid-tones, ignore paper/ink
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 200) continue;
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const sat = (mx - mn) / 255;
          if (lum > 0.95 || lum < 0.05) continue;
          if (sat < 0.08 && lum > 0.78) continue;
          const key = `${r >> 4},${g >> 4},${b >> 4}`;
          const weight = sat * 2.2 + (1 - Math.abs(lum - 0.45)) * 0.9;
          const cur = buckets.get(key) || { r: 0, g: 0, b: 0, w: 0, n: 0 };
          cur.r += r; cur.g += g; cur.b += b; cur.w += weight; cur.n += 1;
          buckets.set(key, cur);
        }
        let best = null;
        for (const v of buckets.values()) if (!best || v.w > best.w) best = v;
        resolve(best && best.n ? rgbToHex(best.r / best.n, best.g / best.n, best.b / best.n) : null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Sample + persist the spine colour for every book that has art but no colour. */
async function syncColors() {
  const todo = state.books.filter((b) => b.cover && !b.spine);
  for (const book of todo) {
    const color = await dominantColor(book.cover);
    if (!color) continue;
    book.spine = color;
    const el = document.querySelector(`.book[data-id="${book.id}"]`);
    if (el) {
      const sv = spineVars(book);
      el.style.setProperty('--sp1', sv.sp1);
      el.style.setProperty('--sp2', sv.sp2);
      el.style.setProperty('--sp3', sv.sp3);
      el.style.setProperty('--ink-c', sv.ink);
    } else {
      renderRoom();
    }
    try { await api(`/books/${book.id}/spine`, { method: 'POST', body: { color } }); } catch { /* offline is fine */ }
  }
}

/* ───────────────────────────── book modal ───────────────────────────── */

function paintBook(id) {
  const book = bookById(id);
  if (!book) { closeAll(); return; }
  state.currentId = id;
  const s = spineVars(book);

  const cover = $('#bm-cover');
  cover.style.cssText = `${varsFor(book)}`;
  cover.innerHTML = `
    <span class="spine-strip"></span>
    ${book.cover
      ? `<img class="art" src="${esc(book.cover)}" alt="${esc(book.title)} cover" /><div class="art-shade"></div>`
      : `<div class="fallback"><em>${esc(book.author || 'unknown author')}</em><b>${esc(book.title)}</b></div>`}`;

  $('#bm-title').textContent = book.title;
  $('#bm-subtitle').textContent = book.subtitle || '';
  $('#bm-author').textContent = book.author || 'Unknown author';

  const status = statusOf(id);
  const e = shelfEntry(id) || { rating: 0, liked: false };
  const meta = [];
  if (status !== 'unlogged') meta.push(`<span class="tag ${status === 'read' ? 'green' : status === 'reading' ? 'blue' : 'orange'}">${status === 'read' ? 'Read' : status === 'reading' ? 'Reading' : 'To read'}</span>`);
  if (e.rating) meta.push(`<span class="tag">${ratingWord(e.rating)}</span>`);
  if (book.year) meta.push(`<span class="tag">${esc(book.year)}</span>`);
  if (book.pages) meta.push(`<span class="tag">${esc(book.pages)} pp</span>`);
  if (book.source === 'manual') meta.push(`<span class="tag purple">added by you</span>`);
  else if (book.format) meta.push(`<span class="tag">${esc(book.format.toUpperCase())}</span>`);
  (book.genres || []).slice(0, 4).forEach((g) => meta.push(`<span class="tag blue">${esc(g)}</span>`));
  meta.push(`<span class="tag" style="border-color:${esc(s.sp2)};color:${esc(s.sp2)}">spine ${esc(s.sp2)}</span>`);
  $('#bm-meta').innerHTML = meta.join('');

  const desc = $('#bm-desc');
  desc.textContent = book.description || 'No description yet — write one in Edit, or let the clerk describe it.';
  desc.classList.toggle('empty', !book.description);

  $('#bm-file').innerHTML = book.manual
    ? `<b>No file</b> · added by name`
    : `<b>${esc(book.fileName)}</b><br>${book.relPath !== book.fileName ? esc(book.relPath) + '<br>' : ''}${fmtBytes(book.size)}`;

  $('#bm-cover-tools').innerHTML = `
    <button class="btn btn-ghost sm" id="bm-find-cover">${book.cover ? 'New cover' : 'Find cover'}</button>
    ${book.cover ? '<button class="btn btn-ghost sm" id="bm-drop-cover">Remove art</button>' : ''}`;
  $('#bm-find-cover').onclick = () => findCover(id);
  const drop = $('#bm-drop-cover');
  if (drop) drop.onclick = async () => {
    try {
      await api(`/books/${id}`, { method: 'PATCH', body: { cover: '', spine: '' } });
      await refresh();
      toast('Cover removed');
    } catch (err) { toast(err.message, true); }
  };

  renderStarsInteractive(e.rating || 0);
  $('#bm-like').classList.toggle('on', !!e.liked);
  $('#bm-liked').checked = !!e.liked;
  $('#bm-reread').checked = false;
  $('#bm-review').value = '';
  $('#bm-date').value = new Date().toISOString().slice(0, 10);
  $('#bm-log-form').hidden = true;
  $('#bm-edit-form').hidden = true;

  const statuses = [['read', 'Read'], ['reading', 'Reading'], ['tbr', 'To read']];
  $('#bm-status').innerHTML = statuses.map(([k, label]) =>
    `<button class="status-btn ${k} ${status === k ? 'on' : ''}" data-status="${k}">${label}</button>`).join('') +
    (status !== 'unlogged' ? '<button class="status-btn" data-status="none">Remove</button>' : '');

  const open = $('#bm-open');
  if (book.manual || !book.link) {
    open.style.display = 'none';
  } else {
    open.style.display = '';
    open.href = book.link;
    open.target = /^https?:/.test(book.link) ? '_blank' : '_self';
  }
  $('#bm-delete').classList.remove('btn-armed');
  $('#bm-delete').textContent = 'Delete';

  // edit form defaults
  $('#ed-title').value = book.title || '';
  $('#ed-author').value = book.author || '';
  $('#ed-subtitle').value = book.subtitle || '';
  $('#ed-year').value = book.year || '';
  $('#ed-pages').value = book.pages || '';
  $('#ed-genres').value = (book.genres || []).join(', ');
  $('#ed-desc').value = book.description || '';
  $('#ed-cover').value = '';
  $('#ed-spine').value = s.sp2;

  // clerk cache
  $('#bm-ai-out').innerHTML = '';
  if (state.ai[id]) renderAiCard(state.ai[id]);

  // excerpt
  $('#bm-excerpt-wrap').hidden = true;
  $('#bm-excerpt').hidden = true;
  $('#bm-excerpt').textContent = '';
  $('#bm-excerpt-toggle').textContent = 'Read the opening pages →';
  if (!book.manual && ['txt', 'md', 'markdown', 'html', 'rtf', 'fb2'].includes((book.format || '').toLowerCase())) {
    $('#bm-excerpt-wrap').hidden = false;
  }
}

function openBook(id) {
  $$('.book.is-open').forEach((b) => b.classList.remove('is-open'));
  const spine = document.querySelector(`.book[data-id="${id}"]`);
  if (spine) spine.classList.add('is-open');
  paintBook(id);
  openScrim('#book-scrim');
}

async function findCover(id) {
  toast('Looking for artwork…');
  try {
    await api(`/books/${id}/cover`, { method: 'POST', body: {} });
    await refresh();
    await syncColors();
    toast('Cover attached');
  } catch (e) {
    toast(e.message, true);
  }
}

function renderStarsInteractive(rating) {
  const wrap = $('#bm-stars');
  wrap.innerHTML = [1, 2, 3, 4, 5].map((i) => {
    const full = rating >= i * 2;
    const half = !full && rating >= i * 2 - 1;
    return `<span class="st ${full ? 'full' : half ? 'half' : ''}">
      <svg viewBox="0 0 24 24"><path class="bg" d="M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.06 6.05L12 17.1l-5.41 2.85 1.06-6.05L3.2 9.65l6.1-.85z"/>
      <path class="fg" d="M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.06 6.05L12 17.1l-5.41 2.85 1.06-6.05L3.2 9.65l6.1-.85z"/></svg></span>`;
  }).join('');
  wrap.dataset.rating = rating;

  const valueFromEvent = (ev) => {
    const st = ev.target.closest('.st');
    if (!st) return null;
    const idx = [...st.parentNode.children].indexOf(st);
    const box = st.getBoundingClientRect();
    const half = ev.clientX - box.left < box.width / 2;
    return idx * 2 + (half ? 1 : 2);
  };
  wrap.onclick = async (ev) => {
    const val = valueFromEvent(ev);
    if (val === null) return;
    let next = val;
    if (Number(wrap.dataset.rating) === val) next = 0;
    wrap.dataset.rating = next;
    renderStarsInteractive(next);
    const id = state.currentId;
    try {
      await api('/shelf', { method: 'POST', body: { bookId: id, status: statusOf(id) === 'unlogged' ? 'read' : statusOf(id), rating: next } });
      await refresh();
      toast(next ? `Rated ${ratingWord(next)}` : 'Rating cleared');
    } catch (e) { toast(e.message, true); }
  };
  wrap.onmousemove = (ev) => {
    const val = valueFromEvent(ev);
    if (val === null) return;
    [...wrap.children].forEach((el, i) => {
      const n = i + 1;
      el.className = 'st ' + (val >= n * 2 ? 'full' : val >= n * 2 - 1 ? 'half' : '');
    });
  };
  wrap.onmouseleave = () => {
    const v = Number(wrap.dataset.rating) || 0;
    [...wrap.children].forEach((el, i) => {
      const n = i + 1;
      el.className = 'st ' + (v >= n * 2 ? 'full' : v >= n * 2 - 1 ? 'half' : '');
    });
  };
}

async function saveLog(ev) {
  ev.preventDefault();
  const id = state.currentId;
  if (!id) return;
  const body = {
    bookId: id,
    rating: Number($('#bm-stars').dataset.rating) || 0,
    review: $('#bm-review').value,
    liked: $('#bm-liked').checked,
    reread: $('#bm-reread').checked,
    readOn: $('#bm-date').value,
  };
  try {
    await api('/diary', { method: 'POST', body });
    await refresh();
    $('#bm-log-form').hidden = true;
    toast(body.reread ? 'Reread logged' : 'Logged to your diary');
  } catch (e) { toast(e.message, true); }
}

async function saveEdit(ev) {
  ev.preventDefault();
  const id = state.currentId;
  if (!id) return;
  const genres = $('#ed-genres').value.split(',').map((g) => g.trim()).filter(Boolean);
  const body = {
    title: $('#ed-title').value.trim(),
    author: $('#ed-author').value.trim(),
    subtitle: $('#ed-subtitle').value.trim(),
    year: $('#ed-year').value.trim(),
    pages: $('#ed-pages').value.trim(),
    genres,
    description: $('#ed-desc').value.trim(),
    spine: $('#ed-spine').value,
  };
  const coverUrl = $('#ed-cover').value.trim();
  if (coverUrl) body.coverUrl = coverUrl;
  try {
    await api(`/books/${id}`, { method: 'PATCH', body });
    await refresh();
    if (coverUrl) await syncColors();
    $('#bm-edit-form').hidden = true;
    toast('Saved');
  } catch (e) { toast(e.message, true); }
}

async function deleteBook() {
  const id = state.currentId;
  const btn = $('#bm-delete');
  if (!btn.classList.contains('btn-armed')) {
    btn.classList.add('btn-armed');
    btn.textContent = 'Click again to delete';
    setTimeout(() => {
      if (btn.isConnected) { btn.classList.remove('btn-armed'); btn.textContent = 'Delete'; }
    }, 3000);
    return;
  }
  const book = bookById(id);
  try {
    const res = await api(`/books/${id}`, { method: 'DELETE' });
    closeAll();
    await refresh();
    toast(res.mode === 'hidden' ? `“${book?.title || 'Book'}” removed from the shelf (file kept)` : `“${book?.title || 'Book'}” deleted`);
  } catch (e) { toast(e.message, true); }
}

/* ───────────────────────────── the clerk ───────────────────────────── */

function skeleton() {
  return `<div class="ai-card"><div class="ai-skeleton">
    <i style="width:100%"></i><i style="width:96%"></i><i style="width:88%"></i><i style="width:70%"></i>
  </div></div>`;
}

async function askClerk() {
  const id = state.currentId;
  const cache = state.ai;
  if (!id || state.aiLoading) return;
  state.aiLoading = true;
  const out = $('#bm-ai-out');
  out.innerHTML = skeleton();
  const btn = $('#bm-ai');
  btn.disabled = true;
  btn.textContent = 'Reading…';
  try {
    const answer = await api('/ai/book', { method: 'POST', body: { bookId: id } });
    if (cache !== state.ai) return;
    cache[id] = answer;
    if (id === state.currentId) renderAiCard(answer);
  } catch (e) {
    if (id !== state.currentId || cache !== state.ai) return;
    out.innerHTML = `<div class="ai-card"><p class="ai-error">${esc(e.message)}</p>
      <p class="clerk-scope">The clerk refuses anything that is not a book on this shelf.</p></div>`;
  } finally {
    state.aiLoading = false;
    btn.disabled = false;
    btn.textContent = 'Describe it';
  }
}

function renderAiCard(answer) {
  const c = answer.card || {};
  const badge = answer.source === 'llm'
    ? `<span class="tag blue">llm · ${esc(answer.model)}</span>`
    : answer.source === 'cache'
      ? '<span class="tag purple">local cache</span>'
      : '<span class="tag orange">not connected</span>';
  const cells = [];
  if (c.year) cells.push(['First published', c.year]);
  if (c.pages) cells.push(['Pages', c.pages]);
  if (c.tone) cells.push(['Tone', c.tone]);
  $('#bm-ai-out').innerHTML = `<div class="ai-card">
    ${c.summary ? `<p class="ai-summary">${esc(c.summary)}</p>` : ''}
    ${cells.length ? `<div class="ai-grid">${cells.map(([k, v]) => `<div class="ai-cell"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
    ${c.genres && c.genres.length ? `<div class="ai-themes">${c.genres.map((g) => `<span class="tag green">${esc(g)}</span>`).join('')}</div>` : ''}
    ${c.themes && c.themes.length ? `<div class="ai-themes">${c.themes.map((g) => `<span class="tag">${esc(g)}</span>`).join('')}</div>` : ''}
    ${c.opening ? `<div class="ai-opening">“${esc(c.opening)}”</div>` : ''}
    ${c.similar && c.similar.length ? `<div class="ai-sim"><h4>If you liked this</h4><ul>${c.similar.map((s) => `<li><b>${esc(s.title)}</b>${s.author ? ' — ' + esc(s.author) : ''}</li>`).join('')}</ul></div>` : ''}
    ${c.funFact ? `<p class="ai-summary" style="margin-top:12px;color:var(--dim);font-size:13px">✳︎ ${esc(c.funFact)}</p>` : ''}
    <div class="ai-foot">${badge}<span class="tag">confidence: ${esc(c.confidence || 'medium')}</span><span class="dot"></span><span>${esc(answer.note || '')}</span></div>
  </div>`;
}

/* ───────────────────────────── add a book ───────────────────────────── */

function openAdd() {
  $('#add-results').innerHTML = '';
  $('#add-name').value = '';
  $('#add-author').value = '';
  $('#add-offline-form').hidden = true;
  openScrim('#add-scrim');
  setTimeout(() => $('#add-name').focus(), 60);
}

function thumbFor(url) {
  const m = /covers\.openlibrary\.org\/b\/id\/(\d+)/.exec(url || '');
  return m ? `/api/thumb/${m[1]}` : (url || '');
}

async function searchForAdd(ev) {
  ev.preventDefault();
  const name = $('#add-name').value.trim();
  const author = $('#add-author').value.trim();
  if (!name) return;
  const results = $('#add-results');
  const btn = $('#add-submit');
  btn.disabled = true;
  results.innerHTML = '<div class="result"><span class="spinner"></span><div class="result-main"><div class="result-title">Searching catalogues…</div><div class="result-sub">title, cover, colour, description</div></div></div>';
  try {
    // fielded lookup ranks the exact work first; free text is the fallback
    let data = await api(`/books/search?title=${encodeURIComponent(name)}&author=${encodeURIComponent(author)}`);
    if (!(data.results || []).length) {
      const q = author ? `${name} ${author}` : name;
      data = await api(`/books/search?q=${encodeURIComponent(q)}`);
    }
    results.innerHTML = '';
    const onShelf = (t, a) => state.books.some((b) => {
      const bt = (b.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const ba = (b.author || '').toLowerCase();
      const rt = (t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const ra = (a || '').toLowerCase();
      if (bt !== rt) return false;
      return !ra || !ba || ba.includes(ra.split(' ').pop()) || ra.includes(ba.split(' ').pop());
    });
    (data.results || []).forEach((r) => {
      const el = document.createElement('div');
      const have = onShelf(r.title, r.author);
      el.className = 'result' + (have ? ' is-have' : '');
      el.innerHTML = `
        <div class="result-art" style="${thumbFor(r.coverUrl) ? `background-image:url('${thumbFor(r.coverUrl)}')` : ''}"></div>
        <div class="result-main">
          <div class="result-title">${esc(r.title)}${r.subtitle ? ` <span style="color:var(--dim);font-size:12px">— ${esc(r.subtitle)}</span>` : ''}</div>
          <div class="result-sub">${esc(r.author || 'unknown author')}${r.year ? ' · ' + esc(r.year) : ''}${r.pages ? ' · ' + esc(r.pages) + ' pp' : ''}</div>
          ${r.opening ? `<div class="result-desc">“${esc(r.opening)}”</div>` : ''}
        </div>
        <button class="btn ${have ? 'btn-ghost' : 'btn-primary'} sm">${have ? 'On shelf' : 'Add'}</button>`;
      $('button', el).onclick = async () => {
        const b = $('button', el);
        b.disabled = true;
        b.textContent = 'Adding…';
        try {
          await api('/books', {
            method: 'POST',
            body: {
              title: r.title,
              author: r.author,
              subtitle: r.subtitle,
              year: r.year,
              pages: r.pages,
              genres: r.genres,
              coverUrl: r.coverUrl,
              providerId: r.providerId,
            },
          });
          closeScrim('#add-scrim');
          await refresh();
          await syncColors();
          toast(`“${r.title}” is on the shelf`);
        } catch (e) {
          toast(e.message, true);
          b.disabled = false;
          b.textContent = 'Add';
        }
      };
      results.appendChild(el);
    });
    if (!results.children.length) results.innerHTML = '<p class="hint">Nothing found. Try fewer words, or add it by hand below.</p>';
  } catch (e) {
    results.innerHTML = `<p class="hint bad">${esc(e.message)} — you can still add it by hand below.</p>`;
  } finally {
    btn.disabled = false;
  }
}

async function addOffline() {
  const name = $('#add-name').value.trim();
  const author = $('#add-author').value.trim();
  if (!name) { toast('Type a book name first', true); return; }
  try {
    await api('/books', {
      method: 'POST',
      body: { title: name, author, description: $('#add-offline-desc').value.trim(), offline: true },
    });
    closeScrim('#add-scrim');
    await refresh();
    toast(`“${name}” added — use Edit to fill in the rest`);
  } catch (e) { toast(e.message, true); }
}

/* ───────────────────────────── side panel ───────────────────────────── */

function openPanel(which) {
  state.panel = which;
  const titles = { diary: 'Diary', lists: 'Lists', stats: 'Stats', settings: 'Settings' };
  $('#panel-title').textContent = titles[which] || which;
  $$('.icon-btn[data-panel]').forEach((b) => b.classList.toggle('is-active', b.dataset.panel === which));
  renderPanel(which);
  $('#panel-body').scrollTop = 0;
  openScrim('#panel-scrim');
}

function renderPanel(which) {
  const body = $('#panel-body');
  if (which === 'diary') return renderDiaryPanel(body);
  if (which === 'lists') return renderListsPanel(body);
  if (which === 'stats') return renderStatsPanel(body);
  if (which === 'settings') return renderSettingsPanel(body);
}

function renderDiaryPanel(body) {
  const entries = [...state.doc.diary].sort((a, b) => b.createdAt - a.createdAt);
  const hist = histogramHTML();
  body.innerHTML = `
    <div class="card"><h3>Ratings</h3>${hist}</div>
    <div class="card"><h3>Diary · ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}</h3>
      <div class="diary" id="panel-diary"></div>
    </div>`;
  const wrap = $('#panel-diary');
  if (!entries.length) {
    wrap.innerHTML = '<p class="muted" style="font-size:13px">Nothing logged yet. Open a book, rate it, and log the date you finished it.</p>';
    return;
  }
  wrap.innerHTML = entries.map((e) => {
    const book = bookById(e.bookId);
    const [y, m, d] = (e.readOn || '').split('-').map(Number);
    return `<article class="entry" data-id="${esc(e.id)}">
      <div class="e-date">${d ? `<b>${d}</b><span>${MONTHS[m - 1]}</span><span style="display:block;opacity:.6">${y}</span>` : '<b>—</b>'}</div>
      <div>
        <div class="e-title" data-book="${esc(e.bookId)}">${esc(e.title)}</div>
        <div class="e-author">${esc(e.author || '')}</div>
        <div style="margin-top:4px;display:flex;gap:6px;align-items:center">${starsHTML(e.rating, 'xs')}
          ${e.liked ? '<span class="liked-mark">♥</span>' : ''}${e.reread ? '<span class="reread">reread</span>' : ''}</div>
        ${e.review ? `<p class="e-review">${esc(e.review)}</p>` : ''}
      </div>
      <button class="e-del" data-del="${esc(e.id)}" title="Delete entry">
        <svg viewBox="0 0 24 24" class="i"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
      </button>
    </article>`;
  }).join('');

  $$('.e-title', wrap).forEach((n) => n.addEventListener('click', () => {
    closeScrim('#panel-scrim');
    openBook(n.dataset.book);
  }));
  $$('[data-del]', wrap).forEach((btn) => btn.addEventListener('click', async () => {
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1';
      btn.classList.add('armed');
      setTimeout(() => { btn.classList.remove('armed'); delete btn.dataset.armed; }, 2600);
      return;
    }
    try { await api(`/diary/${btn.dataset.del}`, { method: 'DELETE' }); await refresh(); toast('Entry deleted'); }
    catch (e) { toast(e.message, true); }
  }));
}

function histogramHTML() {
  const counts = new Array(10).fill(0);
  Object.values(state.doc.shelf).forEach((e) => { if (e.rating >= 1) counts[e.rating - 1]++; });
  const max = Math.max(1, ...counts);
  const rows = [];
  for (let r = 10; r >= 1; r--) {
    const n = counts[r - 1];
    rows.push(`<div class="hbar"><span>${r % 2 === 0 ? r / 2 + '★' : (r / 2).toFixed(1)}</span>
      <span class="track"><span class="fill" style="width:${(n / max) * 100}%"></span></span>
      <span style="text-align:right">${n || ''}</span></div>`);
  }
  return rows.join('');
}

function renderListsPanel(body) {
  const lists = [...state.doc.lists].sort((a, b) => b.createdAt - a.createdAt);
  body.innerHTML = `
    <form class="card" id="panel-new-list">
      <h3>New list</h3>
      <label class="field"><span>Name</span><input id="nl-name" placeholder="Comfort rereads" /></label>
      <label class="field"><span>Description</span><input id="nl-desc" placeholder="Optional" /></label>
      <button class="btn btn-primary sm" type="submit">Create list</button>
    </form>
    <div class="card"><h3>Your lists · ${lists.length}</h3><div id="panel-lists" style="display:grid;gap:8px"></div></div>`;

  const wrap = $('#panel-lists');
  if (!lists.length) wrap.innerHTML = '<p class="muted" style="font-size:13px">No lists yet.</p>';
  wrap.innerHTML = lists.map((l) => {
    const books = l.bookIds.map(bookById).filter(Boolean);
    return `<div class="list-card" data-list="${esc(l.id)}">
      <div class="lc-covers">${books.slice(0, 4).map((b) => b.cover
        ? `<div class="mini" style="background-image:url('${esc(b.cover)}')"></div>`
        : `<div class="mini" style="background:linear-gradient(160deg,${paletteOf(b).c1},${paletteOf(b).c2})"></div>`).join('')}</div>
      <div class="lc-name">${esc(l.name)}</div>
      <div class="lc-meta">${l.bookIds.length} book${l.bookIds.length === 1 ? '' : 's'}${l.description ? ' · ' + esc(l.description) : ''}</div>
    </div>`;
  }).join('');

  $$('.list-card', wrap).forEach((c) => c.addEventListener('click', () => openList(c.dataset.list)));
  $('#panel-new-list').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = $('#nl-name').value.trim();
    if (!name) return;
    try {
      await api('/lists', { method: 'POST', body: { name, description: $('#nl-desc').value.trim() } });
      await refresh();
      toast('List created');
    } catch (e) { toast(e.message, true); }
  });
}

function renderStatsPanel(body) {
  const shelf = Object.values(state.doc.shelf);
  const read = shelf.filter((e) => e.status === 'read').length;
  const rated = shelf.filter((e) => e.rating > 0);
  const avg = rated.length ? (rated.reduce((a, e) => a + e.rating, 0) / rated.length / 2).toFixed(2) : '—';
  const withCovers = state.books.filter((b) => b.cover).length;
  const pages = state.books.reduce((a, b) => a + (parseInt(b.pages, 10) || 0), 0);
  const authors = {};
  state.doc.diary.forEach((e) => { if (e.author) authors[e.author] = (authors[e.author] || 0) + 1; });
  const top = Object.entries(authors).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxA = Math.max(1, ...top.map((t) => t[1]));

  body.innerHTML = `
    <div class="stat-grid">
      <div class="stat-tile"><span>On the shelf</span><b>${state.books.length}</b><em>${withCovers} with covers</em></div>
      <div class="stat-tile"><span>Read</span><b>${read}</b><em>${state.books.length ? Math.round((read / state.books.length) * 100) : 0}% of shelf</em></div>
      <div class="stat-tile"><span>Average rating</span><b>${avg}</b><em>${rated.length} rated</em></div>
      <div class="stat-tile"><span>Pages held</span><b>${pages || '—'}</b><em>sum of known page counts</em></div>
      <div class="stat-tile"><span>Diary entries</span><b>${state.doc.diary.length}</b><em>${state.doc.diary.filter((e) => e.review).length} with reviews</em></div>
      <div class="stat-tile"><span>Lists</span><b>${state.doc.lists.length}</b><em>curated shelves</em></div>
    </div>
    <div class="card"><h3>Rating distribution</h3><div class="histogram">${histogramHTML()}</div></div>
    <div class="card"><h3>Most-read authors</h3>
      <div class="bar-list">${top.length ? top.map(([a, n]) => `<div class="bar-row"><span>${esc(a)}</span>
        <span class="track"><span class="fill" style="width:${(n / maxA) * 100}%"></span></span>
        <span style="text-align:right;color:var(--dim)">${n}</span></div>`).join('') : '<p class="muted" style="font-size:13px">Log a few books to see this.</p>'}</div>
    </div>`;
}

function setupClerk(form, llm) {
  const provider = $('#provider', form);
  const model = $('#model-id', form);
  const key = $('#provider-key', form);
  const forget = $('#forget-key', form);
  const message = $('#provider-message', form);
  const save = $('button[type="submit"]', form);
  for (const option of llm.options) {
    provider.add(new Option(option.label || option.name, option.name));
  }
  provider.value = llm.provider;
  function selectProvider() {
    const option = llm.options.find(o => o.name === provider.value);
    const editable = option.model !== undefined;
    $('#credentials', form).hidden = !editable;
    model.required = editable;
    model.value = option.model || '';
    key.value = '';
    key.required = editable && !option.saved;
    key.placeholder = option.saved ? 'Saved · leave blank to keep' : 'Paste your API key';
    forget.hidden = !option.saved;
    message.textContent = '';
    $('#provider-help', form).textContent = editable
      ? 'Keys are saved in a private file on this computer. The clerk sends book details only when you request a description.'
      : option.name === 'Offline' ? 'Use local descriptions only. Your saved keys stay available.'
      : 'Use LLM_API_KEY, LLM_BASE_URL and LLM_MODEL from the server environment.';
  }
  provider.onchange = selectProvider;
  selectProvider();
  async function update(remove) {
    if (remove && !confirm(`Remove the saved ${provider.value} key and model?`)) return;
    const body = { provider: provider.value, forget: remove };
    if (!remove) Object.assign(body, { model: model.value.trim(), key: key.value.trim() });
    save.disabled = forget.disabled = provider.disabled = model.disabled = key.disabled = true;
    message.textContent = 'Saving…';
    try {
      const status = await api('/ai/settings', { method: 'POST', body });
      key.value = '';
      state.cfg.llm = status;
      state.ai = {};
      renderHud();
      if (state.panel === 'settings') renderSettingsPanel($('#panel-body'));
      toast(remove ? 'Saved key removed' : `Clerk settings saved · ${status.provider}`);
    } catch (e) {
      message.textContent = e.message;
    } finally {
      save.disabled = forget.disabled = provider.disabled = model.disabled = key.disabled = false;
    }
  }
  form.onsubmit = e => { e.preventDefault(); update(false); };
  forget.onclick = () => update(true);
}

function renderSettingsPanel(body) {
  const cfg = state.cfg || {};
  const src = cfg.source || {};
  const kind = src.kind || 'folder';
  const where = kind === 'folder' ? src.path : kind === 'github' ? `${src.repo}${src.subpath ? '/' + src.subpath : ''}` : `folder ${src.folderId || ''}`;
  const missing = state.books.filter((b) => !b.cover).length;

  const llm = cfg.llm;
  body.innerHTML = `
    <form class="card clerk-settings" autocomplete="off">
      <div class="clerk-heading">
        <h3>AI clerk</h3>
        <span class="provider-status">${llm?.configured ? esc(llm.provider) + ' · configured' : 'Local cache'}</span>
      </div>
      <label class="field">API provider<select id="provider"></select></label>
      <div id="credentials">
        <label class="field">Model ID<input id="model-id" maxlength="200" spellcheck="false" autocapitalize="none"></label>
        <label class="field">API key<input id="provider-key" type="password" autocomplete="new-password" maxlength="4096" spellcheck="false"></label>
      </div>
      <p class="hint" id="provider-help"></p>
      <div class="settings-actions">
        <button class="btn btn-primary" type="submit">Save settings</button>
        <button class="btn btn-ghost sm" type="button" id="forget-key">Remove key</button>
      </div>
      <p id="provider-message" role="status"></p>
    </form>
    <div class="card">
      <h3>Library</h3>
      <div class="settings-row"><span>Source</span><b>${esc(kind)} · ${esc(where || '—')}</b></div>
      <div class="settings-row"><span>Books</span><b>${state.books.length}</b></div>
      <div class="settings-row"><span>With cover art</span><b>${state.books.filter((b) => b.cover).length}</b></div>
      <div class="settings-row"><span>Added by hand</span><b>${cfg.manualCount ?? 0}</b></div>
      ${(cfg.hiddenCount ?? 0) > 0 ? `<div class="settings-row"><span>Taken off the shelf</span><b>${cfg.hiddenCount}</b></div>` : ''}
      <div class="settings-actions">
        <button class="btn btn-primary sm" id="set-autocovers" ${missing ? '' : 'disabled'}>Fetch ${missing} missing cover${missing === 1 ? '' : 's'}</button>
        <button class="btn btn-ghost sm" id="set-rescan">Rescan source</button>
        ${(cfg.hiddenCount ?? 0) > 0 ? `<button class="btn btn-ghost sm" id="set-unhide">Put ${cfg.hiddenCount} back</button>` : ''}
      </div>
      <p class="hint" style="margin-top:10px">Covers come from Open Library, are stored in <code>data/covers/</code>, and the spine colour is sampled from the artwork in your browser.</p>
    </div>

    <div class="card">
      <h3>Book sources</h3>
      <div class="field"><span>Document folder (server path)</span><input id="src-folder" value="${esc(src.path || '')}" placeholder="/home/you/Books" /></div>
      <button class="btn btn-ghost sm" id="set-folder">Use this folder</button>
      <div class="field" style="margin-top:14px"><span>GitHub repository</span><input id="src-repo" value="${esc(src.repo || '')}" placeholder="owner/repo" /></div>
      <div class="field-row">
        <div class="field"><span>Branch</span><input id="src-ref" value="${esc(src.ref || '')}" placeholder="main" /></div>
        <div class="field"><span>Subfolder</span><input id="src-subpath" value="${esc(src.subpath || '')}" placeholder="books/" /></div>
      </div>
      <button class="btn btn-ghost sm" id="set-github">Connect repository</button>
      <div class="field" style="margin-top:14px"><span>Google Drive folder id</span><input id="src-drive" value="${esc(src.folderId || '')}" placeholder="1AbC…" /></div>
      <button class="btn btn-ghost sm" id="set-drive">Connect Drive folder</button>
    </div>

    <div class="card">
      <h3>Removing books</h3>
      <p class="hint">Books added by name are deleted for good. Scanned books are only hidden — the file on disk is untouched.</p>
    </div>`;

  const form = $('.clerk-settings', body);
  if (llm?.options) setupClerk(form, llm);
  else form.textContent = 'Restart the updated Bookreel server to manage API settings.';
  $('#set-rescan').onclick = async () => { try { await api('/rescan', { method: 'POST' }); await refresh(); toast('Rescanned'); } catch (e) { toast(e.message, true); } };
  const unhide = $('#set-unhide');
  if (unhide) unhide.onclick = async () => {
    try {
      const res = await api('/books/unhide-all', { method: 'POST' });
      await refresh(); await syncColors();
      toast(`${res.restored} book${res.restored === 1 ? '' : 's'} back on the shelf`);
    } catch (e) { toast(e.message, true); }
  };
  const auto = $('#set-autocovers');
  if (auto) auto.onclick = async () => {
    auto.disabled = true;
    auto.innerHTML = '<span class="spinner"></span> fetching…';
    try {
      const res = await api('/books/auto-covers', { method: 'POST', body: { limit: 20 } });
      await refresh();
      await syncColors();
      toast(`${res.updated} cover${res.updated === 1 ? '' : 's'} attached`);
    } catch (e) { toast(e.message, true); }
    finally { auto.disabled = false; if (state.panel === 'settings') renderSettingsPanel(body); }
  };
  $('#set-folder').onclick = async () => {
    try { await api('/sources/folder', { method: 'POST', body: { path: $('#src-folder').value.trim() } }); await refresh(); toast('Folder connected'); }
    catch (e) { toast(e.message, true); }
  };
  $('#set-github').onclick = async () => {
    try {
      await api('/sources/github', { method: 'POST', body: {
        repo: $('#src-repo').value.trim(), ref: $('#src-ref').value.trim(), subpath: $('#src-subpath').value.trim(),
      } });
      await refresh(); toast('Repository connected');
    } catch (e) { toast(e.message, true); }
  };
  $('#set-drive').onclick = async () => {
    try { await api('/sources/drive', { method: 'POST', body: { folderId: $('#src-drive').value.trim() } }); await refresh(); toast('Drive folder connected'); }
    catch (e) { toast(e.message, true); }
  };
}

/* ───────────────────────────── lists + picker ───────────────────────────── */

function openList(id) {
  const list = state.doc.lists.find((l) => l.id === id);
  if (!list) return;
  const body = $('#picker-body');
  $('#picker-title').textContent = list.name;
  const books = list.bookIds.map(bookById).filter(Boolean);
  body.innerHTML = (books.length ? books.map((b) => `
      <div class="picker-row">
        <div style="display:flex;gap:10px;align-items:center;min-width:0">
          <div class="mini-cover" style="${b.cover ? `background-image:url('${esc(b.cover)}')` : `background:linear-gradient(160deg,${paletteOf(b).c1},${paletteOf(b).c2})`}"></div>
          <div style="min-width:0"><b>${esc(b.title)}</b><small>${esc(b.author || '')}</small></div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-ghost sm" data-open="${esc(b.id)}">Open</button>
          <button class="btn btn-ghost sm" data-remove="${esc(b.id)}">✕</button>
        </div>
      </div>`).join('') : '<p class="muted">This list is empty. Open a book and use “Add to list”.</p>') +
    `<button class="btn btn-danger sm" data-dellist="${esc(list.id)}" style="margin-top:8px;justify-self:start">Delete list</button>`;

  $$('[data-open]', body).forEach((b) => b.addEventListener('click', () => { closeScrim('#picker-scrim'); openBook(b.dataset.open); }));
  $$('[data-remove]', body).forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/lists/${list.id}/books/${b.dataset.remove}`, { method: 'DELETE' }); await refresh(); openList(list.id); }
    catch (e) { toast(e.message, true); }
  }));
  const del = $('[data-dellist]', body);
  del.addEventListener('click', async () => {
    if (!del.dataset.armed) {
      del.dataset.armed = '1';
      del.textContent = 'Click again to delete';
      setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = 'Delete list'; } }, 2600);
      return;
    }
    try { await api(`/lists/${list.id}`, { method: 'DELETE' }); await refresh(); closeScrim('#picker-scrim'); toast('List deleted'); }
    catch (e) { toast(e.message, true); }
  });
  openScrim('#picker-scrim');
}

function openPicker(bookId) {
  const body = $('#picker-body');
  $('#picker-title').textContent = 'Add to list';
  const lists = [...state.doc.lists].sort((a, b) => b.createdAt - a.createdAt);
  body.innerHTML = (lists.length ? lists.map((l) => `
      <div class="picker-row">
        <div><b>${esc(l.name)}</b><small>${l.bookIds.length} book${l.bookIds.length === 1 ? '' : 's'}</small></div>
        <button class="btn btn-ghost sm" data-list="${esc(l.id)}">${l.bookIds.includes(bookId) ? 'Added ✓' : 'Add'}</button>
      </div>`).join('') : '<p class="muted">No lists yet.</p>') +
    `<form id="picker-new" style="display:flex;gap:8px;margin-top:8px">
       <input placeholder="New list name" style="flex:1;background:#070a0d;border:1px solid var(--line);border-radius:8px;color:var(--ink);height:32px;padding:0 10px;font-size:13px" />
       <button class="btn btn-primary sm" type="submit">Create</button>
     </form>`;

  $$('[data-list]', body).forEach((btn) => btn.addEventListener('click', async () => {
    try { await api(`/lists/${btn.dataset.list}/books`, { method: 'POST', body: { bookId } }); await refresh(); toast('Added to list'); openPicker(bookId); }
    catch (e) { toast(e.message, true); }
  }));
  $('#picker-new').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = ev.target.querySelector('input').value.trim();
    if (!name) return;
    try {
      await api('/lists', { method: 'POST', body: { name, bookIds: [bookId] } });
      await refresh(); toast(`“${name}” created`); openPicker(bookId);
    } catch (e) { toast(e.message, true); }
  });
  openScrim('#picker-scrim');
}

/* ───────────────────────────── scrims / camera / events ───────────────────────────── */

function openScrim(sel) { $(sel).hidden = false; }
function closeScrim(sel) { $(sel).hidden = true; }
function closeAll() {
  ['#book-scrim', '#add-scrim', '#picker-scrim', '#panel-scrim'].forEach((s) => { $(s).hidden = true; });
  $$('.book.is-open').forEach((b) => b.classList.remove('is-open'));
  $$('.icon-btn[data-panel]').forEach((b) => b.classList.remove('is-active'));
  state.currentId = null;
  state.panel = null;
}

function wireCamera() {
  const room = $('#room');
  const inner = $('#room-inner');
  let dragging = false;
  let sx = 0;
  let sy = 0;
  let look = 0;
  let tilt = 0;
  const apply = () => {
    inner.style.setProperty('--looky', look);
    inner.style.setProperty('--tilt', 1 + tilt);
  };
  room.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.book') || e.target.closest('.empty-state')) return;
    dragging = true;
    sx = e.clientX;
    sy = e.clientY;
    room.setPointerCapture?.(e.pointerId);
  });
  room.addEventListener('pointermove', (e) => {
    if (dragging) {
      look = clamp((e.clientX - sx) / 14, -12, 12);
      tilt = clamp((e.clientY - sy) / -220, -1, 1.4);
      apply();
    } else {
      const r = room.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      inner.style.setProperty('--looky', (-nx * 1.8).toFixed(2));
    }
  });
  const end = () => { dragging = false; look = 0; tilt = 0; apply(); };
  room.addEventListener('pointerup', end);
  room.addEventListener('pointerleave', end);
}

function wireEvents() {
  wireCamera();

  $('#q').addEventListener('input', (e) => { state.query = e.target.value; renderAll(); });
  $('#filters').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.filter = chip.dataset.filter;
    $$('.chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    renderAll();
  });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; renderAll(); });

  $('#btn-add').onclick = openAdd;
  $('#empty-clear').onclick = () => {
    state.query = ''; state.filter = 'all';
    $('#q').value = '';
    $$('.chip').forEach((c) => c.classList.toggle('is-active', c.dataset.filter === 'all'));
    renderAll();
  };
  $('#empty-add').onclick = openAdd;
  $('#add-close').onclick = () => closeScrim('#add-scrim');
  $('#add-form').addEventListener('submit', searchForAdd);
  $('#add-offline-toggle').onclick = () => { $('#add-offline-form').hidden = !$('#add-offline-form').hidden; };
  $('#add-offline-save').onclick = addOffline;
  $('#add-scrim').addEventListener('click', (e) => { if (e.target.id === 'add-scrim') closeScrim('#add-scrim'); });

  $$('.icon-btn[data-panel], [data-panel].btn').forEach((b) => b.addEventListener('click', () => openPanel(b.dataset.panel)));
  $('#panel-close').onclick = () => closeAll();
  $('#panel-scrim').addEventListener('click', (e) => { if (e.target.id === 'panel-scrim') closeAll(); });

  $('#book-close').onclick = closeAll;
  $('#book-scrim').addEventListener('click', (e) => { if (e.target.id === 'book-scrim') closeAll(); });
  $('#bm-log').onclick = () => {
    const form = $('#bm-log-form');
    form.hidden = !form.hidden;
    if (!form.hidden) $('#bm-review').focus();
  };
  $('#bm-log-cancel').onclick = () => { $('#bm-log-form').hidden = true; };
  $('#bm-log-form').addEventListener('submit', saveLog);
  $('#bm-like').onclick = async () => {
    const id = state.currentId;
    const cur = shelfEntry(id);
    const liked = !(cur && cur.liked);
    try {
      await api('/shelf', { method: 'POST', body: { bookId: id, status: cur ? cur.status : 'read', liked } });
      await refresh();
    } catch (e) { toast(e.message, true); }
  };
  $('#bm-liked').onchange = (e) => $('#bm-like').classList.toggle('on', e.target.checked);
  $('#bm-status').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    try {
      await api('/shelf', { method: 'POST', body: { bookId: state.currentId, status: btn.dataset.status } });
      await refresh();
      toast(btn.dataset.status === 'none' ? 'Removed from shelf log' : `Marked as ${btn.dataset.status === 'tbr' ? 'to read' : btn.dataset.status}`);
    } catch (err) { toast(err.message, true); }
  });
  $('#bm-edit').onclick = () => {
    const form = $('#bm-edit-form');
    form.hidden = !form.hidden;
    $('#bm-log-form').hidden = true;
    if (!form.hidden) $('#ed-title').focus();
  };
  $('#bm-edit-cancel').onclick = () => { $('#bm-edit-form').hidden = true; };
  $('#bm-edit-form').addEventListener('submit', saveEdit);
  $('#bm-delete').onclick = deleteBook;
  $('#bm-add-list').onclick = () => openPicker(state.currentId);
  $('#bm-ai').onclick = askClerk;
  $('#bm-excerpt-toggle').onclick = async () => {
    const pre = $('#bm-excerpt');
    if (!pre.hidden) { pre.hidden = true; $('#bm-excerpt-toggle').textContent = 'Read the opening pages →'; return; }
    if (!pre.textContent) {
      try {
        const res = await api(`/books/${state.currentId}/excerpt`);
        pre.textContent = res.excerpt || 'No readable text in this file — use “Open file”.';
      } catch (e) { pre.textContent = e.message; }
    }
    pre.hidden = false;
    $('#bm-excerpt-toggle').textContent = 'Hide pages ↑';
  };

  $('#picker-close').onclick = () => closeScrim('#picker-scrim');
  $('#picker-scrim').addEventListener('click', (e) => { if (e.target.id === 'picker-scrim') closeScrim('#picker-scrim'); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
    if (e.key === '/' && document.activeElement !== $('#q')) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'a' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openAdd(); }
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderRoom, 140);
  });
}

document.addEventListener('DOMContentLoaded', boot);
