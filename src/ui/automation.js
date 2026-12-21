// True in a browser driven by automation (Playwright sets navigator.webdriver).
// A few UI pauses and defaults that suit people (a held hand result, a 100 BB
// buy-in) would slow the end-to-end suite or change the stacks its tests were
// written for, so those keep their old behaviour there. Tests that want the
// new behaviour set the matching window.__POKER_TEST_OVERRIDES__ key.
export function isAutomatedBrowser() {
  return typeof navigator !== 'undefined' && !!navigator.webdriver;
}
