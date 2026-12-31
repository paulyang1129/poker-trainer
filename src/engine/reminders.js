// Due-spot reminders (second gap review #4): once a day, when review spots are
// due and reminders are on (Settings, off until turned on), the app shows a
// notification like "5 spots due". Pure: platform/reminders.js asks the
// browser and shows it.
import { dueItems } from './reviewQueue.js';
import { dayKey } from './dailyPractice.js';

// Not before this hour of the day (local time), so nothing pops up at night.
export const REMIND_FROM_HOUR = 9;
export const REMIND_UNTIL_HOUR = 22;

// The spots due today or earlier (chart-quiz misses are due too, but they
// open in Review; the notice counts what Deal due spots will deal).
export function dueSpotCount(queue, now) {
  return dueItems(queue, now).filter(it => it.kind === 'spot').length;
}

// Whether to show the reminder now. lastDay: the day (dayKey) one was last shown.
export function reminderDue({ enabled, queue, now, lastDay }) {
  if (!enabled) return false;
  const hour = new Date(now).getHours();
  if (hour < REMIND_FROM_HOUR || hour >= REMIND_UNTIL_HOUR) return false;
  if (lastDay === dayKey(now)) return false;
  return dueSpotCount(queue, now) > 0;
}

export function reminderText(count) {
  return {
    title: count === 1 ? '1 spot is due' : `${count} spots are due`,
    body: 'Your review queue has spots you missed before. A few minutes keeps them fresh.',
  };
}
