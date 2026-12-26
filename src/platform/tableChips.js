// Chips you can spend in the item shop right now. The saved bank counts the
// stack you have at an open Bots table too (reserve + stack), but those chips
// belong to the table until you leave it, so the shop may only spend the
// reserve then. BotPractice tells this file how to read its reserve; with no
// table open the whole bank can be spent.
// Before the Bots screen has opened in this tab (it mounts on its first visit),
// a table saved in this tab (a reload while you sat at one) still holds its
// stack: the reserve then comes from that table's note.
// A table open in another tab of this browser (one Bots seat per browser,
// platform/botsSeat.js) counts its stack in the same bank: that part isn't
// spendable here either.
import { loadResume } from './storage.js';
import { savedTableReserve } from './botTableNote.js';
import { seatShareElsewhere } from './botsSeat.js';

let readReserve = null;

// fn: () => the reserve in chips, or null when no table is open. null clears it.
export function setReserveReader(fn) { readReserve = typeof fn === 'function' ? fn : null; }

export function spendableChips(bank) {
  const free = Math.max(0, bank - seatShareElsewhere());
  const r = readReserve ? readReserve() : savedTableReserve(loadResume('bots'), loadResume('bots-over'), bank);
  return Number.isFinite(r) ? Math.max(0, Math.min(free, r)) : free;
}
