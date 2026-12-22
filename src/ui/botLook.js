// How a bot looks at a friends table: the same emoji-in-a-ring avatars as the
// Bots tab. A bot seat's avatar id is 'bot-0' … 'bot-7' (engine/botBrain/friendBots.js).
export const BOT_LOOKS = [
  { emoji: '🦊', color: '#f97316' }, { emoji: '🐻', color: '#a16207' }, { emoji: '🦉', color: '#64748b' },
  { emoji: '🐺', color: '#6366f1' }, { emoji: '🦁', color: '#eab308' }, { emoji: '🐯', color: '#ea580c' },
  { emoji: '🐼', color: '#94a3b8' }, { emoji: '🐸', color: '#16a34a' },
];

export function botLook(avatarId) {
  const i = Number(String(avatarId || '').replace(/^bot-/, ''));
  return BOT_LOOKS[Number.isInteger(i) && i >= 0 ? i % BOT_LOOKS.length : 0];
}
