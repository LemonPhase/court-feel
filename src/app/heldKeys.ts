import { FX } from '../config';
import type { Intent, UserAction } from '../game/intent';

/** the keys a player can have been holding at a moment they come back to, in the order they are shown */
export const HELD_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', 'Mouse0', 'Mouse2', 'KeyE', 'KeyQ'] as const;
export type HeldKey = (typeof HELD_KEYS)[number];

const ACTION_KEYS: readonly [UserAction, HeldKey][] = [
  ['jump', 'Space'],
  ['attack', 'Mouse0'],
  ['block', 'Mouse2'],
  ['pass', 'KeyE'],
  ['toss', 'KeyQ'],
];

/** the keys behind an intent, a bit each in the order of `HELD_KEYS` (the replay keeps numbers) */
export function heldMask(i: Intent, autoSprint: boolean): number {
  // (a stick, or two keys together, counts as a key once it leans this far that way)
  const lean = FX.rewind.lean;
  const ahead = -i.moveX * Math.sin(i.yaw) - i.moveZ * Math.cos(i.yaw);
  const right = i.moveX * Math.cos(i.yaw) - i.moveZ * Math.sin(i.yaw);
  const on = new Set<HeldKey>();
  if (ahead > lean) on.add('KeyW');
  if (ahead < -lean) on.add('KeyS');
  if (right > lean) on.add('KeyD');
  if (right < -lean) on.add('KeyA');
  // (with auto sprint Shift walks: nobody has to hold it to run)
  if (on.size && i.sprint && !autoSprint) on.add('ShiftLeft');
  for (const [action, key] of ACTION_KEYS) if (i.held.includes(action)) on.add(key);
  return HELD_KEYS.reduce((mask, key, bit) => (on.has(key) ? mask | (1 << bit) : mask), 0);
}

export const heldKeys = (mask: number): HeldKey[] => HELD_KEYS.filter((_, bit) => mask & (1 << bit));

const STICK: readonly HeldKey[] = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft'];
const ARROWS: Record<string, string> = {
  '0,1': '↑',
  '1,1': '↗',
  '1,0': '→',
  '1,-1': '↘',
  '0,-1': '↓',
  '-1,-1': '↙',
  '-1,0': '←',
  '-1,1': '↖',
};

/** the same for thumbs: the direction keys are one stick (`label` null: the button's own name) */
export function onAPhone(keys: readonly HeldKey[]): { label: string | null; keys: HeldKey[] }[] {
  const has = (k: HeldKey) => Number(keys.includes(k));
  const stick = keys.filter((k) => STICK.includes(k));
  const arrow = ARROWS[`${has('KeyD') - has('KeyA')},${has('KeyW') - has('KeyS')}`] ?? '';
  return [
    ...(stick.length ? [{ label: `stick ${arrow}${has('ShiftLeft') ? ' out' : ''}`, keys: stick }] : []),
    ...keys.filter((k) => !STICK.includes(k)).map((k) => ({ label: null, keys: [k] })),
  ];
}
