/* Shao Sudoku – app UI, state, stats, settings */
(function () {
  'use strict';
  const S = window.Sudoku;
  const $ = (id) => document.getElementById(id);
  const VERSION = '1.8.0';

  // ---------- storage ----------
  const store = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } },
    set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} },
    del(key) { try { localStorage.removeItem(key); } catch (e) {} },
  };

  const DEFAULT_SETTINGS = {
    theme: 'auto', accent: 'blue', fontSize: 'm',
    mistakeLimit: true, showTimer: true, highlightRegion: true, highlightSame: true, showConflicts: true,
    autoRemoveNotes: true, hideCompleted: true, numberFirst: false, unlimitedHints: false,
    sound: true, haptics: true,
  };
  let settings = Object.assign({}, DEFAULT_SETTINGS, store.get('ss.settings', {}));

  function emptyDiffStats() { return { started: 0, won: 0, perfect: 0, best: null, total: 0, streak: 0, bestStreak: 0 }; }
  function defaultStats() {
    const byDiff = {};
    S.ORDER.forEach((d) => (byDiff[d] = emptyDiffStats()));
    return { byDiff, recent: [], daily: {}, points: { total: 0, log: [] }, pointsBackfilled: false, hintRuleV2: false };
  }
  let stats = normalizeStats(store.get('ss.stats', null));
  function normalizeStats(s) {
    const base = defaultStats();
    if (!s || typeof s !== 'object') return base;
    S.ORDER.forEach((d) => (base.byDiff[d] = Object.assign(emptyDiffStats(), (s.byDiff || {})[d] || {})));
    base.recent = Array.isArray(s.recent) ? s.recent.slice(0, 50) : [];
    base.daily = s.daily && typeof s.daily === 'object' ? s.daily : {};
    const pts = s.points && typeof s.points === 'object' ? s.points : {};
    base.points = { total: +pts.total || 0, log: Array.isArray(pts.log) ? pts.log.slice(0, 500) : [] };
    base.pointsBackfilled = !!s.pointsBackfilled;
    base.hintRuleV2 = !!s.hintRuleV2;
    return base;
  }
  const saveStats = () => store.set('ss.stats', stats);
  const saveSettings = () => store.set('ss.settings', settings);
  let learn = store.get('ss.learn', {}); // { tech: { tried: true, practised: n } }
  const saveLearn = () => store.set('ss.learn', learn);

  // ---------- points & ranks ----------
  // base points and target time (minutes) per level
  const POINTS = {
    easy: { base: 100, par: 5 }, medium: { base: 200, par: 8 }, hard: { base: 350, par: 12 },
    expert: { base: 550, par: 18 }, master: { base: 800, par: 25 }, extreme: { base: 1200, par: 35 },
  };
  const RANKS = [[0, 'Beginner'], [1000, 'Novice'], [3000, 'Solver'], [7500, 'Skilled'], [15000, 'Expert'],
    [30000, 'Master'], [60000, 'Grandmaster'], [100000, 'Legend']];
  // each rank's emblem, colours and motto (index matches RANKS)
  const RANK_LOOK = [
    { icon: '🌱', c1: '#5ec27a', c2: '#2e8b57', motto: 'Every expert starts here' },
    { icon: '⭐', c1: '#4cc3f7', c2: '#2563eb', motto: 'Getting the hang of it' },
    { icon: '🧩', c1: '#2dd4bf', c2: '#0d9488', motto: 'The patterns start to click' },
    { icon: '⚡', c1: '#a78bfa', c2: '#7c3aed', motto: 'Quick eyes, sharp logic' },
    { icon: '🔥', c1: '#fb923c', c2: '#dc4c0c', motto: 'Hard puzzles fear you' },
    { icon: '👑', c1: '#f472b6', c2: '#be185d', motto: 'Calm under pressure' },
    { icon: '💎', c1: '#818cf8', c2: '#312e81', motto: 'Very few get this far' },
    { icon: '🏆', c1: '#fde68a', c2: '#d97706', motto: 'Sudoku royalty' },
  ];
  const rankVars = (i) => `--r1:${RANK_LOOK[i].c1};--r2:${RANK_LOOK[i].c2}`;
  const rankBadge = (i, extra = '') =>
    `<span class="rank-badge rk${i === 7 ? ' legend' : ''} ${extra}" style="${rankVars(i)}">${RANK_LOOK[i].icon}</span>`;
  const HINT_LIMIT = 10; // this many hints or more = no points, no personal best
  const hintHeavy = (hints) => (hints || 0) >= HINT_LIMIT;
  // { base, speed, mistakes, hints, mult, floor, noPoints, total } – practice games score 0.
  // Any hint cancels the speed bonus; each mistake/hint costs 10% of base;
  // the 20% minimum only protects games with 3 hints or fewer; 10+ hints score nothing.
  function scoreGame(r) {
    const cfg = POINTS[r.diff];
    const zero = { base: 0, speed: 0, mistakes: 0, hints: 0, mult: 1, floor: false, noPoints: false, total: 0 };
    if (!cfg || r.practice) return zero;
    const base = cfg.base, par = cfg.par * 60000, nh = r.hints || 0;
    const mult = r.daily ? 1.5 : 1;
    if (hintHeavy(nh)) return { ...zero, base, mult, noPoints: true };
    const speed = nh ? 0 : Math.round(base * Math.min(1, Math.max(0, (par - (r.time || 0)) / par)));
    let left = base + speed;
    const mistakes = Math.min(left, Math.round(base * 0.1 * (r.mistakes || 0))); left -= mistakes;
    const hints = Math.min(left, Math.round(base * 0.1 * nh)); left -= hints;
    const min = nh <= 3 ? Math.round(base * 0.2) : 0;
    const floor = left < min;
    return { base, speed, mistakes, hints, mult, floor, noPoints: false, total: Math.round(Math.max(left, min) * mult) };
  }
  function rankOf(total) {
    let i = 0;
    while (i + 1 < RANKS.length && total >= RANKS[i + 1][0]) i++;
    const next = RANKS[i + 1];
    return { idx: i, name: RANKS[i][1], next: next ? { at: next[0], name: next[1] } : null,
      progress: next ? (total - RANKS[i][0]) / (next[0] - RANKS[i][0]) : 1 };
  }
  function addPoints(entry) {
    stats.points.total += entry.pts;
    stats.points.log.unshift(entry);
    stats.points.log = stats.points.log.slice(0, 500);
  }
  const fmtNum = (n) => Math.round(n).toLocaleString('en-US');
  // one-time: score the wins already played before points existed
  if (!stats.pointsBackfilled) {
    stats.recent.filter((r) => r.won && !r.practice && POINTS[r.diff]).reverse().forEach((r) => {
      const sc = scoreGame({ diff: r.diff, time: r.time, mistakes: r.mistakes, hints: 0, daily: r.daily });
      addPoints({ at: r.at, pts: sc.total, diff: r.diff, time: r.time, mistakes: r.mistakes, hints: 0, daily: r.daily || null });
    });
    stats.pointsBackfilled = true;
    saveStats();
  }
  // one-time: apply the stricter hint rules to games scored before them,
  // and drop personal bests that came from hint-heavy games
  function applyHintRule() {
    const P = stats.points, heavy = new Set();
    P.log = P.log.filter((e) => {
      const pts = scoreGame({ diff: e.diff, time: e.time, mistakes: e.mistakes, hints: e.hints, daily: e.daily }).total;
      P.total += pts - e.pts; e.pts = pts;
      if (hintHeavy(e.hints)) heavy.add(e.at);
      return pts > 0;
    });
    P.total = Math.max(0, P.total);
    const bad = (r) => heavy.has(r.at) || hintHeavy(r.hints);
    S.ORDER.forEach((d) => {
      const rec = stats.byDiff[d];
      if (rec.best == null) return;
      const mine = stats.recent.filter((r) => r.diff === d && r.won && !r.daily && !r.practice);
      if (!mine.some((r) => r.time === rec.best && bad(r))) return;
      const ok = mine.filter((r) => !bad(r)).map((r) => r.time);
      rec.best = ok.length ? Math.min(...ok) : null;
    });
    stats.hintRuleV2 = true;
  }
  if (!stats.hintRuleV2) { applyHintRule(); saveStats(); }

  let game = store.get('ss.game', null);
  const saveGame = () => (game ? store.set('ss.game', game) : store.del('ss.game'));

  // ---------- helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
  }
  function dateKey(d) { d = d || new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const MON3 = MONTHS.map((m) => m.slice(0, 3));
  function prettyDate(k) { const d = parseKey(k); return `${MON3[d.getMonth()]} ${d.getDate()}`; }
  const label = (d) => (S.DIFFICULTIES[d] || {}).label || d;

  let toastTimer;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  // ---------- sound & haptics ----------
  let actx;
  function beep(freqs, dur, type, vol) {
    if (!settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      let t = actx.currentTime;
      freqs.forEach((f) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type || 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.08, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
        t += dur * 0.75;
      });
    } catch (e) {}
  }
  const sfx = {
    place: () => beep([660], 0.07, 'sine', 0.05),
    wrong: () => beep([220, 180], 0.12, 'triangle', 0.08),
    unit: () => beep([660, 880], 0.09, 'sine', 0.06),
    win: () => beep([523, 659, 784, 1047], 0.16, 'sine', 0.08),
  };
  function buzz(ms) { if (settings.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }

  // ---------- appearance ----------
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  // preview colours: [background, board, given digits], and whether the theme is dark
  const THEMES = {
    auto:   { label: 'Auto' },
    light:  { label: 'Light',  pv: ['#f3f5fa', '#ffffff', '#1b2130'] },
    dark:   { label: 'Dark',   pv: ['#0e1118', '#181c26', '#e7eaf2'], dark: true },
    paper:  { label: 'Paper',  pv: ['#f3ede1', '#fffaf0', '#2b2418'] },
    mint:   { label: 'Mint',   pv: ['#e8f4ee', '#fbfffd', '#15302a'] },
    blush:  { label: 'Blush',  pv: ['#faeef2', '#fffafb', '#33202a'] },
    ocean:  { label: 'Ocean',  pv: ['#0b1626', '#12223a', '#e3ecf8'], dark: true },
    forest: { label: 'Forest', pv: ['#0d1712', '#14231b', '#e2efe7'], dark: true },
  };
  function applyAppearance() {
    let t = THEMES[settings.theme] ? settings.theme : 'auto';
    if (t === 'auto') t = mql.matches ? 'dark' : 'light';
    const dark = !!THEMES[t].dark;
    const r = document.documentElement;
    r.dataset.theme = t;
    r.dataset.mode = dark ? 'dark' : 'light';
    r.dataset.accent = settings.accent;
    r.dataset.size = settings.fontSize;
    const bg = getComputedStyle(r).getPropertyValue('--bg').trim();
    $('themeColor').setAttribute('content', bg || (dark ? '#0e1118' : '#f3f5fa'));
    // always draw under the status bar: with "default", iOS home-screen apps get a window that is
    // one status-bar height too short (gap under the tab bar)
    $('statusBarStyle').setAttribute('content', 'black-translucent');
  }
  mql.addEventListener && mql.addEventListener('change', applyAppearance);

  // ---------- routing ----------
  let route = 'home', prevRoute = 'home';
  function go(r) {
    if (location.hash !== '#' + r) location.hash = r; else showRoute(r);
  }
  function showRoute(r) {
    if (!document.getElementById('screen-' + r)) r = 'home';
    if (r === 'game' && !game) r = 'home';
    if (r !== route) prevRoute = route;
    if (route === 'game' && r !== 'game') pauseTimer();
    route = r;
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + r));
    if (r === 'home') renderHome();
    if (r === 'game') { renderGame(); if (!game.paused) startTimer(); }
    else setTimeout(offerRestart, 400);
    if (r === 'daily') renderDaily();
    if (r === 'stats') renderStats();
    if (r === 'settings') renderSettings();
    if (r === 'learn') renderLearn();
  }
  window.addEventListener('hashchange', () => showRoute(location.hash.slice(1) || 'home'));
  document.addEventListener('click', (e) => {
    const n = e.target.closest('[data-nav]');
    if (n) go(n.dataset.nav);
  });

  // ---------- game lifecycle ----------
  function inProgress() { return game && !game.done; }

  function newGameObject(gen, daily, practice) {
    hintSt = null;
    return {
      diff: gen.difficulty, daily: daily || null, practice: practice || null, hintTechs: {},
      puzzle: gen.puzzle, solution: gen.solution,
      values: gen.puzzle.slice(), notes: new Array(81).fill(0),
      mistakes: 0, hints: 0, elapsed: 0, history: [], done: false, won: false,
      selected: gen.puzzle.indexOf(0), notesMode: false, activeDigit: 0, paused: false,
      created: Date.now(),
    };
  }

  // record an unfinished game as a loss (streak broken)
  function abandonCurrent() {
    if (!inProgress()) return;
    const g = game;
    if (!g.daily && !g.practice) {
      const st = stats.byDiff[g.diff];
      if (st) st.streak = 0;
    }
    stats.recent.unshift({ diff: g.diff, daily: g.daily, practice: g.practice, won: false, time: g.elapsed, mistakes: g.mistakes, at: Date.now() });
    stats.recent = stats.recent.slice(0, 50);
    saveStats();
    game.done = true;
  }

  function confirmReplace(onYes) {
    if (!inProgress() || game.values.every((v, i) => v === game.puzzle[i])) { onYes(); return; }
    showModal(`
      <h3>Start a new game?</h3>
      <p>Your current ${game.daily ? 'daily challenge' : game.practice ? 'practice game' : label(game.diff) + ' game'} will ${game.practice ? 'be ended' : 'count as a loss'}.</p>
      <button class="btn btn-primary" data-act="yes">Start new game</button>
      <button class="btn btn-ghost" data-act="no">Cancel</button>`, { yes: () => { hideModal(); onYes(); }, no: hideModal });
  }

  function startNew(diff) {
    confirmReplace(() => {
      // an untouched game is simply discarded (not counted as started or lost)
      const untouched = inProgress() && game.values.every((v, i) => v === game.puzzle[i]);
      if (untouched && !game.daily && !game.practice && stats.byDiff[game.diff].started > 0) stats.byDiff[game.diff].started--;
      else abandonCurrent();
      $('loading').classList.remove('hidden');
      setTimeout(() => {
        const gen = S.generate(diff);
        game = newGameObject(gen, null);
        stats.byDiff[diff].started++;
        saveStats(); saveGame();
        $('loading').classList.add('hidden');
        go('game'); showRoute('game');
      }, 30);
    });
  }

  function startDaily(key) {
    if (game && game.daily === key && !game.done) { go('game'); return; }
    if (stats.daily[key]) { toast('Already solved – nice work!'); }
    confirmReplace(() => {
      abandonCurrent();
      $('loading').classList.remove('hidden');
      setTimeout(() => {
        const gen = S.generateDaily(key);
        game = newGameObject(gen, key);
        saveGame();
        $('loading').classList.add('hidden');
        go('game'); showRoute('game');
      }, 30);
    });
  }

  // ---------- timer ----------
  let timerId = null, lastTick = 0;
  function startTimer() {
    if (!game || game.done || game.paused) return;
    stopInterval();
    lastTick = Date.now();
    timerId = setInterval(tick, 500);
  }
  function stopInterval() { if (timerId) { clearInterval(timerId); timerId = null; } }
  function tick() {
    if (!game || game.done || game.paused) return;
    const now = Date.now(); game.elapsed += now - lastTick; lastTick = now;
    $('infoTime').textContent = fmtTime(game.elapsed);
    saveGame();
  }
  function pauseTimer() { if (timerId) tick(); stopInterval(); }
  function setPaused(p) {
    if (!game || game.done) return;
    if (p) pauseTimer();
    game.paused = p; saveGame();
    if (!p) startTimer();
    renderGame();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (route === 'game' && inProgress()) { pauseTimer(); game.paused = true; saveGame(); renderGame(); } }
  });

  // ---------- board building ----------
  const boardEl = $('board');
  const cells = [];
  (function buildBoard() {
    for (let i = 0; i < 81; i++) {
      const c = document.createElement('div');
      c.className = `cell r${S.ROW[i]} c${S.COL[i]}`;
      c.dataset.i = i; c.setAttribute('role', 'gridcell');
      boardEl.appendChild(c); cells.push(c);
    }
    const np = $('numpad');
    for (let d = 1; d <= 9; d++) {
      const b = document.createElement('button');
      b.className = 'num'; b.dataset.d = d;
      b.innerHTML = `<b>${d}</b>`;
      np.appendChild(b);
    }
  })();

  function counts() {
    const c = new Array(10).fill(0);
    for (let i = 0; i < 81; i++) if (game.values[i] && game.values[i] === game.solution[i]) c[game.values[i]]++;
    return c;
  }

  function renderGame() {
    if (!game) return;
    const g = game;
    $('gameTitle').textContent = g.daily ? 'Daily · ' + prettyDate(g.daily) : g.practice ? 'Practice · ' + TECHS[g.practice].name : 'Sudoku';
    $('infoDiff').textContent = label(g.diff);
    $('infoMistakesWrap').classList.toggle('hidden', !settings.mistakeLimit);
    $('infoMistakes').textContent = `${g.mistakes}/3`;
    $('infoTimeWrap').style.visibility = settings.showTimer ? 'visible' : 'hidden';
    $('infoTime').textContent = fmtTime(g.elapsed);
    $('btnPause').innerHTML = `<svg><use href="#i-${g.paused ? 'play' : 'pause'}"/></svg>`;
    $('pauseCover').classList.toggle('hidden', !g.paused || g.done);

    const sel = g.selected;
    const focusDigit = settings.numberFirst && g.activeDigit ? g.activeDigit : (sel >= 0 ? g.values[sel] : 0);
    // conflicts: wrong values and the peers that hold the same digit
    const conflict = new Set();
    if (settings.showConflicts) {
      for (let i = 0; i < 81; i++) {
        const v = g.values[i];
        if (v && v !== g.solution[i]) {
          conflict.add(i);
          for (const p of S.PEERS[i]) if (g.values[p] === v) conflict.add(p);
        }
      }
    }
    const hv = !g.done && !g.paused ? hintView() : null;
    $('hintBar').classList.toggle('hidden', !hv);
    document.querySelector('#screen-game .tools').classList.toggle('hidden', !!hv);
    if (hv) { $('hintTitle').textContent = hv.title; $('hintBody').textContent = hv.body; $('hintNext').textContent = hv.next; }
    fitHint(!!hv);
    for (let i = 0; i < 81; i++) {
      const c = cells[i], v = g.values[i];
      const cls = ['cell', 'r' + S.ROW[i], 'c' + S.COL[i]];
      if (g.puzzle[i]) cls.push('given');
      if (v && v !== g.solution[i]) cls.push('wrong');
      if (hv) { const mk = hv.marks.get(i); if (mk) cls.push(mk); }
      else if (sel >= 0 && !g.paused) {
        if (i === sel) cls.push('selected');
        else if (settings.highlightSame && focusDigit && v === focusDigit) cls.push('same');
        else if (settings.highlightRegion && !(settings.numberFirst && g.activeDigit) &&
          (S.ROW[i] === S.ROW[sel] || S.COL[i] === S.COL[sel] || S.BOX[i] === S.BOX[sel])) cls.push('region');
      } else if (settings.numberFirst && g.activeDigit && settings.highlightSame && v === g.activeDigit) cls.push('same');
      if (conflict.has(i) && i !== sel) cls.push('conflict');
      if (conflict.has(i) && i === sel) cls.push('conflict');
      if (c._flash) cls.push('flash');
      if (c._pop) cls.push('pop');
      c.className = cls.join(' ');
      let html = '';
      if (v) html = `<span class="v">${v}</span>`;
      else if (hv && hv.pm && hv.pm.has(i)) html = hv.pm.get(i);
      else if (g.notes[i]) {
        html = '<div class="notes">';
        for (let d = 1; d <= 9; d++) {
          const on = g.notes[i] & (1 << (d - 1));
          html += `<span class="${on && settings.highlightSame && d === focusDigit ? 'hl' : ''}">${on ? d : ''}</span>`;
        }
        html += '</div>';
      }
      if (c._html !== html) { c.innerHTML = html; c._html = html; }
    }
    // numpad
    const cnt = counts();
    document.querySelectorAll('.num').forEach((b) => {
      const d = +b.dataset.d, left = 9 - cnt[d];
      b.classList.toggle('done', left <= 0);
      b.classList.toggle('show', left <= 0 && !settings.hideCompleted);
      b.classList.toggle('active', settings.numberFirst && g.activeDigit === d);
    });
    $('toolNotes').classList.toggle('on', g.notesMode);
    $('notesPill').textContent = g.notesMode ? 'ON' : 'OFF';
    $('hintPill').textContent = '∞';
    $('toolUndo').classList.toggle('disabled', !g.history.length);
  }

  // ---------- game actions ----------
  function snapshot() {
    game.history.push({ v: game.values.slice(), n: game.notes.slice() });
    if (game.history.length > 200) game.history.shift();
  }
  function playable() { return game && !game.done && !game.paused; }
  function isLocked(i) { return game.puzzle[i] !== 0 || (game.values[i] && game.values[i] === game.solution[i]); }

  function flashUnits(i) {
    const g = game, done = [];
    const groups = [
      [...Array(81).keys()].filter((j) => S.ROW[j] === S.ROW[i]),
      [...Array(81).keys()].filter((j) => S.COL[j] === S.COL[i]),
      [...Array(81).keys()].filter((j) => S.BOX[j] === S.BOX[i]),
    ];
    groups.forEach((grp) => { if (grp.every((j) => g.values[j] === g.solution[j])) done.push(...grp); });
    if (!done.length) return false;
    done.forEach((j) => (cells[j]._flash = true));
    setTimeout(() => { done.forEach((j) => (cells[j]._flash = false)); renderGame(); }, 650);
    return true;
  }

  function enterDigit(i, d) {
    if (!playable() || i < 0) return;
    const g = game;
    if (hintSt && !g.notesMode) hintSt = null; // any real move closes the hint
    if (g.notesMode) {
      if (g.values[i]) return;
      snapshot();
      g.notes[i] ^= 1 << (d - 1);
      saveGame(); renderGame(); return;
    }
    if (isLocked(i)) return;
    if (g.values[i] === d) return;
    snapshot();
    g.values[i] = d; g.notes[i] = 0;
    if (d === g.solution[i]) {
      if (settings.autoRemoveNotes) for (const p of S.PEERS[i]) g.notes[p] &= ~(1 << (d - 1));
      cells[i]._pop = true; setTimeout(() => (cells[i]._pop = false), 250);
      if (flashUnits(i)) sfx.unit(); else sfx.place();
      buzz(8);
      if (g.values.every((v, j) => v === g.solution[j])) { saveGame(); renderGame(); win(); return; }
    } else {
      g.mistakes++;
      sfx.wrong(); buzz([30, 40, 30]);
      if (settings.mistakeLimit && g.mistakes >= 3) { saveGame(); renderGame(); gameOver(); return; }
    }
    saveGame(); renderGame();
  }

  function erase() {
    if (!playable()) return;
    const i = game.selected;
    if (i < 0 || isLocked(i)) return;
    if (!game.values[i] && !game.notes[i]) return;
    hintSt = null;
    snapshot();
    game.values[i] = 0; game.notes[i] = 0;
    saveGame(); renderGame();
  }

  function undo() {
    if (!playable() || !game.history.length) return;
    const h = game.history.pop();
    hintSt = null;
    game.values = h.v; game.notes = h.n;
    saveGame(); renderGame();
  }

  // ---------- teaching hints ----------
  // hintSt: { kind: 'step' | 'wrong' | 'reveal', stage: 1|2, step?, cell, digit }
  let hintSt = null;
  const TECHS = S.TECHS;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const uName = (u) => S.unitInfo(u).name;

  function preText(e) {
    if (e.tech === 'locked' && e.kind === 'pointing')
      return `In ${uName(e.from)}, the ${e.digit} can only go in cells that are all in ${uName(e.to)} (orange). So the ${e.digit} can't go anywhere else in ${uName(e.to)}.`;
    if (e.tech === 'locked')
      return `In ${uName(e.from)}, the ${e.digit} can only go inside ${uName(e.to)} (orange). So the ${e.digit} can't go anywhere else in that box.`;
    if (e.tech === 'nakedPair')
      return `The two orange cells in ${uName(e.unit)} can only be ${e.digits[0]} or ${e.digits[1]}. Those two numbers are used up there, so no other cell in ${uName(e.unit)} can be ${e.digits[0]} or ${e.digits[1]}.`;
    return `In ${uName(e.unit)}, the ${e.digits[0]} and ${e.digits[1]} only fit in the two orange cells. So those two cells can't be any other number.`;
  }
  function singleText(s, short) {
    if (short) {
      if (s.tech === 'nakedSingle') return `Now ${s.digit} is the only number left for the blue cell.`;
      if (s.tech === 'hiddenSingle') return `Now the blue cell is the only place in ${uName(s.unit)} for the ${s.digit}.`;
    }
    if (s.tech === 'lastFree') return `${cap(uName(s.unit))} has just one empty cell, and the only number it's missing is ${s.digit}.`;
    if (s.tech === 'hiddenSingle')
      return `Every other empty cell in ${uName(s.unit)} can't take a ${s.digit}${s.blockers.length ? `: it already sees a ${s.digit} (orange) in its row, column or box` : ''}${s.elimCells && s.elimCells.length ? (s.blockers.length ? ', or was ruled out above' : ': they were ruled out above') : ''}. So the ${s.digit} must go here.`;
    return `This cell already sees ${s.seen.join(', ')} in its row, column and box (orange)${s.seen.length < 8 ? ', and the rest were ruled out above' : ''}. That leaves only ${s.digit}.`;
  }
  // texts for a step at a stage: { title, body }
  function stepTexts(s, stage) {
    const last = s.pre.length ? s.pre[s.pre.length - 1] : null;
    if (stage === 1) {
      if (last) return { title: 'Hint', body: `This one needs the "${TECHS[last.tech].name}" trick. Start by looking at ${uName(last.from != null ? last.from : last.unit)}.` };
      if (s.tech === 'lastFree') return { title: 'Hint', body: `Look at ${uName(s.unit)}. How many empty cells are left?` };
      if (s.tech === 'hiddenSingle') return { title: 'Hint', body: `Look at ${uName(s.unit)}. Where can the ${s.digit} go?` };
      return { title: 'Hint', body: 'Look at the highlighted cell. Which numbers are already in its row, column and box?' };
    }
    const title = last ? `${TECHS[last.tech].name} → ${TECHS[s.tech].name}` : TECHS[s.tech].name;
    return { title, body: last ? `${elimText(last, 1)} ${elimText(last, 2)} ${singleText(s, true)}` : singleText(s) };
  }
  // cell index -> extra class for a step at a stage
  function stepMarks(s, stage) {
    const m = new Map();
    const set = (i, c) => m.set(i, c);
    const last = s.pre.length ? s.pre[s.pre.length - 1] : null;
    if (stage === 1) {
      if (last) S.unitInfo(last.from != null ? last.from : last.unit).cells.forEach((i) => set(i, 'hint-unit'));
      else if (s.tech === 'nakedSingle') {
        for (const p of S.PEERS[s.cell]) set(p, 'hint-unit');
        set(s.cell, 'hint-target');
      } else S.unitInfo(s.unit).cells.forEach((i) => set(i, 'hint-unit'));
      return m;
    }
    if (last) {
      (last.from != null ? S.unitInfo(last.from).cells : S.unitInfo(last.unit).cells).forEach((i) => set(i, 'hint-unit'));
      last.cells.forEach((i) => set(i, 'hint-block'));
      last.removed.forEach((i) => { if (!last.cells.includes(i)) set(i, 'hint-elim'); });
    } else if (s.tech !== 'nakedSingle') S.unitInfo(s.unit).cells.forEach((i) => set(i, 'hint-unit'));
    else for (const p of S.PEERS[s.cell]) set(p, 'hint-unit');
    if (!last) s.blockers.forEach((i) => set(i, 'hint-block'));
    set(s.cell, 'hint-target');
    return m;
  }
  function fitHint(on) {
    const col = document.querySelector('#screen-game .board-col');
    col.style.setProperty('--shrink', '0px');
    if (!on || route !== 'game') return;
    const lay = document.querySelector('#screen-game .game-layout');
    const over = lay.scrollHeight - lay.clientHeight;
    if (over > 0) col.style.setProperty('--shrink', over + 2 + 'px');
  }
  function correctValues(g) { return g.values.map((v, i) => (v && v === g.solution[i] ? v : 0)); }

  function hint() {
    if (!playable()) return;
    const g = game;
    if (hintSt) { advanceHint(); return; }
    g.hints++;
    // a wrong number on the board comes first (prefer the selected one)
    const wrong = g.values.map((v, i) => (v && v !== g.solution[i] ? i : -1)).filter((i) => i >= 0);
    if (wrong.length) {
      const cell = wrong.includes(g.selected) ? g.selected : wrong[0];
      hintSt = { kind: 'wrong', stage: 1, cell };
    } else {
      const step = S.nextStep(correctValues(g));
      if (step) hintSt = { kind: 'step', stage: 1, step, cell: step.cell, digit: step.digit };
      else {
        // beyond the taught techniques: reveal the emptiest-choice cell
        const cand = S.baseCandidates(correctValues(g));
        let best = -1, bn = 10;
        for (let i = 0; i < 81; i++) if (!g.values[i]) { let n = 0, m = cand[i]; while (m) { m &= m - 1; n++; } if (n < bn) { bn = n; best = i; } }
        if (best < 0) return;
        hintSt = { kind: 'reveal', stage: 2, cell: best, digit: g.solution[best] };
      }
    }
    g.selected = -1;
    saveGame(); renderGame();
  }
  function advanceHint() {
    const g = game, h = hintSt;
    if (!h) return;
    if (h.kind === 'wrong') {
      snapshot(); g.values[h.cell] = 0; g.notes[h.cell] = 0;
      closeHint(); g.selected = h.cell; saveGame(); renderGame(); return;
    }
    if (h.stage === 1) {
      h.stage = 2;
      g.hintTechs = g.hintTechs || {};
      g.hintTechs[h.step.mainTech] = (g.hintTechs[h.step.mainTech] || 0) + 1;
      saveGame(); renderGame(); return;
    }
    // stage 2 -> fill it in
    const wasNotes = g.notesMode; g.notesMode = false;
    g.selected = h.cell;
    closeHint();
    enterDigit(h.cell, h.digit);
    if (game === g && !g.done) { g.notesMode = wasNotes; saveGame(); renderGame(); }
  }
  function closeHint() { if (hintSt) { hintSt = null; if (game) renderGame(); } }
  function hintView() {
    const h = hintSt;
    if (!h) return null;
    if (h.kind === 'wrong') {
      const m = new Map([[h.cell, 'hint-wrong']]);
      return { marks: m, title: 'Check this one', body: `This ${game.values[h.cell]} isn't right. Clear it and look again.`, next: 'Clear it' };
    }
    if (h.kind === 'reveal') {
      return { marks: new Map([[h.cell, 'hint-target']]), title: 'Advanced position',
        body: "This spot needs a trick that isn't in the lessons yet. Here's a safe cell to fill in so you can keep going.", next: 'Fill it in' };
    }
    const t = stepTexts(h.step, h.stage);
    const pm = h.stage === 2 && h.step.pre.length ? elimMarks(correctValues(game), h.step, 2) : null;
    return { marks: stepMarks(h.step, h.stage), pm, title: t.title, body: t.body, next: h.stage === 1 ? 'Explain' : 'Fill it in' };
  }

  function selectCell(i) {
    if (!game || game.done) return;
    if (game.paused) return;
    if (settings.numberFirst && game.activeDigit) {
      game.selected = i;
      if (game.notesMode || !isLocked(i)) enterDigit(i, game.activeDigit);
      else renderGame();
      saveGame(); return;
    }
    game.selected = i; saveGame(); renderGame();
  }

  function numpadPress(d) {
    if (!playable()) return;
    if (settings.numberFirst) {
      game.activeDigit = game.activeDigit === d ? 0 : d;
      saveGame(); renderGame(); return;
    }
    enterDigit(game.selected, d);
  }

  // ---------- results ----------
  function win() {
    const g = game;
    pauseTimer();
    g.done = true; g.won = true; g.paused = false;
    let pb = false, rec = null;
    if (g.daily) {
      const prev = stats.daily[g.daily];
      if (!prev || g.elapsed < prev.time) stats.daily[g.daily] = { time: g.elapsed, mistakes: g.mistakes, diff: g.diff };
    } else if (g.practice) {
      const L = learn[g.practice] = learn[g.practice] || {};
      L.practised = (L.practised || 0) + 1; saveLearn();
    } else {
      rec = stats.byDiff[g.diff];
      rec.won++; rec.total += g.elapsed;
      if (g.mistakes === 0) rec.perfect++;
      if (!hintHeavy(g.hints) && (rec.best == null || g.elapsed < rec.best)) { pb = rec.won > 1 || rec.best != null; rec.best = g.elapsed; }
      rec.streak++; rec.bestStreak = Math.max(rec.bestStreak, rec.streak);
    }
    const at = Date.now();
    stats.recent.unshift({ diff: g.diff, daily: g.daily, practice: g.practice, won: true, time: g.elapsed, mistakes: g.mistakes, hints: g.hints, at });
    stats.recent = stats.recent.slice(0, 50);
    let sc = null, entry = null, rankUp = null;
    if (!g.practice) {
      sc = scoreGame({ diff: g.diff, time: g.elapsed, mistakes: g.mistakes, hints: g.hints, daily: g.daily });
      const before = rankOf(stats.points.total);
      if (sc.total > 0) {
        entry = { at, pts: sc.total, diff: g.diff, time: g.elapsed, mistakes: g.mistakes, hints: g.hints, daily: g.daily || null };
        addPoints(entry);
      }
      const after = rankOf(stats.points.total);
      if (after.idx > before.idx) rankUp = after.idx;
    }
    saveStats(); saveGame();
    sfx.win(); buzz([20, 60, 20]);
    cells.forEach((c, i) => { c.style.animationDelay = (S.ROW[i] + S.COL[i]) * 35 + 'ms'; c.classList.add('win'); });
    setTimeout(() => {
      cells.forEach((c) => { c.classList.remove('win'); c.style.animationDelay = ''; });
      showModal(`
        <div class="modal-icon"><svg><use href="#i-trophy"/></svg></div>
        <h3>${g.daily ? 'Daily challenge solved!' : g.practice ? 'Practice complete!' : 'Well done!'}</h3>
        ${pb ? '<div class="pb">New personal best!</div>' : ''}
        ${sc && sc.noPoints ? `<div class="points-won none"><strong>0</strong><span>points</span></div>
        <div class="pts-break">You used ${g.hints} hints, so hints solved most of this puzzle. Solve it yourself to earn points.</div>` : ''}
        ${sc && !sc.noPoints ? `<div class="points-won"><strong>+${fmtNum(sc.total)}</strong><span>points</span></div>
        <div class="pts-break">Base ${sc.base}${sc.speed ? ` · Speed +${sc.speed}` : g.hints ? ' · No speed bonus (hints used)' : ''}${sc.mistakes ? ` · Mistakes −${sc.mistakes}` : ''}${sc.hints ? ` · Hints −${sc.hints}` : ''}${sc.floor ? ' · Minimum 20%' : ''}${sc.mult > 1 ? ' · Daily ×1.5' : ''}</div>
        ${rankUp != null ? `<div class="rank-up" style="${rankVars(rankUp)}">${RANK_LOOK[rankUp].icon} Rank up! You're now <b>${RANKS[rankUp][1]}</b></div>` : ''}` : ''}
        <div class="win-stats">
          <div><span>Difficulty</span><strong>${label(g.diff)}</strong></div>
          <div><span>Time</span><strong>${fmtTime(g.elapsed)}</strong></div>
          <div><span>Mistakes</span><strong>${g.mistakes}</strong></div>
          <div><span>${g.practice ? 'Hints used' : g.daily ? 'Day streak' : 'Win streak'}</span><strong>${g.practice ? g.hints : g.daily ? dailyStreaks().current : rec.streak}</strong></div>
        </div>
        ${reviewHTML(g)}
        <button class="btn btn-primary" data-act="again">${g.daily ? 'Back to calendar' : g.practice ? 'Practise again' : 'New game'}</button>
        ${entry ? '<button class="btn btn-secondary" data-act="share">Share score</button>' : ''}
        <button class="btn btn-ghost" data-act="home">Home</button>`, {
        share: () => shareScore(entry),
        again: () => { hideModal(); if (g.daily) go('daily'); else if (g.practice) startPractice(g.practice); else openDiffSheet(); },
        home: () => { hideModal(); go('home'); },
      });
    }, 900);
  }

  function gameOver() {
    pauseTimer();
    showModal(`
      <div class="modal-icon bad"><svg><use href="#i-erase"/></svg></div>
      <h3>Game over</h3>
      <p>You made 3 mistakes.</p>
      <button class="btn btn-primary" data-act="second">Second chance</button>
      <button class="btn btn-secondary" data-act="new">New game</button>
      <button class="btn btn-ghost" data-act="home">Home</button>`, {
      second: () => { hideModal(); game.mistakes = 2; saveGame(); renderGame(); startTimer(); },
      new: () => { hideModal(); const d = game.daily; abandonCurrent(); saveGame(); if (d) go('daily'); else openDiffSheet(); },
      home: () => { hideModal(); abandonCurrent(); saveGame(); go('home'); },
    }, true);
  }

  // ---------- modal & sheet ----------
  let modalActs = {};
  function showModal(html, acts, sticky) {
    $('modalCard').innerHTML = html; modalActs = acts || {};
    $('modal').classList.remove('hidden'); $('modal').dataset.sticky = sticky ? '1' : '';
  }
  function hideModal() { $('modal').classList.add('hidden'); }
  $('modal').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (a && a.dataset.act.startsWith('lesson:')) { hideModal(); openLesson(a.dataset.act.slice(7)); }
    else if (a && modalActs[a.dataset.act]) modalActs[a.dataset.act]();
    else if (e.target === $('modal') && !$('modal').dataset.sticky) hideModal();
  });

  function openDiffSheet() {
    $('diffList').innerHTML = S.ORDER.map((d) => {
      const st = stats.byDiff[d];
      return `<button class="diff-item" data-diff="${d}"><span>${label(d)}</span><small>${st.best != null ? 'Best ' + fmtTime(st.best) : ''}</small></button>`;
    }).join('') + `<button class="diff-item learn-item" data-learn="1"><span>Practise a trick</span><small>Learn →</small></button>`;
    $('sheetBackdrop').classList.remove('hidden'); $('diffSheet').classList.remove('hidden');
  }
  function closeSheet() { $('sheetBackdrop').classList.add('hidden'); $('diffSheet').classList.add('hidden'); }
  $('sheetBackdrop').addEventListener('click', closeSheet);
  $('diffSheet').addEventListener('click', (e) => {
    if (e.target.closest('[data-close-sheet]')) { closeSheet(); return; }
    if (e.target.closest('[data-learn]')) { closeSheet(); lessonId = null; go('learn'); return; }
    const b = e.target.closest('[data-diff]');
    if (b) { closeSheet(); startNew(b.dataset.diff); }
  });

  // ---------- home ----------
  // [lesson id or null, tip] – one shown per day on the home screen
  const TIPS = [
    ['lastFree', 'Start with rows, columns or boxes that have only one empty square. The missing number is the easiest find on the board.'],
    ['hiddenSingle', 'Pick a number and scan one box. If only one square in that box can take it, that is where it goes.'],
    [null, 'Look for the number already placed most often. Its last few spots are usually the quickest to find.'],
    ['nakedSingle', 'Check a crowded square: if 8 different numbers already see it, the 9th must go there.'],
    [null, 'Stuck? Move on to a different number or box instead of staring at one spot.'],
    ['locked', 'If a number in a box can only sit in one row, cross it off the rest of that row outside the box.'],
    [null, 'On harder puzzles, turn on notes and write the options in squares that only have two or three.'],
    ['nakedPair', 'Two squares in a row that can only be the same two numbers lock them in. Remove those numbers from the rest of the row.'],
    [null, 'Daily challenges are worth 1.5× points, and everyone gets the same puzzle, so compare times with friends.'],
    ['hiddenPair', 'If two numbers can only go in the same two squares of a box, those squares can hold nothing else.'],
    [null, 'Each mistake costs 10% of the base points. When unsure, use a note instead of guessing.'],
    [null, 'Hints explain the trick step by step. Read the reason, then try spotting the same trick yourself next time.'],
  ];
  function renderHome() {
    const today = dateKey();
    $('homeDailyDate').textContent = prettyDate(today);
    const solved = stats.daily[today];
    $('homeDailySub').textContent = solved ? `Solved in ${fmtTime(solved.time)} ✓` : `${label(S.dailyDifficulty(today))} · tap to play`;
    $('homeDailyBadge').innerHTML = `<svg><use href="#i-${solved ? 'check' : 'calendar'}"/></svg>`;
    const won = S.ORDER.reduce((a, d) => a + stats.byDiff[d].won, 0) + Object.keys(stats.daily).length;
    $('homeWon').textContent = won;
    const rk = rankOf(stats.points.total);
    $('rankName').textContent = rk.name;
    const hb = $('homeRank').querySelector('.rank-badge');
    hb.outerHTML = rankBadge(rk.idx, 'tap');
    $('homeRank').setAttribute('style', rankVars(rk.idx));
    $('rankPts').textContent = fmtNum(stats.points.total);
    $('rankBar').style.width = Math.round(rk.progress * 100) + '%';
    $('rankNext').textContent = rk.next ? `${fmtNum(rk.next.at - stats.points.total)} points to ${rk.next.name}` : 'Top rank reached!';
    $('homeStreak').textContent = Math.max(0, ...S.ORDER.map((d) => stats.byDiff[d].streak));
    $('homeDailyStreak').textContent = dailyStreaks().current;
    const tip = TIPS[Math.floor(Date.now() / 864e5 - new Date().getTimezoneOffset() / 1440) % TIPS.length];
    $('tipText').textContent = tip[1];
    $('tipLink').textContent = tip[0] ? 'Learn this trick ›' : 'Open lessons ›';
    $('homeTip').dataset.tech = tip[0] || '';
    const cont = $('btnContinue');
    if (inProgress()) {
      cont.classList.remove('hidden');
      $('continueInfo').textContent = `${game.daily ? 'Daily ' + prettyDate(game.daily) + ' · ' : ''}${label(game.diff)} · ${fmtTime(game.elapsed)}`;
    } else cont.classList.add('hidden');
  }
  $('btnContinue').addEventListener('click', () => go('game'));
  $('homeRank').addEventListener('click', (e) => {
    if (e.target.closest('.rank-badge')) { e.stopPropagation(); openRanks(); return; }
    statsTab = 'board';
  });
  function openRanks() {
    const total = stats.points.total, rk = rankOf(total);
    const rows = RANKS.map(([at, name], i) => {
      const state = i < rk.idx ? 'done' : i === rk.idx ? 'current' : 'locked';
      const right = state === 'done' ? '<span class="rr-ok">✓</span>'
        : state === 'current' ? '<span class="rr-you">You</span>'
        : `<span class="rr-need">${fmtNum(at)}<small>points</small></span>`;
      return `<div class="rank-row ${state}" style="${rankVars(i)}">${rankBadge(i)}
        <div class="rr-mid"><strong>${name}</strong><small>${RANK_LOOK[i].motto}</small>
        ${state === 'current' && rk.next ? `<div class="rank-bar"><i style="width:${Math.round(rk.progress * 100)}%"></i></div><small>${fmtNum(rk.next.at - total)} points to ${rk.next.name}</small>` : ''}
        ${state === 'locked' ? `<small class="rr-lock">${fmtNum(at - total)} points to go</small>` : ''}</div>${right}</div>`;
    }).join('');
    showModal(`<h3>Ranks</h3><p>Solve puzzles to earn points. Faster solves and daily challenges earn more.</p>
      <div class="rank-list">${rows}</div>
      <button class="btn btn-primary" data-act="board">Open leaderboard</button>
      <button class="btn btn-ghost" data-act="close">Close</button>`, {
      board: () => { hideModal(); statsTab = 'board'; if (route === 'stats') renderStats(); else go('stats'); },
      close: hideModal,
    });
    const cur = $('modalCard').querySelector('.rank-row.current');
    if (cur) cur.scrollIntoView({ block: 'center' });
  }
  $('btnNewGame').addEventListener('click', openDiffSheet);
  $('homeTip').addEventListener('click', () => { const t = $('homeTip').dataset.tech; if (t) openLesson(t); else { lessonId = null; go('learn'); } });
  $('homeDaily').addEventListener('click', () => startDaily(dateKey()));

  // ---------- daily ----------
  let calMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })();
  let calSel = dateKey();
  function dailyStreaks() {
    const keys = Object.keys(stats.daily).sort();
    let best = 0, run = 0, prev = null;
    keys.forEach((k) => {
      const d = parseKey(k);
      run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
      best = Math.max(best, run); prev = d;
    });
    // current: count back from today (or yesterday if today not yet solved)
    let cur = 0; const d = new Date(); d.setHours(0, 0, 0, 0);
    if (!stats.daily[dateKey(d)]) d.setDate(d.getDate() - 1);
    while (stats.daily[dateKey(d)]) { cur++; d.setDate(d.getDate() - 1); }
    return { current: cur, best, total: keys.length };
  }
  function renderDaily() {
    const y = calMonth.getFullYear(), m = calMonth.getMonth();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = new Date(y, m + 1, 0).getDate();
    const first = new Date(y, m, 1).getDay();
    let html = '', done = 0, avail = 0;
    for (let i = 0; i < first; i++) html += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const dt = new Date(y, m, d), k = dateKey(dt);
      const fut = dt > today, isDone = !!stats.daily[k];
      if (!fut) avail++; if (isDone) done++;
      const cls = ['day', fut ? 'future' : '', +dt === +today ? 'today' : '', isDone ? 'done' : '', k === calSel ? 'sel' : ''].join(' ');
      html += `<button class="${cls}" data-day="${k}">${d}</button>`;
    }
    $('calGrid').innerHTML = html;
    $('calTitle').textContent = `${MONTHS[m]} ${y}`;
    $('calCount').textContent = avail ? `${done}/${avail} solved` : 'Coming soon';
    $('calNext').style.visibility = monthOffset(calMonth) >= 12 ? 'hidden' : 'visible';
    const st = dailyStreaks();
    $('dailyStreak').textContent = st.current; $('dailyBestStreak').textContent = st.best; $('dailyTotal').textContent = st.total;
    const s = stats.daily[calSel];
    const isCur = game && game.daily === calSel && !game.done;
    $('btnPlayDaily').textContent = s ? `Solved · ${fmtTime(s.time)} · Play again` : isCur ? `Continue ${prettyDate(calSel)}` : `Play ${prettyDate(calSel)} · ${label(S.dailyDifficulty(calSel))}`;
  }
  $('calGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-day]'); if (b) { calSel = b.dataset.day; renderDaily(); } });
  // months between now and d (positive = future)
  function monthOffset(d) { const n = new Date(); return (d.getFullYear() - n.getFullYear()) * 12 + d.getMonth() - n.getMonth(); }
  function shiftMonth(delta) {
    const next = new Date(calMonth.getFullYear(), calMonth.getMonth() + delta, 1);
    if (monthOffset(next) > 12) return;
    calMonth = next;
    renderDaily();
    const g = $('calGrid');
    g.classList.remove('slide-l', 'slide-r'); void g.offsetWidth;
    g.classList.add(delta > 0 ? 'slide-l' : 'slide-r');
  }
  $('calPrev').addEventListener('click', () => shiftMonth(-1));
  $('calNext').addEventListener('click', () => shiftMonth(1));
  // swipe left/right on the calendar to change month
  (function () {
    const card = $('calGrid').closest('.card');
    let sx = 0, sy = 0, tracking = false;
    card.addEventListener('touchstart', (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; tracking = true; }, { passive: true });
    card.addEventListener('touchend', (e) => {
      if (!tracking) return; tracking = false;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftMonth(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();
  $('btnPlayDaily').addEventListener('click', () => startDaily(calSel));

  // ---------- learn: lessons, practice, review ----------
  const LESSONS = {
    lastFree: {
      intro: 'The easiest move in Sudoku.',
      body: ['Every row, column and 3×3 box must contain each number from 1 to 9 exactly once.',
        'So when a row, column or box has only one empty cell left, work out which number is missing. That number is the answer.'],
      tip: 'Before anything else, scan for rows, columns and boxes that are almost full.',
      diff: 'easy',
    },
    hiddenSingle: {
      intro: 'The trick you will use most.',
      body: ['Pick a number, say 7, and a box that has no 7 yet.',
        'Check each empty cell in that box. If the cell already has a 7 somewhere in its row or column, the 7 can’t go there.',
        'When only one cell is left, the 7 must go in it. It works the same way for rows and columns.'],
      tip: 'Sweep one number at a time across all nine boxes. Start with numbers that already appear a lot.',
      diff: 'easy',
    },
    nakedSingle: {
      intro: 'Count what one cell can see.',
      body: ['Choose an empty cell and look at its row, its column and its box together.',
        'List every different number you see. If you count eight different numbers, the missing ninth one is the only number that fits.'],
      tip: 'Works best on cells in crowded parts of the board.',
      diff: 'hard',
    },
    locked: {
      intro: 'Rule a number out before you can place it.',
      body: ['Sometimes a number can only go in a few cells that sit in one straight line, or inside one box. That tells you where the number can’t go, so you can cross it off other cells.',
        'There are two versions, pointing and claiming. Step through the pictures to see both.'],
      tip: 'Turn on Notes and pencil in where one number can go inside a box. If the marks form a straight line, you have found one.',
      diff: 'hard',
    },
    nakedPair: {
      intro: 'Two cells, two numbers.',
      body: ['Look for two cells in the same row, column or box whose pencil marks are exactly the same two numbers.',
        'Those two cells will take those two numbers, so every other cell there can cross them off. Step through the pictures.'],
      tip: 'With Notes on, look for two cells that have exactly the same two pencil marks.',
      diff: 'expert',
    },
    hiddenPair: {
      intro: 'Two numbers that only fit in two cells.',
      body: ['Pick two numbers and check where each can go in a row, column or box. If both fit in only the same two cells, those cells must hold those two numbers.',
        'So any other pencil marks in those two cells can be crossed off. Step through the pictures.'],
      tip: 'Check the numbers still missing from a row, column or box and see where each one can still go.',
      diff: 'expert',
    },
  };
  // ---------- picture walkthroughs for the Intermediate tricks ----------
  // grid tokens: '7' = placed number, '.' = empty, '58' style strings in [] = pencil marks
  const parseGrid = (rows) => rows.map((r) => r.match(/\[\d+\]|[\d.]/g)).flat()
    .map((t) => (t[0] === '[' ? { pm: t.slice(1, -1).split('').map(Number) } : t === '.' ? {} : { v: +t }));
  const box3 = (c0, rows = 3, cols = 9) => { const a = []; for (let r = 0; r < 3; r++) for (let c = c0; c < c0 + 3; c++) a.push(r * cols + c); return a; };
  const rowOf = (r, cols = 9) => [...Array(cols).keys()].map((c) => r * cols + c);
  const WALKS = {
    locked: [
      { cols: 9, grid: parseGrid(['[58][25]7[59]6[15]4[35][39]', '319......', '6[28]4......']), frames: [
        { tag: 'Pointing', cap: 'Look at the left box. Where can a 5 go? Only in these two cells (see the small 5s).', hl: box3(0), ring: [0, 1], em: [5] },
        { tag: 'Pointing', cap: 'Both cells are in the top row. So this box’s 5 must end up in the top row.', hl: rowOf(0), ring: [0, 1], em: [5] },
        { tag: 'Pointing', cap: 'That 5 is then the top row’s 5 too. So no other cell in the top row can be a 5: cross it off.', hl: rowOf(0), ring: [0, 1], em: [5], x: { 3: [5], 5: [5], 7: [5] } },
        { tag: 'Pointing', cap: 'Now this cell has only one option left. It must be 3.', hl: rowOf(0), em: [5], x: { 3: [5], 5: [5], 7: [5] }, put: { 7: 3 } },
      ] },
      { cols: 9, grid: parseGrid(['[58][25]7[19]6[39]4[13][39]', '3[15]9......', '6[28]4......']), frames: [
        { tag: 'Claiming', cap: 'Now the other way round. Look at the top row. Where can a 5 go? Only in these two cells.', hl: rowOf(0), ring: [0, 1], em: [5] },
        { tag: 'Claiming', cap: 'Both cells are inside the left box. So the left box’s 5 must be one of them.', hl: box3(0), ring: [0, 1], em: [5] },
        { tag: 'Claiming', cap: 'So no other cell in the left box can be a 5: cross it off.', hl: box3(0), ring: [0, 1], em: [5], x: { 10: [5] } },
        { tag: 'Claiming', cap: 'Now this cell has only one option left. It must be 1.', hl: box3(0), em: [5], x: { 10: [5] }, put: { 10: 1 } },
      ] },
    ],
    nakedPair: [
      { cols: 9, grid: parseGrid(['[38]1[38][358]2[37]4[689][69]']), frames: [
        { cap: 'Look at the pencil marks in this row. These two cells can only be 3 or 8: exactly the same two numbers.', hl: rowOf(0), ring: [0, 2], em: [3, 8] },
        { cap: 'One of them will be the 3 and the other the 8. We don’t know which way round yet, but between them they take this row’s 3 and 8.', hl: rowOf(0), ring: [0, 2], em: [3, 8] },
        { cap: 'So no other cell in this row can be a 3 or an 8. Cross them off.', hl: rowOf(0), ring: [0, 2], em: [3, 8], x: { 3: [3, 8], 5: [3], 7: [8] } },
        { cap: 'Now this cell can only be 5, and this one can only be 7.', hl: rowOf(0), em: [3, 8], x: { 3: [3, 8], 5: [3], 7: [8] }, put: { 3: 5, 5: 7 } },
      ] },
    ],
    hiddenPair: [
      { cols: 3, grid: parseGrid(['[469]2[36]', '1[37]8', '[479]5[37]']), frames: [
        { cap: 'Where can the 4 go in this box? Only in these two cells.', hl: [0, 1, 2, 3, 4, 5, 6, 7, 8], ring: [0, 6], em: [4] },
        { cap: 'And where can the 9 go? Exactly the same two cells.', hl: [0, 1, 2, 3, 4, 5, 6, 7, 8], ring: [0, 6], em: [9] },
        { cap: 'Two numbers that fit in only two cells: those cells must be the 4 and the 9. So their other marks (6 and 7) can be crossed off.', hl: [0, 1, 2, 3, 4, 5, 6, 7, 8], ring: [0, 6], em: [4, 9], x: { 0: [6], 6: [7] } },
        { cap: 'Now the 6 has only one place left in this box: here.', hl: [0, 1, 2, 3, 4, 5, 6, 7, 8], em: [6], x: { 0: [6], 6: [7] }, put: { 2: 6 } },
      ] },
    ],
  };
  const walkFrames = (t) => (WALKS[t] || []).flatMap((w) => w.frames.map((f) => ({ w, f })));
  // pencil marks: digits shown, em = highlighted digits, x = crossed-out digits
  function pmHTML(digits, em, x) {
    let h = '<div class="notes pm">';
    for (let d = 1; d <= 9; d++) {
      const on = digits.includes(d);
      const cls = on ? (x && x.includes(d) ? 'x' : em && em.includes(d) ? 'em' : '') : '';
      h += `<span class="${cls}">${on ? d : ''}</span>`;
    }
    return h + '</div>';
  }
  function walkGrid(w, f) {
    const cols = w.cols, rows = w.grid.length / cols;
    let h = `<div class="walk-grid" style="--cols:${cols};grid-template-columns:repeat(${cols},1fr)">`;
    w.grid.forEach((cell, i) => {
      const r = Math.floor(i / cols), c = i % cols;
      const cls = ['wcell'];
      if (c % 3 === 2 && c < cols - 1) cls.push('br');
      if (r % 3 === 2 && r < rows - 1) cls.push('bb');
      if (f.hl && f.hl.includes(i)) cls.push('w-hl');
      if (f.ring && f.ring.includes(i)) cls.push('w-ring');
      if (f.x && f.x[i] && !(f.put && f.put[i]) && !(f.ring && f.ring.includes(i))) cls.push('w-x');
      const put = f.put && f.put[i];
      if (put) cls.push('w-put');
      const inner = cell.v ? `<span class="v">${cell.v}</span>` : put ? `<span class="v">${put}</span>`
        : cell.pm ? pmHTML(cell.pm, f.em, f.x && f.x[i]) : '';
      h += `<div class="${cls.join(' ')}">${inner}</div>`;
    });
    return h + '</div>';
  }
  function walkHTML(t, n) {
    const all = walkFrames(t);
    if (!all.length) return '';
    const k = Math.max(0, Math.min(n, all.length - 1)), { w, f } = all[k];
    return `<div class="card walk">
      <div class="walk-head"><strong>See how it works</strong><span class="muted">${f.tag ? f.tag + ' · ' : ''}Step ${k + 1} of ${all.length}</span></div>
      ${walkGrid(w, f)}
      <p class="walk-cap">${f.cap}</p>
      <div class="walk-nav"><button class="btn btn-ghost" data-lact="wprev" ${k === 0 ? 'disabled' : ''}>Back</button>
        <span class="walk-dots">${all.map((_, j) => `<i class="${j === k ? 'on' : ''}"></i>`).join('')}</span>
        <button class="btn btn-ghost" data-lact="wnext" ${k === all.length - 1 ? 'disabled' : ''}>Next</button></div>
    </div>`;
  }
  const PRIMER = `<div class="card primer"><strong>Before the Intermediate tricks: pencil marks</strong>
    ${walkGrid({ cols: 3, grid: parseGrid(['[258]7[25]']) }, {})}
    <span class="muted">The small numbers in a cell are pencil marks: the numbers that could still go there. In a game, turn on Notes to write them.
    The next three tricks are all about crossing pencil marks off until a cell, or a number, has only one option left.</span></div>`;

  // ---------- candidates for explaining an elimination step ----------
  function applyElim(cand, e) {
    if (e.tech === 'locked') e.removed.forEach((i) => (cand[i] &= ~(1 << (e.digit - 1))));
    else if (e.tech === 'nakedPair') { const m = e.digits.reduce((a, d) => a | (1 << (d - 1)), 0); e.removed.forEach((i) => (cand[i] &= ~m)); }
    else if (e.tech === 'hiddenPair') { const m = e.digits.reduce((a, d) => a | (1 << (d - 1)), 0); e.cells.forEach((i) => (cand[i] &= m)); }
  }
  const bitsOf = (m) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => m & (1 << (d - 1)));
  // pencil marks to draw for the last elimination of a step. stage 1: just the marks; stage 2+: crossed-off marks too
  function elimMarks(values, s, stage) {
    const last = s.pre[s.pre.length - 1];
    const cand = S.baseCandidates(values);
    s.pre.slice(0, -1).forEach((e) => applyElim(cand, e));
    const em = last.tech === 'locked' ? [last.digit] : last.digits;
    const pm = new Map();
    const show = new Set([...last.cells, ...last.removed]);
    show.forEach((i) => {
      if (values[i]) return;
      const ds = bitsOf(cand[i]);
      let x = [];
      if (stage >= 2) {
        if (last.tech === 'hiddenPair') x = ds.filter((d) => !last.digits.includes(d));
        else if (!last.cells.includes(i)) x = ds.filter((d) => em.includes(d));
      }
      pm.set(i, pmHTML(ds, em, x));
    });
    return pm;
  }
  // step-by-step texts for an elimination (stage 1 = look, 2 = cross off)
  function elimText(e, stage) {
    const d = e.digit, a = e.digits && e.digits[0], b = e.digits && e.digits[1];
    if (e.tech === 'locked' && e.kind === 'pointing') return stage === 1
      ? `In ${uName(e.from)}, the ${d} can only go in the orange cells.`
      : `They are all in ${uName(e.to)}, so the ${d} of ${uName(e.to)} is inside this box. Cross ${d} off the rest of ${uName(e.to)} (red).`;
    if (e.tech === 'locked') return stage === 1
      ? `In ${uName(e.from)}, the ${d} can only go in the orange cells.`
      : `They are all inside ${uName(e.to)}, so that box’s ${d} is one of them. Cross ${d} off the rest of the box (red).`;
    if (e.tech === 'nakedPair') return stage === 1
      ? `In ${uName(e.unit)}, the two orange cells can only be ${a} or ${b}.`
      : `One is the ${a} and the other the ${b}, so no other cell in ${uName(e.unit)} can be ${a} or ${b}. Cross them off (red).`;
    return stage === 1
      ? `In ${uName(e.unit)}, the ${a} and the ${b} can only go in the two orange cells.`
      : `So those cells must be the ${a} and the ${b}. Cross off their other marks (red).`;
  }
  let lessonId = null;
  let lessonSt = null; // { tech, idx, ex: {values, solution, step}, sel, msg, shown, solved }

  function startPractice(tech) {
    confirmReplace(() => {
      abandonCurrent();
      $('loading').classList.remove('hidden');
      setTimeout(() => {
        let gen = null;
        for (let t = 0; t < 4; t++) {
          gen = S.generate(LESSONS[tech].diff, undefined, { needTech: tech });
          if ((S.solvePath(gen.puzzle).counts[tech] || 0) > 0) break;
        }
        game = newGameObject(gen, null, tech);
        saveGame();
        $('loading').classList.add('hidden');
        go('game'); showRoute('game');
      }, 30);
    });
  }

  function reviewHTML(g) {
    const path = S.solvePath(g.puzzle);
    const used = g.hintTechs || {};
    const chips = S.TECH_ORDER.filter((t) => path.counts[t]).map((t) =>
      `<button class="tech-chip ${used[t] ? 'need' : ''}" data-act="lesson:${t}">${TECHS[t].name}<b>×${path.counts[t]}</b>${used[t] ? '<em>hint</em>' : ''}</button>`).join('');
    const extra = path.solved ? '' : '<span class="tech-chip adv">Advanced tricks</span>';
    const needed = Object.keys(used).filter((t) => TECHS[t]);
    return `<div class="review">
      <span class="review-title">Tricks this puzzle used</span>
      <div class="tech-chips">${chips}${extra}</div>
      <span class="review-note">${needed.length ? 'Orange = you asked for a hint. Tap a trick to learn or practise it.' : 'Tap a trick to learn more or practise it.'}</span>
    </div>`;
  }

  // find a worked example: a board position where the next logical step uses `tech`
  const exCache = {};
  function findExample(tech, idx) {
    const key = tech + ':' + idx;
    if (exCache[key]) return exCache[key];
    for (let a = 0; a < 40; a++) {
      const gen = S.generate(LESSONS[tech].diff, S.hashString('lesson:' + key + ':' + a), { needTech: tech });
      const values = gen.puzzle.slice();
      for (let n = 0; n < 81; n++) {
        const st = S.nextStep(values);
        if (!st) break;
        if (st.mainTech === tech && clearExample(st)) return (exCache[key] = { values: values.slice(), solution: gen.solution, step: st });
        values[st.cell] = st.digit;
      }
    }
    return null;
  }

  // an Intermediate example should need exactly one cross-off, and that cross-off must lead to the answer
  function clearExample(st) {
    if (!st.pre.length) return true;
    if (st.pre.length !== 1) return false;
    const e = st.pre[0], touched = new Set([...e.removed, ...e.cells]);
    if (st.tech === 'nakedSingle') return e.removed.includes(st.cell);
    if (st.tech === 'hiddenSingle') return S.unitInfo(st.unit).cells.some((i) => i !== st.cell && e.removed.includes(i) && !e.cells.includes(i)) || (e.tech === 'hiddenPair' && S.unitInfo(st.unit).cells.some((i) => touched.has(i)));
    return false;
  }
  function openLesson(tech) { lessonId = tech; lessonSt = null; if (route === 'learn') renderLearn(); else go('learn'); }

  function miniBoard(values, marks, sel, extra, pm) {
    let h = '<div class="board lesson-board" id="lessonBoard">';
    for (let i = 0; i < 81; i++) {
      const v = values[i] || (extra && extra.cell === i ? extra.digit : 0);
      const cls = ['cell', 'r' + S.ROW[i], 'c' + S.COL[i]];
      if (values[i]) cls.push('given');
      const mk = marks && marks.get(i); if (mk) cls.push(mk);
      if (i === sel && !mk) cls.push('selected');
      if (i === sel && mk) cls.push('lsel');
      h += `<div class="${cls.join(' ')}" data-li="${i}">${v ? `<span class="v">${v}</span>` : pm && pm.has(i) ? pm.get(i) : ''}</div>`;
    }
    return h + '</div>';
  }

  function renderLearn() {
    const body = $('learnBody');
    $('learnBack').style.visibility = lessonId ? 'visible' : 'hidden';
    if (!lessonId) {
      $('learnTitle').textContent = 'Learn';
      body.innerHTML = `<div class="learn-intro card"><strong>Get faster, one trick at a time</strong>
        <span class="muted">These are the moves good players use. Start at the top: each one builds on the last. In any game, the Hint button now explains the trick behind the next move.</span></div>` +
        S.TECH_ORDER.map((t, n) => {
          const L = learn[t] || {};
          const primer = t === S.TECH_ORDER.find((x) => TECHS[x].level === 'Intermediate') ? PRIMER : '';
          const done = L.tried || L.practised;
          return `${primer}<button class="lesson-card" data-lesson="${t}">
            <span class="lesson-num ${done ? 'done' : ''}">${done ? '✓' : n + 1}</span>
            <span class="lesson-text"><strong>${TECHS[t].name}</strong><small>${LESSONS[t].intro}</small></span>
            <span class="lesson-meta"><em class="lvl">${TECHS[t].level}</em>${L.practised ? `<small>Practised ×${L.practised}</small>` : ''}</span>
          </button>`;
        }).join('');
      return;
    }
    const t = lessonId, L = LESSONS[t];
    $('learnTitle').textContent = TECHS[t].name;
    if (!lessonSt || lessonSt.tech !== t) lessonSt = { tech: t, idx: 0, ex: null, sel: -1, msg: '', shown: false, solved: false, step: 1, walk: 0 };
    const ls = lessonSt;
    if (!ls.ex) ls.ex = findExample(t, ls.idx);
    let tryHTML = '<p class="muted">Couldn’t build an example right now.</p>';
    if (ls.ex) {
      const st = ls.ex.step;
      const stage = ls.shown ? 2 : 1;
      const texts = stepTexts(st, stage);
      let marks = stepMarks(st, stage), pm = null, guide = ls.shown ? `<b>${texts.title}.</b> ${texts.body}` : texts.body, head = 'Find the cell this trick solves, then tap its number.';
      if (st.pre.length) {
        // Intermediate: walk through it one step at a time, with pencil marks on the board
        const e = st.pre[0], k = ls.shown ? 3 : ls.step;
        head = k < 3 && !ls.shown ? 'Follow the steps, then find the answer.' : '';
        marks = new Map();
        S.unitInfo(e.from != null ? e.from : e.unit).cells.forEach((i) => marks.set(i, 'hint-unit'));
        if (k >= 2 && e.to != null) S.unitInfo(e.to).cells.forEach((i) => marks.set(i, 'hint-unit'));
        if (k >= 3) (st.tech === 'nakedSingle' ? [st.cell] : S.unitInfo(st.unit).cells).forEach((i) => { if (!marks.has(i)) marks.set(i, 'hint-unit'); });
        e.cells.forEach((i) => marks.set(i, 'hint-block'));
        if (k >= 2) e.removed.forEach((i) => { if (!e.cells.includes(i)) marks.set(i, 'hint-elim'); });
        if (ls.shown) marks.set(st.cell, 'hint-target');
        pm = elimMarks(ls.ex.values, st, k >= 2 ? 2 : 1);
        const find = st.tech === 'nakedSingle' ? 'Now one of the red cells has only one number left. Tap it, then tap that number.'
          : `Now one number has only one place left in ${uName(st.unit)}. Tap that cell, then tap the number.`;
        const lines = [elimText(e, 1), elimText(e, 2), find];
        guide = ls.shown ? `<b>${texts.title}.</b> ${texts.body}`
          : lines.slice(0, k).map((l, j) => `<span class="tstep ${j === k - 1 ? 'now' : ''}"><b>${j + 1}</b>${l}</span>`).join('');
      }
      tryHTML = `
        <div class="try-head"><strong>Try it</strong><span class="muted">${ls.shown ? '' : head}</span></div>
        <div class="try-guide ${ls.shown ? 'explain' : ''}">${guide}</div>
        ${miniBoard(ls.ex.values, marks, ls.sel, ls.shown ? { cell: st.cell, digit: st.digit } : null, pm)}
        <div class="lesson-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<button data-ld="${d}">${d}</button>`).join('')}</div>
        <div class="try-msg ${ls.solved ? 'ok' : ''}">${ls.msg || '&nbsp;'}</div>
        <div class="try-actions">
          ${st.pre.length && !ls.shown && ls.step < 3 ? '<button class="btn btn-primary" data-lact="tnext">Next step</button>' : `<button class="btn btn-ghost" data-lact="show">${ls.shown ? '' : 'Show me'}</button>`}
          <button class="btn btn-ghost" data-lact="next">Another example</button>
        </div>`;
    }
    body.innerHTML = `
      <div class="card lesson">
        <span class="lvl">${TECHS[t].level}</span>
        <h3>${TECHS[t].name}</h3>
        ${L.body.map((p) => `<p>${p}</p>`).join('')}
        <p class="tip"><b>Tip:</b> ${L.tip}</p>
      </div>
      ${walkHTML(t, ls.walk)}
      <div class="card">${tryHTML}</div>
      <button class="btn btn-primary" data-lact="practise">Practise with a full puzzle</button>`;
    const showBtn = body.querySelector('[data-lact="show"]');
    if (showBtn && !showBtn.textContent) showBtn.remove();
  }

  $('learnBody').addEventListener('click', (e) => {
    const card = e.target.closest('[data-lesson]');
    if (card) { openLesson(card.dataset.lesson); $('learnBody').scrollTop = 0; return; }
    const ls = lessonSt;
    const cell = e.target.closest('[data-li]');
    if (cell && ls && ls.ex) {
      const i = +cell.dataset.li;
      if (ls.ex.values[i]) return;
      ls.sel = i; renderLearn(); return;
    }
    const nb = e.target.closest('[data-ld]');
    if (nb && ls && ls.ex) {
      const d = +nb.dataset.ld, st = ls.ex.step;
      if (ls.sel < 0) { ls.msg = 'Tap an empty cell on the board first.'; }
      else if (ls.sel === st.cell && d === st.digit) {
        ls.solved = true; ls.shown = true; ls.msg = '✓ Exactly right!';
        learn[ls.tech] = Object.assign(learn[ls.tech] || {}, { tried: true }); saveLearn();
        sfx.unit();
      } else if (d === ls.ex.solution[ls.sel]) ls.msg = 'That number is correct, but it isn’t the cell this trick finds. Look again!';
      else { ls.msg = `Not quite: a ${d} can’t go there.`; sfx.wrong(); }
      renderLearn(); return;
    }
    const act = e.target.closest('[data-lact]');
    if (!act) return;
    if (act.dataset.lact === 'show' && ls) { ls.shown = true; ls.sel = ls.ex ? ls.ex.step.cell : -1; ls.msg = ''; renderLearn(); }
    else if (act.dataset.lact === 'next' && ls) { Object.assign(ls, { idx: ls.idx + 1, ex: null, sel: -1, msg: '', shown: false, solved: false, step: 1 }); renderLearn(); }
    else if (act.dataset.lact === 'tnext' && ls) { ls.step = Math.min(3, ls.step + 1); renderLearn(); }
    else if ((act.dataset.lact === 'wnext' || act.dataset.lact === 'wprev') && ls) {
      ls.walk = Math.max(0, Math.min(walkFrames(ls.tech).length - 1, ls.walk + (act.dataset.lact === 'wnext' ? 1 : -1)));
      const y = $('learnBody').scrollTop; renderLearn(); $('learnBody').scrollTop = y;
    }
    else if (act.dataset.lact === 'practise') startPractice(lessonId);
  });
  $('learnBack').addEventListener('click', () => { lessonId = null; lessonSt = null; renderLearn(); });

  // ---------- share score card ----------
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function scoreCardCanvas(entry) {
    const W = 1080, c = document.createElement('canvas'); c.width = W; c.height = W;
    const x = c.getContext('2d');
    const bg = cssVar('--bg') || '#f3f5fa', surf = cssVar('--surface') || '#fff', text = cssVar('--text') || '#1b2130',
      muted = cssVar('--muted') || '#6c7489', acc = cssVar('--accent') || '#3d6df2';
    const F = (w, sz) => `${w} ${sz}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const rr = (X, Y, w, h, r, fill) => { x.beginPath(); x.roundRect ? x.roundRect(X, Y, w, h, r) : x.rect(X, Y, w, h); x.fillStyle = fill; x.fill(); };
    x.fillStyle = bg; x.fillRect(0, 0, W, W);
    rr(60, 60, W - 120, W - 120, 56, surf);
    // brand
    rr(120, 120, 64, 64, 16, acc);
    x.fillStyle = surf; [141, 161].forEach((p) => { x.fillRect(p, 120, 4, 64); x.fillRect(120, p, 64, 4); });
    x.fillStyle = text; x.font = F(800, 46); x.textBaseline = 'middle'; x.fillText('Shao Sudoku', 204, 154);
    const rk = rankOf(stats.points.total);
    x.textAlign = 'center';
    if (entry) {
      const d = new Date(entry.at);
      x.fillStyle = muted; x.font = F(600, 40);
      x.fillText(entry.daily ? `Daily challenge · ${prettyDate(entry.daily)} · ${label(entry.diff)}` : `${label(entry.diff)} puzzle · ${MON3[d.getMonth()]} ${d.getDate()}`, W / 2, 300);
      x.fillStyle = acc; x.font = F(800, 200); x.fillText(fmtNum(entry.pts), W / 2, 460);
      x.fillStyle = muted; x.font = F(700, 40); x.fillText('POINTS', W / 2, 590);
      const cols = [['Time', fmtTime(entry.time)], ['Mistakes', String(entry.mistakes)], ['Hints', String(entry.hints || 0)]];
      cols.forEach(([k, v], i) => {
        const cx = 240 + i * 300;
        rr(cx - 130, 650, 260, 170, 28, bg);
        x.fillStyle = text; x.font = F(800, 64); x.fillText(v, cx, 715);
        x.fillStyle = muted; x.font = F(600, 32); x.fillText(k, cx, 785);
      });
    } else {
      x.fillStyle = muted; x.font = F(600, 44); x.fillText('My rank', W / 2, 310);
      x.font = F(800, 110); x.fillText(RANK_LOOK[rk.idx].icon, W / 2, 380);
      x.fillStyle = RANK_LOOK[rk.idx].c2; x.font = F(800, 120); x.fillText(rk.name, W / 2, 500);
      x.fillStyle = text; x.font = F(800, 90); x.fillText(`${fmtNum(stats.points.total)} points`, W / 2, 630);
      const best = stats.points.log.slice().sort((a, b) => b.pts - a.pts)[0];
      x.fillStyle = muted; x.font = F(600, 38);
      x.fillText(best ? `Best game: ${fmtNum(best.pts)} pts · ${label(best.diff)} in ${fmtTime(best.time)}` : 'Just getting started!', W / 2, 740);
    }
    x.fillStyle = text; x.font = F(700, 38);
    x.fillText(entry ? `Rank: ${RANK_LOOK[rk.idx].icon} ${rk.name} · ${fmtNum(stats.points.total)} pts` : `${stats.points.log.length} puzzles scored`, W / 2, 880);
    return c;
  }
  function shareText(entry) {
    const rk = rankOf(stats.points.total);
    if (!entry) return `My Shao Sudoku rank: ${rk.name} with ${fmtNum(stats.points.total)} points 🧩`;
    return `Shao Sudoku 🧩 ${entry.daily ? `Daily ${prettyDate(entry.daily)} (${label(entry.diff)})` : label(entry.diff)}\n` +
      `⏱ ${fmtTime(entry.time)} · ❌ ${entry.mistakes} · 💡 ${entry.hints || 0}\n⭐ ${fmtNum(entry.pts)} points · Rank: ${rk.name}` +
      (entry.daily ? '\nSame puzzle for everyone today, can you beat my time?' : '');
  }
  function shareScore(entry) {
    const text = shareText(entry);
    let file = null;
    try {
      // built synchronously so iOS still treats the share as part of the tap
      const url = scoreCardCanvas(entry).toDataURL('image/png');
      const bin = atob(url.split(',')[1]); const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      file = new File([arr], 'shao-sudoku-score.png', { type: 'image/png' });
    } catch (e) { file = null; }
    const done = () => {};
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], text }).then(done).catch(done); return;
    }
    if (navigator.share) { navigator.share({ text }).then(done).catch(done); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Score copied, paste it to a friend'), () => toast('Sharing isn’t available here'));
    else toast('Sharing isn’t available here');
  }
  window.__shaoShare = { scoreCardCanvas, shareText, scoreGame, rankOf };

  // ---------- stats ----------
  let statsTab = 'board';
  function renderBoard() {
    const P = stats.points, rk = rankOf(P.total), now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sumSince = (t) => P.log.filter((e) => e.at >= t).reduce((a, e) => a + e.pts, 0);
    const days = [...Array(7).keys()].reverse().map((k) => {
      const st = dayStart - k * 864e5;
      return { d: new Date(st), pts: P.log.filter((e) => e.at >= st && e.at < st + 864e5).reduce((a, e) => a + e.pts, 0) };
    });
    const max = Math.max(1, ...days.map((x) => x.pts));
    const top = P.log.slice().sort((a, b) => b.pts - a.pts).slice(0, 10);
    return `<div class="board-card" style="${rankVars(rk.idx)}">
        <div class="rank-top">${rankBadge(rk.idx, 'tap')}
          <div class="rank-mid"><small>Rank</small><strong>${rk.name}</strong></div>
          <div class="rank-pts"><strong>${fmtNum(P.total)}</strong><small>points</small></div></div>
        <div class="rank-bar"><i style="width:${Math.round(rk.progress * 100)}%"></i></div>
        <div class="rank-next"><small class="muted">${rk.next ? `${fmtNum(rk.next.at - P.total)} points to ${rk.next.name}` : 'Top rank reached!'}</small><button class="link-btn" id="allRanks">All ranks ›</button></div>
        <div class="board-sums"><div><strong>${fmtNum(sumSince(dayStart))}</strong><span>Today</span></div>
          <div><strong>${fmtNum(sumSince(dayStart - 6 * 864e5))}</strong><span>Last 7 days</span></div>
          <div><strong>${P.log.length}</strong><span>Games scored</span></div></div>
        <button class="btn btn-secondary" id="shareRank">Share my rank</button>
      </div>
      <div class="stat-group"><h4>Points, last 7 days</h4><div class="bars">${days.map((x) =>
        `<div class="bar"><span class="bar-v">${x.pts ? fmtNum(x.pts) : ''}</span><i style="height:${Math.round((x.pts / max) * 100)}%"></i><small>${'SMTWTFS'[x.d.getDay()]}</small></div>`).join('')}</div></div>
      <div class="stat-group"><h4>Top 10 games</h4>${top.length ? top.map((e, n) => {
        const d = new Date(e.at);
        return `<button class="top-row" data-top="${e.at}"><span class="top-n">${n + 1}</span>
          <span class="top-info"><strong>${e.daily ? 'Daily · ' : ''}${label(e.diff)}</strong><small>${fmtTime(e.time)} · ${e.mistakes} mistake${e.mistakes === 1 ? '' : 's'}${e.hints ? ` · ${e.hints} hint${e.hints === 1 ? '' : 's'}` : ''} · ${MON3[d.getMonth()]} ${d.getDate()}</small></span>
          <span class="top-pts">${fmtNum(e.pts)}</span></button>`;
      }).join('') : '<div class="stat-row muted">Solve a puzzle to get on the board!</div>'}</div>
      <div class="stat-group"><h4>How points work</h4><div class="how">
        Each level has base points and a target time (Easy 100 / 5 min up to Extreme 1,200 / 35 min).
        Beat the target to earn a speed bonus of up to double, but only without hints. Each mistake or hint costs 10% of the base,
        and 10 or more hints means no points and no personal best.
        Daily challenges are worth ×1.5. Practice games don't score.</div></div>`;
  }
  function renderStats() {
    const tabs = ['board', ...S.ORDER, 'daily'];
    $('statsChips').innerHTML = tabs.map((t) => `<button class="chip ${t === statsTab ? 'active' : ''}" data-tab="${t}">${t === 'daily' ? 'Daily' : t === 'board' ? 'Leaderboard' : label(t)}</button>`).join('');
    const row = (k, v) => `<div class="stat-row"><span>${k}</span><strong>${v}</strong></div>`;
    let html = '';
    if (statsTab === 'board') {
      $('statsBody').innerHTML = renderBoard();
      $('shareRank').addEventListener('click', () => shareScore(null));
      $('allRanks').addEventListener('click', openRanks);
      $('statsBody').querySelector('.board-card .rank-badge').addEventListener('click', openRanks);
      $('statsBody').querySelectorAll('[data-top]').forEach((b) => b.addEventListener('click', () => {
        const e = stats.points.log.find((x) => String(x.at) === b.dataset.top); if (e) shareScore(e);
      }));
      return;
    }
    if (statsTab === 'daily') {
      const st = dailyStreaks();
      const times = Object.values(stats.daily).map((x) => x.time);
      html += `<div class="stat-group"><h4>Daily challenges</h4>
        ${row('Completed', st.total)}
        ${row('Current streak', st.current + (st.current === 1 ? ' day' : ' days'))}
        ${row('Best streak', st.best + (st.best === 1 ? ' day' : ' days'))}
        ${row('Best time', times.length ? fmtTime(Math.min(...times)) : '–')}
        ${row('Average time', times.length ? fmtTime(times.reduce((a, b) => a + b, 0) / times.length) : '–')}
      </div>`;
    } else {
      const s = stats.byDiff[statsTab];
      const rate = s.started ? Math.round((s.won / s.started) * 100) + '%' : '–';
      html += `<div class="stat-group"><h4>Games</h4>
        ${row('Games started', s.started)}${row('Games won', s.won)}${row('Win rate', rate)}${row('Wins with no mistakes', s.perfect)}</div>
        <div class="stat-group"><h4>Time</h4>
        ${row('Best time', s.best != null ? fmtTime(s.best) : '–')}${row('Average time', s.won ? fmtTime(s.total / s.won) : '–')}</div>
        <div class="stat-group"><h4>Streaks</h4>
        ${row('Current win streak', s.streak)}${row('Best win streak', s.bestStreak)}</div>`;
    }
    const recent = stats.recent.filter((r) => (statsTab === 'daily' ? r.daily : !r.daily && !r.practice && r.diff === statsTab)).slice(0, 10);
    if (recent.length) {
      html += `<div class="stat-group"><h4>Recent games</h4>${recent.map((r) => {
        const d = new Date(r.at);
        return `<div class="recent-item"><span>${r.daily ? prettyDate(r.daily) : MON3[d.getMonth()] + ' ' + d.getDate()} · ${fmtTime(r.time)} · ${r.mistakes} mistake${r.mistakes === 1 ? '' : 's'}</span>
          <span class="badge ${r.won ? 'win' : 'loss'}">${r.won ? 'WON' : 'LOST'}</span></div>`;
      }).join('')}</div>`;
    }
    if (statsTab !== 'daily') html += `<button class="btn btn-ghost" id="resetLevel">Reset ${label(statsTab)} statistics</button>`;
    $('statsBody').innerHTML = html;
    const rl = $('resetLevel');
    if (rl) rl.addEventListener('click', () => showModal(`<h3>Reset ${label(statsTab)} stats?</h3><p>This can't be undone.</p>
      <button class="btn btn-danger" data-act="yes">Reset</button><button class="btn btn-ghost" data-act="no">Cancel</button>`, {
      yes: () => { stats.byDiff[statsTab] = emptyDiffStats(); stats.recent = stats.recent.filter((r) => r.daily || r.diff !== statsTab); saveStats(); hideModal(); renderStats(); toast('Statistics reset'); },
      no: hideModal,
    }));
  }
  $('statsChips').addEventListener('click', (e) => { const c = e.target.closest('[data-tab]'); if (c) { statsTab = c.dataset.tab; renderStats(); } });

  // ---------- settings ----------
  const TOGGLES = [
    ['Gameplay', [
      ['mistakeLimit', 'Mistake limit', 'Game ends after 3 mistakes'],
      ['showTimer', 'Show timer'],
      ['autoRemoveNotes', 'Auto-remove notes', 'Clear notes when a number is placed'],
      ['numberFirst', 'Number-first input', 'Pick a number, then tap cells'],
    ]],
    ['Highlights', [
      ['highlightRegion', 'Highlight row, column & box'],
      ['highlightSame', 'Highlight identical numbers'],
      ['showConflicts', 'Highlight conflicts'],
      ['hideCompleted', 'Hide used-up numbers'],
    ]],
    ['Feedback', [
      ['sound', 'Sound effects'],
      ['haptics', 'Vibration', 'Android only – iPhone does not allow it in web apps'],
    ]],
  ];
  function seg(key, opts) {
    return `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${settings[key] === v ? 'active' : ''}">${l}</button>`).join('')}</div>`;
  }
  function renderSettings() {
    const accents = ['blue', 'teal', 'violet', 'rose', 'amber'];
    let html = `<div class="section-title">Appearance</div><div class="set-group">
      <div class="set-row stack"><span>Theme</span><div class="themes">${Object.entries(THEMES).map(([k, t]) => themeCard(k, t)).join('')}</div></div>
      <div class="set-row"><span>Highlight colour</span><div class="swatches">${accents.map((a) => `<button class="swatch ${settings.accent === a ? 'active' : ''}" data-accent="${a}" aria-label="${a}" style="background:${accentHex(a)}"></button>`).join('')}</div></div>
      <div class="set-row"><span>Number size</span>${seg('fontSize', [['s', 'S'], ['m', 'M'], ['l', 'L']])}</div>
    </div>`;
    TOGGLES.forEach(([title, items]) => {
      html += `<div class="section-title">${title}</div><div class="set-group">`;
      items.forEach(([k, l, sub]) => {
        html += `<label class="set-row"><span class="lbl">${l}${sub ? `<small>${sub}</small>` : ''}</span>
          <span class="switch"><input type="checkbox" data-toggle="${k}" ${settings[k] ? 'checked' : ''}><span></span></span></label>`;
      });
      html += '</div>';
    });
    html += `<div class="section-title">App</div><div class="set-group">
      <div class="set-row"><span class="lbl">Version<small id="updState">${updMsg}</small></span><strong>${VERSION}</strong></div>
      <button class="set-row btn-row" id="btnUpdate">Check for updates</button>
    </div>`;
    html += `<div class="section-title">Your data</div><div class="set-group">
      <button class="set-row btn-row" id="btnExport">Export stats &amp; progress</button>
      <label class="set-row btn-row" id="btnImport" for="importFile">Import from file</label>
      <button class="set-row btn-row danger" id="btnResetAll">Reset all statistics</button>
    </div>
    <p class="muted" style="font-size:13px;margin:0 4px;line-height:1.45">Everything is stored on this device only, with no ads, no tracking and no account.
    To move your stats to another device, export here and import there.</p>
    <p class="muted" style="font-size:12px;text-align:center;margin:8px 0 0">Shao Sudoku v${VERSION} · <span id="offlineState">checking offline mode…</span></p>
    <p class="muted" style="font-size:10px;text-align:center;margin:2px 0 0;opacity:.6">${screenInfo()}</p>
    <input type="file" id="importFile" accept=".json,application/json,text/plain" class="file-hidden">`;
    $('settingsBody').innerHTML = html;
    updateOfflineState();
  }
  function themeCard(key, t) {
    const acc = accentHex(settings.accent);
    let bg, cellsHtml;
    if (key === 'auto') {
      bg = 'linear-gradient(135deg, #f3f5fa 50%, #0e1118 50%)';
      cellsHtml = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<i style="background:${i === 4 ? acc : i < 4 ? '#ffffff' : '#181c26'}"></i>`).join('');
    } else {
      bg = t.pv[0];
      cellsHtml = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<i style="background:${i === 4 ? acc : i % 3 === 0 ? t.pv[2] : t.pv[1]};${i % 3 === 0 && i !== 4 ? 'opacity:.75' : ''}"></i>`).join('');
    }
    return `<button class="theme-card ${settings.theme === key ? 'active' : ''}" data-theme-pick="${key}">
      <span class="pv" style="background:${bg}">${cellsHtml}</span>${t.label}</button>`;
  }
  function accentHex(a) { return { blue: '#3d6df2', teal: '#0e9a8c', violet: '#7a5af8', rose: '#dd4479', amber: '#d9820b' }[a]; }
  // small diagnostics line (helps debug layout on a specific phone)
  function screenInfo() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
    document.body.appendChild(probe);
    const ps = getComputedStyle(probe), st = parseFloat(ps.paddingTop) || 0, sb = parseFloat(ps.paddingBottom) || 0;
    probe.remove();
    const app = document.getElementById('app').getBoundingClientRect();
    return `scr ${screen.height} · win ${window.innerHeight} · app ${Math.round(app.height)} · ` +
      `safe ${st}/${sb}` +
      (navigator.standalone ? ' · home-screen' : '');
  }
  function updateOfflineState() {
    const el = $('offlineState'); if (!el) return;
    if (!('serviceWorker' in navigator)) { el.textContent = 'offline mode not supported here'; return; }
    navigator.serviceWorker.getRegistration().then((r) => { el.textContent = r && r.active ? 'ready to play offline ✓' : 'offline mode setting up…'; })
      .catch(() => (el.textContent = 'offline mode unavailable'));
  }
  $('settingsBody').addEventListener('change', (e) => {
    const t = e.target.closest('[data-toggle]');
    if (t) { settings[t.dataset.toggle] = t.checked; if (t.dataset.toggle === 'numberFirst' && game) game.activeDigit = 0; saveSettings(); }
  });
  $('settingsBody').addEventListener('click', (e) => {
    const sb = e.target.closest('[data-seg] button');
    if (sb) { settings[sb.parentElement.dataset.seg] = sb.dataset.v; saveSettings(); applyAppearance(); renderSettings(); return; }
    const tp = e.target.closest('[data-theme-pick]');
    if (tp) { settings.theme = tp.dataset.themePick; saveSettings(); applyAppearance(); renderSettings(); return; }
    const sw = e.target.closest('.swatch[data-accent]');
    if (sw) { settings.accent = sw.dataset.accent; saveSettings(); applyAppearance(); renderSettings(); return; }
    if (e.target.closest('#btnUpdate')) checkForUpdates();
    else if (e.target.closest('#btnExport')) exportData();
    else if (e.target.closest('#btnResetAll')) showModal(`<h3>Reset all statistics?</h3><p>Every level and all daily challenge results will be cleared.</p>
      <button class="btn btn-danger" data-act="yes">Reset everything</button><button class="btn btn-ghost" data-act="no">Cancel</button>`, {
      yes: () => { stats = defaultStats(); saveStats(); hideModal(); toast('All statistics reset'); }, no: hideModal });
  });
  $('settingsBody').addEventListener('change', (e) => { if (e.target.id === 'importFile' && e.target.files[0]) importData(e.target.files[0]); });
  $('settingsBack').addEventListener('click', () => go(prevRoute && prevRoute !== 'settings' ? prevRoute : 'home'));

  function exportData() {
    const data = { app: 'shao-sudoku', version: VERSION, exported: new Date().toISOString(), stats, settings, game };
    const text = JSON.stringify(data);
    const name = `shao-sudoku-${dateKey()}.json`;
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Shao Sudoku backup' }).catch(() => {});
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Backup saved');
  }
  function importData(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(r.result);
        if (data.app !== 'shao-sudoku' || !data.stats) throw new Error('bad');
        showModal(`<h3>Import this backup?</h3><p>From ${new Date(data.exported).toLocaleString()}. Your stats on this device will be merged with it, keeping the better result for each level.</p>
          <button class="btn btn-primary" data-act="yes">Import</button><button class="btn btn-ghost" data-act="no">Cancel</button>`, {
          yes: () => { mergeStats(normalizeStats(data.stats)); hideModal(); toast('Backup imported'); renderSettings(); },
          no: hideModal });
      } catch (e) { toast("That file isn't a Shao Sudoku backup"); }
    };
    r.readAsText(file);
  }
  function mergeStats(inc) {
    S.ORDER.forEach((d) => {
      const a = stats.byDiff[d], b = inc.byDiff[d];
      a.started += b.started; a.won += b.won; a.perfect += b.perfect; a.total += b.total;
      a.best = a.best == null ? b.best : b.best == null ? a.best : Math.min(a.best, b.best);
      a.bestStreak = Math.max(a.bestStreak, b.bestStreak); a.streak = Math.max(a.streak, b.streak);
    });
    Object.entries(inc.daily).forEach(([k, v]) => { if (!stats.daily[k] || v.time < stats.daily[k].time) stats.daily[k] = v; });
    const seen = new Set(stats.recent.map((r) => r.at + ':' + r.time));
    stats.recent = stats.recent.concat(inc.recent.filter((r) => !seen.has(r.at + ':' + r.time))).sort((x, y) => y.at - x.at).slice(0, 50);
    const have = new Set(stats.points.log.map((e) => e.at));
    inc.points.log.forEach((e) => { if (!have.has(e.at)) { stats.points.total += e.pts; stats.points.log.push(e); } });
    stats.points.log.sort((x, y) => y.at - x.at); stats.points.log = stats.points.log.slice(0, 500);
    stats.pointsBackfilled = true;
    applyHintRule(); // backups made before the hint rule still carry old scores
    saveStats();
  }

  // ---------- input wiring ----------
  boardEl.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.cell'); if (!c) return;
    e.preventDefault(); selectCell(+c.dataset.i);
  });
  $('numpad').addEventListener('click', (e) => { const b = e.target.closest('.num'); if (b) numpadPress(+b.dataset.d); });
  $('toolUndo').addEventListener('click', undo);
  $('toolErase').addEventListener('click', erase);
  $('toolNotes').addEventListener('click', () => { if (!playable()) return; game.notesMode = !game.notesMode; saveGame(); renderGame(); });
  $('toolHint').addEventListener('click', hint);
  $('hintNext').addEventListener('click', advanceHint);
  $('hintClose').addEventListener('click', closeHint);
  $('btnPause').addEventListener('click', () => setPaused(!game.paused));
  $('btnResume').addEventListener('click', () => setPaused(false));

  document.addEventListener('keydown', (e) => {
    if (route !== 'game' || !game || !$('modal').classList.contains('hidden')) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === ' ' || k.toLowerCase() === 'p') { e.preventDefault(); setPaused(!game.paused); return; }
    if (!playable()) return;
    if (/^[1-9]$/.test(k)) { e.preventDefault(); if (settings.numberFirst) { game.activeDigit = +k; } enterDigit(game.selected, +k); return; }
    if (k === 'Backspace' || k === 'Delete' || k === '0') { e.preventDefault(); erase(); return; }
    if (k.toLowerCase() === 'n') { game.notesMode = !game.notesMode; saveGame(); renderGame(); return; }
    if (k.toLowerCase() === 'h') { hint(); return; }
    if (k === 'Escape') { closeHint(); return; }
    if (k.toLowerCase() === 'u' || k.toLowerCase() === 'z') { undo(); return; }
    const mv = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[k];
    if (mv) {
      e.preventDefault();
      let i = game.selected < 0 ? 40 : game.selected;
      const r = S.ROW[i], c = S.COL[i];
      if (mv === -9) i = ((r + 8) % 9) * 9 + c; else if (mv === 9) i = ((r + 1) % 9) * 9 + c;
      else if (mv === -1) i = r * 9 + (c + 8) % 9; else i = r * 9 + (c + 1) % 9;
      game.selected = i; saveGame(); renderGame();
    }
  });
  // no scrolling or bouncing on the game screen (sheets/modals excluded)
  document.addEventListener('touchmove', (e) => {
    if (route === 'game' && !e.target.closest('.sheet, .modal')) e.preventDefault();
  }, { passive: false });
  // stop iOS double-tap zoom & pinch
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  // (double-tap zoom is disabled with CSS touch-action, which doesn't swallow quick taps)

  // ---------- updates ----------
  // sw.js skips waiting and claims open pages, so once a new worker is active a reload runs the new version
  let updateReady = false, updateOffered = false, newVersion = '', updMsg = '';
  function setUpd(msg) { updMsg = msg; const el = $('updState'); if (el) el.textContent = msg; }
  function watchWorker(w) {
    if (!w) return;
    setUpd('Downloading update…');
    const done = () => {
      if (w.state !== 'activated') return;
      updateReady = true; setUpd('Update downloaded');
      fetch('js/app.js', { cache: 'no-store' }).then((r) => r.text())
        .then((t) => { const m = t.match(/VERSION = '([\d.]+)'/); newVersion = m ? m[1] : ''; })
        .catch(() => {}).then(offerRestart);
    };
    w.addEventListener('statechange', done); done();
  }
  function offerRestart() {
    if (!updateReady || updateOffered) return;
    if (route === 'game' && inProgress()) return; // wait until the game is left or finished
    if (!$('modal').classList.contains('hidden')) { setTimeout(offerRestart, 1500); return; }
    updateOffered = true;
    showModal(`<div class="modal-icon"><svg><use href="#i-check"/></svg></div>
      <h3>Update ready</h3><p>${newVersion ? `Version ${newVersion}` : 'A new version'} has been downloaded. Restart the app to start using it. Your games and stats are kept.</p>
      <button class="btn btn-primary" data-act="restart">Restart now</button>
      <button class="btn btn-ghost" data-act="later">Later</button>`, {
      restart: () => location.reload(),
      later: hideModal,
    });
  }
  function checkForUpdates() {
    if (updateReady) { updateOffered = false; offerRestart(); return; }
    if (!('serviceWorker' in navigator)) { setUpd('Updates aren’t supported here'); return; }
    if (!navigator.onLine) { setUpd('Can’t check: no internet connection'); return; }
    setUpd('Checking…');
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) { setUpd('Can’t check right now, try again later'); return; }
      return reg.update().then(() => {
        const w = reg.installing || reg.waiting;
        if (w) { updateOffered = false; watchWorker(w); }
        else setUpd('You’re up to date ✓');
      });
    }).catch(() => setUpd('Can’t check: no internet connection'));
  }

  // ---------- boot ----------
  if (game) {
    if (!Array.isArray(game.values) || game.values.length !== 81) game = null;
    else { if (!game.done) game.paused = true; saveGame(); }
  }
  applyAppearance();
  showRoute(location.hash.slice(1) || 'home');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        if (hadController && (reg.installing || reg.waiting)) watchWorker(reg.installing || reg.waiting);
        reg.addEventListener('updatefound', () => { if (hadController) watchWorker(reg.installing); });
        // look for a new version whenever the app comes back to the front
        document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); });
      }).catch(() => {});
    });
  }

  // test hook
  window.__shao = { get game() { return game; }, get stats() { return stats; }, enterDigit, selectCell };
})();
