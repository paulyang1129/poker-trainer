// Bot personalities as dials instead of one fixed script.
//
// Each style is a *center* in trait space. A new bot draws its own traits
// around that center, so two LAGs at the table don't play identically. During a
// session the bot's mood (tilt) and stack depth shift the dials it actually
// plays with (effectiveTraits).

import { clamp, gauss } from './rng.js';
import { levelById, shiftTrait } from '../botLevels.js';

// Trait meanings (0..1 unless noted):
//   vpip       share of hands it wants to play (about its voluntarily-put-in rate)
//   pfr        share of the hands it plays that it raises rather than limps/calls
//   threeBet   appetite for 3-bets and 4-bets
//   aggression postflop: betting and raising instead of checking and calling
//   bluff      willingness to bet or raise without a strong hand
//   sticky     reluctance to fold once it has chips in
//   trap       slowplaying strong hands
//   sizing     -1 small bets .. +1 big bets
//   sizeTell   how much its bet size leaks its hand (small with medium, big with monsters)
//   adapt      how much it uses what it has seen of its opponents
//   discipline resistance to tilt
//   noise      how often it makes an "off" choice a person might make
export const ARCHETYPES = {
  gto:            { vpip: 0.25, pfr: 0.82, threeBet: 0.55, aggression: 0.60, bluff: 0.45, sticky: 0.45, trap: 0.22, sizing:  0.0, sizeTell: 0.0, adapt: 0.85, discipline: 0.85, noise: 0.06 },
  callingStation: { vpip: 0.46, pfr: 0.28, threeBet: 0.10, aggression: 0.22, bluff: 0.06, sticky: 0.90, trap: 0.35, sizing: -0.4, sizeTell: 0.8, adapt: 0.05, discipline: 0.70, noise: 0.10 },
  nit:            { vpip: 0.14, pfr: 0.80, threeBet: 0.30, aggression: 0.45, bluff: 0.10, sticky: 0.20, trap: 0.40, sizing:  0.0, sizeTell: 0.3, adapt: 0.30, discipline: 0.85, noise: 0.05 },
  maniac:         { vpip: 0.58, pfr: 0.92, threeBet: 0.95, aggression: 0.92, bluff: 0.88, sticky: 0.62, trap: 0.06, sizing:  0.8, sizeTell: 0.1, adapt: 0.20, discipline: 0.40, noise: 0.14 },
  lag:            { vpip: 0.33, pfr: 0.88, threeBet: 0.80, aggression: 0.78, bluff: 0.65, sticky: 0.50, trap: 0.18, sizing:  0.3, sizeTell: 0.0, adapt: 0.70, discipline: 0.60, noise: 0.08 },
  // Plays like a solid regular until a bad loss, then falls apart for a while.
  tilting:        { vpip: 0.26, pfr: 0.78, threeBet: 0.50, aggression: 0.58, bluff: 0.42, sticky: 0.50, trap: 0.20, sizing:  0.1, sizeTell: 0.2, adapt: 0.40, discipline: 0.12, noise: 0.10 },
};

const TRAIT_KEYS = Object.keys(ARCHETYPES.gto);
const SIGNED = new Set(['sizing']);

// A bot's own traits. With no style named, the bot is a blend: mostly one
// kind of player with some of another (say a solid regular with a sticky
// streak), then its own variation on top. A named style is only used by tests
// and by the end-to-end test hook that pins a bot's play.
//
// levelId (optional, see ../botLevels.js) picks the table's difficulty: which
// player types the blend draws from and how the traits are shifted (weaker
// levels make more careless choices and pay less attention to you). Without
// it, a blend uses the default mix (the Regulars level) with no shift.
export function createProfile(styleId, rng = Math.random, levelId = null) {
  const level = levelId ? levelById(levelId) : null;
  const center = ARCHETYPES[styleId] ? ARCHETYPES[styleId] : blendCenter(rng, level?.mix);
  const traits = {};
  for (const k of TRAIT_KEYS) {
    const sd = k === 'vpip' ? 0.03 : k === 'noise' ? 0.015 : 0.06;
    let v = center[k] + gauss(rng, sd);
    if (level) v = shiftTrait(v, level.shift[k]);
    traits[k] = SIGNED.has(k) ? clamp(v, -1, 1) : clamp(v, 0.01, 0.99);
  }
  return {
    styleId: ARCHETYPES[styleId] ? styleId : 'blend', blendOf: center.blendOf || { [styleId]: 1 }, traits,
    ...(level ? { levelId: level.id } : {}),
  };
}

