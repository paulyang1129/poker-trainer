// The Items side of the shop: frames, titles, table items, card designs and
// table felts bought with play
// chips from the bank. A preview of how you look at the top, one kind of item
// at a time below, and each item with Buy (tap again to confirm), Wear or
// Take off. Rules and prices: engine/cosmetics.js. Art: shared/Cosmetics.jsx.
import { useState } from 'react';
import { ITEM_KINDS, itemsOfKind, titleOf } from '../../engine/cosmetics';
import { shortAmount } from '../../engine/chipShop';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { TableItemArt, TitleTag, FeltSwatch, feltPanel } from '../shared/Cosmetics';
import Card from '../shared/Card';

// A card design shown as a back, a black ace and a red king, small and fanned.
const SAMPLES = [{ faceDown: true, card: null }, { card: { rank: 'A', suit: 's' } }, { card: { rank: 'K', suit: 'h' } }];
function CardPair({ design, scale = 0.6 }) {
  const w = 36 * scale, h = 52 * scale;
  return (
    <span aria-hidden="true" className="relative inline-block shrink-0" style={{ width: w * 2.2, height: h * 1.08 }}>
      {SAMPLES.map((c, i) => (
        <span key={i} style={{ position: 'absolute', top: i === 1 ? 0 : h * 0.06, left: w * 0.6 * i, transform: `scale(${scale}) rotate(${(i - 1) * 8}deg)`, transformOrigin: 'top left' }}>
          <Card design={design} card={c.card} faceDown={!!c.faceDown} size="sm" />
        </span>
      ))}
    </span>
  );
}

const btn = {
  base: 'rounded-lg px-3 py-1.5 text-xs font-bold shrink-0 whitespace-nowrap',
  red: { color: '#fff', background: '#e03030' },
  green: { color: '#fff', background: '#15803d' },
  quiet: { color: '#e5e7eb', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' },
  off: { color: '#9ca3af', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' },
};

// The small picture on an item's row.
function ItemArt({ item, avatarId }) {
  if (item.kind === 'frame') return <SeatAvatar avatarId={avatarId} size={34} look={{ frame: item.id }} />;
  if (item.kind === 'table') return <TableItemArt itemId={item.id} size={30} />;
  if (item.kind === 'cards') return <CardPair design={item.id} />;
  if (item.kind === 'felt') return <FeltSwatch feltId={item.id} />;
  return (
    <span aria-hidden="true" className="flex items-center justify-center rounded-md text-[15px]"
      style={{ width: 34, height: 34, background: 'rgba(252,211,77,0.1)', border: '1px solid rgba(252,211,77,0.3)', color: '#fcd34d' }}>
      ★
    </span>
  );
}

// kind / onKind: the tab open (kept by the app so a reload comes back to it).
export default function ItemShop({ collection, look, spendable, bank, avatarId, playerName, onBuy, onEquip, kind: startKind = 'frame', onKind }) {
  const [kind, setKindState] = useState(() => (ITEM_KINDS.some(k => k.id === startKind) ? startKind : 'frame'));
  const setKind = (k) => { setKindState(k); onKind?.(k); };
  const [confirming, setConfirming] = useState(null);
  const worn = collection.equipped[kind] || null;
  const held = Math.max(0, bank - spendable);

  return (
    <div className="space-y-3" data-testid="item-shop">
      {/* How you look now */}
      <div data-testid="shop-preview" className="flex items-center gap-3 rounded-xl px-3 py-2.5"
        style={{ background: feltPanel(look.felt), border: '1px solid rgba(255,255,255,0.08)' }}>
        <div style={{ paddingLeft: look.table ? 16 : 0 }}>
          <SeatAvatar avatarId={avatarId} size={48} look={look} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white truncate">{playerName || 'Guest'}</p>
          {titleOf(look)
            ? <TitleTag title={titleOf(look)} testId="shop-preview-title" />
            : <p className="text-[11px] text-gray-300">No title yet</p>}
        </div>
        <CardPair design={look.cards || null} scale={0.75} />
      </div>

      <p className="text-xs text-gray-400">
        You can spend <span data-testid="shop-spendable" className="text-white font-bold tabular-nums">{spendable.toLocaleString()}</span> chips.
        {held > 0 && <span data-testid="shop-held"> {held.toLocaleString()} more are at your Bots table until you leave it.</span>}
      </p>

      <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: '#0b0b0e', border: '1px solid #222228' }} role="tablist">
        {ITEM_KINDS.map(k => (
          <button key={k.id} data-testid={`item-kind-${k.id}`} role="tab" aria-selected={kind === k.id}
            onClick={() => { setKind(k.id); setConfirming(null); }}
            className="flex-1 rounded-md py-1.5 text-[11px] font-bold"
            style={kind === k.id ? { background: '#e03030', color: '#fff' } : { color: '#9ca3af' }}>
            {k.name}
          </button>
        ))}
      </div>

      <div className="space-y-1.5">
        {itemsOfKind(kind).map(item => {
          const have = collection.owned.includes(item.id);
          const wearing = worn === item.id;
          const short = !have && spendable < item.price;
          const asking = confirming === item.id;
          return (
            <div key={item.id} data-testid={`item-${item.id}`} data-owned={have ? 'true' : undefined} data-worn={wearing ? 'true' : undefined}
              className="flex items-center gap-3 rounded-xl px-3 py-2 border"
              style={{ borderColor: wearing ? 'rgba(252,211,77,0.45)' : 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)' }}>
              <ItemArt item={item} avatarId={avatarId} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-white truncate">{item.name}</p>
                <p className="text-[11px] text-gray-400">
                  {have ? (wearing ? 'Wearing' : 'Yours') : asking ? `Spend ${item.price.toLocaleString()} chips?` : `${shortAmount(item.price)} chips`}
                </p>
              </div>
              {have ? (
                wearing
                  ? <button data-testid={`item-${item.id}-off`} onClick={() => onEquip(kind, null)} className={btn.base} style={btn.quiet}>Take off</button>
                  : <button data-testid={`item-${item.id}-wear`} onClick={() => onEquip(kind, item.id)} className={btn.base} style={btn.green}>Wear</button>
              ) : asking ? (
                <div className="flex gap-1.5">
                  <button data-testid={`item-${item.id}-cancel`} onClick={() => setConfirming(null)} className={btn.base} style={btn.quiet}>Cancel</button>
                  <button data-testid={`item-${item.id}-confirm`} onClick={() => { setConfirming(null); onBuy(item.id); }} className={btn.base} style={btn.red}>Buy</button>
                </div>
              ) : (
                <button data-testid={`item-${item.id}-buy`} disabled={short} onClick={() => setConfirming(item.id)}
                  className={`${btn.base} disabled:opacity-100`} style={short ? btn.off : btn.red}>
                  {short ? `Need ${shortAmount(item.price - spendable, { up: true })}` : shortAmount(item.price)}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-gray-500">Bought with play chips, yours for good. Frames and table items show at every table, and at a Friends table everyone sees them and can tap your seat for your title. Your card design is used for every card you see, and your felt for every table you sit at (on your screen).</p>
    </div>
  );
}
