import { useState, useMemo } from 'react';
import CardSlot from './components/evaluator/CardSlot';
import CardPicker from './components/evaluator/CardPicker';
import HandResult from './components/evaluator/HandResult';
import DealMeIn from './components/trainer/DealMeIn';
import BotPractice from './components/botpractice/BotPractice';
import { evaluateBestHand } from './lib/poker/handEvaluator';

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

// ── Tab definitions ──────────────────────────────────────────────────────────

const TABS = [
  { id: 'evaluator', label: '🔍 Hand Evaluator' },
  { id: 'trainer',   label: '🃏 Deal Me In' },
  { id: 'bots',      label: '🤖 Bot Practice' },
];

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
            <p className="text-[10px] uppercase tracking-[0.25em] text-emerald-400/70 text-center mb-3">The Board</p>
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
              <p className="text-[10px] uppercase tracking-[0.25em] text-emerald-400/70 text-center mb-3">Your Hand</p>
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

  return (
    <div className="min-h-screen bg-[#0a1510] text-white">
      {/* Header */}
      <header className="pt-4 pb-0 text-center px-4">
        <h1 className="text-2xl sm:text-4xl font-black tracking-[0.2em] text-emerald-300 uppercase">
          ♠ Poker Trainer ♠
        </h1>
        <p className="text-[11px] text-gray-500 tracking-[0.18em] uppercase font-semibold mt-1">
          Texas Hold'em Coach
        </p>
      </header>

      {/* Tab bar */}
      <div className="max-w-xl mx-auto px-3 mt-3">
        <div className="flex gap-1 bg-white/5 border border-white/10 rounded-2xl p-1">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200
                ${tab === id
                  ? 'bg-emerald-700 text-white shadow'
                  : 'text-gray-500 hover:text-gray-300'
                }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab content */}
      <main className="max-w-xl mx-auto px-3 pb-6 space-y-4 mt-3">
        {tab === 'evaluator' ? <HandEvaluator /> : tab === 'trainer' ? <DealMeIn /> : <BotPractice />}
      </main>
    </div>
  );
}
