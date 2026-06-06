import { useState, useMemo, useEffect } from 'react';
import CardSlot from './components/evaluator/CardSlot';
import CardPicker from './components/evaluator/CardPicker';
import HandResult from './components/evaluator/HandResult';
import DealMeIn from './components/trainer/DealMeIn';
import BotPractice from './components/botpractice/BotPractice';
import { evaluateBestHand } from './lib/poker/handEvaluator';
import { loadBotChips } from './lib/storage';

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

const TABS = [
  { id: 'evaluator', label: 'Evaluator' },
  { id: 'trainer',   label: 'Trainer' },
  { id: 'bots',      label: 'Bots' },
];

// Avatar gradient and ring per avatar ID (mirrors PLAYER_AVATARS in DealMeIn)
const AVATAR_BG = {
  fox:    'linear-gradient(135deg, #fb923c, #c2410c)',
  owl:    'linear-gradient(135deg, #92400e, #422006)',
  cat:    'linear-gradient(135deg, #6b7280, #1f2937)',
  bear:   'linear-gradient(135deg, #a16207, #422006)',
  mia:    'linear-gradient(135deg, #be185d, #831843)',
  jordan: 'linear-gradient(135deg, #047857, #064e3b)',
  sasha:  'linear-gradient(135deg, #1d4ed8, #1e3a8a)',
  dex:    'linear-gradient(135deg, #4c1d95, #3b0764)',
};
const AVATAR_RING = {
  fox: '#ea580c', owl: '#b45309', cat: '#4b5563', bear: '#92400e',
  mia: '#db2777', jordan: '#10b981', sasha: '#3b82f6', dex: '#8b5cf6',
};

