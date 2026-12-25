import { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import CardSlot from './components/evaluator/CardSlot';
import CardPicker from './components/evaluator/CardPicker';
import HandResult from './components/evaluator/HandResult';
import EvaluatorTab, { MODE_PREF } from './components/evaluator/EvaluatorTab';
import DealMeIn from './components/trainer/DealMeIn';
import { PLAYER_AVATARS, SeatAvatar } from './components/shared/PlayerAvatars';
import BotPractice from './components/botpractice/BotPractice';
import FriendsTable from './components/friends/FriendsTable';
import ChipShop from './components/shop/ChipShop';
import { evaluateBestHand } from './engine/handEvaluator';
import ProfileStats from './components/profile/ProfileStats';
import CloudSave from './components/profile/CloudSave';
import CloudChoice from './components/profile/CloudChoice';
import { loadBotChips, saveBotChips, loadPref, savePref, loadTabPref, saveTabPref, loadResume, saveResume, loadShopClaims, saveShopClaims, loadItems, saveItems, BOT_CHIPS_KEY, ITEMS_KEY, SHOP_CLAIMS_KEY } from './platform/storage';
import { clearStaleSeat, SEAT_KEY } from './platform/botsSeat';
import { resumeOn } from './ui/automation';
import { RANKS, SUITS } from './engine/handEvaluator';
import { claimPackage, settleClaims, CHIP_PACKAGES, nextClaimAt } from './engine/chipShop';
import { buyItem, equipItem, lookOf, titleOf } from './engine/cosmetics';
import { spendableChips } from './platform/tableChips';
import { TitleTag } from './components/shared/Cosmetics';
import { setCardDesign } from './ui/cardDesign';
import { setFeltDesign } from './ui/feltDesign';
import { REVIEW_EVENT } from './ui/reviewHandoff';

const HOLE_COUNT = 2;
const COMM_COUNT = 5;

const emptyHole = () => Array(HOLE_COUNT).fill(null);
const emptyComm = () => Array(COMM_COUNT).fill(null);

function nextEmptySlot(type, index, hole, comm) {
  const slots = [
    ...hole.map((c, i) => ({ type: 'hole', index: i, card: c })),
    ...comm.map((c, i) => ({ type: 'comm', index: i, card: c })),
  ];
  const cur = type === 'hole' ? index : HOLE_COUNT + index;
  for (let i = cur + 1; i < slots.length; i++) {
    if (!slots[i].card) return { type: slots[i].type, index: slots[i].index };
  }
  for (let i = 0; i < cur; i++) {
    if (!slots[i].card) return { type: slots[i].type, index: slots[i].index };
  }
  return null;
}

// 'evaluator' is the Review tab: the hand review, the odds and hand strength
// (the id stays so saved choices and screens keep working).
const TABS = [
  { id: 'evaluator', label: 'Review' },
  { id: 'trainer',   label: 'Trainer' },
  { id: 'bots',      label: 'Bots' },
  { id: 'friends',   label: 'Friends' },
];

// The tab to open on: the one this browser tab was on (a reload comes back to
// it), else the last one used anywhere. Odds used to be a tab of its own and
// now lives in Review, so a saved 'odds' opens Review on its Odds tool.
const TAB_KEY = 'poker-trainer-tab';
function startTab() {
  if (invitedToTable()) return 'friends';
  const here = resumeOn() ? loadTabPref(TAB_KEY) : '';
  const saved = TABS.some(t => t.id === here) ? here : loadPref(TAB_KEY, 'trainer');
  if (saved === 'odds') { savePref(MODE_PREF, 'odds'); savePref('poker-trainer-tab', 'evaluator'); return 'evaluator'; }
  return TABS.some(t => t.id === saved) ? saved : 'trainer';
}

// An invite link (?table=CODE) opens straight onto the Friends tab.
const invitedToTable = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('table');

function fmtGC(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

// 1,014,000 -> "1.01M", 25,500 -> "25.5K" — header balance on narrow screens.
function compactChips(n) {
  if (n >= 1e12)      return `${+(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9)       return `${+(n / 1e9).toFixed(2)}B`;
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000)    return `${+(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

// ── Hand Evaluator (Feature 1) ───────────────────────────────────────────────

// The cards picked come back after a reload.
const STRENGTH_KEY = 'hand-strength';
const okCard = c => c == null || (typeof c === 'object' && RANKS.includes(c.rank) && SUITS.includes(c.suit));
function resumedStrength() {
  if (!resumeOn()) return null;
  const r = loadResume(STRENGTH_KEY);
  const ok = Array.isArray(r?.hole) && r.hole.length === HOLE_COUNT && r.hole.every(okCard)
    && Array.isArray(r?.comm) && r.comm.length === COMM_COUNT && r.comm.every(okCard);
  return ok ? r : null;
}

function HandEvaluator() {
  const [saved] = useState(resumedStrength);
  const [holeCards, setHoleCards] = useState(() => saved?.hole ?? emptyHole());
  const [commCards, setCommCards] = useState(() => saved?.comm ?? emptyComm());
  const [activeSlot, setActiveSlot] = useState(() => (saved ? nextEmptySlot('comm', COMM_COUNT - 1, saved.hole, saved.comm) : { type: 'hole', index: 0 }));
  useEffect(() => { saveResume(STRENGTH_KEY, { hole: holeCards, comm: commCards }); }, [holeCards, commCards]);

  const usedCards = [...holeCards, ...commCards].filter(Boolean);
  const cardCount  = usedCards.length;
  const handResult = useMemo(
    () => evaluateBestHand([...holeCards, ...commCards]),
    [holeCards, commCards],
  );

  const handleSlotClick = (type, index) => {
    const arr = type === 'hole' ? holeCards : commCards;
    const set = type === 'hole' ? setHoleCards : setCommCards;
    if (arr[index]) set(prev => prev.map((c, i) => (i === index ? null : c)));
    setActiveSlot({ type, index });
  };

  const handleCardSelect = (card) => {
    let slot = activeSlot;
    if (!slot) {
      const all = [
        ...holeCards.map((c, i) => ({ type: 'hole', index: i, card: c })),
        ...commCards.map((c, i) => ({ type: 'comm', index: i, card: c })),
      ];
      const empty = all.find(s => !s.card);
      if (!empty) return;
      slot = { type: empty.type, index: empty.index };
    }
    let newHole = holeCards, newComm = commCards;
    if (slot.type === 'hole') {
      newHole = holeCards.map((c, i) => (i === slot.index ? card : c));
      setHoleCards(newHole);
    } else {
      newComm = commCards.map((c, i) => (i === slot.index ? card : c));
      setCommCards(newComm);
    }
    setActiveSlot(nextEmptySlot(slot.type, slot.index, newHole, newComm));
  };

  const handleClearAll = () => {
    setHoleCards(emptyHole());
    setCommCards(emptyComm());
    setActiveSlot({ type: 'hole', index: 0 });
  };

  // What the picker is filling next, in words.
  const slotName = (slot) => !slot ? '' : slot.type === 'hole'
    ? `your ${slot.index === 0 ? 'first' : 'second'} card`
    : ['the first flop card', 'the second flop card', 'the third flop card', 'the turn card', 'the river card'][slot.index];

  return (
    // On a computer: the table and result on the left, the card picker beside it.
    <div className="space-y-3 desk-cols">
      <div className="space-y-3">
      {/* Poker Table — your hand first (the picker fills it first), then the board */}
      <div
        className="relative rounded-[36px] overflow-hidden"
        style={{
          background: 'linear-gradient(160deg, #1d6b40 0%, #145230 50%, #0e3d25 100%)',
          border: '8px solid #5a3018',
          boxShadow: '0 0 0 2px #3a1d0a, 0 24px 60px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.06)',
        }}
      >
        <div className="relative p-4 space-y-4">
          <div className="flex items-end justify-center gap-5 flex-wrap">
            <section>
              <p className="text-[10px] uppercase tracking-[0.25em] text-center mb-2" style={{ color: 'rgba(240,165,0,0.8)' }}>
                Your Hand
              </p>
              <div className="flex gap-1.5">
                {holeCards.map((card, i) => (
                  <CardSlot key={i} card={card} label={`Your card ${i + 1}`}
                    isActive={activeSlot?.type === 'hole' && activeSlot?.index === i}
                    onClick={() => handleSlotClick('hole', i)} />
                ))}
              </div>
            </section>
            <section>
              <p className="text-[10px] uppercase tracking-[0.25em] text-center mb-2" style={{ color: 'rgba(240,165,0,0.8)' }}>
                The Board
              </p>
              <div className="flex gap-1.5">
                {commCards.map((card, i) => (
                  <CardSlot key={i} card={card} label={['Flop 1', 'Flop 2', 'Flop 3', 'Turn', 'River'][i]}
                    isActive={activeSlot?.type === 'comm' && activeSlot?.index === i}
                    onClick={() => handleSlotClick('comm', i)} />
                ))}
              </div>
            </section>
          </div>
          {/* Fixed height so the page doesn't jump when the first card goes in */}
          <div className="bg-black/30 rounded-2xl p-4 flex flex-col justify-center" style={{ minHeight: 150 }}>
            <HandResult result={handResult} cardCount={cardCount} />
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center px-1">
        <span className="text-xs text-gray-500">{cardCount}/7 cards selected</span>
        <button onClick={handleClearAll}
          className="text-xs text-gray-400 hover:text-red-400 transition-colors px-3 rounded hover:bg-red-400/10"
          style={{ minHeight: 44 }}>
          Clear All
        </button>
      </div>
      </div>

      <CardPicker usedCards={usedCards} onCardSelect={handleCardSelect} activeSlot={activeSlot}
        prompt={`Pick ${slotName(activeSlot)}`} />
    </div>
  );
}

// ── Root App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [tab, setTab] = useState(startTab);
  const [headerChips, setHeaderChips] = useState(() => loadBotChips().player);
  const [playerName, setPlayerName] = useState(() => loadPref('playerName'));
  const [playerAvatar, setPlayerAvatar] = useState(() => loadPref('playerAvatar', 'fox'));
  // An open profile or shop comes back after a reload (this browser tab's note).
  const [overlay0] = useState(() => (resumeOn() ? loadResume('overlay') : null) || {});
  const [profileOpen, setProfileOpen] = useState(() => overlay0.profile === true);
  const profileRef = useRef(null);
  const profileSheetRef = useRef(null);
  // Items from the item shop: what you own and wear. playerLook goes to every
  // table so your seat shows your frame and table item.
  const [items, setItems] = useState(() => loadItems());
  const playerLook = useMemo(() => lookOf(items), [items]);
  // Your card design is used for every card on your screen (Card.jsx): set
  // before the first cards draw, then whenever it changes.
  // Your felt likewise for every table (PokerTable.jsx).
  useState(() => { const l = lookOf(loadItems()); setCardDesign(l.cards); setFeltDesign(l.felt); });
  useLayoutEffect(() => { setCardDesign(playerLook.cards); }, [playerLook.cards]);
  useLayoutEffect(() => { setFeltDesign(playerLook.felt); }, [playerLook.felt]);
  useEffect(() => {
    const handler = (e) => setItems(e.detail ?? loadItems());
    window.addEventListener('poker-items-changed', handler);
    return () => window.removeEventListener('poker-items-changed', handler);
  }, []);

  useEffect(() => {
    const handler = (e) => setHeaderChips(e.detail?.player ?? loadBotChips().player);
    window.addEventListener('poker-chips-changed', handler);
    return () => window.removeEventListener('poker-chips-changed', handler);
  }, []);

  // Another tab of this browser changed the bank, the items or the free-chip
  // claims (it played a hand, bought something): the header, your look and the
  // shop show the saved values, not the ones this tab read when it opened.
  // A Bots table open there changes what the shop here may spend (seatTick).
  const [, setSeatTick] = useState(0);
  useEffect(() => {
    clearStaleSeat();
    const onStorage = (e) => {
      const any = e.key === null;
      if (any || e.key === BOT_CHIPS_KEY) setHeaderChips(loadBotChips().player);
      if (any || e.key === ITEMS_KEY) setItems(loadItems());
      if (any || e.key === SHOP_CLAIMS_KEY) setShopClaims(settleClaims(loadShopClaims(), Date.now()));
      if (any || e.key === SEAT_KEY) setSeatTick(t => t + 1);
    };
    const onFront = () => { if (document.visibilityState === 'visible') clearStaleSeat().then(() => setSeatTick(t => t + 1)); };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onFront);
    return () => { window.removeEventListener('storage', onStorage); document.removeEventListener('visibilitychange', onFront); };
  }, []);

  useEffect(() => {
    if (!profileOpen) return;
    const handler = (e) => {
      const inside = [profileRef, profileSheetRef].some(r => r.current?.contains(e.target));
      if (!inside) {
        setProfileOpen(false);
      }
    };
    const onKey = (e) => { if (e.key === 'Escape') setProfileOpen(false); };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileOpen]);

  // Each mode stays mounted (hidden) once visited, so switching tabs mid-hand
  // keeps the table, the hand and the Evaluator's cards; the game waits for you.
  // Bot Practice and the Trainer report a live hand so its tab can show a dot.
  const [visited, setVisited] = useState(() => ({ [tab]: true }));
  const [liveTrainer, setLiveTrainer] = useState(false);
  // Phones (< 640px) get a bottom tab bar instead of the header pills. Only one
  // set of tabs is in the page at a time, so each tab name appears once.
  const phoneQuery = '(max-width: 639px)';
  const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(phoneQuery).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(phoneQuery);
    if (!mq) return;
    const onChange = () => setIsPhone(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const [liveBots, setLiveBots] = useState(false);
  const [liveFriends, setLiveFriends] = useState(false);

  const handleTabChange = (id) => {
    if (id === tab) return;
    setTab(id);
    setVisited(v => (v[id] ? v : { ...v, [id]: true }));
    savePref(TAB_KEY, id);
    saveTabPref(TAB_KEY, id);
    setHeaderChips(loadBotChips().player);
  };

  // A hand sent to Review (Bots hand history) opens the Review tab on Review a hand.
  const tabChangeRef = useRef(handleTabChange);
  tabChangeRef.current = handleTabChange;
  useEffect(() => {
    const on = () => { savePref(MODE_PREF, 'spot'); tabChangeRef.current('evaluator'); window.scrollTo({ top: 0 }); };
    window.addEventListener(REVIEW_EVENT, on);
    return () => window.removeEventListener(REVIEW_EVENT, on);
  }, []);

  const handleNameChange = (v) => {
    setPlayerName(v);
    savePref('playerName', v);
  };

  const handleAvatarChange = (id) => {
    setPlayerAvatar(id);
    savePref('playerAvatar', id);
  };

  const dealMeInRef = useRef(null);

  // + Chips opens the chip shop (free play-money packages and chip codes).
  // Every change reads the saved bank first, so chips won at an open table count.
  const [shopOpen, setShopOpen] = useState(() => (['chips', 'items'].includes(overlay0.shop) ? overlay0.shop : false)); // false | 'chips' | 'items'
  const [itemKind, setItemKind] = useState(() => (typeof overlay0.itemKind === 'string' ? overlay0.itemKind : 'frame'));
  useEffect(() => {
    saveResume('overlay', { profile: profileOpen, shop: shopOpen, itemKind });
  }, [profileOpen, shopOpen, itemKind]);

  // How far down the page you were: a reload scrolls back there once the
  // screens have come back (they're restored just after the first draw).
  useEffect(() => {
    if (!resumeOn()) return undefined;
    try { window.history.scrollRestoration = 'manual'; } catch {}
    const saved = loadResume('scroll');
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; saveResume('scroll', { y: Math.round(window.scrollY) }); });
    };
    // Stops as soon as you touch, scroll or type yourself.
    let touched = false;
    const touch = () => { touched = true; };
    const timers = saved && saved.y > 0
      ? [120, 400, 900].map(ms => setTimeout(() => { if (!touched && window.scrollY < saved.y - 4) window.scrollTo(0, saved.y); }, ms))
      : [];
    window.addEventListener('scroll', onScroll, { passive: true });
    ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(e => window.addEventListener(e, touch, { passive: true }));
    return () => {
      timers.forEach(clearTimeout); window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame);
      ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(e => window.removeEventListener(e, touch));
    };
  }, []);
  // Saved claims, with any made while the clock ran ahead counted as made now.
  const loadClaims = () => {
    const saved = loadShopClaims();
    const settled = settleClaims(saved, Date.now());
    if (settled !== saved) saveShopClaims(settled);
    return settled;
  };
  const [shopClaims, setShopClaims] = useState(() => loadClaims());
  const setBank = (next) => {
    saveBotChips(next, 'shop');
    setHeaderChips(next);
  };
  const handleAddChips = () => {
    setHeaderChips(loadBotChips().player);
    setShopClaims(loadClaims());
    setShopOpen('chips');
  };
  // kind: the tab to open on (the shop button by your seat opens Table items).
  const handleOpenItems = (kind) => {
    setHeaderChips(loadBotChips().player);
    setItems(loadItems());
    setProfileOpen(false);
    if (typeof kind === 'string') setItemKind(kind);
    setShopOpen('items');
  };
  const openShopAtTable = () => handleOpenItems('table');
  // Buy with chips: from the saved bank, and only the part not sitting at a
  // Bots table (platform/tableChips.js). The table hears of the new bank as a
  // 'shop' change and takes the price off its reserve.
  const handleBuyItem = (id) => {
    const bank = loadBotChips().player;
    const done = buyItem(bank, spendableChips(bank), loadItems(), id);
    if (done.error) { setHeaderChips(bank); setItems(loadItems()); return; }
    setBank(done.bank);
    setItems(saveItems(done.collection));
  };
  const handleEquipItem = (kind, id) => setItems(saveItems(equipItem(loadItems(), kind, id)));
  const handleClaimPackage = (pkg) => {
    const claims = loadClaims();
    const done = claimPackage(loadBotChips().player, pkg, claims, Date.now());
    if (!done) {
      // Already claimed (e.g. in another tab): show the saved claims and bank.
      setShopClaims(claims);
      setHeaderChips(loadBotChips().player);
      return;
    }
    saveShopClaims(done.claims);
    setShopClaims(done.claims);
    setBank(done.bank);
  };
  const handleCodeGrant = (amount) => setBank(loadBotChips().player + amount);
  // The Bots buy-back dialog offers only the smallest free package (100K), not
  // the whole shop. freeChips says how much and when it can next be claimed.
  const smallPackage = CHIP_PACKAGES[0];
  const freeChips = { amount: smallPackage.chips, readyAt: nextClaimAt(smallPackage, shopClaims) };
  const handleClaimSmallPackage = () => handleClaimPackage(smallPackage);

  // What the profile shows: you, cloud save, the item shop, avatars, stats, the
  // bank. A dropdown under the avatar on bigger screens, a full sheet on phones.
  const profileBody = (
    <>
      {/* Profile header */}
      <div style={{ padding: '16px 16px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
          <div style={{ paddingLeft: playerLook.table ? 18 : 0 }}>
            <SeatAvatar avatarId={playerAvatar} size={56} look={playerLook} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, color: '#fff', fontSize: 15, marginBottom: titleOf(playerLook) ? 2 : 6 }}>
              {playerName || 'Guest'}
            </div>
            {titleOf(playerLook) && (
              <div style={{ marginBottom: 6 }}><TitleTag title={titleOf(playerLook)} testId="profile-title" /></div>
            )}
            <input
              type="text"
              value={playerName}
              maxLength={18}
              placeholder="Display name…"
              onChange={e => handleNameChange(e.target.value)}
              style={{
                width: '100%', background: 'rgba(0,0,0,0.35)',
                border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8,
                padding: '5px 10px', fontSize: 12, color: '#fff',
                outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
              }}
            />
          </div>
        </div>
      </div>

      {/* Cloud save near the top: signing in is what keeps everything below. */}
      <div style={{ borderTop: '1px solid #2a2a32', margin: '0 16px' }} />
      <CloudSave />
      <div style={{ borderTop: '1px solid #2a2a32', margin: '0 16px 12px' }} />
      {/* Item shop: frames, titles and table items for chips */}
      <div style={{ padding: '0 16px 12px' }}>
        <button data-testid="open-item-shop" onClick={handleOpenItems}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
            background: 'rgba(224,48,48,0.12)', border: '1px solid rgba(224,48,48,0.45)', borderRadius: 10,
            padding: '8px 12px', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
          }}>
          <span>Shop: frames, titles, cards and more</span>
          <span style={{ color: '#fca5a5' }}>{items.owned.length ? `${items.owned.length} owned ›` : '›'}</span>
        </button>
      </div>

      {/* Avatar picker */}
      <div style={{ padding: '0 16px 12px' }}>
        <p style={{ fontSize: 10, color: '#555', textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: 8 }}>
          Choose Avatar
        </p>
        {/* 8 avatars of 32px with 4px gaps fit the menu's 288px inside width (6px gaps overflowed it). */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 4 }}>
          {PLAYER_AVATARS.map(av => (
            <button
              key={av.id}
              onClick={() => handleAvatarChange(av.id)}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
                background: 'none', border: 'none', cursor: 'pointer', padding: 0,
              }}
              title={av.name}
            >
              <SeatAvatar avatarId={av.id} size={32} selected={playerAvatar === av.id} />
              <span style={{ fontSize: 9, color: '#666', fontWeight: 600 }}>{av.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Divider */}
      <div style={{ borderTop: '1px solid #2a2a32', margin: '0 16px' }} />

      {/* Lifetime stats: hands, win rate, play style (every table) */}
      <ProfileStats />

      {/* Chip count */}
      <div style={{ textAlign: 'center', padding: '4px 16px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <svg width="22" height="22" viewBox="0 0 12 12" fill="none">
            <circle cx="6" cy="6" r="5" fill="#f0a500" opacity="0.9"/>
            <circle cx="6" cy="6" r="5" stroke="rgba(0,0,0,0.3)" strokeWidth="0.8"/>
            <ellipse cx="6" cy="5.5" rx="2.8" ry="2.8" fill="rgba(255,255,255,0.18)"/>
            <text x="6" y="8.5" textAnchor="middle" fontSize="5.5" fontWeight="900"
              fill="rgba(80,40,0,0.7)" fontFamily="monospace">$</text>
          </svg>
          <span style={{ color: '#ffffff', fontSize: 28, fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
            ${headerChips.toLocaleString()}
          </span>
        </div>
      </div>

    </>
  );

  const avatarObj = PLAYER_AVATARS.find(a => a.id === playerAvatar) || PLAYER_AVATARS[0];

  return (
    <div className="min-h-screen text-white" style={{ background: '#0d0d0f' }}>

      {/* Sticky top navigation bar */}
      <header
        className="sticky top-0 z-50 w-full"
        style={{
          background: 'rgba(13,13,15,0.96)',
          borderBottom: '1px solid #1a1a22',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div className="app-header-inner max-w-xl lg:max-w-5xl mx-auto px-3 py-2 flex items-center gap-2">

          {/* Left: logo mark */}
          <div
            className="flex items-center gap-1.5 shrink-0 select-none"
            style={{ fontFamily: "'Barlow Condensed', 'Impact', sans-serif" }}
          >
            <span style={{ color: '#e03030', fontSize: 20, lineHeight: 1, fontWeight: 900 }}>♠</span>
            {/* Wordmark only from lg (1024px) up, where the header is wider: with
                five tabs it pushed them into the chip balance below that (four now). */}
            <span
              className="hidden lg:inline"
              style={{
                fontWeight: 800,
                fontSize: 13,
                letterSpacing: '0.12em',
                color: '#fff',
                lineHeight: 1,
                textTransform: 'uppercase',
              }}
            >
              Poker Trainer
            </span>
          </div>

          {/* Center: tab navigation (phones use the bottom tab bar). Readable
              labels with the phone bar's icons; icons from lg up, where there's room. */}
          {!isPhone && <nav aria-label="Modes" className="flex flex-1 justify-center min-w-0">
            <div
              className="header-tabs flex gap-1 p-0.5 rounded-full"
              style={{ background: '#141416', border: '1px solid #1e1e24' }}
            >
              {TABS.map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => handleTabChange(id)}
                  aria-current={tab === id ? 'page' : undefined}
                  className={`header-tab relative flex items-center gap-1.5 rounded-full font-semibold transition-colors duration-150 active:scale-95 ${tab === id ? 'is-on' : ''}`}
                >
                  <span className="hidden lg:inline-flex"><TabIcon id={id} active={tab === id} size={16} onRed /></span>
                  {label}
                  {tab !== id && ((id === 'bots' && liveBots) || (id === 'trainer' && liveTrainer) || (id === 'friends' && liveFriends)) && (
                    <span
                      data-testid={`tab-live-${id}`}
                      aria-label="hand in progress"
                      className="absolute rounded-full"
                      style={{ top: 3, right: 5, width: 7, height: 7, background: '#f5c518' }}
                    />
                  )}
                </button>
              ))}
            </div>
          </nav>}

          {isPhone && <div className="flex-1" />}

          {/* Right: user HUD */}
          <div className="flex items-center gap-1.5 shrink-0">

            {/* Chip balance counter */}
            <div
              className="flex items-center gap-1.5 px-2 py-1 rounded"
              style={{ background: '#141416', border: '1px solid #222228' }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <circle cx="6" cy="6" r="5" fill="#f0a500" opacity="0.9"/>
                <circle cx="6" cy="6" r="5" stroke="rgba(0,0,0,0.3)" strokeWidth="0.8"/>
                <ellipse cx="6" cy="5.5" rx="2.8" ry="2.8" fill="rgba(255,255,255,0.18)"/>
                <text x="6" y="8.5" textAnchor="middle" fontSize="5.5" fontWeight="900"
                  fill="rgba(80,40,0,0.7)" fontFamily="monospace">$</text>
              </svg>
              <span className="hidden sm:inline" style={{ color: '#ffffff', fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums', letterSpacing: '0.01em' }}>
                ${headerChips.toLocaleString()}
              </span>
              {/* Short form on phones so the tabs keep their room */}
              <span className="sm:hidden" title={`$${headerChips.toLocaleString()}`} style={{ color: '#ffffff', fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                ${compactChips(headerChips)}
              </span>
            </div>

            {/* Get Chips — compact label on narrow screens */}
            <button
              data-testid="add-chips"
              onClick={handleAddChips}
              className="font-bold rounded transition-all duration-150 active:scale-95 whitespace-nowrap"
              style={{
                background: '#e03030',
                color: '#fff',
                fontSize: 11,
                padding: '5px 8px',
                minHeight: 32,
                minWidth: 32,
                letterSpacing: '0.04em',
                boxShadow: '0 2px 8px rgba(224,48,48,0.35)',
              }}
            >
              <span className="hidden sm:inline">+ Chips</span>
              <span className="sm:hidden" aria-label="Add chips">+</span>
            </button>

            {/* Profile button + dropdown */}
            <div ref={profileRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setProfileOpen(o => !o)}
                aria-label="Profile"
                aria-expanded={profileOpen}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: 6, margin: -6, flexShrink: 0, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <SeatAvatar avatarId={playerAvatar} size={28} look={playerLook} showTable={false} />
              </button>

              {profileOpen && !isPhone && (
                <div
                  data-testid="profile-menu"
                  style={{
                    position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 320,
                    background: '#1a1a1f', border: '1px solid #2a2a32', borderRadius: 12,
                    boxShadow: '0 8px 32px rgba(0,0,0,0.65)', zIndex: 200,
                    maxHeight: 'calc(100vh - 80px)', overflowY: 'auto',
                  }}
                >
                  {profileBody}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Keep this device's progress or the cloud save's (outside the header: its backdrop-filter traps fixed pop-ups) */}
      <CloudChoice />

      {/* Phones: the profile as a sheet over the page (outside the header, whose
          backdrop blur would trap a fixed sheet). Tap outside or Done to close. */}
      {profileOpen && isPhone && (
        <div className="shop-overlay fixed inset-0 z-[60] flex items-end justify-center"
          style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div ref={profileSheetRef} data-testid="profile-menu" role="dialog" aria-label="Your profile"
            className="profile-sheet shop-sheet w-full flex flex-col"
            style={{ background: '#1a1a1f', borderTop: '1px solid #2a2a32', borderRadius: '16px 16px 0 0', boxShadow: '0 -8px 32px rgba(0,0,0,0.6)' }}>
            <div className="flex items-center justify-between px-4 pt-3 pb-1">
              <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: '#777' }}>Profile</p>
              <button type="button" onClick={() => setProfileOpen(false)}
                className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white bg-white/10 active:scale-95">
                Done
              </button>
            </div>
            <div className="shop-sheet-body overflow-y-auto pb-3">
              {profileBody}
            </div>
          </div>
        </div>
      )}

      {/* Outside the header: its backdrop blur would trap a fixed-position sheet. */}
      {shopOpen && (
        <ChipShop
          bank={headerChips}
          claims={shopClaims}
          onClaim={handleClaimPackage}
          onCodeGrant={handleCodeGrant}
          onClose={() => setShopOpen(false)}
          view={shopOpen}
          onView={setShopOpen}
          items={{
            kind: itemKind, onKind: setItemKind,
            collection: items, look: playerLook, spendable: spendableChips(headerChips),
            avatarId: playerAvatar, playerName, onBuy: handleBuyItem, onEquip: handleEquipItem,
          }}
        />
      )}

      {/* Tab content */}
      <main className="app-main max-w-xl mx-auto px-3 pb-6 space-y-4 mt-3 relative">
        {visited.evaluator && (
          <div data-mode="evaluator" hidden={tab !== 'evaluator'} className="space-y-4">
            <EvaluatorTab strength={<HandEvaluator />} />
          </div>
        )}
        {visited.trainer && (
          <div data-mode="trainer" hidden={tab !== 'trainer'} className="space-y-4">
            <DealMeIn ref={dealMeInRef} playerAvatar={playerAvatar} playerLook={playerLook} playerName={playerName} onHandActiveChange={setLiveTrainer} />
          </div>
        )}
        {visited.bots && (
          <div data-mode="bots" hidden={tab !== 'bots'} className="space-y-4">
            <BotPractice active={tab === 'bots'} onHandActiveChange={setLiveBots} playerAvatar={playerAvatar} playerLook={playerLook} freeChips={freeChips} onClaimFreeChips={handleClaimSmallPackage} onOpenShop={openShopAtTable} />
          </div>
        )}
        {visited.friends && (
          <div data-mode="friends" hidden={tab !== 'friends'} className="space-y-4">
            <FriendsTable playerName={playerName} playerAvatar={playerAvatar} playerLook={playerLook} onHandActiveChange={setLiveFriends} onOpenShop={openShopAtTable} />
          </div>
        )}
      </main>

      {/* Phone tab bar: thumb reach, and it frees the top bar for the chip count. */}
      {isPhone && <nav
        data-testid="bottom-tabs"
        aria-label="Modes"
        className="bottom-tabs fixed bottom-0 inset-x-0 z-40 grid grid-cols-4"
      >
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => handleTabChange(id)}
            aria-current={tab === id ? 'page' : undefined}
            className="relative flex flex-col items-center justify-center gap-0.5 font-semibold active:scale-95 transition-transform"
            style={{ minHeight: 56, fontSize: 11, color: tab === id ? '#fff' : '#8b8b94' }}
          >
            <TabIcon id={id} active={tab === id} />
            {label}
            {tab !== id && ((id === 'bots' && liveBots) || (id === 'trainer' && liveTrainer) || (id === 'friends' && liveFriends)) && (
              <span aria-label="hand in progress" className="absolute rounded-full"
                style={{ top: 8, left: 'calc(50% + 10px)', width: 7, height: 7, background: '#f5c518' }} />
            )}
          </button>
        ))}
      </nav>}
    </div>
  );
}

// Bottom-tab icons: a magnifier over a card (Review), a target (Trainer), a table (Bots), two people (Friends).
// onRed: drawn on the header's red pill, so the active icon stays white.
function TabIcon({ id, active, size = 22, onRed = false }) {
  const c = active && !onRed ? '#e03030' : 'currentColor';
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: c, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (id === 'evaluator') return (
    <svg {...common}><rect x="4" y="3" width="11" height="15" rx="2" /><circle cx="15.5" cy="15.5" r="3.5" /><path d="M18 18l3 3" /></svg>
  );
  if (id === 'friends') return (
    <svg {...common}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17" cy="9" r="2.5" /><path d="M17 14c2.7 0 4.5 1.9 4.5 4.5" /></svg>
  );
  if (id === 'trainer') return (
    <svg {...common}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" fill={c} /></svg>
  );
  return (
    <svg {...common}><rect x="2.5" y="7" width="19" height="10" rx="5" /><circle cx="7" cy="4" r="1.5" /><circle cx="17" cy="4" r="1.5" /><circle cx="12" cy="20.5" r="1.5" /></svg>
  );
}
