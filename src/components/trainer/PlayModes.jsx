// "More ways to play" on the Trainer's lobby: picture banners for the Bots
// cash table, Sit & Go and Play with friends. Each opens that place.
// The pictures are flat drawings (no gradients), sized by the banner.

const ART = {
  bots: (
    <svg viewBox="0 0 400 160" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="400" height="160" fill="#0c2f1d" />
      <ellipse cx="270" cy="92" rx="150" ry="58" fill="#3a1d0a" />
      <ellipse cx="270" cy="92" rx="136" ry="46" fill="#1a6b40" />
      <rect x="232" y="74" width="26" height="36" rx="4" fill="#fffaf0" />
      <rect x="264" y="74" width="26" height="36" rx="4" fill="#fffaf0" />
      <circle cx="160" cy="66" r="12" fill="#e86a1c" />
      <circle cx="380" cy="66" r="12" fill="#6b7cff" />
      <circle cx="270" cy="30" r="12" fill="#9b6b3a" />
    </svg>
  ),
  sng: (
    <svg viewBox="0 0 400 160" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="400" height="160" fill="#2a1513" />
      <g fill="#f2c14e">
        <rect x="250" y="36" width="70" height="14" rx="7" /><rect x="250" y="54" width="70" height="14" rx="7" />
        <rect x="250" y="72" width="70" height="14" rx="7" /><rect x="250" y="90" width="70" height="14" rx="7" />
      </g>
      <g fill="#e0312b">
        <rect x="320" y="72" width="60" height="14" rx="7" /><rect x="320" y="90" width="60" height="14" rx="7" />
        <rect x="320" y="108" width="60" height="14" rx="7" />
      </g>
      <path d="M170 56h50v18c0 16-11 26-25 26s-25-10-25-26z" fill="#f2c14e" />
      <rect x="186" y="100" width="18" height="16" fill="#c89010" />
      <rect x="176" y="116" width="38" height="8" rx="2" fill="#c89010" />
    </svg>
  ),
  friends: (
    <svg viewBox="0 0 400 160" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="400" height="160" fill="#15162e" />
      <ellipse cx="270" cy="96" rx="130" ry="44" fill="#26285a" />
      <g fill="#f2c14e">
        <circle cx="160" cy="76" r="13" /><circle cx="200" cy="48" r="13" /><circle cx="250" cy="36" r="13" />
        <circle cx="300" cy="36" r="13" /><circle cx="350" cy="48" r="13" /><circle cx="385" cy="76" r="13" />
      </g>
      <circle cx="200" cy="136" r="13" fill="#e86a1c" />
      <circle cx="340" cy="136" r="13" fill="#3ccf6e" />
    </svg>
  ),
};

const MODES = [
  { id: 'bots', tab: 'bots', mode: 'cash', pill: '5 levels', title: 'Bots table',
    text: 'Cash games against bots, from Beginner at 500/1,000 up to Pros. No coaching, just poker.' },
  { id: 'sng', tab: 'bots', mode: 'sng', pill: '2 to 6 players', title: 'Sit & Go',
    text: 'Everyone starts on 3,000 chips and the blinds rise every 8 hands, or 4 in Turbo. The winner, or the top two at 4 or more players, takes the prize pool.' },
  { id: 'friends', tab: 'friends', mode: null, pill: 'Up to 9 seats', title: 'Play with friends',
    text: 'Host a table, share its 5-letter code, and fill any empty seats with bots. Play chips only.' },
];

export default function PlayModes({ onOpen }) {
  if (!onOpen) return null;
  return (
    <section aria-labelledby="play-modes-title">
      <h2 id="play-modes-title" className="lobby-title mb-3">More ways to play</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        {MODES.map(m => (
          // Links, not buttons: the tests (and players) find the header tabs as
          // the only buttons named Bots and Friends.
          <a key={m.id} href="#" data-testid={`play-mode-${m.id}`}
            onClick={(e) => { e.preventDefault(); onOpen(m.tab, m.mode); }}
            className="lobby-panel block overflow-hidden text-left no-underline text-white transition-colors hover:border-[color:var(--lobby-red)]">
            <span className="relative block" style={{ height: 130 }}>
              {ART[m.id]}
              <span className="lobby-pill-green absolute top-3 left-3 px-3 py-1 text-[12px]">{m.pill}</span>
              <span className="absolute left-4 bottom-3 text-[22px] font-black text-white">{m.title}</span>
            </span>
            <span className="block px-4 pt-3 pb-4 text-[14px] leading-snug" style={{ color: 'var(--lobby-muted)' }}>{m.text}</span>
          </a>
        ))}
      </div>
    </section>
  );
}