function fmtGC(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

// ── Hand Evaluator (Feature 1) ───────────────────────────────────────────────

function HandEvaluator() {
  const [holeCards, setHoleCards] = useState(emptyHole);
  const [commCards, setCommCards] = useState(emptyComm);
  const [activeSlot, setActiveSlot] = useState({ type: 'hole', index: 0 });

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

  return (
    <div className="space-y-4">
      {/* Poker Table */}
      <div
        className="relative rounded-[48px] overflow-hidden"
        style={{
          background: 'linear-gradient(160deg, #1d6b40 0%, #145230 50%, #0e3d25 100%)',
          border: '10px solid #5a3018',
          boxShadow: '0 0 0 2px #3a1d0a, 0 24px 60px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.06)',
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.04]"
          style={{ backgroundImage: 'repeating-linear-gradient(45deg,#000 0px,#000 1px,transparent 1px,transparent 7px)' }}
        />
        <div className="relative p-5 space-y-5">
          <section>
            <p
              className="text-[10px] uppercase tracking-[0.25em] text-center mb-3"
              style={{ color: 'rgba(240,165,0,0.7)' }}
            >
              The Board
            </p>
            <div className="flex justify-center gap-2 flex-wrap">
              {commCards.map((card, i) => (
                <CardSlot key={i} card={card}
                  isActive={activeSlot?.type === 'comm' && activeSlot?.index === i}
                  onClick={() => handleSlotClick('comm', i)} />
              ))}
            </div>
          </section>
          <div className="border-t border-white/10" />
          <section className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            <div className="flex-shrink-0">
              <p
                className="text-[10px] uppercase tracking-[0.25em] text-center mb-3"
                style={{ color: 'rgba(240,165,0,0.7)' }}
              >
                Your Hand
              </p>
              <div className="flex gap-2">
                {holeCards.map((card, i) => (
                  <CardSlot key={i} card={card}
                    isActive={activeSlot?.type === 'hole' && activeSlot?.index === i}
                    onClick={() => handleSlotClick('hole', i)} />
                ))}
              </div>
            </div>
            <div className="flex-1 w-full min-w-0 bg-black/30 rounded-2xl p-4">
              <HandResult result={handResult} cardCount={cardCount} />
            </div>
          </section>
        </div>
      </div>

      <div className="flex justify-between items-center px-1">
        <span className="text-xs text-gray-600">{cardCount}/7 cards selected</span>
        <button onClick={handleClearAll}
          className="text-xs text-gray-500 hover:text-red-400 transition-colors px-2 py-1 rounded hover:bg-red-400/10">
          Clear All
        </button>
      </div>

      <CardPicker usedCards={usedCards} onCardSelect={handleCardSelect} activeSlot={activeSlot} />
    </div>
  );
}

// ── Root App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [tab, setTab] = useState('trainer');
  const [headerChips, setHeaderChips] = useState(() => loadBotChips().player);

  const playerName   = localStorage.getItem('playerName')   || 'Player';
  const playerAvatar = localStorage.getItem('playerAvatar') || 'fox';
  const avatarInitial = (playerName.charAt(0) || '♠').toUpperCase();

  // Keep header chip count in sync when DealMeIn updates chips via storage.js event
  useEffect(() => {
    const handler = (e) => setHeaderChips(e.detail?.player ?? loadBotChips().player);
    window.addEventListener('poker-chips-changed', handler);
    return () => window.removeEventListener('poker-chips-changed', handler);
  }, []);

  const handleTabChange = (id) => {
    setTab(id);
    setHeaderChips(loadBotChips().player);
  };

  const avatarBg   = AVATAR_BG[playerAvatar]   || AVATAR_BG.fox;
  const avatarRing = AVATAR_RING[playerAvatar] || '#ea580c';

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
        <div className="max-w-xl mx-auto px-3 py-2 flex items-center gap-2">

          {/* Left: logo mark — spade always visible, wordmark at xs+ */}
          <div
            className="flex items-center gap-1.5 shrink-0 select-none"
            style={{ fontFamily: "'Barlow Condensed', 'Impact', sans-serif" }}
          >
            <span style={{ color: '#e03030', fontSize: 20, lineHeight: 1, fontWeight: 900 }}>♠</span>
            <span
              className="hidden xs:inline"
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

          {/* Center: pill tab navigation */}
          <div className="flex flex-1 justify-center min-w-0">
            <div
              className="flex gap-px p-0.5 rounded-full"
              style={{ background: '#141416', border: '1px solid #1e1e24' }}
            >
              {TABS.map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => handleTabChange(id)}
                  className="rounded-full font-semibold transition-all duration-150 active:scale-95"
                  style={{
                    fontSize: 11,
                    padding: '5px 11px',
                    background: tab === id ? '#e03030' : 'transparent',
                    color: tab === id ? '#fff' : '#555',
                    letterSpacing: '0.02em',
                    boxShadow: tab === id ? '0 2px 6px rgba(224,48,48,0.4)' : 'none',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Right: user HUD — chip count + CTA + avatar */}
          <div className="flex items-center gap-1.5 shrink-0">

            {/* Gold chip counter */}
            <div
              className="flex items-center gap-1 px-2 py-1 rounded"
              style={{ background: '#141416', border: '1px solid #222228' }}
            >
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
                <circle cx="5" cy="5" r="4" stroke="#f0a500" strokeWidth="1.2"/>
                <circle cx="5" cy="5" r="2" fill="#f0a500" fillOpacity="0.5"/>
              </svg>
              <span style={{ color: '#f0a500', fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {fmtGC(headerChips)}
              </span>
            </div>

            {/* Get Chips — compact label on narrow screens */}
            <button
              onClick={() => handleTabChange('trainer')}
              className="font-bold rounded transition-all duration-150 active:scale-95 whitespace-nowrap"
              style={{
                background: '#e03030',
                color: '#fff',
                fontSize: 11,
                padding: '5px 8px',
                letterSpacing: '0.04em',
                boxShadow: '0 2px 8px rgba(224,48,48,0.35)',
              }}
            >
              <span className="xs:hidden">+</span>
              <span className="hidden xs:inline">+ Chips</span>
            </button>

            {/* Player avatar circle */}
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: avatarBg,
                border: `1.5px solid ${avatarRing}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 800,
                color: '#fff',
                flexShrink: 0,
                textShadow: '0 1px 2px rgba(0,0,0,0.6)',
              }}
            >
              {avatarInitial}
            </div>
          </div>
        </div>
      </header>

      {/* Tab content */}
      <main className="max-w-xl mx-auto px-3 pb-6 space-y-4 mt-3 relative">
        {tab === 'evaluator' ? <HandEvaluator /> : tab === 'trainer' ? <DealMeIn /> : <BotPractice />}
      </main>
    </div>
  );
}
