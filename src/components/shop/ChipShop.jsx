// The shop sheet behind the header's + Chips button and the profile's Shop
// button, in two parts: Items (frames, titles and table items bought with
// chips, ItemShop.jsx) and Free chips (three free play-money packages that
// come back after a wait, and a box for a code: the chip code adds chips, the
// items code makes every item yours). Nothing here costs money. Rules live in engine/chipShop.js, the
// code check in platform/chipCode.js; this file only draws them.
import { useEffect, useState } from 'react';
import useBackClose from '../shared/useBackClose';
import YourTurnStrip from '../shared/YourTurnStrip';
import {
  CHIP_PACKAGES, MAX_CODE_GRANT, nextClaimAt, fmtWait, shortAmount,
} from '../../engine/chipShop';
import { whichCode } from '../../platform/chipCode';
import ItemShop from './ItemShop';

const digitsOf = (raw) => String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 13);

function ChipDot({ chip }) {
  return (
    <span aria-hidden="true" className="inline-block rounded-full shrink-0"
      style={{ width: 26, height: 26, background: chip.rim, border: `3px dashed ${chip.ins}`, boxShadow: '0 1px 3px rgba(0,0,0,0.5)' }} />
  );
}

// onView: the tab open, Free chips or Items (the app keeps it for a reload).
export default function ChipShop({ bank, claims, onClaim, onCodeGrant, onItemsCode, onClose, view: startView = 'chips', items = null, onView }) {
  useBackClose(onClose);
  const [view, setViewState] = useState(startView);
  const setView = (v) => { setViewState(v); onView?.(v); };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // The page behind doesn't scroll while the shop is open, so a swipe on the
  // sheet never moves the page instead (and the sheet with it on a phone).
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => { html.style.overflow = before; };
  }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [codeText, setCodeText] = useState('');
  const [codeState, setCodeState] = useState('idle'); // idle | checking | wrong | ok (chips) | items
  const [amountText, setAmountText] = useState('');
  const [added, setAdded] = useState(null);

  const tryCode = async () => {
    if (!codeText.trim() || codeState === 'checking') return;
    setCodeState('checking');
    const kind = await whichCode(codeText);
    if (kind === 'items') {
      onItemsCode?.();
      setCodeText('');
      setCodeState('items');
      return;
    }
    setCodeState(kind === 'chips' ? 'ok' : 'wrong');
  };

  const digits = digitsOf(amountText);
  const amount = Number(digits);
  const amountOk = !!digits && amount > 0 && amount <= MAX_CODE_GRANT;
  const grant = () => {
    if (!amountOk) return;
    onCodeGrant(amount);
    setAdded(amount);
    setAmountText('');
  };

  return (
    <div data-testid="chip-shop" role="dialog" aria-modal="true" aria-label="Shop"
      className="shop-overlay fixed inset-0 z-[300] flex items-end sm:items-center justify-center px-3 pb-3 sm:pb-0"
      style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      {/* The sheet fits the part of the screen you can see (index.css .shop-sheet:
          100dvh, so a phone browser's address bar never hides its top), and only
          the part under the header scrolls, so Done is always on screen. */}
      <div className="shop-sheet w-full max-w-sm rounded-2xl border flex flex-col"
        style={{ background: '#141418', borderColor: 'rgba(255,255,255,0.1)' }}
        onClick={e => e.stopPropagation()}>
        <YourTurnStrip onBack={onClose} className="rounded-t-2xl shrink-0" />

        <div data-testid="chip-shop-header" className="flex items-start justify-between gap-3 shrink-0 px-4 pt-4 pb-3"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <div>
            <p className="text-sm font-bold text-white">Shop</p>
            <p className="text-xs text-gray-400 mt-0.5">Play chips only. Bank: <span data-testid="chip-shop-bank" className="text-white font-bold tabular-nums">{bank.toLocaleString()}</span></p>
          </div>
          <button data-testid="chip-shop-close" onClick={onClose} aria-label="Close chip shop"
            className="rounded-lg px-3 text-xs font-bold border shrink-0"
            style={{ minHeight: 36, color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}>
            Done
          </button>
        </div>

        <div data-testid="chip-shop-body" className="shop-sheet-body flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-4 space-y-4">
        {items && (
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-full" style={{ background: '#0b0b0e', border: '1px solid #222228' }} role="tablist" aria-label="Shop sections">
            {[['items', 'Items'], ['chips', 'Free chips']].map(([id, label]) => (
              <button key={id} data-testid={`shop-tab-${id}`} role="tab" aria-selected={view === id} onClick={() => setView(id)}
                className="rounded-full py-1.5 text-xs font-bold"
                style={view === id ? { background: '#e03030', color: '#fff' } : { color: '#9ca3af' }}>
                {label}
              </button>
            ))}
          </div>
        )}

        {items && view === 'items' && <ItemShop bank={bank} {...items} />}

        {(!items || view === 'chips') && <>
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Packages</p>
          {CHIP_PACKAGES.map(pkg => {
            const at = nextClaimAt(pkg, claims);
            const ready = now >= at;
            return (
              <div key={pkg.id} data-testid={`chip-package-${pkg.id}`}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 border"
                style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)' }}>
                <ChipDot chip={pkg.chip} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-white tabular-nums">{shortAmount(pkg.chips)}</p>
                  <p className="text-[11px] text-gray-400">{pkg.levelName} buy-in · every {fmtWait(pkg.waitMs)}</p>
                </div>
                <button data-testid={`chip-package-${pkg.id}-claim`} disabled={!ready} onClick={() => onClaim(pkg)}
                  className="rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-100 shrink-0"
                  style={ready
                    ? { color: '#fff', background: '#e03030' }
                    : { color: '#9ca3af', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}>
                  {ready ? 'Claim' : `In ${fmtWait(at - now)}`}
                </button>
              </div>
            );
          })}
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Have a code?</p>
          {codeState !== 'ok' ? (
            <>
              <div className="flex gap-2">
                <input data-testid="chip-code" aria-label="Chip code" autoComplete="off" autoCapitalize="none" spellCheck={false}
                  value={codeText} placeholder="Enter code"
                  onChange={e => { setCodeText(e.target.value); if (codeState === 'wrong' || codeState === 'items') setCodeState('idle'); }}
                  onKeyDown={e => { if (e.key === 'Enter') tryCode(); }}
                  className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm"
                  style={{ background: '#0b0b0e', border: '1px solid #2a2a33', color: '#fff' }} />
                <button data-testid="chip-code-apply" onClick={tryCode} disabled={!codeText.trim() || codeState === 'checking'}
                  className="rounded-lg px-3 text-xs font-bold disabled:opacity-40"
                  style={{ color: '#fff', background: '#2563eb' }}>
                  {codeState === 'checking' ? 'Checking…' : 'Apply'}
                </button>
              </div>
              {codeState === 'wrong' && (
                <p data-testid="chip-code-error" className="text-xs" style={{ color: '#fca5a5' }}>That code isn’t valid. Check it and try again.</p>
              )}
              {codeState === 'items' && (
                <div data-testid="items-code-ok" className="flex items-center gap-2">
                  <p className="flex-1 text-xs" style={{ color: '#bbf7d0' }}>Code accepted. Every item in the shop is yours now, free.</p>
                  {items && (
                    <button data-testid="items-code-see" onClick={() => setView('items')}
                      className="rounded-lg px-3 py-1.5 text-xs font-bold shrink-0" style={{ color: '#fff', background: '#15803d' }}>
                      See items
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-xs" style={{ color: '#bbf7d0' }}>Code accepted. Add any amount you like.</p>
              <div className="flex gap-2">
                <input data-testid="chip-code-amount" aria-label="Chips to add" inputMode="numeric" autoComplete="off"
                  value={digits ? amount.toLocaleString() : ''} placeholder="Amount"
                  onChange={e => { setAmountText(digitsOf(e.target.value)); setAdded(null); }}
                  onKeyDown={e => { if (e.key === 'Enter') grant(); }}
                  className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm font-bold tabular-nums"
                  style={{ background: '#0b0b0e', border: '1px solid #2a2a33', color: '#fff' }} />
                <button data-testid="chip-code-add" onClick={grant} disabled={!amountOk}
                  className="rounded-lg px-3 text-xs font-bold disabled:opacity-40"
                  style={{ color: '#fff', background: '#15803d' }}>
                  Add
                </button>
              </div>
              {digits && amount > MAX_CODE_GRANT && (
                <p className="text-xs" style={{ color: '#fca5a5' }}>The most you can add at once is {shortAmount(MAX_CODE_GRANT)}.</p>
              )}
              {added != null && (
                <p data-testid="chip-code-added" className="text-xs text-gray-300">Added {added.toLocaleString()} chips.</p>
              )}
            </div>
          )}
        </div>
        </>}
        </div>
      </div>
    </div>
  );
}
