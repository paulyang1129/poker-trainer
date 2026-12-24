// Frame-by-frame chip checks shared by chip-frames.spec.js (Bots, Trainer) and
// friends-chip-frames.spec.js (Friends, which runs in its own project: see
// playwright.config.js). The rules are listed in chip-frames.spec.js.

export function installSampler() {
  const finds = [];
  window.__FRAME_FINDS__ = finds;
  const trace = [];
  const firstSeen = new Map();   // pile element -> time first seen
  const ghostLast = new Map();   // sweep ghost -> { age, dist, text }
  const takeoffChecked = new WeakSet();
  const flightTracks = new Map(); // pot flight -> [{ x, y, t }] of its chips' centre, frame by frame
  let lastPot = null;            // the pot pile's chips, last frame it showed
  const streak = new Map();
  let seen = new Set();

  const report = (rule, detail, now, state) => {
    const key = rule + '|' + detail;
    if (finds.some(f => f.key === key)) return;
    finds.push({ key, rule, detail, at: Math.round(now), phase: state?.phase, trace: trace.slice(-10) });
  };
  const flag = (rule, detail, now, state) => {
    const key = rule + '|' + detail;
    seen.add(key);
    const n = (streak.get(key) || 0) + 1;
    streak.set(key, n);
    if (n >= 3) report(rule, detail, now, state);
  };
  // Bounding box of the chips alone (a pile's amount label is left out).
  const chipBox = (stack) => {
    const rs = [...stack.querySelectorAll('svg')].map(s => s.getBoundingClientRect());
    if (!rs.length) return null;
    const l = Math.min(...rs.map(r => r.left)), r = Math.max(...rs.map(r => r.right));
    const t = Math.min(...rs.map(r => r.top)),  b = Math.max(...rs.map(r => r.bottom));
    return { cx: (l + r) / 2, top: t, cy: (t + b) / 2 };
  };

  const tick = () => {
    const now = performance.now();
    const mode = document.querySelector('[data-mode]:not([hidden])');
    const table = mode?.querySelector('[data-testid="poker-table"]');
    const onBots = mode?.dataset.mode === 'bots';
    const onFriends = mode?.dataset.mode === 'friends';
    const state = onBots ? window.__POKER_STATE__ : onFriends ? null : window.__TRAINER_STATE__;
    // Friends shows the hand's result while the pot is still on its way to the winner.
    const decided = onBots ? !!(state?.handEnding || state?.phase === 'result')
      : onFriends ? !!mode?.querySelector('[data-testid="hand-result"]') : !!state?.handOutcome;
    const onResult = onBots ? !!mode?.querySelector('[data-testid="hand-result"]')
      : onFriends ? false : state?.phase === 'showdown';
    if (table) {
      const tr = table.getBoundingClientRect();
      const pill = table.querySelector('[data-testid="pot-display"]');
      const potY = pill ? (() => { const r = pill.getBoundingClientRect(); return r.top + r.height / 2; })() : tr.top + (Number(table.dataset.potTop ?? 118) + 13) * (table.offsetHeight ? tr.height / table.offsetHeight : 1); // a computer screen draws the scene larger (SceneScale)
      const piles = [];
      const stacks = new Set();
      table.querySelectorAll('svg').forEach(svg => {
        if (!svg.querySelector('circle[fill="#f2e8d4"]')) return; // not a chip
        const stack = svg.parentElement?.parentElement ?? svg.parentElement;
        if (stacks.has(stack)) return;
        stacks.add(stack);
        const r = stack.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        // Drawn at all? (A flight's own opacity sits on an element above the pile.)
        let op = 1;
        for (let e = stack; e && e !== table; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.visibility === 'hidden' || cs.display === 'none') { op = 0; break; }
          op *= Number(cs.opacity);
        }
        if (op < 0.05) return;
        let kind = 'unknown', seat = null, el;
        if ((el = svg.closest('[data-testid^="bet-chip-"]'))) { kind = 'bet-pile'; seat = el.dataset.testid.slice(9); }
        else if ((el = svg.closest('[data-testid^="friends-bet-"]'))) { kind = 'bet-pile'; seat = el.dataset.testid.slice(12); }
        else if (svg.closest('[data-testid^="friends-fly-"]')) kind = 'bet-fly';
        else if ((el = svg.closest('[data-testid^="collect-ghost-"]'))) { kind = 'sweep'; seat = el.dataset.testid.slice(14); }
        else if (svg.closest('[class*="chip-collect-"]')) kind = 'sweep';
        else if (svg.closest('[data-testid="player-bet-anim"]')) kind = 'bet-fly';
        else if (svg.closest('[data-testid="opp-bet-anim"]')) kind = 'bet-fly';
        else if (svg.closest('[data-testid="pot-win-anim"]')) kind = 'pot-flight';
        else if (svg.closest('[data-testid="pot-chips"]')) kind = 'pot';
        if (!firstSeen.has(stack)) firstSeen.set(stack, now);
        piles.push({ stack, kind, seat, age: now - firstSeen.get(stack), text: stack.textContent.trim().slice(0, 14) || '(pot)' });
      });
      for (const el of [...firstSeen.keys()]) if (!el.isConnected) firstSeen.delete(el);

      const sig = `${state?.phase}${decided ? '*' : ''} ` + piles.map(p => `${p.kind}${p.seat ? ':' + p.seat : ''}=${p.text}`).join(' ');
      if (trace[trace.length - 1]?.slice(8) !== sig) { trace.push(`${String(Math.round(now)).padStart(7)} ${sig}`); if (trace.length > 300) trace.splice(0, 100); }

      const kinds = new Set(piles.map(p => p.kind));
      for (const p of piles) {
        if (p.kind === 'unknown') flag('chips outside any known pile', p.text, now, state);
        if (decided && (p.kind === 'bet-pile' || p.kind === 'bet-fly'))
          flag('bet chips on the felt after the hand was decided', `${p.kind}:${p.seat ?? ''} ${p.text}`, now, state);
        if (onResult) flag('chips on the result screen', `${p.kind} ${p.text}`, now, state);
        const limit = { sweep: 700, 'bet-fly': 1000, 'pot-flight': 1500 }[p.kind];
        if (limit && p.age > limit) flag(`${p.kind} outlived its animation (${limit} ms)`, p.text, now, state);
        if (p.kind === 'sweep') {
          const r = p.stack.getBoundingClientRect();
          const d = Math.hypot(r.left + r.width / 2 - (tr.left + tr.width / 2), r.top + r.height / 2 - potY);
          ghostLast.set(p.stack, { age: p.age, dist: d, text: p.text });
        }
        if (p.kind === 'pot-flight') {
          const b = chipBox(p.stack);
          if (b) {
            const tr = flightTracks.get(p.stack) ?? [];
            tr.push({ x: b.cx, y: b.cy, t: now, text: p.text });
            flightTracks.set(p.stack, tr);
          }
        }
        if (p.kind === 'pot-flight' && !takeoffChecked.has(p.stack)) {
          takeoffChecked.add(p.stack);
          const b = chipBox(p.stack);
          if (b && lastPot && now - lastPot.at < 200) {
            const off = Math.hypot(b.cx - lastPot.cx, b.top - lastPot.top);
            if (off > 16) report('the pot jumps as it leaves for the winner', `${Math.round(off)} px`, now, state);
          }
        }
      }
      if (kinds.has('pot') && kinds.has('pot-flight')) flag('pot drawn twice: the pot pile and its flight to the winner', '', now, state);
      for (const p of piles) {
        if (p.kind === 'bet-pile' && piles.some(q => q.kind === 'sweep' && q.seat === p.seat))
          flag('a bet drawn twice: its pile and its sweep into the pot', `seat ${p.seat}`, now, state);
      }
      const pot = piles.find(p => p.kind === 'pot');
      if (pot) { const b = chipBox(pot.stack); if (b) lastPot = { ...b, at: now }; }
      // The pot's flight to the winner is one unbroken glide: in the middle of its
      // path it never slows to a near stop (it used to stop halfway, in front of the
      // winner, then set off again). Judged on the whole track once the flight is gone.
      for (const [el, tr] of [...flightTracks]) {
        if (el.isConnected) continue;
        flightTracks.delete(el);
        if (tr.length < 8) continue;
        const a = tr[0], z = tr[tr.length - 1];
        const total = Math.hypot(z.x - a.x, z.y - a.y);
        if (total < 40 || z.t <= a.t) continue;
        const avg = total / (z.t - a.t); // px per ms
        let slow = 0;
        for (let i = 1; i < tr.length; i++) {
          const dt = tr[i].t - tr[i - 1].t;
          if (dt <= 0) continue;
          const prog = Math.hypot(tr[i].x - a.x, tr[i].y - a.y) / total;
          const ratio = Math.hypot(tr[i].x - tr[i - 1].x, tr[i].y - tr[i - 1].y) / dt / avg;
          if (prog > 0.2 && prog < 0.8 && ratio < 0.4) slow++; else slow = 0;
          if (slow >= 2) { report('the pot stops on its way to the winner', `${Math.round(prog * 100)}% of the way`, now, state); break; }
        }
      }
      for (const [el, l] of [...ghostLast]) {
        if (el.isConnected) continue;
        ghostLast.delete(el);
        if (l.age > 380 && l.dist > 45) report(`a sweep ended ${Math.round(l.dist)} px from the pot`, l.text, now, state);
      }
    }
    for (const k of [...streak.keys()]) if (!seen.has(k)) streak.delete(k);
    seen = new Set();
    if (!window.__FRAME_STOP__) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let seed = 4242;
export const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

export async function findings(page) {
  return page.evaluate(() => { window.__FRAME_STOP__ = true; return (window.__FRAME_FINDS__ || []).map(({ key, ...f }) => f); });
}

export function describe(finds) {
  return finds.map(f => `${f.rule} ${f.detail} (phase ${f.phase})\n    ${f.trace.join('\n    ')}`).join('\n');
}

