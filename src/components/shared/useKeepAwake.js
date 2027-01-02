// Keeps the screen on while on (a hand is being played), in the app only
// (ui/wakeLock.js; the website is unchanged).
import { useEffect } from 'react';
import { isNativeApp } from '../../platform/native.js';
import { keepAwake } from '../../ui/wakeLock.js';

export default function useKeepAwake(on) {
  useEffect(() => (isNativeApp() ? keepAwake(on) : undefined), [on]);
}
