// End-to-end test hooks.
//
// Playwright specs and the scripts in scripts/ set window.__POKER_TEST_OVERRIDES__
// before the app loads, to force bot actions, deal fixed cards or shorten delays.
// This is the only place that reads it. It returns {} in production builds and
// anywhere there is no browser window (Node unit tests, a future native shell),
// so the game engine never depends on the page.
export function testOverrides() {
  if (!import.meta.env?.DEV) return {};
  if (typeof window === 'undefined') return {};
  return window.__POKER_TEST_OVERRIDES__ ?? {};
}
