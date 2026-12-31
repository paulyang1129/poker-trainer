// handText.js — a played hand as plain text to copy and paste into a chat or a
// forum post (no browser, no React). Works on a Bots-table hand record
// (engine/handHistory.js); a Friends hand is turned into one first
// (engine/friendHands.js, friendToRecord).
//
//   Hand #12 · blinds $50/$100 · 3 players
//   You (BTN): A♠ K♦
//   Preflop: Kai (SB) posts $50, Ola (BB) posts $100, You raise to $300, Kai folds, Ola calls $200
//   Flop 7♣ 8♦ 2♥ ($650): Ola checks, You bet $400, Ola folds
//   You won $650.
//   Shared from Poker Trainer

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const STREETS = ['preflop', 'flop', 'turn', 'river'];
const SEEN = { preflop: 0, flop: 3, turn: 4, river: 5 };
const LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

export const cardText = (c) => (c && c.rank ? `${c.rank === 'T' ? '10' : c.rank}${SUIT[c.suit] || ''}` : '?');
const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

// The last street anyone acted on (a hand that ended preflop shows no board).
export function lastStreet(record) {
  let last = 'preflop';
  for (const a of record?.actions || []) if (STREETS.indexOf(a.street) > STREETS.indexOf(last)) last = a.street;
  // A showdown deals the board out even when the money went in early (all in).
  const shown = Object.values(record?.botHoleCards || {}).some(c => Array.isArray(c) && c.length === 2);
  if ((record?.showdown || shown) && (record?.board || []).length >= 5) last = 'river';
  return last;
}

