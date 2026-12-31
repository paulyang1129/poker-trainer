// The Settings sheet's choices for a component: redraws when one changes.
import { useSyncExternalStore } from 'react';
import { getSettings, subscribeSettings } from '../../ui/settings';

export default function useSettings() {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}
