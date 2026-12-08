/* Buzón · frontend sin frameworks */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // ---------- tema ----------
  const root = document.documentElement;
  const savedTheme = localStorage.getItem('theme');
  if (savedTheme) root.dataset.theme = savedTheme;
  const syncThemeColor = () => $('meta[name=theme-color]').setAttribute('content', root.dataset.theme === 'light' ? '#f6f6f3' : '#000000');
  syncThemeColor();
  $('#theme').onclick = () => {
    const t = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = t; localStorage.setItem('theme', t); syncThemeColor();
  };

  // ---------- estado ----------
  const FOLDERS = [
    { key: 'inbox', name: 'Entrada' },
    { key: 'archived', name: 'Archivados' },
    { key: 'suspicious', name: 'Sospechosos' },
    { key: 'sent', name: 'Enviados' },
    { key: 'trash', name: 'Papelera' },
  ];
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I = {
    back: svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
    reply: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    archive: svg('<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>'),
    trash: svg('<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'),
    unread: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>'),
    more: svg('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
    restore: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  };
  const CATS = { trabajo: 'Trabajo', clase: 'Clase', verificaciones: 'Verificaciones', compras: 'Compras', facturas: 'Facturas', otros: 'Otros' };
  const state = { addrs: null, category: '', view: 'inbox', items: [], cursor: null, openId: null, open: null, config: null, stats: null, q: '', unread: '', showImages: false, profiles: [], profile: null };

  // ---------- red ----------
  const bar = $('#bar');
  async function api(path, opts = {}) {
    bar.className = 'on';
    try {
      const prof = state.profile ? { 'x-profile': state.profile.id } : {};
      const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...prof, ...(opts.headers || {}) } });
      if (r.status === 401) { location.href = '/login'; throw new Error('No autenticado'); }
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
      return data;
    } finally {
      bar.className = 'done'; setTimeout(() => (bar.className = ''), 500);
    }
  }
  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });

  let toastT;
  function toast(msg, err = false) {
    const t = $('#toast'); t.textContent = msg; t.className = 'on' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 3200);
  }

  // ---------- fechas ----------
  const fmtShort = (ms) => {
    const d = new Date(ms), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' });
  };
  const fmtLong = (ms) => new Date(ms).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');

  // ---------- rutas (#/inbox, #/label:contacto/ID) ----------
  function parseHash() {
    const [, view = 'inbox', id = null] = location.hash.match(/^#\/([^/]*)\/?(.*)$/) || [];
    return { view: decodeURIComponent(view) || 'inbox', id: id || null };
  }
  function go(view, id) { location.hash = `#/${encodeURIComponent(view)}${id ? '/' + id : ''}`; }

  // ---------- carpetas ----------
  function folderList() { return FOLDERS; }
  const localPart = (a) => a.split('@')[0];
  function addrList() {
    const d = state.addrs; if (!d) return [];
    const mine = state.profile?.addresses?.length ? new Set(state.profile.addresses) : null;
    const list = d.addresses.filter((a) => !mine || mine.has(a.address)).map((a) => ({ key: 'addr:' + a.address, name: localPart(a.address), full: a.address, n: a.unread || 0 }));
    if (d.other.total && !mine) list.push({ key: 'addr:*', name: 'Otras', full: 'Direcciones que no están en la lista', n: d.other.unread || 0 });
    return list;
  }
  function unreadOf(key) {
    const s = state.stats; if (!s) return 0;
    if (key === 'inbox') return s.counts?.inbox_unread || 0;
    if (key === 'suspicious') return s.counts?.suspicious_unread || 0;
    if (key.startsWith('label:')) return (s.labels || []).find((l) => l.label === key.slice(6))?.unread || 0;
    return 0;
  }
  function renderFolders() {
    const list = folderList();
    $('#folders').innerHTML = list.map((f) => {
      const n = unreadOf(f.key);
      return `<a class="${state.view === f.key ? 'on' : ''}" href="#/${encodeURIComponent(f.key)}"><span>${esc(f.name)}</span>${n ? `<span class="n">${n}</span>` : ''}</a>`;
    }).join('');
    const addrs = addrList();
    const dom = state.addrs?.domain || '';
    $('#addrs').innerHTML = addrs.map((f) =>
      `<a class="${state.view === f.key ? 'on' : ''}" href="#/${encodeURIComponent(f.key)}" title="${esc(f.full)}"><span class="addr">${esc(f.name)}${f.key !== 'addr:*' ? `<i>@</i>` : ''}</span>${f.n ? `<span class="n">${f.n}</span>` : ''}</a>`).join('');
    const opt = (f, n) => `<option value="${esc(f.key)}" ${state.view === f.key ? 'selected' : ''}>${esc(f.name)}${n ? ` (${n})` : ''}</option>`;
    $('#folder-select').innerHTML = `<optgroup label="Carpetas">${list.map((f) => opt(f, unreadOf(f.key))).join('')}</optgroup>` +
      `<optgroup label="Direcciones">${addrs.map((f) => opt({ ...f, name: f.key === 'addr:*' ? 'Otras' : `${f.name}@${dom}` }, f.n)).join('')}<option value="__manage">Gestionar direcciones…</option></optgroup>`;
    const cur = [...list, ...addrs.map((f) => ({ ...f, name: f.key === 'addr:*' ? 'Otras direcciones' : f.full }))].find((f) => f.key === state.view);
    $('#folder-title').textContent = cur ? cur.name : state.view.replace('label:', '');
    const unread = unreadOf('inbox');
    document.title = (unread ? `(${unread}) ` : '') + 'Buzón · Santiago Ballesta';
    renderCats();
    const q = state.stats?.quota;
    if (q) $('#quota').textContent = `Envíos hoy: ${q.day} de ${q.dayLimit}`;
  }

  function renderCats() {
    const counts = Object.fromEntries((state.stats?.categories || []).map((c) => [c.category, c.unread]));
    const showN = state.view === 'inbox';
    $('#cats').innerHTML = `<button class="chip" data-cat="" aria-pressed="${!state.category}">Todas</button>` +
      Object.entries(CATS).map(([k, name]) => {
        const n = showN ? counts[k] || 0 : 0;
        return `<button class="chip c-${k}" data-cat="${k}" aria-pressed="${state.category === k}"><span class="cdot"></span>${name}${n ? `<span class="n">${n}</span>` : ''}</button>`;
      }).join('');
  }
  $('#cats').onclick = (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    state.category = b.dataset.cat; renderCats(); loadList();
  };

  async function loadStats() {
    try {
      [state.stats, state.addrs] = await Promise.all([api('/api/stats'), api('/api/addresses')]);
      renderFolders();
    } catch (e) { toast(e.message, true); }
  }

  // ---------- lista ----------
  function listParams() {
    const p = new URLSearchParams();
    const v = state.view;
    if (v.startsWith('label:')) { p.set('folder', 'all'); p.set('label', v.slice(6)); }
    else if (v.startsWith('addr:')) { p.set('folder', 'address'); p.set('address', v.slice(5)); }
    else p.set('folder', v);
    if (state.q) p.set('q', state.q);
    if (state.category) p.set('category', state.category);
    if (state.unread) p.set('unread', state.unread);
    return p;
  }

  async function loadList(append = false) {
    const p = listParams();
    if (append && state.cursor) p.set('cursor', state.cursor);
    try {
      const data = await api('/api/emails?' + p);
      state.items = append ? [...state.items, ...data.items] : data.items;
      state.cursor = data.next_cursor;
      renderList();
    } catch (e) { toast(e.message, true); }
  }

  function renderList() {
    const el = $('#list');
    if (!state.items.length) {
      el.innerHTML = `<div class="empty">${state.q ? 'Nada coincide con la búsqueda.' : state.unread ? 'No hay correos sin leer.' : 'No hay correos aquí.'}</div>`;
    } else {
      el.innerHTML = state.items.map((m) => {
        const who = m.direction === 'out' ? 'Para: ' + (m.to_addr || '') : (m.from_name || m.from_addr);
        const tags = [];
        if (m.is_suspicious) tags.push('<span class="warn">⚠ sospechoso</span>');
        if (m.category && m.category !== 'otros' && !state.category) tags.push(`<span class="cat c-${esc(m.category)}">${esc(CATS[m.category] || m.category)}</span>`);
        if (m.label && !['inbox', 'enviados'].includes(m.label) && !state.view.startsWith('label:')) tags.push(esc(m.label));
        if (m.has_attachments) tags.push('📎');
        return `<a class="mail ${m.is_read ? '' : 'unread'} ${m.id === state.openId ? 'sel' : ''}" href="#/${encodeURIComponent(state.view)}/${m.id}">
          <span class="row1"><span class="who">${esc(who)}</span><span class="when">${fmtShort(m.received_at)}</span></span>
          <span class="subj">${tags.length ? `<span class="tags">${tags.join(' · ')}</span>` : ''}${esc(m.subject || '(sin asunto)')}</span>
          <span class="snip">${esc(m.snippet || '')}</span>
        </a>`;
      }).join('');
    }
    $('#more').hidden = !state.cursor;
  }

  // ---------- lectura ----------
  function linkify(text) {
    return esc(text)
      .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
      .split('\n').map((l) => (l.startsWith('&gt;') ? `<span class="q">${l}</span>` : l)).join('\n');
  }

  function buildSrcdoc(m) {
    let html = m.body_html || '';
    // imágenes inline (cid:) -> endpoint de adjuntos
    for (const a of m.attachments || []) {
      if (!a.content_id) continue;
      const cid = a.content_id.replace(/^<|>$/g, '');
      html = html.split('cid:' + cid).join('/api/attachments/' + a.id);
    }
    const hasRemote = /<img[^>]+src=["']?https?:/i.test(html) || /url\(\s*['"]?https?:/i.test(html);
    const imgSrc = state.showImages ? "'self' data: blob: https:" : "'self' data: blob:";
    const csp = `default-src 'none'; img-src ${imgSrc}; style-src 'unsafe-inline'; font-src data: https:; media-src 'none'`;
    const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><meta name="referrer" content="no-referrer">
<style>html,body{margin:0;padding:0}body{padding:18px;font:15px/1.55 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#111;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style></head><body>${html}</body></html>`;
    return { doc, hasRemote };
  }

  function renderReader() {
    const r = $('#reader');
    const m = state.open;
    $('#app').classList.toggle('reading', !!state.openId);
    if (!m) { r.innerHTML = `<div class="placeholder">Ningún correo abierto</div>`; return; }
    const isOut = m.direction === 'out';
    const trash = !!m.is_deleted;
    const sentBy = isOut ? state.profiles.find((p) => p.id === m.profile_id) : null;
    const name = isOut ? (m.from_name || sentBy?.name || state.config?.fromName || m.from_addr) : (m.from_name || m.from_addr);
    const initial = (name.trim()[0] || '?').toUpperCase();
    const btn = (a, icon, title, cls = '') => `<button class="icon ${cls}" data-a="${a}" title="${title}" aria-label="${title}">${icon}</button>`;
    const more = [
      !trash && ['replyall', 'Responder a todos'],
      !trash && ['forward', 'Reenviar'],
      !isOut && !trash && ['unread', 'Marcar como no leído'],
      m.is_suspicious && ['notspam', 'No es sospechoso'],
    ].filter(Boolean);
    const atts = (m.attachments || []).filter((a) => !a.content_id || !(m.body_html || '').includes(a.content_id.replace(/^<|>$/g, '')));

    r.innerHTML = `
      <div class="toolbar">
        ${btn('back', I.back, 'Volver', 'back')}
        ${trash ? btn('restore', I.restore, 'Restaurar') : btn('reply', I.reply, 'Responder') + btn('archive', I.archive, m.is_archived ? 'Mover a Entrada' : 'Archivar')}
        ${btn('delete', I.trash, trash ? 'Borrar para siempre' : 'Borrar', 'danger')}
        <span class="grow"></span>
        ${more.length ? `<div class="menu">${btn('menu', I.more, 'Más acciones')}<div class="menu-list" hidden>${more.map(([a, t]) => `<button data-a="${a}">${t}</button>`).join('')}</div></div>` : ''}
      </div>
      <article class="msg">
        <h2>${esc(m.subject || '(sin asunto)')}${m.label && !['inbox', 'enviados'].includes(m.label) ? `<span class="badge">${esc(m.label)}</span>` : ''}</h2>
        <label class="catsel c-${esc(m.category || 'otros')}"><span class="cdot"></span>Categoría
          <select id="catsel">${Object.entries(CATS).map(([k, n]) => `<option value="${k}" ${m.category === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        ${m.is_suspicious ? `<div class="alert"><span>Posible suplantación: este correo no pasó las comprobaciones SPF ni DKIM. No abras enlaces ni adjuntos si no lo esperabas.</span></div>` : ''}
        <div class="from">
          ${sentBy ? avatarHtml(sentBy, 'md') : `<div class="avatar">${esc(initial)}</div>`}
          <div class="who"><b>${esc(name)}</b> <span>${esc(isOut ? m.from_addr : (m.from_name ? m.from_addr : ''))}</span>
            <small>${sentBy ? `enviado por ${esc(sentBy.name)} · ` : ''}para ${esc(m.to_addr)}${m.cc_addr ? ', cc ' + esc(m.cc_addr) : ''}</small></div>
          <time title="${esc(fmtLong(m.received_at))}">${fmtShort(m.received_at)}</time>
        </div>
        <div id="body"></div>
        ${atts.length ? `<div class="atts">${atts.map((a) =>
          `<a class="att ${a.available ? '' : 'na'}" href="/api/attachments/${a.id}" target="_blank" rel="noopener"><b>${esc(a.filename)}</b><span>${fmtSize(a.size_bytes)}${a.available ? '' : ' · no disponible'}</span></a>`).join('')}</div>` : ''}
        ${trash ? '' : `<div class="quick"><button class="btn p" data-a="reply">${I.reply} Responder</button><button class="btn" data-a="forward">Reenviar</button></div>`}
        <details class="tech"><summary>Detalles</summary><dl>
          <dt>Fecha</dt><dd>${esc(fmtLong(m.received_at))}</dd>
          ${!isOut && m.envelope_to ? `<dt>Recibido en</dt><dd>${esc(m.envelope_to)}</dd>` : ''}
          ${m.reply_to_addr ? `<dt>Responder a</dt><dd>${esc(m.reply_to_addr)}</dd>` : ''}
          ${isOut ? '' : `<dt>SPF</dt><dd>${esc(m.spf || 'none')}</dd><dt>DKIM</dt><dd>${esc(m.dkim || 'none')}</dd><dt>DMARC</dt><dd>${esc(m.dmarc || 'none')}</dd>`}
          ${m.filter_log ? `<dt>Filtros</dt><dd>${esc(m.filter_log)}</dd>` : ''}
        </dl></details>
      </article>`;

    const body = $('#body', r);
    if (m.body_html) {
      const { doc, hasRemote } = buildSrcdoc(m);
      body.innerHTML = (hasRemote && !state.showImages ? `<div class="imgbar"><span>Imágenes ocultas para evitar rastreo</span><button class="chip" data-a="images">Mostrar imágenes</button></div>` : '') +
        `<iframe class="body-html" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="Contenido del correo"></iframe>`;
      const fr = $('iframe', body);
      fr.addEventListener('load', () => {
        try {
          const h = () => { try { fr.style.height = fr.contentDocument.documentElement.scrollHeight + 'px'; } catch {} };
          h(); setTimeout(h, 300); setTimeout(h, 1500);
        } catch {}
      });
      fr.srcdoc = doc;
    } else {
      body.innerHTML = `<div class="body-text">${linkify(m.body_text || '')}</div>`;
    }
  }

  async function openEmail(id) {
    state.openId = id;
    if (!id) { state.open = null; renderReader(); renderList(); return; }
    try {
      state.showImages = false;
      const m = await api('/api/emails/' + id);
      if (state.openId !== id) return;
      state.open = m;
      renderReader(); renderList();
      if (!m.is_read) {
        await post(`/api/emails/${id}/read`, { read: true });
        const it = state.items.find((x) => x.id === id); if (it) it.is_read = 1;
        renderList(); loadStats();
      }
      if (matchMedia('(max-width:760px)').matches) window.scrollTo({ top: 0 }); else $('#reader').scrollTop = 0;
    } catch (e) { toast(e.message, true); }
  }

  // ---------- acciones ----------
  async function act(a) {
    const m = state.open; if (!m && a !== 'back') return;
    try {
      switch (a) {
        case 'back': go(state.view); return;
        case 'menu': { const l = $('#reader .menu-list'); l.hidden = !l.hidden; return; }
        case 'images': state.showImages = true; renderReader(); return;
        case 'reply': return openCompose('reply', m);
        case 'replyall': return openCompose('replyall', m);
        case 'forward': return openCompose('forward', m);
        case 'archive': await post(`/api/emails/${m.id}/archive`, { archived: !m.is_archived }); toast(m.is_archived ? 'Movido a la entrada' : 'Archivado'); break;
        case 'unread': await post(`/api/emails/${m.id}/read`, { read: false }); toast('Marcado como no leído'); break;
        case 'notspam': await post(`/api/emails/${m.id}/suspicious`, { suspicious: false }); toast('Desmarcado'); break;
        case 'restore': await post(`/api/emails/${m.id}/restore`); toast('Restaurado'); break;
        case 'delete': {
          if (m.is_deleted && !confirm('¿Borrar para siempre? No se puede deshacer.')) return;
          const r = await post(`/api/emails/${m.id}/delete`);
          toast(r.deleted ? 'Borrado definitivamente' : 'Movido a la papelera'); break;
        }
      }
      go(state.view); await Promise.all([loadList(), loadStats()]);
    } catch (e) { toast(e.message, true); }
  }
  $('#reader').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) act(b.dataset.a); });
  $('#reader').addEventListener('change', async (e) => {
    if (e.target.id !== 'catsel' || !state.open) return;
    const category = e.target.value;
    try {
      await post(`/api/emails/${state.open.id}/category`, { category });
      state.open.category = category;
      const it = state.items.find((x) => x.id === state.open.id); if (it) it.category = category;
      if (state.category && state.category !== category) state.items = state.items.filter((x) => x.id !== state.open.id);
      e.target.closest('.catsel').className = `catsel c-${category}`;
      toast(`Movido a ${CATS[category]}`); renderList(); loadStats();
    } catch (err) { toast(err.message, true); }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#reader .menu')) { const l = $('#reader .menu-list'); if (l) l.hidden = true; }
    if (!e.target.closest('.me')) closeMeMenu();
  });

  // ---------- redactar ----------
  const sheet = $('#sheet'), form = $('#compose');
  let compose = { replyToId: null, files: [], key: null };
  const ownAddrs = () => (state.config?.allowedFrom || []).map((s) => s.toLowerCase());
  const reSubject = (s, p) => (new RegExp('^' + p + ':', 'i').test(s || '') ? s : `${p}: ${s || ''}`);

  function quote(m) {
    const who = m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr;
    const lines = (m.body_text || '').split('\n').slice(0, 300).map((l) => '> ' + l).join('\n');
    return `\n\nEl ${fmtLong(m.received_at)}, ${who} escribió:\n${lines}`;
  }

  function openCompose(mode = 'new', m = null) {
    const cfg = state.config || { allowedFrom: [], defaultFrom: '' };
    const sendersList = cfg.senders || cfg.allowedFrom.map((a) => ({ address: a }));
    $('#c-from').innerHTML = sendersList.map((a) => `<option value="${esc(a.address)}">${esc(a.address)}</option>`).join('');
    const pf = state.profile?.default_from;
    let from = pf && cfg.allowedFrom.includes(pf) ? pf : cfg.defaultFrom, to = '', cc = '', subject = '', text = '';
    // Si estás viendo una dirección concreta, redacta desde ella
    if (mode === 'new' && state.view.startsWith('addr:') && cfg.allowedFrom.includes(state.view.slice(5))) from = state.view.slice(5);
    compose = { replyToId: null, files: [], key: crypto.randomUUID() };
    if (m) {
      const recv = (m.envelope_to || '').toLowerCase().replace(/\+[^@]*@/, '@');
      if (ownAddrs().includes(recv)) from = recv;
      if (mode === 'forward') {
        subject = reSubject(m.subject, 'Fwd');
        text = `\n\n---------- Mensaje reenviado ----------\nDe: ${m.from_name || ''} <${m.from_addr}>\nFecha: ${fmtLong(m.received_at)}\nAsunto: ${m.subject || ''}\nPara: ${m.to_addr}\n\n${m.body_text || ''}`;
      } else {
        compose.replyToId = m.id;
        to = m.direction === 'out' ? m.to_addr : (m.reply_to_addr || m.from_addr);
        if (mode === 'replyall') {
          const mine = new Set([...ownAddrs(), ...to.split(/,\s*/)]);
          cc = [...(m.to_addr || '').split(/,\s*/), ...(m.cc_addr || '').split(/,\s*/)].filter((a) => a && !mine.has(a.toLowerCase())).join(', ');
        }
        subject = reSubject(m.subject, 'Re');
        text = quote(m);
      }
    }
    $('#compose-title').textContent = mode === 'new' ? 'Nuevo mensaje' : mode === 'forward' ? 'Reenviar' : 'Responder';
    $('#cc-field').hidden = !cc; $('#show-cc').hidden = !!cc;
    $('#from-field').hidden = cfg.allowedFrom.length < 2;
    const sigs = cfg.signatures || [];
    const own = state.profile?.signature ? `<option value="profile">Firma de ${esc(state.profile.name)}</option>` : '';
    $('#c-sig').innerHTML = `<option value="">Sin firma</option>` + own + sigs.map((g) => `<option value="${esc(g.id)}">Firma: ${esc(g.name)}</option>`).join('');
    const savedSig = localStorage.getItem(sigKey());
    const validSig = (v) => v === '' || (v === 'profile' && !!own) || sigs.some((g) => g.id === v);
    $('#c-sig').value = savedSig !== null && validSig(savedSig) ? savedSig : own ? 'profile' : (sigs[0]?.id || '');
    renderSigPreview();
    $('#c-from').value = from; $('#c-to').value = to; $('#c-cc').value = cc; $('#c-subject').value = subject; $('#c-text').value = text;
    renderFiles();
    sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false');
    setTimeout(() => { (to ? $('#c-text') : $('#c-to')).focus(); if (to) $('#c-text').setSelectionRange(0, 0); }, 50);
  }
  const sigKey = () => 'signature' + (state.profile ? ':' + state.profile.id : '');
  function renderSigPreview() {
    const box = $('#c-sig-preview');
    if ($('#c-sig').value === 'profile' && state.profile?.signature) {
      box.hidden = false;
      box.innerHTML = `<div style="font:14px/1.45 'Helvetica Neue',Helvetica,Arial,sans-serif;color:#444">${esc(state.profile.signature.replaceAll('{{email}}', $('#c-from').value)).split(/\r?\n/).join('<br>')}</div>`;
      return;
    }
    const g = (state.config?.signatures || []).find((x) => x.id === $('#c-sig').value);
    box.hidden = !g;
    // HTML de firma: viene de src/signatures.ts (código propio), no de correos recibidos
    if (g) box.innerHTML = g.html.replaceAll(state.config.defaultFrom, esc($('#c-from').value || state.config.defaultFrom));
  }
  $('#c-sig').onchange = () => { localStorage.setItem(sigKey(), $('#c-sig').value); renderSigPreview(); };
  $('#c-from').onchange = renderSigPreview;
  function closeCompose() { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
  function renderFiles() {
    $('#c-files').innerHTML = compose.files.map((f, i) => `<button type="button" class="chip" data-rm="${i}" title="Quitar">${esc(f.filename)} · ${fmtSize(f.size)} ✕</button>`).join('');
  }
  $('#c-files').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { compose.files.splice(+b.dataset.rm, 1); renderFiles(); } };
  $('#c-attach').onchange = async (e) => {
    for (const file of e.target.files) {
      if (file.size > 10 * 1024 * 1024) { toast(`${file.name} supera 10 MB`, true); continue; }
      const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
      compose.files.push({ filename: file.name, content_type: file.type || 'application/octet-stream', content: b64, size: file.size });
    }
    e.target.value = ''; renderFiles();
  };
  $('#compose-close').onclick = closeCompose;
  $('#show-cc').onclick = () => { $('#cc-field').hidden = false; $('#show-cc').hidden = true; $('#c-cc').focus(); };
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#c-send'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      await post('/api/send', {
        from: $('#c-from').value, to: $('#c-to').value, cc: $('#c-cc').value, subject: $('#c-subject').value, text: $('#c-text').value,
        reply_to_id: compose.replyToId, idempotency_key: compose.key, signature: $('#c-sig').value || undefined,
        attachments: compose.files.map(({ filename, content_type, content }) => ({ filename, content_type, content })),
      });
      closeCompose(); toast('Enviado');
      loadStats(); if (state.view === 'sent') loadList();
    } catch (err) { toast(err.message, true); }
    btn.disabled = false; btn.textContent = 'Enviar';
  };
  $('#compose-btn').onclick = $('#fab').onclick = () => openCompose('new');

  // ---------- gestionar direcciones ----------
  const modal = $('#addr-modal');
  function openAddrs() {
    renderAddrs(); modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => $('#addr-new').focus(), 50);
  }
  function closeAddrs() { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); }
  function renderAddrs() {
    const d = state.addrs; if (!d) return;
    $('#addr-domain').textContent = '@' + d.domain; $('#addr-new-dom').textContent = '@' + d.domain;
    $('#addr-list').innerHTML = d.addresses.map((a) => `
      <div class="addr-row" data-addr="${esc(a.address)}">
        <div class="a">${esc(a.address)}<small>${a.total ? `${a.total} en entrada${a.unread ? ` · ${a.unread} sin leer` : ''}` : 'Nada en la entrada'}</small></div>
        <button class="icon danger" type="button" data-del title="Quitar de la lista" aria-label="Quitar ${esc(a.address)}">${I.trash}</button>
        <div class="grid">
          <input type="text" class="name" data-f="display_name" value="${esc(a.display_name || '')}" placeholder="Nombre al enviar (${esc(state.config?.fromName || '')})" aria-label="Nombre al enviar">
          <input type="text" class="label" data-f="label" value="${esc(a.label || '')}" placeholder="Etiqueta" aria-label="Etiqueta">
          <label class="ck"><input type="checkbox" data-f="can_send" ${a.can_send ? 'checked' : ''}> Enviar desde aquí</label>
          <label class="ck"><input type="radio" name="addr-def" data-f="is_default" ${a.is_default ? 'checked' : ''} ${a.can_send ? '' : 'disabled'}> Por defecto</label>
        </div>
      </div>`).join('') || '<p class="modal-note">No hay direcciones en la lista.</p>';
  }
  async function refreshAfterAddrChange() {
    [state.addrs, state.config] = await Promise.all([api('/api/addresses'), api('/api/config')]);
    renderAddrs(); renderFolders();
  }
  async function saveRow(row) {
    const a = state.addrs.addresses.find((x) => x.address === row.dataset.addr); if (!a) return;
    const body = {
      address: a.address, sort: a.sort,
      display_name: $('[data-f=display_name]', row).value,
      label: $('[data-f=label]', row).value,
      can_send: $('[data-f=can_send]', row).checked,
      is_default: $('[data-f=is_default]', row).checked,
    };
    try { await post('/api/addresses', body); toast('Guardado'); } catch (e) { toast(e.message, true); }
    await refreshAfterAddrChange();
  }
  $('#addr-list').addEventListener('change', (e) => { const row = e.target.closest('.addr-row'); if (row) saveRow(row); });
  $('#addr-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const address = b.closest('.addr-row').dataset.addr;
    if (!confirm(`¿Quitar ${address} de la lista?\n\nLos correos que ya tienes no se borran y lo que llegue seguirá entrando (en "Otras").`)) return;
    try { await post('/api/addresses/delete', { address }); toast('Quitada'); } catch (err) { toast(err.message, true); }
    if (state.view === 'addr:' + address) go('inbox');
    await refreshAfterAddrChange();
  });
  $('#addr-add').onsubmit = async (e) => {
    e.preventDefault();
    const local = $('#addr-new').value.trim().toLowerCase();
    try {
      await post('/api/addresses', { local, can_send: true, sort: (state.addrs?.addresses.length || 0) });
      $('#addr-new').value = ''; toast(`Añadida ${local}@${state.addrs.domain}`);
    } catch (err) { toast(err.message, true); }
    await refreshAfterAddrChange();
  };
  $('#addr-manage').onclick = openAddrs;
  $('#addr-close').onclick = closeAddrs;
  modal.addEventListener('click', (e) => { if (e.target === modal) closeAddrs(); });

  // ---------- perfiles ----------
  const picker = $('#picker'), profModal = $('#prof-modal');
  function avatarHtml(p, cls = '') {
    const inner = p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : esc((p.name || '?').trim()[0] || '?');
    return `<span class="pav ${cls}" style="--pc:${esc(p.color || '#8fb4ff')}">${inner}</span>`;
  }
  async function loadProfiles() {
    try { state.profiles = (await api('/api/profiles')).profiles || []; } catch (e) { toast(e.message, true); }
    if (state.profile) state.profile = state.profiles.find((p) => p.id === state.profile.id) || null;
  }
  function renderMe() {
    const p = state.profile;
    $('#me-av').outerHTML = p ? avatarHtml(p).replace('class="pav ', 'id="me-av" class="pav ') : '<span class="pav" id="me-av">?</span>';
    $('#me').title = p ? `Perfil: ${p.name}` : 'Perfil';
    $('#me-head').innerHTML = p ? `${avatarHtml(p, 'md')}<div><b>${esc(p.name)}</b><small>${esc(p.addresses.length ? p.addresses.join(', ') : 'Ve todas las direcciones')}</small></div>` : '';
    $('#me-others').innerHTML = state.profiles.filter((x) => x.id !== p?.id)
      .map((x) => `<button type="button" class="me-other" data-pick="${esc(x.id)}">${avatarHtml(x)}${esc(x.name)}</button>`).join('');
  }
  function closeMeMenu() { $('#me-menu').hidden = true; $('#me').setAttribute('aria-expanded', 'false'); }
  function setProfile(p) {
    state.profile = p;
    if (p) localStorage.setItem('profile', p.id);
    renderMe();
  }
  async function switchProfile(id) {
    const p = state.profiles.find((x) => x.id === id); if (!p) return;
    const changed = state.profile?.id !== p.id;
    setProfile(p); closePicker(); closeMeMenu();
    if (!changed) return;
    toast(`Hola, ${p.name}`);
    state.loaded = false; state.openId = null; state.open = null;
    if (location.hash && location.hash !== '#/inbox') go('inbox'); else await route();
    loadStats();
  }
  function openPicker() {
    $('#picker-grid').innerHTML = state.profiles.map((p) =>
      `<button type="button" class="pick" data-pick="${esc(p.id)}">${avatarHtml(p, 'lg')}<span>${esc(p.name)}</span></button>`).join('');
    picker.classList.add('open'); picker.setAttribute('aria-hidden', 'false');
    setTimeout(() => $('.pick', picker)?.focus(), 50);
  }
  function closePicker() { picker.classList.remove('open'); picker.setAttribute('aria-hidden', 'true'); }
  picker.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) switchProfile(b.dataset.pick); });
  $('#picker-manage').onclick = () => openProfiles();

  $('#me').onclick = (e) => {
    e.stopPropagation();
    const m = $('#me-menu'); m.hidden = !m.hidden; $('#me').setAttribute('aria-expanded', String(!m.hidden));
  };
  $('#me-menu').addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) return switchProfile(pick.dataset.pick);
    const b = e.target.closest('[data-me]'); if (!b) return;
    closeMeMenu();
    if (b.dataset.me === 'manage') openProfiles();
    if (b.dataset.me === 'picker') openPicker();
    if (b.dataset.me === 'logout') { localStorage.removeItem('profile'); await post('/api/logout').catch(() => {}); location.href = '/login'; }
  });

  // --- gestionar perfiles ---
  const COLORS = ['#8fb4ff', '#c39bff', '#ffcf70', '#7fd8a6', '#ff9fc4', '#ff8f6b'];
  let photoTarget = null; // fila que espera una foto
  async function openProfiles() {
    if (!state.addrs) { try { state.addrs = await api('/api/addresses'); } catch {} }
    renderProfiles();
    profModal.classList.add('open'); profModal.setAttribute('aria-hidden', 'false');
  }
  function closeProfiles() { profModal.classList.remove('open'); profModal.setAttribute('aria-hidden', 'true'); }
  function profRow(p) {
    const addrs = (state.addrs?.addresses || []).map((a) => a.address);
    const senders = state.config?.senders || (state.config?.allowedFrom || []).map((a) => ({ address: a }));
    const mine = new Set(p.addresses || []);
    return `<div class="prof-row ${p.id && p.id === state.profile?.id ? 'cur' : ''}" data-id="${esc(p.id || '')}">
      <div class="photo">
        <span data-av>${avatarHtml(p, 'md')}</span>
        <button type="button" class="link" data-photo>${p.avatar ? 'Cambiar foto' : 'Subir foto'}</button>
        ${p.avatar ? '<button type="button" class="link" data-nophoto>Quitar foto</button>' : ''}
        <input type="color" data-f="color" value="${esc(p.color || COLORS[0])}" title="Color" aria-label="Color del perfil">
      </div>
      <div class="fields">
        <label class="lbl">Nombre del perfil<input type="text" data-f="name" value="${esc(p.name || '')}" maxlength="40" placeholder="Ana"></label>
        <label class="lbl">Nombre al enviar<input type="text" data-f="display_name" value="${esc(p.display_name || '')}" maxlength="80" placeholder="${esc(state.config?.fromName || '')}"></label>
        <label class="lbl full">Enviar por defecto desde<select data-f="default_from">${senders.map((s) => `<option value="${esc(s.address)}" ${s.address === p.default_from ? 'selected' : ''}>${esc(s.address)}</option>`).join('')}</select></label>
        <div class="lbl full">Direcciones que ve (ninguna marcada = todas)
          <div class="addrs">${addrs.map((a) => `<label><input type="checkbox" data-addr value="${esc(a)}" ${mine.has(a) ? 'checked' : ''}>${esc(a.split('@')[0])}@</label>`).join('') || 'No hay direcciones'}</div></div>
        <label class="lbl full">Firma (texto; {{email}} pone la dirección desde la que envías)<textarea data-f="signature" maxlength="2000" placeholder="Un saludo,&#10;Tu nombre · Tu puesto">${esc(p.signature || '')}</textarea></label>
      </div>
      <div class="acts">
        <button class="btn p" type="button" data-save>Guardar</button>
        ${p.id ? `<button class="icon danger" type="button" data-del title="Borrar perfil" aria-label="Borrar perfil ${esc(p.name)}">${I.trash}</button>` : ''}
      </div>
    </div>`;
  }
  function renderProfiles(extra = null) {
    $('#prof-list').innerHTML = state.profiles.map(profRow).join('') + (extra ? profRow(extra) : '');
  }
  $('#prof-new').onclick = () => {
    if ($('.prof-row[data-id=""]')) return $('.prof-row[data-id=""] [data-f=name]').focus();
    renderProfiles({ name: '', color: COLORS[state.profiles.length % COLORS.length], addresses: [], default_from: state.config?.defaultFrom });
    const row = $('.prof-row[data-id=""]'); row.scrollIntoView({ block: 'nearest' }); $('[data-f=name]', row).focus();
  };
  function rowData(row) {
    const old = state.profiles.find((p) => p.id === row.dataset.id) || {};
    return {
      id: row.dataset.id || undefined,
      name: $('[data-f=name]', row).value,
      display_name: $('[data-f=display_name]', row).value,
      default_from: $('[data-f=default_from]', row).value,
      color: $('[data-f=color]', row).value,
      signature: $('[data-f=signature]', row).value,
      addresses: [...row.querySelectorAll('[data-addr]:checked')].map((c) => c.value),
      avatar: row.dataset.avatar !== undefined ? row.dataset.avatar : (old.avatar || null),
      sort: old.sort ?? state.profiles.length,
    };
  }
  $('#prof-list').addEventListener('click', async (e) => {
    const row = e.target.closest('.prof-row'); if (!row) return;
    if (e.target.closest('[data-photo]')) { photoTarget = row; $('#prof-photo').click(); return; }
    if (e.target.closest('[data-nophoto]')) {
      row.dataset.avatar = '';
      const d = rowData(row); $('[data-av]', row).innerHTML = avatarHtml({ ...d, avatar: null }, 'md');
      e.target.remove(); return;
    }
    if (e.target.closest('[data-save]')) {
      try {
        const r = await post('/api/profiles', rowData(row));
        toast('Perfil guardado');
        await loadProfiles();
        if (!state.profile) { const p = state.profiles.find((x) => x.id === r.id); if (p) setProfile(p); }
        renderMe(); renderProfiles(); renderFolders(); loadStats(); loadList();
        if (picker.classList.contains('open')) openPicker();
      } catch (err) { toast(err.message, true); }
      return;
    }
    if (e.target.closest('[data-del]')) {
      const p = state.profiles.find((x) => x.id === row.dataset.id); if (!p) return;
      if (!confirm(`¿Borrar el perfil "${p.name}"?\n\nNo se borra ningún correo.`)) return;
      try {
        await post('/api/profiles/delete', { id: p.id }); toast('Perfil borrado');
        await loadProfiles();
        if (state.profile?.id === p.id || !state.profile) { localStorage.removeItem('profile'); setProfile(null); closeProfiles(); openPicker(); }
        renderMe(); renderProfiles();
      } catch (err) { toast(err.message, true); }
    }
  });
  $('#prof-list').addEventListener('input', (e) => {
    if (e.target.dataset.f !== 'color' && e.target.dataset.f !== 'name') return;
    const row = e.target.closest('.prof-row'); const d = rowData(row);
    $('[data-av]', row).innerHTML = avatarHtml(d, 'md');
  });
  // Foto: se recorta al centro y se reduce a 160x160 en el navegador (unos 10-20 KB)
  $('#prof-photo').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || !photoTarget) return;
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = 160;
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 160, 160);
      URL.revokeObjectURL(img.src);
      const url = c.toDataURL('image/jpeg', 0.85);
      photoTarget.dataset.avatar = url;
      $('[data-av]', photoTarget).innerHTML = avatarHtml({ ...rowData(photoTarget), avatar: url }, 'md');
      toast('Foto lista: pulsa Guardar');
    } catch { toast('No se pudo leer la imagen', true); }
  };
  $('#prof-close').onclick = closeProfiles;
  profModal.addEventListener('click', (e) => { if (e.target === profModal) closeProfiles(); });

  // ---------- buscador / filtros ----------
  let qT;
  $('#q').addEventListener('input', (e) => { clearTimeout(qT); qT = setTimeout(() => { state.q = e.target.value.trim(); loadList(); }, 300); });
  $('#unread').onclick = (e) => { state.unread = state.unread ? '' : '1'; e.currentTarget.setAttribute('aria-pressed', String(!!state.unread)); loadList(); };
  $('#folder-select').onchange = (e) => {
    if (e.target.value === '__manage') { e.target.value = state.view; openAddrs(); return; }
    go(e.target.value);
  };
  $('#more').onclick = () => loadList(true);

  // ---------- atajos de teclado ----------
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) {
      if (e.key === 'Escape') { closeCompose(); closeAddrs(); closeProfiles(); e.target.blur?.(); }
      return;
    }
    const idx = state.items.findIndex((x) => x.id === state.openId);
    switch (e.key) {
      case 'c': e.preventDefault(); openCompose('new'); break;
      case '/': e.preventDefault(); $('#q').focus(); break;
      case 'r': if (state.open) { e.preventDefault(); openCompose('reply', state.open); } break;
      case 'e': if (state.open) act('archive'); break;
      case '#': if (state.open) act('delete'); break;
      case 'j': if (state.items[idx + 1]) go(state.view, state.items[idx + 1].id); break;
      case 'k': if (idx > 0) go(state.view, state.items[idx - 1].id); break;
      case 'Escape': if (profModal.classList.contains('open')) closeProfiles(); else if (picker.classList.contains('open')) { if (state.profile) closePicker(); } else if (modal.classList.contains('open')) closeAddrs(); else if (sheet.classList.contains('open')) closeCompose(); else if (state.openId) go(state.view); break;
    }
  });

  // ---------- arranque ----------
  async function route() {
    const { view, id } = parseHash();
    const changed = view !== state.view || !state.loaded;
    state.view = view; state.loaded = true;
    renderFolders();
    if (changed) { state.category = ''; state.items = []; state.cursor = null; await loadList(); }
    await openEmail(id);
  }
  window.addEventListener('hashchange', route);

  (async () => {
    try {
      state.config = await api('/api/config');
    } catch {}
    await loadProfiles();
    const saved = state.profiles.find((p) => p.id === localStorage.getItem('profile'));
    if (saved || state.profiles.length === 1) setProfile(saved || state.profiles[0]);
    else { renderMe(); openPicker(); }
    await Promise.all([loadStats(), route()]);
    // refresco suave cada 60 s (solo si la pestaña está visible)
    setInterval(() => { if (document.visibilityState === 'visible' && !sheet.classList.contains('open')) { loadStats(); if (!state.cursor || state.items.length <= 40) loadList(); } }, 60000);
  })();
})();
