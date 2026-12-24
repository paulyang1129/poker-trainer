// Draws a table scene (the table, its seats, chips and cards, and your seat) larger
// on a computer screen, all at once, so everything keeps the proportions it has on
// a phone instead of only the cards growing. scale 1 (phones, short windows) adds
// nothing. The scene is laid out at 1/scale of the column's width and scaled up
// from its top-left corner; the outer box takes the scaled height so the page
// flows round it. Measurements inside go through ui/sceneScale.js.
import { useLayoutEffect, useRef, useState } from 'react';

export default function SceneScale({ scale = 1, className, children }) {
  const inner = useRef(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    if (scale === 1 || !inner.current) return undefined;
    const el = inner.current;
    const measure = () => setH(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scale]);
  if (scale === 1) return children;
  return (
    <div data-testid="scene-scale" style={{ height: Math.ceil(h * scale) }}>
      <div ref={inner} data-scene-scale={scale} className={className}
        style={{ width: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: 'top left', display: 'flow-root' }}>
        {children}
      </div>
    </div>
  );
}
