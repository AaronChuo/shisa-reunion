import { type GameState, getState, type Run, type Screen, useGame } from '../state/store';
import { installStatsGate, type StopData, tookRange, track, view } from './gauge';

// The game's side of the statistics (ADR-0042): which screen is up, and a tally of the stop being played for its
// stop_clear or stop_leave. Kept out of the store: it changes all the time and is never saved.

type Count = 'moves' | 'undos' | 'resets' | 'hints' | 'rerolls';

interface Tally {
  key: string;
  counts: Record<Count, number>;
  /** Time on the stop so far, and since when it has been running (null while paused) */
  ms: number;
  since: number | null;
}

/** Replaceable in tests */
export const clock = { now: (): number => performance.now() };

let tally: Tally | null = null;

const hidden = (): boolean => typeof document !== 'undefined' && document.hidden;

/** The tally of the run's current stop; a fresh one once it is another stop (a reroll keeps the same stop) */
function tallyOf(r: Run): Tally {
  const key = `${r.seed}:${r.si}`;
  if (tally?.key !== key) tally = { key, counts: { moves: 0, undos: 0, resets: 0, hints: 0, rerolls: 0 }, ms: 0, since: null };
  return tally;
}

function pause(): void {
  if (tally?.since == null) return;
  tally.ms += clock.now() - tally.since;
  tally.since = null;
}

/** The stop is on screen: its clock runs while the game is in view */
export function onStop(r: Run): void {
  const t = tallyOf(r);
  if (t.since === null && !hidden()) t.since = clock.now();
}

export function countOnStop(r: Run, what: Count): void {
  tallyOf(r).counts[what] += 1;
}

function stopData(r: Run): StopData {
  const t = tallyOf(r);
  pause();
  return { zone: r.zone, stop: r.si + 1, age: getState().progress.age ?? 'none', took: tookRange(t.ms / 1000), ...t.counts };
}

/** The road reached the friend */
export function stopCleared(r: Run): void {
  track('stop_clear', stopData(r));
  tally = null;
}

/** Back to the map in the middle of a stop; the tally waits, paused, in case the child comes back to the same stop */
export function stopLeft(r: Run): void {
  track('stop_leave', stopData(r));
}

const PATHS: Record<Screen, string> = { title: '/title', home: '/map', play: '/play', gacha: '/gacha', dex: '/dex', house: '/house' };

/** The screen as a page of its own, the opening story over any screen */
export const pathOf = (s: Pick<GameState, 'ui'>): string => (s.ui.story ? '/story' : PATHS[s.ui.screen]);

const installed = (): boolean => {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
};

/** Once a page load, even when the app mounts twice (StrictMode in development) */
let opened = false;
let shown = '';

/** Mount once: counts the game opening and each screen shown, and stops a stop's clock while the game is out of view */
export function installStats(): () => void {
  installStatsGate();
  if (!opened) {
    opened = true;
    track('app_open', { age: getState().progress.age ?? 'none', installed: installed() });
  }
  const show = (s: GameState) => {
    const path = pathOf(s);
    if (path === shown) return;
    shown = path;
    view(path);
  };
  show(getState());
  const unsubscribe = useGame.subscribe(show);
  const onVisibility = () => {
    const { ui, progress } = getState();
    if (document.hidden) pause();
    else if (ui.screen === 'play' && progress.run?.phase === 'play') onStop(progress.run);
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