// How common each kind of player is when blending (a regular is most likely;
// maniacs are rare, as at a real table). A level passes its own mix.
const BLEND_WEIGHTS = { gto: 0.3, lag: 0.18, nit: 0.17, callingStation: 0.17, tilting: 0.1, maniac: 0.08 };

function pickArchetype(rng, weights, exclude) {
  const ids = Object.keys(weights).filter(id => id !== exclude && ARCHETYPES[id] && weights[id] > 0);
  const total = ids.reduce((t, id) => t + weights[id], 0);
  let r = rng() * total;
  for (const id of ids) { r -= weights[id]; if (r < 0) return id; }
  return ids[ids.length - 1];
}

export function blendCenter(rng = Math.random, weights = BLEND_WEIGHTS) {
  const a = pickArchetype(rng, weights), b = pickArchetype(rng, weights, a) ?? a;
  const w = 0.55 + 0.4 * rng();          // 55–95% of the main type
  const out = {};
  for (const k of TRAIT_KEYS) out[k] = w * ARCHETYPES[a][k] + (1 - w) * ARCHETYPES[b][k];
  out.blendOf = a === b ? { [a]: 1 } : { [a]: +w.toFixed(2), [b]: +(1 - w).toFixed(2) };
  return out;
}

export function createMood() {
  return { tilt: 0, handsPlayed: 0, lastBigLoss: null };
}

// After each hand: big losses and bad beats raise tilt (less for disciplined
// bots), and tilt fades over the next hands. A big win calms a bot down.
// result: { net, stackBefore, bigBlind, lostAsFavorite }
export function updateMood(mood, traits, result) {
  const m = { ...mood, handsPlayed: (mood.handsPlayed || 0) + 1 };
  const bb = result.bigBlind || 1000;
  const lossBB = Math.max(0, -result.net) / bb;
  const lossShare = result.stackBefore > 0 ? Math.max(0, -result.net) / result.stackBefore : 0;
  const decay = 0.72 + 0.22 * traits.discipline;
  m.tilt = (m.tilt || 0) * decay;
  let hit = 0;
  if (lossBB >= 25 || lossShare >= 0.3) hit += 0.35 + Math.min(0.35, lossBB / 150);
  if (result.lostAsFavorite) hit += 0.3;
  if (hit > 0) {
    m.tilt += hit * (1 - traits.discipline) * 1.25;
    m.lastBigLoss = m.handsPlayed;
  }
  if (result.net / bb >= 30) m.tilt *= 0.5;
  m.tilt = clamp(m.tilt, 0, 1);
  return m;
}

// The dials the bot plays with right now.
export function effectiveTraits(traits, mood = {}, stackBB = 100) {
  const t = mood.tilt || 0;
  const e = { ...traits };
  e.vpip       = clamp(traits.vpip + 0.30 * t, 0.05, 0.9);
  e.pfr        = clamp(traits.pfr + 0.10 * t, 0.05, 0.99);
  e.threeBet   = clamp(traits.threeBet + 0.35 * t, 0, 1);
  e.aggression = clamp(traits.aggression + 0.30 * t, 0, 1);
  e.bluff      = clamp(traits.bluff + 0.40 * t, 0, 1);
  e.sticky     = clamp(traits.sticky + 0.30 * t, 0, 1);
  e.trap       = clamp(traits.trap - 0.15 * t, 0, 1);
  e.sizing     = clamp(traits.sizing + 0.5 * t, -1, 1);
  e.adapt      = clamp(traits.adapt * (1 - 0.6 * t), 0, 1);
  e.noise      = clamp(traits.noise + 0.08 * t, 0, 0.4);
  e.tilt       = t;
  // Short stacks: switch to push-or-fold before the flop.
  e.pushFold   = stackBB <= 13;
  return e;
}
