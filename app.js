(() => {
  'use strict';

  const APP_VERSION = '1.0';
  const E = window.SudokuEngine;
  const BANK = window.PUZZLE_BANK;
  const STORE_KEY = 'sudoku.v1';
  const LEVEL_NAME = { 1: 'Fácil', 2: 'Medio', 3: 'Difícil', 4: 'Experto' };

  const $ = (s) => document.querySelector(s);
  const bit = (d) => 1 << d;

  // ---------- Datos persistentes ----------
  function defaults() {
    const lv = () => ({ played: 0, won: 0, best: null, total: 0 });
    return {
      game: null,
      settings: { showErrors: true, highlightSame: true, autoClearNotes: true, theme: 'auto' },
      stats: { levels: { 1: lv(), 2: lv(), 3: lv(), 4: lv() }, streak: { current: 0, best: 0, last: null }, daily: {} },
    };
  }
  function load() {
    const d = defaults();
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return d;
      const s = JSON.parse(raw);
      return {
        game: s.game || null,
        settings: { ...d.settings, ...(s.settings || {}) },
        stats: {
          levels: { ...d.stats.levels, ...((s.stats && s.stats.levels) || {}) },
          streak: { ...d.stats.streak, ...((s.stats && s.stats.streak) || {}) },
          daily: (s.stats && s.stats.daily) || {},
        },
      };
    } catch (e) {
      return d;
    }
  }
  let data = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { /* almacenamiento lleno o privado */ }
  }

  // ---------- Utilidades ----------
  function dateKey(d = new Date()) {
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function yesterdayKey() { const d = new Date(); d.setDate(d.getDate() - 1); return dateKey(d); }
  function dailyLevel(d = new Date()) { const w = d.getDay(); return w === 0 || w === 6 ? 3 : 2; }
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function fmtTime(ms) {
    const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }
  function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }
  function currentStreak() {
    const s = data.stats.streak;
    return s.last === dateKey() || s.last === yesterdayKey() ? s.current : 0;
  }

  // ---------- Estado de la sesión ----------
  let view = 'home';
  let selected = -1;
  let pencil = false;
  let paused = false;
  let history = [];
  let flagged = -1;     // casilla señalada por una pista de error
  let solution = null;  // array de la partida actual
  let lastTick = 0;
  let saveCounter = 0;

  // ---------- Tema ----------
  function applyTheme() {
    const t = data.settings.theme;
    if (t === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
  }

  // ---------- Navegación ----------
  function show(name) {
    view = name;
    for (const id of ['home', 'game', 'stats', 'settings']) $(`#view-${id}`).hidden = id !== name;
    if (name === 'home') renderHome();
    if (name === 'game') { renderGame(); }
    if (name === 'stats') renderStats();
    if (name === 'settings') renderSettings();
    window.scrollTo(0, 0);
    syncTimer();
  }
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      if (view === 'game') save();
      show(go.dataset.go);
    }
  });

  // ---------- Diálogo de confirmación ----------
  function confirmSheet(title, body, okLabel) {
    const dlg = $('#dlg-confirm');
    $('#confirm-title').textContent = title;
    $('#confirm-body').textContent = body;
    $('#confirm-ok').textContent = okLabel;
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise((res) => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'), { once: true }));
  }

  // ---------- Partidas ----------
  function startGame(level, daily = null) {
    const seed = daily ? hashStr(`reto-${daily}`) : (Math.random() * 4294967296) >>> 0;
    const rng = E.mulberry32(seed);
    const list = BANK[level];
    const puzzle = E.transform(list[Math.floor(rng() * list.length)], rng);
    const sol = E.solve(E.parse(puzzle));
    data.game = {
      level, daily, puzzle,
      solution: E.stringify(sol),
      values: E.parse(puzzle),
      notes: new Array(81).fill(0),
      mistakes: 0, hints: 0, elapsed: 0, done: false,
    };
    data.stats.levels[level].played++;
    save();
    resetSession();
    show('game');
  }
  function resetSession() {
    history = [];
    selected = -1;
    pencil = false;
    paused = false;
    flagged = -1;
    solution = data.game ? E.parse(data.game.solution) : null;
    setHint('');
  }
  async function requestGame(level, daily = null) {
    const g = data.game;
    if (g && !g.done) {
      if (daily && g.daily === daily) { resetSession(); show('game'); return; }
      const ok = await confirmSheet(
        '¿Dejar la partida a medias?',
        `Tienes un ${LEVEL_NAME[g.level].toLowerCase()} en ${fmtTime(g.elapsed)}. Si empiezas otro, se pierde.`,
        'Empezar'
      );
      if (!ok) return;
    }
    startGame(level, daily);
  }

  const isGiven = (i) => data.game.puzzle[i] !== '0';

  function pushHistory() {
    const g = data.game;
    history.push({ values: g.values.slice(), notes: g.notes.slice(), selected });
    if (history.length > 300) history.shift();
  }
  function clearPeerNotes(i, d) {
    if (!data.settings.autoClearNotes) return;
    for (const p of E.PEERS[i]) data.game.notes[p] &= ~bit(d);
  }

  function inputDigit(d) {
    const g = data.game;
    if (!g || g.done || paused || selected < 0 || isGiven(selected)) return;
    const i = selected;
    if (pencil) {
      if (g.values[i]) { setHint('Las notas van en casillas vacías. Borra el número primero.'); return; }
      pushHistory();
      g.notes[i] ^= bit(d);
    } else {
      pushHistory();
      if (g.values[i] === d) {
        g.values[i] = 0;
      } else {
        g.values[i] = d;
        g.notes[i] = 0;
        if (d !== solution[i]) g.mistakes++;
        clearPeerNotes(i, d);
      }
      if (flagged === i) flagged = -1;
    }
    setHint('');
    afterMove();
  }
  function erase() {
    const g = data.game;
    if (!g || g.done || paused || selected < 0 || isGiven(selected)) return;
    if (!g.values[selected] && !g.notes[selected]) return;
    pushHistory();
    g.values[selected] = 0;
    g.notes[selected] = 0;
    if (flagged === selected) flagged = -1;
    afterMove();
  }
  function undo() {
    const g = data.game;
    if (!g || g.done || paused || !history.length) return;
    const h = history.pop();
    g.values = h.values;
    g.notes = h.notes;
    selected = h.selected;
    flagged = -1;
    setHint('');
    afterMove();
  }
  function hint() {
    const g = data.game;
    if (!g || g.done || paused) return;
    const h = E.findHint(g.values, solution);
    if (!h) return;
    if (h.type === 'error') {
      flagged = h.i;
      selected = h.i;
      setHint('Este número no encaja. Bórralo antes de seguir.');
      renderBoard();
      flash(h.i);
      return;
    }
    pushHistory();
    g.values[h.i] = h.d;
    g.notes[h.i] = 0;
    clearPeerNotes(h.i, h.d);
    g.hints++;
    selected = h.i;
    const unitName = h.unit < 9 ? 'fila' : h.unit < 18 ? 'columna' : 'caja';
    if (h.type === 'naked') setHint(`Aquí solo cabe el ${h.d}: los demás ya están en su fila, columna o caja.`);
    else if (h.type === 'hidden') setHint(`En esta ${unitName}, el ${h.d} solo puede ir aquí.`);
    else setHint(`No hay un paso sencillo a la vista. Te descubro este ${h.d}.`);
    afterMove();
    flash(h.i);
  }
  function afterMove() {
    save();
    const g = data.game;
    if (!hintText && g.values.every(Boolean) && g.values.some((v, i) => v !== solution[i])) {
      setHint('Tablero lleno, pero algo no cuadra. Repásalo o pide una pista.');
    }
    renderGame();
    checkWin();
  }
  function select(i) {
    if (paused || !data.game || data.game.done) return;
    selected = i;
    renderBoard();
  }
  function setPencil(on) {
    pencil = on;
    renderTools();
    renderKeypad();
  }
  function setPaused(on) {
    const g = data.game;
    if (!g || g.done) on = false;
    paused = on;
    renderGame();
    syncTimer();
    save();
  }

  function checkWin() {
    const g = data.game;
    if (g.done) return;
    for (let i = 0; i < 81; i++) if (g.values[i] !== solution[i]) return;
    g.done = true;
    const st = data.stats.levels[g.level];
    const prevBest = st.best;
    st.won++;
    st.total += g.elapsed;
    const record = prevBest === null || g.elapsed < prevBest;
    if (record) st.best = g.elapsed;
    const today = dateKey();
    const sk = data.stats.streak;
    if (sk.last !== today) {
      sk.current = sk.last === yesterdayKey() ? sk.current + 1 : 1;
      sk.last = today;
      sk.best = Math.max(sk.best, sk.current);
    }
    if (g.daily) data.stats.daily[g.daily] = g.elapsed;
    save();
    syncTimer();
    selected = -1;
    renderGame();
    setTimeout(() => showWin(record && prevBest !== null, prevBest), 450);
  }
  function showWin(record, prevBest) {
    const g = data.game;
    $('#win-kicker').textContent = g.daily ? `Reto del día · ${LEVEL_NAME[g.level]}` : `Resuelto · ${LEVEL_NAME[g.level]}`;
    $('#win-time').textContent = fmtTime(g.elapsed);
    $('#win-record').textContent = record
      ? `Mejor marca en ${LEVEL_NAME[g.level].toLowerCase()}: le has quitado ${fmtTime(prevBest - g.elapsed)}`
      : '';
    const sk = currentStreak();
    $('#win-facts').innerHTML = `
      <div><dt>Errores</dt><dd>${g.mistakes}</dd></div>
      <div><dt>Pistas</dt><dd>${g.hints}</dd></div>
      <div><dt>Racha</dt><dd>${plural(sk, 'día', 'días')}</dd></div>`;
    $('#win-again').textContent = `Otro ${LEVEL_NAME[g.level].toLowerCase()}`;
    const dlg = $('#dlg-win');
    dlg.returnValue = '';
    dlg.showModal();
    dlg.addEventListener('close', () => {
      if (dlg.returnValue === 'again') startGame(g.level);
      else show('home');
    }, { once: true });
  }

  // ---------- Reloj ----------
  function timerShouldRun() {
    const g = data.game;
    return view === 'game' && g && !g.done && !paused && document.visibilityState === 'visible';
  }
  let timerId = null;
  function syncTimer() {
    if (timerShouldRun()) {
      if (!timerId) { lastTick = performance.now(); timerId = setInterval(tick, 250); }
    } else if (timerId) {
      tick();
      clearInterval(timerId);
      timerId = null;
    }
  }
  function tick() {
    const now = performance.now();
    const g = data.game;
    if (g && !g.done) g.elapsed += now - lastTick;
    lastTick = now;
    renderTimer();
    if (++saveCounter % 20 === 0) save();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (view === 'game' && data.game && !data.game.done) { if (timerId) tick(); paused = true; renderGame(); }
      save();
    }
    syncTimer();
  });
  window.addEventListener('pagehide', save);

  // ---------- Construcción del tablero y teclado ----------
  const boardEl = $('#board');
  const cells = [];
  for (let i = 0; i < 81; i++) {
    const r = Math.floor(i / 9), c = i % 9;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    b.dataset.i = i;
    b.dataset.base = ['cell', c === 8 ? 'ce' : (c === 2 || c === 5) ? 'cb' : '', r === 8 ? 're' : (r === 2 || r === 5) ? 'rb' : ''].filter(Boolean).join(' ');
    b.innerHTML = '<span class="v"></span><span class="notes" aria-hidden="true">' + '<span></span>'.repeat(9) + '</span>';
    boardEl.appendChild(b);
    cells.push({ el: b, v: b.firstChild, notes: [...b.lastChild.children] });
  }
  boardEl.addEventListener('click', (e) => {
    const c = e.target.closest('.cell');
    if (c) select(+c.dataset.i);
  });

  const keypadEl = $('#keypad');
  const keys = [];
  for (let d = 1; d <= 9; d++) {
    const k = document.createElement('button');
    k.type = 'button';
    k.className = 'key';
    k.dataset.d = d;
    k.innerHTML = `<span>${d}</span><small></small>`;
    keypadEl.appendChild(k);
    keys.push(k);
  }
  keypadEl.addEventListener('click', (e) => {
    const k = e.target.closest('.key');
    if (k) inputDigit(+k.dataset.d);
  });

  $('#tool-undo').addEventListener('click', undo);
  $('#tool-erase').addEventListener('click', erase);
  $('#tool-hint').addEventListener('click', hint);
  $('#instr-pen').addEventListener('click', () => setPencil(false));
  $('#instr-pencil').addEventListener('click', () => setPencil(true));
  $('#btn-pause').addEventListener('click', () => setPaused(!paused));
  $('#btn-resume').addEventListener('click', () => setPaused(false));

  document.addEventListener('keydown', (e) => {
    if (view !== 'game' || document.querySelector('dialog[open]')) return;
    const k = e.key;
    if (/^[1-9]$/.test(k)) { inputDigit(+k); e.preventDefault(); return; }
    if (k === 'Backspace' || k === 'Delete' || k === '0') { erase(); e.preventDefault(); return; }
    if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'z') { undo(); e.preventDefault(); return; }
    if (k === 'n' || k === 'l') { setPencil(!pencil); return; }
    if (k === 'p') { setPaused(!paused); return; }
    const mv = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[k];
    if (mv !== undefined) {
      e.preventDefault();
      if (selected < 0) { select(40); return; }
      const r = Math.floor(selected / 9), c = selected % 9;
      if (mv === -9 && r > 0) select(selected - 9);
      if (mv === 9 && r < 8) select(selected + 9);
      if (mv === -1 && c > 0) select(selected - 1);
      if (mv === 1 && c < 8) select(selected + 1);
      cells[selected].el.focus({ preventScroll: true });
    }
  });

  // ---------- Pintado de la partida ----------
  let hintText = '';
  function setHint(t) { hintText = t; const el = $('#hint-line'); if (el) el.textContent = t; }
  function flash(i) {
    const el = cells[i].el;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 950);
  }

  function renderGame() {
    const g = data.game;
    if (!g) return;
    if (!solution) solution = E.parse(g.solution);
    $('#game-level').textContent = g.daily ? `Reto · ${LEVEL_NAME[g.level]}` : LEVEL_NAME[g.level];
    const mEl = $('#game-mistakes');
    if (data.settings.showErrors) {
      mEl.textContent = g.mistakes ? plural(g.mistakes, 'error', 'errores') : 'Sin errores';
      mEl.classList.toggle('has', g.mistakes > 0);
    } else {
      mEl.textContent = g.hints ? plural(g.hints, 'pista', 'pistas') : ' ';
      mEl.classList.remove('has');
    }
    $('#pause-cover').hidden = !paused;
    $('#pause-sub').textContent = `${LEVEL_NAME[g.level]} · ${fmtTime(g.elapsed)} · ${plural(81 - g.values.filter(Boolean).length, 'casilla libre', 'casillas libres')}`;
    $('#btn-pause').setAttribute('aria-label', paused ? 'Seguir' : 'Pausar');
    $('#hint-line').textContent = g.done ? 'Resuelto.' : hintText;
    renderTimer();
    renderBoard();
    renderTools();
    renderKeypad();
  }
  function renderTimer() {
    const g = data.game;
    if (g) $('#game-timer').textContent = fmtTime(g.elapsed);
  }
  function renderBoard() {
    const g = data.game;
    if (!g) return;
    const sel = selected;
    const selVal = sel >= 0 ? g.values[sel] : 0;
    const sr = sel >= 0 ? E.ROW[sel] : -1, sc = sel >= 0 ? E.COL[sel] : -1, sb = sel >= 0 ? E.BOX[sel] : -1;
    const showSame = data.settings.highlightSame && selVal;
    for (let i = 0; i < 81; i++) {
      const c = cells[i];
      const v = g.values[i];
      const given = g.puzzle[i] !== '0';
      const wrong = !given && v && v !== solution[i] && (data.settings.showErrors || flagged === i);
      let cls = c.el.dataset.base;
      if (given) cls += ' given';
      else if (v) cls += ' user';
      if (wrong) cls += ' wrong';
      if (i === sel) cls += ' sel';
      else if (showSame && v === selVal) cls += ' same';
      else if (sel >= 0 && (E.ROW[i] === sr || E.COL[i] === sc || E.BOX[i] === sb)) cls += ' zone';
      if (c.el.className.replace(' flash', '') !== cls) {
        const flashing = c.el.classList.contains('flash');
        c.el.className = cls + (flashing ? ' flash' : '');
      }
      c.v.textContent = v || '';
      const notes = v ? 0 : g.notes[i];
      for (let d = 1; d <= 9; d++) {
        const span = c.notes[d - 1];
        const on = notes & bit(d);
        span.textContent = on ? d : '';
        span.className = on && showSame && d === selVal ? 'hit' : '';
      }
      const r = E.ROW[i] + 1, col = E.COL[i] + 1;
      let label = `Fila ${r}, columna ${col}: `;
      if (v) label += `${v}${given ? '' : wrong ? ', incorrecto' : ''}`;
      else if (notes) label += `vacía, notas ${E.digitsOf(notes).join(' ')}`;
      else label += 'vacía';
      c.el.setAttribute('aria-label', label);
      c.el.disabled = paused;
    }
  }
  function renderTools() {
    const g = data.game;
    $('#instr-pen').setAttribute('aria-pressed', String(!pencil));
    $('#instr-pencil').setAttribute('aria-pressed', String(pencil));
    keypadEl.classList.toggle('pencil', pencil);
    const off = !g || g.done || paused;
    $('#tool-undo').disabled = off || !history.length;
    $('#tool-erase').disabled = off;
    $('#tool-hint').disabled = off;
  }
  function renderKeypad() {
    const g = data.game;
    if (!g) return;
    const placed = new Array(10).fill(0);
    for (let i = 0; i < 81; i++) if (g.values[i]) placed[g.values[i]]++;
    for (let d = 1; d <= 9; d++) {
      const k = keys[d - 1];
      const left = 9 - placed[d];
      k.querySelector('small').textContent = left ? left : '';
      k.classList.toggle('complete', !left);
      k.setAttribute('aria-label', `${pencil ? 'Nota' : 'Escribir'} ${d}${left ? `, quedan ${left}` : ', completo'}`);
      k.disabled = paused || g.done;
    }
  }

  // ---------- Inicio ----------
  function renderHome() {
    const now = new Date();
    const dateStr = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
    $('#home-date').textContent = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);
    const sk = currentStreak();
    $('#home-streak').innerHTML = sk
      ? `Racha de <strong>${plural(sk, 'día', 'días')}</strong>${data.stats.streak.last === dateKey() ? '' : ' · resuelve uno hoy para mantenerla'}`
      : 'Resuelve uno hoy y empiezas racha.';

    const g = data.game;
    const cont = $('#home-continue');
    if (g && !g.done) {
      const free = 81 - g.values.filter(Boolean).length;
      let mini = '';
      for (let i = 0; i < 81; i++) {
        const cls = g.puzzle[i] !== '0' ? 'on-given' : g.values[i] ? 'on-user' : '';
        mini += `<i class="${cls}"></i>`;
      }
      cont.innerHTML = `
        <button class="continue" type="button" id="btn-continue">
          <span class="mini" aria-hidden="true">${mini}</span>
          <span class="continue-main">
            <span class="continue-label">Seguir jugando</span>
            <span class="continue-sub">${g.daily ? 'Reto del día · ' : ''}${LEVEL_NAME[g.level]} · ${fmtTime(g.elapsed)} · ${plural(free, 'casilla libre', 'casillas libres')}</span>
          </span>
          <svg class="ic" aria-hidden="true"><use href="#i-chev"/></svg>
        </button>`;
      $('#btn-continue').addEventListener('click', () => {
        history = [];
        selected = -1; pencil = false; flagged = -1;
        solution = E.parse(g.solution);
        paused = false;
        setHint('');
        show('game');
      });
    } else {
      cont.innerHTML = '';
    }

    const today = dateKey();
    const dl = dailyLevel(now);
    const doneMs = data.stats.daily[today];
    const dailyInProgress = g && !g.done && g.daily === today;
    $('#daily-label').textContent = `Sudoku del día`;
    $('#daily-sub').textContent = `${LEVEL_NAME[dl]} · el mismo para todo el día`;
    const end = $('#daily-end');
    const btnDaily = $('#btn-daily');
    if (doneMs !== undefined) {
      end.className = 'row-end done';
      end.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#i-check"/></svg>${fmtTime(doneMs)}`;
      btnDaily.disabled = true;
      $('#daily-sub').textContent = `${LEVEL_NAME[dl]} · hecho. Mañana, otro.`;
    } else {
      end.className = 'row-end';
      end.innerHTML = `${dailyInProgress ? 'Seguir' : 'Jugar'}<svg class="ic" aria-hidden="true"><use href="#i-chev"/></svg>`;
      btnDaily.disabled = false;
    }

    const list = $('#level-list');
    list.innerHTML = '';
    for (const l of [1, 2, 3, 4]) {
      const st = data.stats.levels[l];
      const li = document.createElement('li');
      const dots = [1, 2, 3, 4].map((n) => `<i class="${n <= l ? 'on' : ''}"></i>`).join('');
      li.innerHTML = `
        <button class="row" type="button" data-level="${l}">
          <span class="row-main">
            <span class="row-label">${LEVEL_NAME[l]}<span class="level-dots" aria-hidden="true">${dots}</span></span>
            <span class="row-sub">${st.best !== null ? `Mejor marca ${fmtTime(st.best)}` : 'Sin marca todavía'}</span>
          </span>
          <span class="row-end"><svg class="ic" aria-hidden="true"><use href="#i-chev"/></svg></span>
        </button>`;
      list.appendChild(li);
    }
  }
  $('#level-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-level]');
    if (b) requestGame(+b.dataset.level);
  });
  $('#btn-daily').addEventListener('click', () => requestGame(dailyLevel(), dateKey()));

  // ---------- Estadísticas ----------
  function renderStats() {
    const body = $('#stats-body');
    const lv = data.stats.levels;
    const totalWon = [1, 2, 3, 4].reduce((a, l) => a + lv[l].won, 0);
    if (!totalWon) {
      body.innerHTML = `
        <div class="empty">
          <p>Aún no has terminado ningún sudoku. Cuando acabes el primero, aquí verás tus tiempos y tu racha.</p>
          <button class="btn btn-primary" type="button" id="stats-start">Empezar un fácil</button>
        </div>`;
      $('#stats-start').addEventListener('click', () => requestGame(1));
      return;
    }
    const rows = [1, 2, 3, 4].map((l) => {
      const s = lv[l];
      const avg = s.won ? fmtTime(s.total / s.won) : '—';
      return `<tr>
        <th scope="row">${LEVEL_NAME[l]}</th>
        <td class="${s.played ? '' : 'muted'}">${s.won}<span class="muted"> / ${s.played}</span></td>
        <td class="${s.best !== null ? '' : 'muted'}">${s.best !== null ? fmtTime(s.best) : '—'}</td>
        <td class="${s.won ? '' : 'muted'}">${avg}</td>
      </tr>`;
    }).join('');
    const dailyCount = Object.keys(data.stats.daily).length;
    body.innerHTML = `
      <div class="streak-line">
        <p class="streak-fig"><b>${currentStreak()}</b><span>Racha actual</span></p>
        <p class="streak-fig"><b>${data.stats.streak.best}</b><span>Mejor racha</span></p>
        <p class="streak-fig"><b>${dailyCount}</b><span>Retos hechos</span></p>
      </div>
      <table class="stats-table">
        <thead><tr><th scope="col">Nivel</th><th scope="col">Resueltos</th><th scope="col">Mejor</th><th scope="col">Media</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // ---------- Ajustes ----------
  function renderSettings() {
    for (const input of document.querySelectorAll('[data-setting]')) input.checked = !!data.settings[input.dataset.setting];
    for (const r of document.querySelectorAll('input[name="theme"]')) r.checked = r.value === data.settings.theme;
    $('#settings-offline').textContent = offlineText(true);
  }
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.setting) { data.settings[t.dataset.setting] = t.checked; save(); }
    if (t.name === 'theme') { data.settings.theme = t.value; applyTheme(); save(); }
  });
  $('#btn-reset').addEventListener('click', async () => {
    const ok = await confirmSheet('¿Borrar estadísticas?', 'Se pierden tus marcas, la racha y el historial de retos. La partida en curso se mantiene. No se puede deshacer.', 'Borrar');
    if (!ok) return;
    data.stats = defaults().stats;
    save();
    renderSettings();
  });

  // ---------- Sin conexión ----------
  let offlineState = 'checking';
  function offlineText(long) {
    switch (offlineState) {
      case 'ready': return long ? `Guardada en este dispositivo: funciona sin conexión. Versión ${APP_VERSION}.` : 'Lista para jugar sin conexión';
      case 'installing': return 'Guardando para jugar sin conexión…';
      case 'unsupported': return 'Este navegador no guarda la app para usarla sin conexión.';
      case 'error': return 'No se pudo guardar para jugar sin conexión. Ábrela otra vez con internet.';
      default: return long ? `Versión ${APP_VERSION}.` : '';
    }
  }
  function setOffline(state) {
    offlineState = state;
    const el = $('#offline-status');
    el.innerHTML = state === 'ready'
      ? `<svg class="ic" aria-hidden="true"><use href="#i-check"/></svg>${offlineText(false)}`
      : offlineText(false);
    if (view === 'settings') $('#settings-offline').textContent = offlineText(true);
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    if (navigator.serviceWorker.controller) setOffline('ready');
    else setOffline('installing');
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
      .then(() => setOffline('ready'))
      .catch(() => setOffline(navigator.serviceWorker.controller ? 'ready' : 'error'));
  } else {
    setOffline('unsupported');
  }

  // ---------- Arranque ----------
  applyTheme();
  if (data.game && data.game.done) data.game = null;
  show('home');
})();
