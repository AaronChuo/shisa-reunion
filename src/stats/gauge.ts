import type { Age } from '../content/age';

// Anonymous play statistics (ADR-0042). Events go through /gauge.js, the studio's counting kit that index.html loads,
// to the studio's self-hosted Umami (流域). No cookies and nothing that names a child or this device; only the
// production address is counted, and a browser driven by a program (the end-to-end tests) never is.
// A grown-up can turn it off in the grown-ups' settings; a browser that sends Global Privacy Control is never counted.

/** Umami's own switch, also set by opening the game once with ?notrack; its tracker reads it before every send */
const OFF_KEY = 'umami.disabled';

type AgeCode = Age | 'none';

/**
 * Every event the game records, and what it carries: ids rather than names, few fields, few values per field.
 * `support` (a grown-up opened the support page) is counted by the tracker itself, from the link's data-umami-event.
 */
export interface Events {
  /** The game opened; `installed`: from the home screen rather than a browser tab */
  app_open: { age: AgeCode; installed: boolean };
  /** The title screen's button: a new player's 開始 or a returning one's 繼續 */
  title_go: { as: 'new' | 'back' };
  /** A grown-up said who is playing: the first time asked, or changed in the grown-ups' settings */
  age_pick: { age: Age; when: 'first' | 'change' };
  /** The opening story closed on page `page`: to play at the end, or closed before */
  story_end: { how: 'play' | 'close'; page: number };
  /** A journey set off; `times`: journeys already finished in that zone */
  run_start: { zone: string; times: number };
  /** Arrived at a stop (1–5) of `blocks` blocks, after waiting `wait` for it to be built */
  stop_start: { zone: string; stop: number; age: AgeCode; blocks: number; wait: string };
  /** The road reached the friend; how long it took (in ranges) and what was tried on the way */
  stop_clear: StopData;
  /** Back to the map in the middle of a stop */
  stop_leave: StopData;
  /** The last stop cleared; `times` now finished in that zone, `opened` zones it opened */
  run_end: { zone: string; times: number; opened: number };
  /** A capsule came out of a machine, in round 1 (a shisa) or round 2 (a decoration) */
  capsule_get: { series: string; round: number; item: string };
  /** What became of it: the shisa sets out or waits, kept for later, or put straight into the house */
  capsule_keep: { how: 'set_out' | 'wait' | 'keep' | 'house' };
  /** A machine with all its shisa in went up to round 2 */
  machine_up: { series: string };
  /** Something went into 西薩的家 */
  house_put: { item: string };
  /** 念給我聽, on the card `on` */
  read_aloud: { on: string };
  /** The shisa reminded the child to rest after `min` minutes */
  rest_remind: { min: number };
  /** The sound effects or the music switched */
  audio_set: { what: 'sound' | 'music'; on: boolean };
  /** A backup code copied or saved as a file */
  backup_save: { how: 'copy' | 'file' };
  /** A backup put back on this device */
  backup_load: null;
  /** The progress on this device cleared to start over */
  start_over: null;
  /** A new version taken from the update notice */
  update_take: null;
}

export interface StopData {
  zone: string;
  stop: number;
  age: AgeCode;
  /** Time on the stop while the game was in view, as a range */
  took: string;
  moves: number;
  undos: number;
  resets: number;
  /** Hint shells spent (the first stage's demonstration is free and not counted) */
  hints: number;
  rerolls: number;
}

type Args<K extends keyof Events> = Events[K] extends null ? [] : [Events[K]];

interface Gauge {
  track(name: string, data?: object): void;
  view(path: string): void;
}

const gauge = (): Gauge | undefined => (globalThis as { gauge?: Gauge }).gauge;

/** The browser asks sites not to track it (Global Privacy Control) */
export function privacySignal(): boolean {
  try {
    return (globalThis.navigator as (Navigator & { globalPrivacyControl?: boolean }) | undefined)?.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

/** Whether the statistics are left on for this device (they are, until a grown-up or ?notrack turns them off) */
export function statsSwitch(): boolean {
  try {
    return !globalThis.localStorage?.getItem(OFF_KEY);
  } catch {
    return true;
  }
}

export function setStatsSwitch(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, '1');
  } catch {
    // Storage is off: nothing is remembered, and the tracker can't read it either
  }
}

export const statsAllowed = (): boolean => statsSwitch() && !privacySignal();

/** Records an event; does nothing when the statistics are off or the kit isn't there, and never throws */
export function track<K extends keyof Events>(name: K, ...[data]: Args<K>): void {
  if (!statsAllowed()) return;
  try {
    gauge()?.track(name, data ?? undefined);
  } catch {
    // Counting must never get in the way of playing
  }
}

/** Records a screen as a page view of its own (the game has one address) */
export function view(path: string): void {
  if (!statsAllowed()) return;
  try {
    gauge()?.view(path);
  } catch {
    // Counting must never get in the way of playing
  }
}

/**
 * Umami's tracker calls this before every send (data-before-send in index.html), its own sends included, such as the
 * support link's click: nothing goes out once the statistics are off.
 */
export function installStatsGate(): void {
  (globalThis as Record<string, unknown>).shisaStatsGate = (_type: string, payload: unknown) => (statsAllowed() ? payload : null);
}

/** Time on a stop as a range, so the dashboard counts a handful of ranges rather than every second */
export function tookRange(secs: number): string {
  if (secs < 30) return '0-30s';
  if (secs < 60) return '30-60s';
  if (secs < 120) return '1-2m';
  if (secs < 300) return '2-5m';
  if (secs < 600) return '5-10m';
  return '10m+';
}

/** How long a stop took to be built while the child waited, as a range */
export function waitRange(ms: number): string {
  if (ms < 300) return '0-0.3s';
  if (ms < 1000) return '0.3-1s';
  if (ms < 3000) return '1-3s';
  return '3s+';
}
