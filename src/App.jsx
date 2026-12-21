import { useState, useMemo, useEffect, useRef } from 'react';
import CardSlot from './components/evaluator/CardSlot';
import CardPicker from './components/evaluator/CardPicker';
import HandResult from './components/evaluator/HandResult';
import DealMeIn, { PLAYER_AVATARS, SeatAvatar } from './components/trainer/DealMeIn';
import BotPractice from './components/botpractice/BotPractice';
import { evaluateBestHand } from './lib/handEvaluator';
import { loadBotChips, loadStats, resetStats, saveBotChips } from './lib/storage';
import LeaveConfirm from './components/shared/LeaveConfirm';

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

function fmtGC(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

// 1,014,000 -> "1.01M", 25,500 -> "25.5K" — header balance on narrow screens.
function compactChips(n) {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000)    return `${+(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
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
  const [tab, setTab] = useState(() => localStorage.getItem('poker-trainer-tab') || 'trainer');
  const [headerChips, setHeaderChips] = useState(() => loadBotChips().player);
  const [playerName, setPlayerName] = useState(() => localStorage.getItem('playerName') || '');
  const [playerAvatar, setPlayerAvatar] = useState(() => localStorage.getItem('playerAvatar') || 'fox');
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileStats, setProfileStats] = useState(() => loadStats());
  const profileRef = useRef(null);

  useEffect(() => {
    const handler = (e) => setHeaderChips(e.detail?.player ?? loadBotChips().player);
    window.addEventListener('poker-chips-changed', handler);
    return () => window.removeEventListener('poker-chips-changed', handler);
  }, []);

  useEffect(() => {
    if (!profileOpen) return;
    setProfileStats(loadStats());
    const handler = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [profileOpen]);

  // Bot Practice and the Trainer report when a hand is being played; switching
  // tabs then would fold it (the table unmounts), so ask first.
  const [handLive, setHandLive] = useState(false);
  const [pendingTab, setPendingTab] = useState(null);

  const switchTab = (id) => {
    setTab(id);
    localStorage.setItem('poker-trainer-tab', id);
    setHeaderChips(loadBotChips().player);
  };

  const handleTabChange = (id) => {
    if (id === tab) return;
    if (handLive) { setPendingTab(id); return; }
    switchTab(id);
  };

  const handleNameChange = (v) => {
    setPlayerName(v);
    localStorage.setItem('playerName', v);
  };

  const handleAvatarChange = (id) => {
    setPlayerAvatar(id);
    localStorage.setItem('playerAvatar', id);
  };

  const dealMeInRef = useRef(null);

  const handleAddChips = () => {
    const next = Math.max(headerChips, 1_000_000);
    saveBotChips(next, 'header');
    setHeaderChips(next);
  };

  const handleResetProgress = () => {
    resetStats();
    setProfileStats(loadStats());
    saveBotChips(1_000_000, 'reset');
    setHeaderChips(1_000_000);
    dealMeInRef.current?.reset();
  };

  const avatarObj = PLAYER_AVATARS.find(a => a.id === playerAvatar) || PLAYER_AVATARS[0];
  const accuracy = profileStats.totalDecisions > 0
    ? Math.round((profileStats.correctDecisions / profileStats.totalDecisions) * 100)
    : 0;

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

          {/* Left: logo mark */}
          <div
            className="flex items-center gap-1.5 shrink-0 select-none"
            style={{ fontFamily: "'Barlow Condensed', 'Impact', sans-serif" }}
          >
            <span style={{ color: '#e03030', fontSize: 20, lineHeight: 1, fontWeight: 900 }}>♠</span>
            {/* Wordmark only from sm (640px) up: at 480-640px it pushed the tabs
                under the chip balance and got cut off ("POKER TRAINI"). */}
            <span
              className="hidden sm:inline"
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
                    padding: '5px clamp(7px, 2vw, 11px)',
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
              onClick={handleAddChips}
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
              <span className="hidden sm:inline">+ Chips</span>
              <span className="sm:hidden" aria-label="Add chips">+</span>
            </button>

            {/* Profile button + dropdown */}
            <div ref={profileRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setProfileOpen(o => !o)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: 0, flexShrink: 0, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <SeatAvatar avatarId={playerAvatar} size={28} />
              </button>

              {profileOpen && (
                <div
                  style={{
                    position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 320,
                    background: '#1a1a1f', border: '1px solid #2a2a32', borderRadius: 12,
                    boxShadow: '0 8px 32px rgba(0,0,0,0.65)', zIndex: 200,
                    maxHeight: 'calc(100vh - 80px)', overflowY: 'auto',
                  }}
                >
                  {/* Profile header */}
                  <div style={{ padding: '16px 16px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                      <SeatAvatar avatarId={playerAvatar} size={56} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700, color: '#fff', fontSize: 15, marginBottom: 6 }}>
                          {playerName || 'Guest'}
                        </div>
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

                  {/* Avatar picker */}
                  <div style={{ padding: '0 16px 12px' }}>
                    <p style={{ fontSize: 10, color: '#555', textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: 8 }}>
                      Choose Avatar
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 6 }}>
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

                  {/* Stats row */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: '12px 16px' }}>
                    <div style={{ background: '#111115', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                      <div style={{ fontSize: 10, color: '#555', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>
                        Hands Played
                      </div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#fff' }}>{profileStats.totalHands}</div>
                    </div>
                    <div style={{ background: '#111115', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                      <div style={{ fontSize: 10, color: '#555', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>
                        Accuracy
                      </div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#10b981' }}>{accuracy}%</div>
                    </div>
                  </div>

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

                  {/* Divider */}
                  <div style={{ borderTop: '1px solid #2a2a32', margin: '0 16px' }} />

                  {/* Action buttons */}
                  <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button
                      onClick={handleAddChips}
                      style={{
                        background: '#e03030', color: '#fff', border: 'none', borderRadius: 8,
                        padding: '10px 0', fontWeight: 700, fontSize: 13, cursor: 'pointer',
                        width: '100%', letterSpacing: '0.04em',
                        boxShadow: '0 2px 8px rgba(224,48,48,0.3)',
                      }}
                    >
                      Refill Chips
                    </button>
                    <button
                      onClick={handleResetProgress}
                      style={{
                        background: 'transparent', color: '#888',
                        border: '1px solid #2a2a32', borderRadius: 8,
                        padding: '10px 0', fontWeight: 600, fontSize: 13,
                        cursor: 'pointer', width: '100%',
                      }}
                    >
                      Reset Progress
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Tab content */}
      <main className="max-w-xl mx-auto px-3 pb-6 space-y-4 mt-3 relative">
        {tab === 'evaluator'
          ? <HandEvaluator />
          : tab === 'trainer'
          ? <DealMeIn ref={dealMeInRef} playerAvatar={playerAvatar} playerName={playerName} onHandActiveChange={setHandLive} />
          : <BotPractice onHandActiveChange={setHandLive} />}
      </main>
      {pendingTab && (
        <LeaveConfirm
          title="Leave this hand?"
          body={tab === 'bots'
            ? "Switching tabs folds the hand you're playing, and the chips you've put in stay in the pot."
            : "Switching tabs ends the hand you're playing, and this Trainer session starts over when you come back."}
          confirmLabel="Leave hand"
          onCancel={() => setPendingTab(null)}
          onConfirm={() => { const id = pendingTab; setPendingTab(null); setHandLive(false); switchTab(id); }}
        />
      )}
    </div>
  );
}