export function handText(record, { appName = 'Poker Trainer' } = {}) {
  if (!record || !Array.isArray(record.actions)) return '';
  const players = Array.isArray(record.players) ? record.players : [];
  const byId = {};
  for (const p of players) byId[String(p.id)] = p;
  const who = (id) => {
    const p = byId[String(id)];
    if (String(id) === 'player') return p?.position ? `You (${p.position})` : 'You';
    const name = p?.name || 'Player';
    return p?.position ? `${name} (${p.position})` : name;
  };
  const shortWho = (id) => (String(id) === 'player' ? 'You' : byId[String(id)]?.name || 'Player');
  const lines = [];
  const bb = record.blinds?.bb;
  const sb = record.blinds?.sb ?? (bb ? bb / 2 : null);
  const head = [`Hand #${record.handNum ?? '?'}`];
  if (bb) head.push(`blinds ${money(sb)}/${money(bb)}`);
  if (players.length) head.push(`${players.length} players`);
  lines.push(head.join(' · '));
  const hole = record.playerHoleCards || [];
  if (hole.length === 2) lines.push(`${who('player')}: ${hole.map(cardText).join(' ')}`);

  const last = lastStreet(record);
  let pot = 0;
  for (const street of STREETS) {
    if (STREETS.indexOf(street) > STREETS.indexOf(last)) break;
    const acts = record.actions.filter(a => (a.street || 'preflop') === street);
    const bets = {};       // each seat's total this street
    let tableBet = 0;
    const antes = acts.filter(a => a.action === 'ante');
    const anteTotal = antes.reduce((t, a) => t + Math.max(0, Number(a.amount) || 0), 0);
    const words = acts.filter(a => a.action !== 'ante').map(a => {
      const id = String(a.actor);
      const amt = Math.max(0, Number(a.amount) || 0);
      const before = bets[id] || 0;
      const after = before + amt;
      bets[id] = after;
      const name = street === 'preflop' && a.action === 'blind' ? who(id) : shortWho(id);
      const you = id === 'player';
      const v = (w) => (you ? w : `${w}s`);  // "You call", "Kai calls"
      const verb = (() => {
        if (a.action === 'blind') return `${v('post')} ${money(amt)}`;
        if (a.action === 'fold') return v('fold');
        if (a.action === 'check' || amt === 0) return v('check');
        if (after > tableBet) {
          const allIn = a.action === 'all-in' ? ' (all in)' : '';
          return tableBet === 0 ? `${v('bet')} ${money(after)}${allIn}` : `${you ? 'raise' : 'raises'} to ${money(after)}${allIn}`;
        }
        return `${v('call')} ${money(amt)}${a.action === 'all-in' ? ' (all in)' : ''}`;
      })();
      tableBet = Math.max(tableBet, after);
      return `${name} ${verb}`;
    });
    const board = (record.board || []).slice(0, SEEN[street]);
    const cards = street === 'preflop' ? '' : ` ${board.slice(street === 'flop' ? 0 : SEEN[street] - 1).map(cardText).join(' ')}`;
    const potNote = street === 'preflop' || !pot ? '' : ` (${money(pot)})`;
    if (anteTotal) words.unshift(`antes ${money(anteTotal)}`);
    if (words.length || street !== 'preflop') lines.push(`${LABEL[street]}${cards}${potNote}: ${words.join(', ') || 'no bets'}`.replace(/: $/, ''));
    pot += anteTotal + Object.values(bets).reduce((t, v) => t + v, 0);
  }

  const shown = Object.entries(record.botHoleCards || {}).filter(([, c]) => Array.isArray(c) && c.length === 2);
  if (shown.length) lines.push(`Shown: ${shown.map(([id, c]) => `${shortWho(id)} ${c.map(cardText).join(' ')}`).join(', ')}`);
  // Run it twice: each run's board and who won it.
  if (Array.isArray(record.runs)) {
    record.runs.forEach((run, i) => {
      const won = (run.winners || []).filter(w => w.amount > 0).map(w => `${w.name || 'Player'} ${money(w.amount)}${w.handName ? ` with ${w.handName}` : ''}`).join(', ');
      lines.push(`Run ${i + 1}: ${(run.board || []).map(cardText).join(' ')}${won ? ` · ${won}` : ''}`);
    });
  }
  const r = record.result;
  if (r) {
    if (Array.isArray(r.winners) && r.winners.length) {
      lines.push(r.winners.map(w => `${w.name || 'Player'} won ${money(w.amount)}${w.handName ? ` with ${w.handName}` : ''}`).join(', ') + '.');
    } else if (Number.isFinite(r.playerNet)) {
      const net = r.playerNet;
      lines.push(net > 0 ? `You won ${money(net)}${r.handName ? ` with ${r.handName}` : ''}.` : net < 0 ? `You lost ${money(-net)}.` : 'You broke even.');
    }
  }
  lines.push(`Shared from ${appName}`);
  return lines.join('\n');
}

const ACT_WORD = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', bet: 'Bet', allin: 'All in', 'all-in': 'All in' };

// A Trainer spot as text: the spot, your cards and the board, each of your
// decisions with its grade, and how it ended.
export function trainerHandText({ spot = null, holeCards = [], board = [], decisions = [], result = '', appName = 'Poker Trainer' } = {}) {
  const lines = [];
  if (spot?.title) lines.push(`Trainer spot: ${spot.title}${spot.group ? ` (${spot.group})` : ''}`);
  if (spot?.story) lines.push(spot.story);
  const pos = decisions[0]?.position;
  if (holeCards?.length === 2) lines.push(`${pos ? `You (${pos})` : 'You'}: ${holeCards.map(cardText).join(' ')}`);
  if (board?.length) lines.push(`Board: ${board.map(cardText).join(' ')}`);
  for (const d of decisions) {
    const did = ACT_WORD[d.action] || d.action;
    const best = Array.isArray(d.correctActions) && d.correctActions.length ? d.correctActions.map(a => ACT_WORD[a] || a).join(' or ') : null;
    const street = d.street ? `${d.street[0].toUpperCase()}${d.street.slice(1)}` : 'Decision';
    lines.push(`${street}: you chose ${did}. ${d.isCorrect ? 'Good play.' : best ? `Better: ${best}.` : 'A mistake.'}`);
  }
  if (result) lines.push(result);
  lines.push(`Shared from ${appName}`);
  return lines.join('\n');
}
