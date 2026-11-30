/* Saloni's Progress Bar: the list, saving and syncing, and the owner's editing screen. */
(function () {
  'use strict';

  var CFG = window.SALONI_CONFIG || {}, PRIV = window.SALONI_PRIVATE || {}, FX = window.SalFX;
  var NAME = CFG.name || 'Saloni';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  /* ---------- Storage on this phone ---------- */
  var LS = { board: 'saloni-board-v2', out: 'saloni-outbox-v2', owner: 'saloni-owner-v2', key: 'saloni-key-v1', bid: 'saloni-bid-v1' };
  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var DEFAULT_TEXT = {
    line1: 'I knew you could do it.',
    line2: 'So proud of you.',
    line3: 'Every change on your list is part of your life now.',
    shout: 'YOU DID ITTTTTTTT',
    from: '',
    goal: ''
  };
  var SAMPLES = [
    ['Mornings', 'A glass of water before coffee', 'One full glass, first thing.'],
    ['Mornings', 'Breakfast, every morning', ''],
    ['Days', 'A 20-minute walk, daily', 'Outside counts double.'],
    ['Days', 'Stretch between long sittings', ''],
    ['Evenings', 'Phone down by 11 pm', ''],
    ['Evenings', 'Ten pages before sleep', '']
  ];

  /* ---------- The board: changes, ticks, words ---------- */
  function normalize(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
    ['changes', 'done', 'text'].forEach(function (k) { if (!b[k] || typeof b[k] !== 'object' || Array.isArray(b[k])) b[k] = {}; });
    return b;
  }
  function applyPath(root, segs, val) {
    var o = root;
    for (var i = 0; i < segs.length - 1; i++) {
      var s = segs[i];
      if (s === '__proto__' || s === 'constructor' || s === 'prototype') return;
      if (!own(o, s) || !o[s] || typeof o[s] !== 'object') o[s] = {};
      o = o[s];
    }
    var last = segs[segs.length - 1];
    if (last === '__proto__' || last === 'constructor' || last === 'prototype') return;
    if (val === null || val === undefined) delete o[last]; else o[last] = val;
  }

  // The list's place in the database is worked out from a secret key that is never in this code.
  var DB = String(CFG.db || '').replace(/\/+$/, '');
  var REMOTE = '', board = normalize(null), outbox = [];
  function loadLocal(bid) {
    if (bid && lsGet(LS.bid, '') !== bid) {       // a different list than last time: drop the old saved copy
      try { localStorage.removeItem(LS.board); localStorage.removeItem(LS.out); } catch (e) {}
      lsSet(LS.bid, bid);
    }
    var cached = lsGet(LS.board, null);
    board = normalize(cached);
    outbox = REMOTE ? lsGet(LS.out, []) : [];
    if (!Array.isArray(outbox)) outbox = [];
    if (!REMOTE && !cached) {
      SAMPLES.forEach(function (s, i) { board.changes['sample' + i] = { title: s[1], note: s[2], group: s[0], order: i, sample: true }; });
      lsSet(LS.board, board);
    }
  }

  function write(path, val) {
    applyPath(board, path.split('/'), val);
    normalize(board);
    lsSet(LS.board, board);
    if (REMOTE) { outbox.push({ p: path, v: val === undefined ? null : val }); lsSet(LS.out, outbox); flush(); }
    refresh();
  }

  /* ---------- Shared database (Firebase Realtime Database, plain web interface) ---------- */
  var net = null, flushing = false, retryT = 0, es = null;
  function setNet(ok) { if (net !== ok) { net = ok; showNet(); } }
  function flush() {
    if (!REMOTE || flushing || !outbox.length) return;
    flushing = true;
    var op = outbox[0];
    fetch(REMOTE + '/' + op.p + '.json', op.v === null ? { method: 'DELETE' } : { method: 'PUT', body: JSON.stringify(op.v) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); outbox.shift(); lsSet(LS.out, outbox); flushing = false; setNet(true); flush(); })
      .catch(function () { flushing = false; setNet(false); clearTimeout(retryT); retryT = setTimeout(flush, 8000); });
  }
  function onRemote(merge) {
    return function (e) {
      var m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m || typeof m.path !== 'string') return;
      var segs = m.path.split('/').filter(Boolean);
      if (merge && m.data && typeof m.data === 'object') Object.keys(m.data).forEach(function (k) { applyPath(board, segs.concat(k), m.data[k]); });
      else if (!segs.length) board = m.data;
      else applyPath(board, segs, m.data);
      board = normalize(board);
      outbox.forEach(function (op) { applyPath(board, op.p.split('/'), op.v); });   // keep edits that haven't reached the server yet
      normalize(board);
      lsSet(LS.board, board);
      setNet(true);
      refresh();
    };
  }
  function connect() {
    if (!REMOTE || !window.EventSource) return;
    try { es = new EventSource(REMOTE + '.json'); } catch (e) { return; }
    es.addEventListener('put', onRemote(false));
    es.addEventListener('patch', onRemote(true));
    es.onopen = function () { setNet(true); flush(); };
    es.onerror = function () { setNet(false); if (es.readyState === 2) setTimeout(connect, 6000); };
  }
  window.addEventListener('online', function () { flush(); });

  /* ---------- Reading the board ---------- */
  var list = [], TOTAL = 0;
  function ordered() {
    var arr = [];
    Object.keys(board.changes).forEach(function (id) {
      var c = board.changes[id];
      if (c && typeof c === 'object' && c.title) arr.push({ id: id, title: String(c.title), note: c.note ? String(c.note) : '', group: c.group ? String(c.group) : '', order: +c.order || 0, sample: !!c.sample });
    });
    var byOrder = function (a, b) { return a.order - b.order || (a.id < b.id ? -1 : 1); };
    arr.sort(byOrder);
    var gi = Object.create(null), n = 0;
    arr.forEach(function (c) { if (gi[c.group] === undefined) gi[c.group] = n++; });
    arr.sort(function (a, b) { return gi[a.group] - gi[b.group] || byOrder(a, b); });
    return arr;
  }
  function isDone(id) { return !!board.done[id]; }
  function doneCount() { var n = 0; list.forEach(function (c) { if (isDone(c.id)) n++; }); return n; }
  function text() {
    var t = {}, pt = PRIV.text || {};
    Object.keys(DEFAULT_TEXT).forEach(function (k) { t[k] = own(board.text, k) ? String(board.text[k]) : own(pt, k) ? String(pt[k]) : DEFAULT_TEXT[k]; });
    return t;
  }
  function design(id) { var h = 0; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return h % 5; }
  function fmtDate(ts) {
    var d = new Date(ts), opts = { day: 'numeric', month: 'short' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    try { return new Intl.DateTimeFormat(undefined, opts).format(d); } catch (e) { return d.toDateString(); }
  }

  /* ---------- The list she sees ---------- */
  var refs = {}, lastSig = null;
  function renderList() {
    var host = $('groups'), cur = null, ul = null;
    host.textContent = ''; refs = {};
    list.forEach(function (c) {
      if (cur !== c.group || !ul) {
        cur = c.group;
        var sec = el('section', 'group');
        if (c.group) sec.appendChild(el('h2', 'group-title', c.group));
        ul = el('ul', 'items'); sec.appendChild(ul); host.appendChild(sec);
      }
      var li = el('li', 'item'), label = el('label'), input = el('input'), tick = el('span', 'tick');
      input.type = 'checkbox'; input.id = 'chk-' + c.id;
      tick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
      var tx = el('span', 'text');
      tx.appendChild(el('span', 'title', c.title));
      if (c.note) tx.appendChild(el('span', 'note', c.note));
      var when = el('span', 'when'); when.hidden = true; tx.appendChild(when);
      var perch = el('img', 'perch'); perch.alt = ''; perch.hidden = true; perch.src = FX.icon(design(c.id));
      label.appendChild(input); label.appendChild(tick); label.appendChild(tx); label.appendChild(perch);
      li.appendChild(label); ul.appendChild(li);
      refs[c.id] = { li: li, input: input, tick: tick, when: when, perch: perch };
      input.addEventListener('change', function () { onToggle(c.id); });
    });
  }

  var shownPct = 0, pctRaf = 0, calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function animatePct(to) {
    cancelAnimationFrame(pctRaf);
    if (calm || to === shownPct) { shownPct = to; $('pct').textContent = to; return; }
    var from = shownPct, t0 = performance.now();
    (function step(now) {
      var k = Math.min((now - t0) / 800, 1), e = 1 - Math.pow(1 - k, 3);
      shownPct = Math.round(from + (to - from) * e);
      $('pct').textContent = shownPct;
      if (k < 1) pctRaf = requestAnimationFrame(step);
    })(t0);
  }
  function update() {
    var d = doneCount(), pct = TOTAL ? Math.round(d / TOTAL * 100) : 0;
    $('barFill').style.width = pct + '%';
    $('barFill').setAttribute('data-empty', d === 0 ? 'true' : 'false');
    $('bar').setAttribute('aria-valuenow', pct);
    $('bar').setAttribute('aria-valuetext', d + ' of ' + TOTAL + ' changes made');
    $('barSeg').style.setProperty('--n', TOTAL || 1);
    $('barSeg').hidden = TOTAL < 2 || TOTAL > 24;
    animatePct(pct);
    var count = $('count');
    count.textContent = '';
    if (!TOTAL) count.appendChild(document.createTextNode('No changes on the list yet.'));
    else {
      count.appendChild(el('b', null, d + ' of ' + TOTAL));
      count.appendChild(document.createTextNode(
        d === TOTAL ? (TOTAL === 1 ? ' change. Yours now.' : ' changes. All of them yours now.') :
        d === 0 ? ' changes are part of your life. Start with any one.' :
        (d === 1 ? ' change is' : ' changes are') + ' part of your life. ' + (TOTAL - d) + ' to go.'));
    }
    list.forEach(function (c) {
      var r = refs[c.id], ts = board.done[c.id];
      if (!r) return;
      r.li.classList.toggle('done', !!ts);
      r.input.checked = !!ts;
      r.when.hidden = !ts; r.perch.hidden = !ts;
      if (ts) r.when.textContent = 'Part of your life since ' + fmtDate(ts);
    });
    $('empty').hidden = TOTAL > 0;
    $('lede').hidden = TOTAL === 0;
    $('sample').hidden = !list.some(function (c) { return c.sample; });
    $('allDone').hidden = !TOTAL || d !== TOTAL;
    $('allDoneText').textContent = (TOTAL === 1 ? 'Your change is' : 'All ' + TOTAL + ' changes are') + ' part of your life now, ' + NAME + '.';
    var goal = text().goal;
    $('goal').hidden = !goal || !TOTAL;
    $('goal').textContent = goal;
  }
  function refresh() {
    list = ordered(); TOTAL = list.length;
    var sig = JSON.stringify(list.map(function (c) { return [c.id, c.title, c.note, c.group]; }));
    if (sig !== lastSig) { renderList(); lastSig = sig; }
    update();
    if (!$('desk').hidden) renderDesk();
  }

  var toastTimer = 0;
  function showToast(sub) {
    $('toastHead').textContent = 'Congratulations, ' + NAME + '!';
    $('toastSub').textContent = sub;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').classList.remove('show'); }, 3600);
  }
  function cheer(d) {
    var left = TOTAL - d;
    if (left === 1) return d + ' of ' + TOTAL + ' done. Just one more to go.';
    if (d === 1) return 'The first one is the hardest. ' + left + ' to go.';
    if (d * 2 === TOTAL) return 'Halfway there. ' + d + ' of ' + TOTAL + ' done.';
    return d + ' of ' + TOTAL + ' done. ' + left + ' to go.';
  }

  var finaleTimer = 0;
  function onToggle(id) {
    var r = refs[id];
    clearTimeout(finaleTimer);
    var b = r.tick.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    if (!r.input.checked) { write('done/' + id, null); return; }
    write('done/' + id, Date.now());
    r = refs[id];
    r.tick.classList.remove('just'); void r.tick.offsetWidth; r.tick.classList.add('just');
    FX.confetti(x, y, 26);
    FX.release(x, y, design(id));
    var d = doneCount();
    if (d === TOTAL) {
      $('toast').classList.remove('show');
      finaleTimer = setTimeout(function () { if (TOTAL && doneCount() === TOTAL) playFinale(); }, 1300);
    } else {
      showToast(cheer(d));
      if (d * 2 === TOTAL || TOTAL - d === 1) setTimeout(FX.flyby, 450);
    }
  }
  function playFinale() {
    FX.play({
      name: NAME, total: TOTAL, text: text(),
      designs: list.map(function (c) { return design(c.id); }),
      bar: $('bar').getBoundingClientRect(),
      onClose: function () { window.scrollTo(0, 0); }
    });
  }
  $('replayBtn').addEventListener('click', playFinale);

  function showNet() {
    var p = $('netStatus');
    p.hidden = !REMOTE || net !== false;
    p.textContent = 'Offline right now. Your ticks are saved and will sync when you’re back online.';
    if (!$('desk').hidden) deskStatus();
  }

  /* ---------- Owner's editing screen ---------- */
  function hash(str) {   // keeps the PIN itself out of the database; it stops accidents, it is not a vault
    var h1 = 0xdeadbeef ^ str.length, h2 = 0x41c6ce57 ^ str.length;
    for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  function unlocked() { return !!board.pinHash && lsGet(LS.owner, '') === board.pinHash; }
  var openId = null, armed = null, armT = 0;

  function openDesk() {
    $('desk').hidden = false;
    document.documentElement.classList.add('locked');
    openId = null;
    fillText();
    renderDesk();
    $('desk').scrollTop = 0;
  }
  function closeDesk() {
    $('desk').hidden = true;
    document.documentElement.classList.remove('locked');
  }
  $('deskOpen').addEventListener('click', openDesk);
  $('deskClose').addEventListener('click', closeDesk);

  function deskStatus() {
    $('deskStatus').textContent = !REMOTE ? 'Not connected to a shared database yet, so edits stay on this phone.'
      : net === false ? 'Offline. Edits are saved here and will sync when you’re back online.'
      : 'Connected. ' + NAME + ' sees your edits straight away, and you see her ticks.';
  }
  function renderDesk() {
    var ok = unlocked();
    $('pinForm').hidden = ok;
    $('deskBody').hidden = !ok;
    if (!ok) {
      var fresh = !board.pinHash;
      $('pinLabel').textContent = fresh ? 'Choose a PIN' : 'Enter your PIN';
      $('pinHint').textContent = fresh ? 'At least 4 digits. You’ll need it to edit the list from another phone.' : 'Only the person who set up this list can edit it.';
      $('pinGo').textContent = fresh ? 'Set PIN' : 'Unlock';
      return;
    }
    deskStatus();
    var d = doneCount();
    $('deskCount').textContent = TOTAL ? 'Changes (' + TOTAL + ')' : 'Changes';
    var last = 0; list.forEach(function (c) { if (board.done[c.id] > last) last = board.done[c.id]; });
    $('deskProgress').textContent = !TOTAL ? 'Nothing to tick yet.' : d + ' of ' + TOTAL + ' ticked' + (last ? '. Latest tick: ' + fmtDate(last) + '.' : '.');
    $('samplesRow').hidden = !list.some(function (c) { return c.sample; });
    var dl = $('groupList'), seen = {}; dl.textContent = '';
    list.forEach(function (c) { if (c.group && !seen[c.group]) { seen[c.group] = 1; var o = el('option'); o.value = c.group; dl.appendChild(o); } });
    if (openId && !board.changes[openId]) openId = null;
    if (!openId || !$('deskList').firstChild) renderDeskList();
    renderReset(false);
  }
  function renderDeskList() {
    var host = $('deskList'); host.textContent = '';
    if (!list.length) { var e = el('div', 'drow-main'); e.appendChild(el('span', 'drow-meta', 'No changes yet. Add the first one above.')); host.appendChild(e); return; }
    list.forEach(function (c, idx) {
      var row = el('div', 'drow'), main = el('div', 'drow-main'), tx = el('div', 'drow-text');
      tx.appendChild(el('span', 'drow-title', c.title));
      var meta = [c.group || 'No group']; if (isDone(c.id)) meta.push('ticked ' + fmtDate(board.done[c.id])); if (c.sample) meta.push('sample');
      tx.appendChild(el('span', 'drow-meta', meta.join(' · ')));
      var eb = el('button', 'btn small', openId === c.id ? 'Close' : 'Edit'); eb.type = 'button';
      eb.addEventListener('click', function () { openId = openId === c.id ? null : c.id; armed = null; renderDeskList(); });
      main.appendChild(tx); main.appendChild(eb); row.appendChild(main);
      if (openId === c.id) row.appendChild(editForm(c, idx));
      host.appendChild(row);
    });
  }
  function field(id, label, value, max) {
    var f = el('div', 'field'), l = el('label', null, label), i = el('input');
    l.htmlFor = id; i.id = id; i.type = 'text'; i.maxLength = max; i.value = value;
    f.appendChild(l); f.appendChild(i);
    return { wrap: f, input: i };
  }
  function editForm(c, idx) {
    var form = el('form', 'drow-form');
    var t = field('e-title-' + c.id, 'The change', c.title, 220), n = field('e-note-' + c.id, 'Note (optional)', c.note, 200), g = field('e-group-' + c.id, 'Group (optional)', c.group, 40);
    t.input.required = true; g.input.setAttribute('list', 'groupList');
    form.appendChild(t.wrap); form.appendChild(n.wrap); form.appendChild(g.wrap);
    var row = el('div', 'row');
    var save = el('button', 'btn primary small', 'Save'); save.type = 'submit';
    var up = el('button', 'btn small', 'Move up'); up.type = 'button';
    var down = el('button', 'btn small', 'Move down'); down.type = 'button';
    var del = el('button', 'btn small danger', armed === c.id ? 'Tap again to delete' : 'Delete'); del.type = 'button';
    var prev = list[idx - 1], next = list[idx + 1];
    up.disabled = !prev || prev.group !== c.group; down.disabled = !next || next.group !== c.group;
    row.appendChild(save); row.appendChild(up); row.appendChild(down); row.appendChild(del);
    form.appendChild(row);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var title = t.input.value.trim(); if (!title) return;
      openId = null;
      write('changes/' + c.id, { title: title, note: n.input.value.trim(), group: g.input.value.trim(), order: c.order });
    });
    up.addEventListener('click', function () { move(idx, -1); });
    down.addEventListener('click', function () { move(idx, 1); });
    del.addEventListener('click', function () {
      if (armed !== c.id) { armed = c.id; del.textContent = 'Tap again to delete'; clearTimeout(armT); armT = setTimeout(function () { armed = null; del.textContent = 'Delete'; }, 4000); return; }
      armed = null; openId = null;
      if (isDone(c.id)) write('done/' + c.id, null);
      write('changes/' + c.id, null);
    });
    return form;
  }
  function move(idx, dir) {
    var ids = list.map(function (c) { return c.id; }), j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    var tmp = ids[idx]; ids[idx] = ids[j]; ids[j] = tmp;
    var id = list[idx].id;
    ids.forEach(function (cid, i) { if ((+board.changes[cid].order || 0) !== i) write('changes/' + cid + '/order', i); });
    openId = id; renderDeskList();
  }

  $('pinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pin = $('pinInput').value.trim();
    if (pin.length < 4) return;
    var h = hash('saloni:' + pin);
    if (!board.pinHash) { lsSet(LS.owner, h); $('pinInput').value = ''; write('pinHash', h); return; }
    if (h === board.pinHash) { lsSet(LS.owner, h); $('pinInput').value = ''; $('pinErr').hidden = true; renderDesk(); }
    else { $('pinErr').hidden = false; $('pinInput').select(); }
  });
  $('lockBtn').addEventListener('click', function () { lsSet(LS.owner, ''); renderDesk(); });

  $('addForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var title = $('addTitle').value.trim(); if (!title) return;
    var max = -1; list.forEach(function (c) { if (c.order > max) max = c.order; });
    var id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    openId = null;
    write('changes/' + id, { title: title, note: $('addNote').value.trim(), group: $('addGroup').value.trim(), order: max + 1 });
    $('addTitle').value = ''; $('addNote').value = '';
    $('addTitle').focus();
  });
  $('clearSamples').addEventListener('click', function () {
    openId = null;
    list.filter(function (c) { return c.sample; }).forEach(function (c) {
      if (isDone(c.id)) write('done/' + c.id, null);
      write('changes/' + c.id, null);
    });
  });

  var TEXT_FIELDS = { line1: 'tLine1', line2: 'tLine2', line3: 'tLine3', shout: 'tShout', from: 'tFrom', goal: 'tGoal' };
  function fillText() { var t = text(); Object.keys(TEXT_FIELDS).forEach(function (k) { $(TEXT_FIELDS[k]).value = t[k]; }); $('textSaved').hidden = true; }
  function readText() { var t = {}; Object.keys(TEXT_FIELDS).forEach(function (k) { t[k] = $(TEXT_FIELDS[k]).value.trim(); }); return t; }
  $('textForm').addEventListener('submit', function (e) {
    e.preventDefault();
    write('text', readText());
    $('textSaved').hidden = false;
    setTimeout(function () { $('textSaved').hidden = true; }, 2500);
  });
  $('previewFinale').addEventListener('click', function () {
    var t = readText();
    FX.play({ name: NAME, total: TOTAL, text: t, designs: list.map(function (c) { return design(c.id); }), bar: null });
  });

  function renderReset(confirming) {
    var box = $('resetBox'); box.textContent = '';
    if (!confirming) {
      var b = el('button', 'btn small', 'Clear every tick'); b.type = 'button'; b.id = 'resetAsk'; b.disabled = !doneCount();
      b.addEventListener('click', function () { renderReset(true); });
      box.appendChild(b); return;
    }
    box.appendChild(el('span', 'hint', 'Clear every tick and start her bar from zero?'));
    var yes = el('button', 'btn small danger', 'Yes, clear them'); yes.type = 'button'; yes.id = 'resetYes';
    var no = el('button', 'btn small', 'Keep them'); no.type = 'button'; no.id = 'resetNo';
    yes.addEventListener('click', function () { write('done', null); });
    no.addEventListener('click', function () { renderReset(false); });
    box.appendChild(yes); box.appendChild(no);
  }

  /* ---------- Boot ---------- */
  $('h1name').textContent = NAME + '’s';
  $('madeFor').textContent = 'Made for ' + NAME + ', with love.';
  function start(bid) {
    REMOTE = bid ? DB + '/boards/' + encodeURIComponent(bid) : '';
    loadLocal(bid);
    $('gate').hidden = true;
    list = ordered(); TOTAL = list.length;
    shownPct = TOTAL ? Math.round(doneCount() / TOTAL * 100) : 0;
    lastSig = null;
    refresh();
    connect();
    flush();
    if (location.hash === '#finale') setTimeout(playFinale, 700);
  }

  /* ---------- The key: who may open this list ---------- */
  function hashKey() { var m = /^#k-([a-z0-9-]{8,80})$/i.exec(location.hash); return m ? m[1].toLowerCase() : ''; }
  function boardId(key) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode('saloni-board:' + key)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 40);
    });
  }
  // The home-screen copy of the app on iPhone has its own storage; this second place is often shared with the browser.
  function vaultGet() {
    try { return caches.open('saloni-key-v1').then(function (c) { return c.match('key'); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; }); }
    catch (e) { return Promise.resolve(null); }
  }
  function remember(key, bid) {
    lsSet(LS.key, { key: key, bid: bid });
    try { caches.open('saloni-key-v1').then(function (c) { return c.put('key', new Response(JSON.stringify({ key: key, bid: bid }))); }).catch(function () {}); } catch (e) {}
  }
  function tryKey(key) {   // resolves to the list id, or 'bad' (wrong key), or 'offline'
    if (!window.crypto || !crypto.subtle) return Promise.resolve('offline');
    return boardId(key).then(function (bid) {
      return fetch(DB + '/boards/' + bid + '.json?shallow=true').then(function (r) {
        return r.ok ? bid : (r.status === 401 || r.status === 403) ? 'bad' : 'offline';
      }, function () { return 'offline'; });
    });
  }
  function showGate(msg) {
    $('gate').hidden = false;
    $('gateErr').hidden = !msg; $('gateErr').textContent = msg || '';
    $('gateGo').disabled = false;
  }
  function useKey(key) {
    return tryKey(key).then(function (res) {
      if (res === 'bad') { showGate('That key doesn’t match. Check it and try again.'); return; }
      if (res === 'offline') { showGate('Couldn’t check the key. Make sure you’re online and try again.'); return; }
      remember(key, res); start(res);
    });
  }
  $('gateForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var key = $('gateInput').value.trim().toLowerCase().replace(/^.*#k-/, '').replace(/\s+/g, '');
    if (key.length < 8) { showGate('That key looks too short.'); return; }
    $('gateGo').disabled = true;
    useKey(key);
  });
  function boot() {
    if (!DB) { start(''); return; }
    if (CFG.board) { start(CFG.board); return; }
    var saved = lsGet(LS.key, null), fromLink = hashKey();
    if (saved && saved.key && saved.bid && (!fromLink || fromLink === saved.key)) { start(saved.bid); return; }
    if (fromLink) { useKey(fromLink); return; }
    vaultGet().then(function (v) { if (v && v.key && v.bid) { lsSet(LS.key, v); start(v.bid); } else showGate(''); });
  }
  boot();
  window.addEventListener('hashchange', function () { if (location.hash === '#finale' && !FX.playing()) playFinale(); });
})();
