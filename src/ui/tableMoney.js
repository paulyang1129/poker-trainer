// Table amounts (stacks, bets, the pot, the call and raise buttons) as money
// or, with Settings → Amounts in big blinds on, in big blinds of the table on
// screen. Each table says its big blind with setTableBB(tab, bb); App says
// which tab is open (only one table shows at a time). components/shared/
// useMoney.js gives components a formatter that follows both.
import { formatTableAmount } from '../engine/settings.js';
import { getSettings, subscribeSettings } from './settings.js';

const bbByTab = {};
let active = 'trainer';
let version = 0;
const subs = new Set();
const bump = () => { version++; subs.forEach(f => f()); };
subscribeSettings(bump);

export function setTableBB(tab, bb) {
  const v = Number(bb) > 0 ? Number(bb) : 0;
  if (bbByTab[tab] === v) return;
  bbByTab[tab] = v;
  if (tab === active) bump();
}
export function setActiveTableTab(tab) {
  if (tab === active) return;
  active = tab;
  bump();
}
export const tableMoneyVersion = () => version;
export function subscribeTableMoney(f) { subs.add(f); return () => subs.delete(f); }

// The open table's big blind (0 when none is known).
export const activeBB = () => bbByTab[active] || 0;

// n chips as the open table shows them; bb overrides the table's big blind.
export function fmtTable(n, bb) {
  return formatTableAmount(n, { bb: bb ?? activeBB(), inBB: !!getSettings().bbAmounts });
}
