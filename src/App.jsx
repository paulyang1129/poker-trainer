import { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import CardSlot from './components/evaluator/CardSlot';
import CardPicker from './components/evaluator/CardPicker';
import HandResult from './components/evaluator/HandResult';
import EvaluatorTab, { MODE_PREF } from './components/evaluator/EvaluatorTab';
import { CHART_EVENT } from './components/evaluator/ChartsTool';
import DealMeIn from './components/trainer/DealMeIn';
import { PLAYER_AVATARS, SeatAvatar } from './components/shared/PlayerAvatars';
import BotPractice from './components/botpractice/BotPractice';
import FriendsTable from './components/friends/FriendsTable';
import ChipShop from './components/shop/ChipShop';
import { evaluateBestHand } from './engine/handEvaluator';
import ProfileStats from './components/profile/ProfileStats';
import Badges from './components/profile/Badges';
import CloudSave from './components/profile/CloudSave';
import CloudChoice from './components/profile/CloudChoice';
import SignInSheet from './components/profile/SignInSheet';
import useKeepAwake from './components/shared/useKeepAwake';
import { onCloudState, clearSignInError } from './platform/cloudSync';
import { loadBotChips, saveBotChips, loadPref, savePref, loadTabPref, saveTabPref, loadResume, saveResume, loadShopClaims, saveShopClaims, loadItems, saveItems, BOT_CHIPS_KEY, ITEMS_KEY, SHOP_CLAIMS_KEY } from './platform/storage';
import { clearStaleSeat, SEAT_KEY } from './platform/botsSeat';
import { resumeOn } from './ui/automation';
import { RANKS, SUITS } from './engine/handEvaluator';
import { claimPackage, settleClaims, CHIP_PACKAGES, nextClaimAt } from './engine/chipShop';
import { buyItem, equipItem, lookOf, titleOf, unlockAllItems } from './engine/cosmetics';
import { spendableChips } from './platform/tableChips';
import { TitleTag } from './components/shared/Cosmetics';
import { setCardDesign } from './ui/cardDesign';
import { setFeltDesign } from './ui/feltDesign';
import { REVIEW_EVENT } from './ui/reviewHandoff';
import SettingsSheet from './components/settings/SettingsSheet';
import HelpSheet from './components/help/HelpSheet';
import WelcomeSheet, { TRAINER_FILTERS_EVENT } from './components/help/WelcomeSheet';
import YourData from './components/profile/YourData';
import LegalPage from './components/legal/LegalPage';
import DeleteAccountPage from './components/legal/DeleteAccountPage';
import NotFound from './components/legal/NotFound';
import { HELP_EVENT, welcomeDue, helpFromHash, openHelp } from './components/help/welcomeState';
import { shortcutAllowed } from './ui/shortcuts';
import { currentPage, navigate, pageLinkProps, ROUTE_EVENT } from './ui/route';
import { setSetting } from './ui/settings';
import { setActiveTableTab } from './ui/tableMoney';
import { backStack } from './ui/backStack';
import useBackClose from './components/shared/useBackClose';
import LeaveConfirm from './components/shared/LeaveConfirm';
import YourTurnStrip from './components/shared/YourTurnStrip';
import { OPEN_TAB_EVENT } from './ui/yourTurn';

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

// The tab to open on: a reload comes back to the one this browser tab was on,
// and a fresh visit opens on Trainer. The end-to-end suite (no resume) picks
// its tab through the saved preference instead. Odds used to be a tab of its
// own and now lives in Review, so a saved 'odds' opens Review on its Odds tool.
const TAB_KEY = 'poker-trainer-tab';
function startTab() {
  if (invitedToTable()) return 'friends';
  const saved = resumeOn() ? loadTabPref(TAB_KEY, 'trainer') : loadPref(TAB_KEY, 'trainer');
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
              <p className="text-[10px] uppercase tracking-[0.25em] text-center mb-2" style={{ color: 'rgb(240,165,0)' }}>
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
              <p className="text-[10px] uppercase tracking-[0.25em] text-center mb-2" style={{ color: 'rgb(240,165,0)' }}>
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
  // The page: the lobby (the tabs) or /privacy, /terms, or not found.
  const [page, setPage] = useState(currentPage);
  // The tab bar marks the open tab only on the lobby (not on Privacy, Terms or a 404).
  const onTab = (id) => page === 'lobby' && tab === id;
  useEffect(() => {
    const on = () => setPage(currentPage());
    window.addEventListener(ROUTE_EVENT, on);
    window.addEventListener('popstate', on);
    return () => { window.removeEventListener(ROUTE_EVENT, on); window.removeEventListener('popstate', on); };
  }, []);
  // Settings, Help (at a section), Your data and the first visit's welcome.
  const [sheet, setSheet] = useState(() => {
    const h = typeof window !== 'undefined' ? helpFromHash(window.location.hash) : null;
    if (h !== null) return { kind: 'help', section: h };
    return welcomeDue({ invited: invitedToTable() }) && currentPage() === 'lobby' ? { kind: 'welcome' } : null;
  });
  useEffect(() => {
    const onHelp = (e) => { setProfileOpen(false); setSheet({ kind: 'help', section: e.detail?.section || '' }); };
    const onHash = () => { const h = helpFromHash(window.location.hash); if (h !== null) setSheet({ kind: 'help', section: h }); };
    window.addEventListener(HELP_EVENT, onHelp);
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener(HELP_EVENT, onHelp); window.removeEventListener('hashchange', onHash); };
  }, []);
  // Back from Google or an emailed link: the sign-in sheet says how it went
  // (signed in, or why it didn't finish), over anything but another sheet.
  useEffect(() => onCloudState((s) => {
    if (s.signInError || s.justSignedIn) { setProfileOpen(false); setSheet(cur => cur ?? { kind: 'sign-in' }); }
  }), []);
  const closeSheet = () => {
    if (sheet?.kind === 'sign-in') clearSignInError();
    setSheet(null);
    if (helpFromHash(window.location.hash) !== null) {
      try { window.history.replaceState({}, '', window.location.pathname + window.location.search); } catch {}
    }
  };
  // The welcome's three ways in.
  const onWelcome = (id) => {
    if (id === 'new') {
      setSetting('difficulty', 'basics');
      savePref('poker-trainer-situation-group', 'preflop');
      savePref('poker-trainer-situation-kind', 'first');
      window.dispatchEvent(new CustomEvent(TRAINER_FILTERS_EVENT, { detail: { group: 'preflop', kind: 'first' } }));
      handleTabChange('trainer');
      setTimeout(() => setSheet({ kind: 'help', section: 'hand' }), 0);
    } else if (id === 'rules') handleTabChange('trainer');
    else if (id === 'friends') handleTabChange('friends');
  };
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

  // "?" anywhere (outside a text box) opens Help at the keyboard keys.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '?' || !shortcutAllowed(e)) return;
      e.preventDefault();
      openHelp('keys');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
  // Table amounts in big blinds use the open tab's table (ui/tableMoney.js).
  useLayoutEffect(() => { setActiveTableTab(tab); }, [tab]);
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
  useBackClose(() => setProfileOpen(false), profileOpen);

  // The Trainer lobby's "More ways to play": open a tab, and for the Bots tab
  // say which table (cash or Sit & Go) its setup should show.
  const [botsModeRequest, setBotsModeRequest] = useState(null);
  const openMode = (id, mode) => {
    // A chart hand from the review queue: Review → Charts on that hand.
    if (id === 'charts') {
      savePref(MODE_PREF, 'charts');
      handleTabChange('evaluator');
      setTimeout(() => window.dispatchEvent(new CustomEvent(CHART_EVENT, { detail: { chart: mode } })), 0);
      return;
    }
    if (id === 'bots' && mode) {
      savePref('poker-trainer-botMode', mode);
      setBotsModeRequest({ mode, at: Date.now() });
    }
    handleTabChange(id);
  };

  // fromBack: Back (or Forward) landed on this tab's history entry.
  const handleTabChange = (id, fromBack = false) => {
    if (!fromBack && currentPage() !== 'lobby') navigate('lobby');
    if (id === tab) return;
    if (!fromBack) backStack()?.pushEntry({ ptTab: id });
    setTab(id);
    setVisited(v => (v[id] ? v : { ...v, [id]: true }));
    savePref(TAB_KEY, id);
    saveTabPref(TAB_KEY, id);
    setHeaderChips(loadBotChips().player);
  };

  // A hand sent to Review (Bots hand history) opens the Review tab on Review a hand.
  const tabChangeRef = useRef(handleTabChange);
  tabChangeRef.current = handleTabChange;

  // Back steps through the tabs you opened (each tab change is a history entry,
  // ui/backStack.js). Under the first one sits a "floor" entry: Back onto it
  // during a hand asks before leaving the app, otherwise goes on out.
  const [leaveAsk, setLeaveAsk] = useState(false);
  const backRef = useRef({});
  backRef.current = { tab, live: liveBots || liveTrainer || liveFriends };
  // The app keeps the screen on while a hand is on (shared/useKeepAwake.js).
  useKeepAwake(liveBots || liveTrainer || liveFriends);
  useEffect(() => {
    const stack = backStack();
    if (!stack) return undefined;
    try {
      const st = window.history.state;
      // A #help/<id> link has opened Help by now: drop it from the address, so
      // going back to these entries never opens Help again.
      const url = helpFromHash(window.location.hash) !== null ? window.location.pathname + window.location.search : undefined;
      if (st && typeof st === 'object' && (st.ptTab || st.ptBack)) {
        window.history.replaceState({ ...st, ptTab: backRef.current.tab }, '', url);
      } else {
        window.history.replaceState({ ...(st || {}), ptFloor: true }, '', url);
        window.history.pushState({ ptTab: backRef.current.tab }, '', url);
      }
    } catch { /* no history here */ }
    return stack.listen((st) => {
      if (st.ptFloor) {
        if (backRef.current.live) {
          stack.pushEntry({ ptTab: backRef.current.tab });
          setLeaveAsk(true);
        } else {
          try { window.history.back(); } catch {}
        }
        return;
      }
      if (TABS.some(t => t.id === st.ptTab)) tabChangeRef.current(st.ptTab, true);
    });
  }, []);
  useEffect(() => {
    const on = () => { savePref(MODE_PREF, 'spot'); tabChangeRef.current('evaluator'); window.scrollTo({ top: 0 }); };
    window.addEventListener(REVIEW_EVENT, on);
    return () => window.removeEventListener(REVIEW_EVENT, on);
  }, []);
  // "Back to the table" on a sheet's your-turn strip opens the table's tab.
  useEffect(() => {
    const on = (e) => { const id = e.detail?.tab; if (TABS.some(t => t.id === id)) tabChangeRef.current(id); };
    window.addEventListener(OPEN_TAB_EVENT, on);
    return () => window.removeEventListener(OPEN_TAB_EVENT, on);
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
  // The items code: every item is yours, no chips taken.
  const handleItemsCode = () => setItems(saveItems(unlockAllItems(loadItems())));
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
      <CloudSave onOpenSignIn={() => { setProfileOpen(false); setSheet({ kind: 'sign-in' }); }} />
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

      {/* Settings, Help and your data */}
      <div style={{ padding: '0 16px 12px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {[['settings', 'Settings'], ['help', 'Help'], ['data', 'Your data']].map(([kind, label]) => (
          <button key={kind} type="button" data-testid={`profile-open-${kind}`}
            onClick={() => { setProfileOpen(false); setSheet({ kind, section: '' }); }}
            className="lobby-btn-outline" style={{ fontSize: 12, minHeight: 34, padding: '0 6px' }}>
            {label}
          </button>
        ))}
      </div>

      {/* Avatar picker */}
      <div style={{ padding: '0 16px 12px' }}>
        <p style={{ fontSize: 10, color: 'var(--lobby-muted)', textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: 8 }}>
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
              <span style={{ fontSize: 9, color: 'var(--lobby-muted)', fontWeight: 600 }}>{av.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Divider */}
      <div style={{ borderTop: '1px solid #2a2a32', margin: '0 16px' }} />

      {/* Lifetime stats: hands, win rate, play style (every table) */}
      <ProfileStats />

      {/* Badges (engine/achievements.js) */}
      <div style={{ borderTop: '1px solid #2a2a32', margin: '0 16px' }} />
      <Badges />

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
      <p style={{ textAlign: 'center', fontSize: 11, color: 'var(--lobby-muted)', padding: '0 16px 12px' }}>
        <a {...pageLinkProps('privacy')} onClick={(e) => { setProfileOpen(false); pageLinkProps('privacy').onClick(e); }} data-testid="profile-privacy" style={{ textDecoration: 'underline' }}>Privacy</a>
        {' · '}
        <a {...pageLinkProps('terms')} onClick={(e) => { setProfileOpen(false); pageLinkProps('terms').onClick(e); }} data-testid="profile-terms" style={{ textDecoration: 'underline' }}>Terms</a>
      </p>

    </>
  );

  const avatarObj = PLAYER_AVATARS.find(a => a.id === playerAvatar) || PLAYER_AVATARS[0];

  return (
    <div className="min-h-screen text-white" style={{ background: 'var(--page-bg)' }}>

      {/* Sticky top navigation bar */}
      <header
        className="app-header sticky top-0 z-50 w-full"
        style={{
          background: 'var(--lobby-header)',
          borderBottom: '1px solid #3a1210',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div className="app-header-inner max-w-xl lg:max-w-5xl mx-auto px-3 flex items-stretch gap-2">

          {/* Left: a red spade and the wordmark (the wordmark from lg up, where
              the header has room beside the tabs and the chip balance). */}
          <div className="flex items-center gap-2 shrink-0 select-none">
            <svg width="22" height="24" viewBox="0 0 26 28" aria-hidden="true">
              <path d="M13 1C9 7 2 10 2 16.5 2 20.6 5.4 23 8.6 23c1.6 0 2.9-.6 3.6-1.4L10.5 27h5l-1.7-5.4c.7.8 2 1.4 3.6 1.4 3.2 0 6.6-2.4 6.6-6.5C24 10 17 7 13 1z" fill="#e0312b" />
            </svg>
            <span className="hidden lg:inline" style={{ fontWeight: 900, fontSize: 19, letterSpacing: '0.02em', color: '#fff', lineHeight: 1 }}>
              POKER TRAINER
            </span>
          </div>

          {/* Center: tab navigation (phones use the bottom tab bar). Readable
              labels with the phone bar's icons; icons from lg up, where there's room. */}
          {!isPhone && <nav aria-label="Modes" className="flex flex-1 justify-center lg:justify-start lg:pl-6 min-w-0">
            <div className="header-tabs flex items-stretch">
              {TABS.map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => handleTabChange(id)}
                  aria-current={onTab(id) ? 'page' : undefined}
                  className={`header-tab relative flex items-center transition-colors duration-150 ${onTab(id) ? 'is-on' : ''}`}
                >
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

            {/* Chip balance: gold, in a dark pill */}
            <div className="flex items-center gap-1.5 px-2.5 sm:px-3 rounded-full"
              style={{ background: '#1f1f23', minHeight: 32, color: 'var(--lobby-gold)' }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="7" fill="#f2c14e" />
                <circle cx="8" cy="8" r="4" fill="none" stroke="#9a6e08" strokeWidth="1.5" strokeDasharray="2 2" />
              </svg>
              <span className="hidden sm:inline" style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                ${headerChips.toLocaleString()}
              </span>
              {/* Short form on phones so the tabs keep their room */}
              <span className="sm:hidden" title={`$${headerChips.toLocaleString()}`} style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                ${compactChips(headerChips)}
              </span>
            </div>

            {/* Chip shop: the red pill */}
            <button
              data-testid="add-chips"
              onClick={handleAddChips}
              className="lobby-btn whitespace-nowrap"
              style={{ fontSize: 13, fontWeight: 500, padding: '6px 14px', minHeight: 32, minWidth: 32 }}
            >
              <span className="hidden sm:inline">+ Chips</span>
              <span className="sm:hidden" aria-label="Add chips">+</span>
            </button>

            {/* Help: how to play, rankings, words, feedback */}
            <button type="button" data-testid="open-help" aria-label="Help"
              onClick={() => { setProfileOpen(false); setSheet({ kind: 'help', section: '' }); }}
              className="flex items-center justify-center rounded-full shrink-0"
              style={{ width: 32, height: 32, background: '#1f1f23', color: '#d4d4d8' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9.5" /><path d="M9.4 9.2a2.7 2.7 0 0 1 5.2 1c0 1.8-2.6 2.3-2.6 4" /><circle cx="12" cy="17.4" r="0.6" fill="currentColor" />
              </svg>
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
            <YourTurnStrip onBack={() => setProfileOpen(false)} className="rounded-t-2xl" />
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
          onItemsCode={handleItemsCode}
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

      {/* Settings, Help, Your data, the welcome */}
      {sheet?.kind === 'settings' && <SettingsSheet onClose={closeSheet} onOpenHelp={() => setSheet({ kind: 'help', section: '' })} />}
      {sheet?.kind === 'help' && <HelpSheet section={sheet.section} onClose={closeSheet} onOpenSettings={() => setSheet({ kind: 'settings' })} />}
      {sheet?.kind === 'data' && <YourData onClose={closeSheet} />}
      {sheet?.kind === 'sign-in' && <SignInSheet onClose={closeSheet} />}
      {sheet?.kind === 'welcome' && <WelcomeSheet onChoose={onWelcome} onClose={() => setSheet(s => (s?.kind === 'welcome' ? null : s))} />}

      {leaveAsk && (
        <LeaveConfirm title="Leave Poker Trainer?" body="You're in the middle of a hand. Leaving the app doesn't end it here, but your turns may run out."
          confirmLabel="Leave" backClose={false} onCancel={() => setLeaveAsk(false)}
          onConfirm={() => { setLeaveAsk(false); try { window.history.go(-2); } catch {} }} />
      )}

      {/* /privacy, /terms, /delete-account, or a path that isn't a page */}
      {page !== 'lobby' && (
        <main className="app-main max-w-xl lg:max-w-3xl mx-auto px-3 pb-6 mt-3">
          {page === 'notfound' ? <NotFound /> : page === 'delete-account' ? <DeleteAccountPage /> : <LegalPage page={page} />}
        </main>
      )}

      {/* Tab content */}
      <main className="app-main max-w-xl mx-auto px-3 pb-6 space-y-4 mt-3 relative" hidden={page !== 'lobby'}>
        {visited.evaluator && (
          <div data-mode="evaluator" hidden={tab !== 'evaluator'} className="space-y-4">
            <EvaluatorTab strength={<HandEvaluator />} />
          </div>
        )}
        {visited.trainer && (
          <div data-mode="trainer" hidden={tab !== 'trainer'} className="space-y-4">
            <DealMeIn ref={dealMeInRef} playerAvatar={playerAvatar} playerLook={playerLook} playerName={playerName} onHandActiveChange={setLiveTrainer} onOpenMode={openMode} />
          </div>
        )}
        {visited.bots && (
          <div data-mode="bots" hidden={tab !== 'bots'} className="space-y-4">
            <BotPractice active={tab === 'bots'} modeRequest={botsModeRequest} onHandActiveChange={setLiveBots} playerAvatar={playerAvatar} playerLook={playerLook} freeChips={freeChips} onClaimFreeChips={handleClaimSmallPackage} onOpenShop={openShopAtTable} />
          </div>
        )}
        {visited.friends && (
          <div data-mode="friends" hidden={tab !== 'friends'} className="space-y-4">
            <FriendsTable playerName={playerName} playerAvatar={playerAvatar} playerLook={playerLook} onHandActiveChange={setLiveFriends} onOpenShop={openShopAtTable} onPlayerName={handleNameChange} onPlayerAvatar={handleAvatarChange} />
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
            aria-current={onTab(id) ? 'page' : undefined}
            className="relative flex flex-col items-center justify-center gap-0.5 font-semibold active:scale-95 transition-transform"
            style={{ minHeight: 56, fontSize: 11, color: onTab(id) ? '#fff' : '#9a9aa3' }}
          >
            <TabIcon id={id} active={onTab(id)} />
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
// The open tab's icon is the lobby red.
function TabIcon({ id, active, size = 22 }) {
  const c = active ? '#e0312b' : 'currentColor';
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
