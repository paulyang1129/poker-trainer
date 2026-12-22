// How much room a table screen has, so the Bots and Friends tables can fit the
// screen whichever way the phone is held.
//
// useSideLayout: true on a short screen held sideways (a phone in landscape).
// The table screens then put the table on the left and your seat and buttons in a
// column on the right (index.css, .table-screen-side).
//
// useTableRoom measures, for the block that holds the table area and your own
// seat under it:
//   width   — the table area's width
//   availH  — the height the block may take so that the page needs no scrolling:
//             the window's height, less what is above the block and what comes
//             after it (the action bar and the page's bottom padding when upright;
//             only the padding when sideways, where the bar is beside the table)
//   heroH, heroHalfW — the size of your seat under the table (0 when it isn't there)
// heroKey: anything that changes your seat's size (being dealt in): measure again.
// What comes after the block is remembered at its tallest for the current window
// size, so the table doesn't shift when the action bar swaps the buttons for a
// hand's result.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const SIDE_QUERY = '(orientation: landscape) and (max-height: 500px)';

export function useSideLayout() {
  const [side, setSide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(SIDE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(SIDE_QUERY);
    if (!mq) return undefined;
    const onChange = () => setSide(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return side;
}

const same = (a, b) => a.width === b.width && a.availH === b.availH && a.heroH === b.heroH && a.heroHalfW === b.heroHalfW;

export function useTableRoom({ side, active = true, heroKey = '' }) {
  const [room, setRoom] = useState({ width: 360, availH: Infinity, heroH: 0, heroHalfW: 0 });
  const areaEl = useRef(null);
  const blockEl = useRef(null);
  const heroEl = useRef(null);
  const afterMax = useRef({ key: '', after: 0 });
  const frame = useRef(0);

  const measure = useCallback(() => {
    const area = areaEl.current, block = blockEl.current;
    if (!area || !block || !area.clientWidth) return; // hidden tab
    const main = block.closest('main') ?? document.body;
    const b = block.getBoundingClientRect();
    const vh = window.innerHeight;
    let after;
    if (side) {
      // Beside the table nothing follows it in its column: only the page's padding.
      after = parseFloat(getComputedStyle(main).paddingBottom) || 0;
    } else {
      after = main.getBoundingClientRect().bottom - b.bottom;
    }
    const key = `${window.innerWidth}x${vh}:${side ? 1 : 0}`;
    if (afterMax.current.key !== key) afterMax.current = { key, after };
    else afterMax.current.after = Math.max(afterMax.current.after, after);
    const top = b.top + window.scrollY;
    const hero = heroEl.current;
    const next = {
      width: area.clientWidth,
      availH: Math.floor(vh - top - afterMax.current.after),
      heroH: hero ? Math.ceil(hero.offsetHeight) : 0,
      heroHalfW: hero ? Math.ceil(hero.offsetWidth / 2) : 0,
    };
    setRoom(r => (same(r, next) ? r : next));
  }, [side]);

  const schedule = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  }, [measure]);
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // One observer for the table area, your seat and the page's main column: any
  // change in their size measures again (on the next frame).
  const ro = useRef(null);
  const observe = useCallback((node) => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    // Measured right in the observer's callback (after layout, before paint): a
    // frame callback can wait a long time in a page that isn't in front.
    if (!ro.current) ro.current = new ResizeObserver(() => measureRef.current());
    ro.current.observe(node);
    const main = node.closest?.('main');
    if (main) ro.current.observe(main);
  }, []);
  const unobserve = (node) => { if (node) ro.current?.unobserve(node); };

  // Measure before paint when the layout mode changes or your seat changes shape
  // (heroKey: e.g. you're dealt in), and on window resizes.
  useLayoutEffect(() => { if (active) measure(); }, [active, measure, heroKey]);
  useEffect(() => {
    if (!active) return undefined;
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame.current);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, [active, schedule]);
  useEffect(() => () => ro.current?.disconnect(), []);

  const refFor = (box) => useCallback((node) => { // eslint-disable-line react-hooks/rules-of-hooks
    unobserve(box.current);
    box.current = node;
    if (node) { observe(node); measureRef.current(); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { room, areaRef: refFor(areaEl), blockRef: refFor(blockEl), heroRef: refFor(heroEl) };
}
