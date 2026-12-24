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
import { sceneScaleOf } from '../../ui/sceneScale';

const SIDE_QUERY = '(orientation: landscape) and (max-height: 500px)';
// Computer screens (and tablets held sideways): wide and tall enough for the
// desktop layout, with the page up to 1600px wide, two-column screens and bigger
// tables. Keep in step with the same media query in index.css (.desk-*).
export const DESK_QUERY = '(min-width: 1024px) and (min-height: 600px)';

function useMedia(query) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const onChange = () => setOn(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [query]);
  return on;
}

export function useSideLayout() {
  return useMedia(SIDE_QUERY);
}

export function useDesktop() {
  return useMedia(DESK_QUERY);
}

// How much larger a table scene (table, seats, chips, cards, your seat) is drawn on
// a computer screen: the whole scene at once (SceneScale), so everything keeps the
// phone's proportions. Short windows (the short-screen layout, max-height 780px)
// stay at 1 so the table still fits without scrolling. 1 on phones.
export const DESK_SCALES = [
  { minH: 1050, scale: 1.4 },
  { minH: 900, scale: 1.3 },
  { minH: 781, scale: 1.15 },
];
export function useDeskScale() {
  const xl = useMedia(`${DESK_QUERY} and (min-height: ${DESK_SCALES[0].minH}px)`);
  const lg = useMedia(`${DESK_QUERY} and (min-height: ${DESK_SCALES[1].minH}px)`);
  const md = useMedia(`${DESK_QUERY} and (min-height: ${DESK_SCALES[2].minH}px)`);
  return xl ? DESK_SCALES[0].scale : lg ? DESK_SCALES[1].scale : md ? DESK_SCALES[2].scale : 1;
}

// A computer screen with room for a taller Trainer table (and the story beside it).
export function useTallDesktop() {
  return useMedia(`${DESK_QUERY} and (min-height: 860px)`);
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
      // What follows the table on the page (the action bar, the page's padding).
      // Inside a scaled scene (SceneScale) it's measured from the scene's outer box,
      // whose height follows the scene a moment later: measured from the block, a
      // table that just shrank or grew would count the gap or the overlap too.
      const box = block.closest('[data-testid="scene-scale"]') ?? block;
      after = main.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    }
    const key = `${window.innerWidth}x${vh}:${side ? 1 : 0}`;
    if (afterMax.current.key !== key) afterMax.current = { key, after };
    else afterMax.current.after = Math.max(afterMax.current.after, after);
    const top = b.top + window.scrollY;
    const hero = heroEl.current;
    // Inside a scaled scene (SceneScale) the height left on screen is in screen
    // pixels; the layout works in the scene's own (unscaled) pixels.
    const scale = sceneScaleOf(block);
    const next = {
      width: area.clientWidth,
      availH: Math.floor((vh - top - afterMax.current.after) / scale),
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
