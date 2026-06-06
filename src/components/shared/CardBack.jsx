// Face-down card back — premium casino design with gold lattice on deep navy.
export default function CardBack({ size = 'sm' }) {
  const width  = size === 'md' ? 48 : 36;
  const height = size === 'md' ? 70 : 52;
  const radius = size === 'md' ? 7  : 6;

  return (
    <div style={{
      width, height, flexShrink: 0,
      borderRadius: radius,
      // Deep navy base — casino card back color
      background: 'linear-gradient(145deg, #0d1f45 0%, #071228 100%)',
      border: '1.5px solid rgba(198,161,40,0.5)',
      boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.06), 0 2px 10px rgba(0,0,0,0.5)',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {/* Gold diamond trellis — two crossed diagonal lines per tile */}
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: [
          'repeating-linear-gradient(45deg,  rgba(198,161,40,0.16) 0,rgba(198,161,40,0.16) 0.75px,transparent 0.75px,transparent 7px)',
          'repeating-linear-gradient(-45deg, rgba(198,161,40,0.16) 0,rgba(198,161,40,0.16) 0.75px,transparent 0.75px,transparent 7px)',
        ].join(','),
      }} />

      {/* Inner gold border frame */}
      <div style={{
        position: 'absolute',
        inset: size === 'md' ? 4 : 3,
        borderRadius: radius - 2,
        border: '1px solid rgba(198,161,40,0.35)',
        pointerEvents: 'none',
      }} />

      {/* Center diamond emblem */}
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <svg
          width={size === 'md' ? 22 : 16}
          height={size === 'md' ? 22 : 16}
          viewBox="0 0 22 22"
        >
          {/* Outer diamond */}
          <path d="M11 1 L21 11 L11 21 L1 11 Z"
            fill="none"
            stroke="rgba(198,161,40,0.65)"
            strokeWidth="1.25"
          />
          {/* Inner diamond */}
          <path d="M11 5 L17 11 L11 17 L5 11 Z"
            fill="rgba(198,161,40,0.12)"
            stroke="rgba(198,161,40,0.45)"
            strokeWidth="0.75"
          />
          {/* Center pip */}
          <circle cx="11" cy="11" r="1.5" fill="rgba(198,161,40,0.6)" />
        </svg>
      </div>

      {/* Edge sheen — subtle top highlight */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: '40%',
        borderRadius: `${radius}px ${radius}px 0 0`,
        background: 'linear-gradient(to bottom, rgba(255,255,255,0.05) 0%, transparent 100%)',
        pointerEvents: 'none',
      }} />
    </div>
  );
}
