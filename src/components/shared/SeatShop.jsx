// A small shop button on the corner of your own avatar at a table (Bots, Sit &
// Go, Friends): it opens the item shop sheet without leaving the table, so you
// can buy and put on a frame, title, table item or card design between moves.
// It sits beside the avatar, never inside it, because at a Friends table the
// host's avatar is itself a button (their own controls).

function BagIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.2 5.5h9.6l-.8 8a1 1 0 0 1-1 .9H5a1 1 0 0 1-1-.9z" fill="#fde68a" stroke="#78350f" strokeWidth="1" strokeLinejoin="round" />
      <path d="M5.6 7V4.6a2.4 2.4 0 0 1 4.8 0V7" stroke="#78350f" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export default function SeatShop({ onShop, children }) {
  if (!onShop) return children;
  return (
    <span className="seat-shop-wrap">
      {children}
      <button type="button" data-testid="seat-shop" className="seat-shop-btn"
        aria-label="Shop for items" title="Shop for items"
        onClick={(e) => { e.stopPropagation(); onShop(); }}>
        <BagIcon />
      </button>
    </span>
  );
}
