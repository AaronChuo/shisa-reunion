import { sfx } from '../audio/sfx';
import { hasRecording, speak, stopSpeakingIf } from '../audio/speech';
import { ageOf, handOut } from '../content/age';
import { drawDecor, isDecor, leftIn, priceOf, readyToGoUp, roundOf, upgradeSeen } from '../content/decor';
import { coachLine, GATE_OPENS, LIFT_FIRST, lastStopLine, PICKED, putLine, stopLine, TIDE_RISES, TIDE_TOO_HIGH } from '../content/hints';
import { cardsEarned, type PlaceId, placeSeen } from '../content/places';
import { drawFromSeries, pairWith, type Series, VARIANT_BY_ID } from '../content/shisa';
import type { IntroKey } from '../content/text';
import { learnedFor, openFor, planRun, STAGES, stageCfg, ZONES, zoneStars } from '../content/zones';
import { canLift, DEFS, findRoute, fits, type Grid, makeGrid, type PathStep, type PieceType, placeKey, solve, stable, waterAt } from '../engine';
import { type DexTab, getState, markTitleSeen, mut, type Run, type Screen } from '../state/store';
import { track, waitRange } from '../stats/gauge';
import { countOnStop, onStop, stopCleared, stopLeft } from '../stats/play';
import { restBetweenStops } from './family';
import { generateLevel, prepareLevel } from './generator';
import { putInHouse } from './house';

/** Each stop has its own seed; a reroll moves to another one. The road picked does not change the level. */
const stageSeed = (r: Run, si: number, rerolls: number): number => r.seed + si * 1009 + rerolls * 7919;

const run = (): Run => {
  const r = getState().progress.run;
  if (!r) throw new Error('no active run');
  return r;
};

export function gridNow(moves?: number): Grid {
  const r = run();
  if (!r.level) throw new Error('no level');
  return makeGrid(r.level, r.placed, moves ?? r.moves);
}

const heroName = () => VARIANT_BY_ID[getState().progress.pair[0]].name;
const goalName = () => VARIANT_BY_ID[getState().progress.pair[1]].name;

// ---------- speech bubble ----------
let bubbleTimer: ReturnType<typeof setTimeout> | undefined;
/** The shisa saying what is in the bubble, so hush can stop it */
let voice = -1;
/** What the shisa has said aloud at this stop: a line is said once a stop, then only shows */
const saidHere = new Set<string>();

/**
 * Shows a line in the speech bubble, gone after `ms` (0 keeps it), and has the shisa say it with the sound effects on,
 * if the line is recorded (ADR-0041). Each line is said once a stop, except a hint the player asked for (`again`).
 */
export function say(text: string, ms = 1900, again = false): void {
  mut((s) => {
    s.ui.bubble = { text, n: (s.ui.bubble?.n ?? 0) + 1 };
  });
  if (getState().progress.sound && hasRecording(text, 'shisa') && (again || !saidHere.has(text))) {
    saidHere.add(text);
    voice = speak(text, undefined, 'shisa');
  }
  clearTimeout(bubbleTimer);
  if (ms)
    bubbleTimer = setTimeout(
      () =>
        mut((s) => {
          s.ui.bubble = null;
        }),
      ms,
    );
}
export function hush(): void {
  clearTimeout(bubbleTimer);
  stopSpeakingIf(voice);
  mut((s) => {
    s.ui.bubble = null;
  });
}

// ---------- navigation ----------
export function go(screen: Screen): void {
  if (screen === 'home') {
    goHome();
    return;
  }
  mut((s) => {
    s.ui.screen = screen;
    s.ui.modal = null;
    if (screen === 'gacha') {
      s.ui.pull = 'idle';
      s.ui.coins = 0;
    }
  });
  if (screen === 'gacha') maybeUpgrade();
}

export function goHome(): void {
  const { ui, progress } = getState();
  const r = progress.run;
  if (ui.screen === 'play' && r?.phase === 'play' && r.level && !ui.busy) stopLeft(r);
  hush();
  mut((s) => {
    Object.assign(s.ui, { screen: 'home', modal: null, busy: false, walking: null, cheer: false, sel: -1, hint: null });
  });
}

export function setDexTab(tab: DexTab): void {
  mut((s) => {
    s.ui.dexTab = tab;
  });
}

export function closeModal(): void {
  mut((s) => {
    s.ui.modal = null;
  });
}

export function toggleSound(): void {
  mut((s) => {
    s.progress.sound = !s.progress.sound;
  });
  const on = getState().progress.sound;
  track('audio_set', { what: 'sound', on });
  if (on) setTimeout(() => sfx.hello(), 60);
}

export function toggleMusic(): void {
  mut((s) => {
    s.progress.music = !s.progress.music;
  });
  track('audio_set', { what: 'music', on: getState().progress.music });
}

export function openAudioSettings(): void {
  mut((s) => {
    s.ui.modal = { kind: 'audio' };
  });
}

// ---------- runs ----------
export function requestRun(zi: number): void {
  const r = getState().progress.run;
  if (!r || r.phase === 'done') startRun(zi);
  else if (r.zi === zi) resumeRun();
  else
    mut((s) => {
      s.ui.modal = { kind: 'confirmRun', zi };
    });
}

export function startRun(zi: number): void {
  const seed = Math.floor(Math.random() * 1e9);
  track('run_start', { zone: ZONES[zi].id, times: getState().progress.clears[ZONES[zi].id] ?? 0 });
  mut((s) => {
    s.progress.run = {
      zone: ZONES[zi].id,
      zi,
      si: 0,
      seed,
      plan: planRun(zi, learnedFor(zi, s.progress.clears), seed),
      level: null,
      placed: [],
      moves: 0,
      hist: [],
      orient: [],
      // Handed out once the first stop is built (see buildStage)
      shell: 0,
      conch: 0,
      earned: 0,
      rerolls: 0,
      phase: 'play',
    };
    s.ui.modal = null;
  });
  void buildStage();
}

export function resumeRun(): void {
  const r = getState().progress.run;
  if (!r) return;
  if (r.phase === 'play' && r.level) enterStage();
  else if (r.phase === 'branch' || r.phase === 'choose') nextStop();
  else void buildStage();
}

async function buildStage(): Promise<void> {
  const r = run();
  const cfg = stageCfg(r.zi, r.si, r.plan[r.si] ?? []);
  hush();
  mut((s) => {
    Object.assign(s.ui, { busy: true, screen: 'play', walking: null, picked: [], cheer: false, heroAt: null, hint: null, sel: -1 });
  });
  const loading = setTimeout(
    () =>
      mut((s) => {
        s.ui.modal = { kind: 'loading' };
      }),
    180,
  );
  const asked = performance.now();
  const lv = await generateLevel(cfg, stageSeed(r, r.si, r.rerolls));
  clearTimeout(loading);
  // Arriving at a stop, not rerolling it
  if (r.rerolls === 0) {
    const age = getState().progress.age ?? 'none';
    track('stop_start', { zone: r.zone, stop: r.si + 1, age, blocks: lv.inv.length, wait: waitRange(performance.now() - asked) });
  }
  mut((s) => {
    const cur = s.progress.run;
    if (!cur) return;
    Object.assign(cur, { level: lv, placed: [], moves: 0, hist: [], phase: 'play', orient: lv.inv.map(() => 0) });
    // Arriving at a stop, rather than rerolling it, hands out hint shells and rerolls by who is playing
    if (cur.rerolls === 0) Object.assign(cur, handOut(ageOf(s.progress.age), cur.si, lv.inv.length, zoneStars(ZONES[cur.zi])));
  });
  enterStage();
}

function enterStage(): void {
  saidHere.clear();
  onStop(run());
  mut((s) => {
    Object.assign(s.ui, {
      screen: 'play',
      modal: null,
      sel: -1,
      hint: null,
      busy: false,
      justPlaced: -1,
      walking: null,
      picked: [],
      heroAt: null,
      cheer: false,
      coach: !s.progress.seen.includes('coach'),
    });
  });
  showNextIntro();
}

function introQueue(): IntroKey[] {
  const lv = run().level;
  const seen = getState().progress.seen;
  if (!lv) return [];
  const q: IntroKey[] = [];
  for (const t of new Set(lv.inv)) if (!seen.includes(t)) q.push(t);
  if (lv.urchin.length && !seen.includes('urchin')) q.push('urchin');
  if (lv.tide && !seen.includes('tide')) q.push('tide');
  if (lv.gate && !seen.includes('gate')) q.push('gate');
  if (lv.stars.length && !seen.includes('star')) q.push('star');
  return q;
}

/** The journey (by its seed) whose arrival postcard has been shown, so reading it doesn't bring it back */
let greeted: number | null = null;

function showNextIntro(): void {
  // Arriving somewhere new: its first postcard comes first, once a journey, until a stop there is cleared
  const r0 = run();
  if (r0.si === 0 && greeted !== r0.seed && !getState().progress.seen.includes(placeSeen(r0.zone as PlaceId))) {
    greeted = r0.seed;
    openPlace(r0.zone as PlaceId, null, 0);
    return;
  }
  const q = introQueue();
  if (q.length) {
    mut((s) => {
      s.ui.modal = { kind: 'intro', key: q[0] };
    });
    return;
  }
  closeModal();
  const r = run();
  const stars = r.level?.stars.length ?? 0;
  if (getState().ui.coach) {
    // The very first stage shows a finger dragging the right block to the right spot
    hint(true);
    say(coachLine(heroName(), goalName(), stars), 0);
  } else if (r.si === STAGES - 1) say(lastStopLine(ZONES[r.zi].boss.name, stars), stars ? 2600 : 2000);
  else say(stopLine(r.level?.inv.length ?? 0, stars), stars ? 2400 : 1600);
}

export function ackIntro(key: IntroKey): void {
  mut((s) => {
    s.progress.seen.push(key);
  });
  showNextIntro();
}

// ---------- playing ----------
function pushHist(r: Run): void {
  r.hist.push({ placed: r.placed.map((p) => ({ ...p })), moves: r.moves });
  if (r.hist.length > 40) r.hist.shift();
}

export function selectCard(k: number): void {
  mut((s) => {
    s.ui.sel = s.ui.sel === k ? -1 : k;
  });
  if (getState().ui.sel >= 0) say(PICKED);
}

export function clearSelection(): void {
  mut((s) => {
    s.ui.sel = -1;
  });
}

export function rotate(k: number): void {
  if (getState().ui.busy) return;
  mut((s) => {
    const r = s.progress.run;
    if (!r?.level) return;
    r.orient[k] = (r.orient[k] + 1) % DEFS[r.level.inv[k]].orients.length;
    if (s.ui.hint?.type === 'put' && s.ui.hint.k === k) s.ui.hint = null;
  });
  sfx.rotate();
}

export function shake(target: string): void {
  mut((s) => {
    s.ui.shake = { target, n: (s.ui.shake?.n ?? 0) + 1 };
  });
}

/** Takes a placed piece off the board because the player started dragging it */
export function liftForDrag(idx: number): void {
  mut((s) => {
    const r = s.progress.run;
    if (!r) return;
    pushHist(r);
    r.placed.splice(idx, 1);
    s.ui.justPlaced = -1;
    s.ui.hint = null;
    s.ui.sel = -1;
  });
  sfx.lift();
}

/** A tap on a placed piece sends it back to the tray */
export function returnToTray(idx: number): void {
  mut((s) => {
    const r = s.progress.run;
    if (!r) return;
    pushHist(r);
    const [p] = r.placed.splice(idx, 1);
    r.orient[p.k] = p.o;
    s.ui.justPlaced = -1;
    s.ui.hint = null;
  });
  sfx.lift();
  checkWin();
}

export function canLiftPiece(idx: number): boolean {
  const r = run();
  return !!r.level && canLift(r.level, r.placed, idx);
}

export function place(k: number, t: PieceType, o: number, x: number, y: number, push: boolean): void {
  const before = gridNow();
  mut((s) => {
    const r = s.progress.run;
    if (!r) return;
    if (push) pushHist(r);
    r.placed.push({ t, o, x, y, k });
    r.moves += 1;
    r.orient[k] = o;
    Object.assign(s.ui, { justPlaced: r.placed.length - 1, sel: -1, hint: null });
    if (s.ui.coach) {
      s.ui.coach = false;
      s.progress.seen.push('coach');
    }
  });
  countOnStop(run(), 'moves');
  hush();
  sfx.place(y);
  const after = gridNow();
  if (after.gateOpen && !before.gateOpen) {
    sfx.gate();
    say(GATE_OPENS, 1500);
  }
  if (after.water > before.water) {
    sfx.tide();
    say(TIDE_RISES, 1500);
  }
  checkWin();
}

export function bad(text: string): void {
  sfx.bad();
  say(text);
}

export function undo(): void {
  const st = getState();
  if (st.ui.busy || !st.progress.run?.hist.length) return;
  mut((s) => {
    const r = s.progress.run;
    const h = r?.hist.pop();
    if (!r || !h) return;
    r.placed = h.placed;
    r.moves = h.moves;
    Object.assign(s.ui, { hint: null, justPlaced: -1, sel: -1 });
  });
  countOnStop(run(), 'undos');
  sfx.lift();
}

export function reset(): void {
  const st = getState();
  const r0 = st.progress.run;
  if (st.ui.busy || !r0 || (!r0.placed.length && !r0.moves)) return;
  mut((s) => {
    const r = s.progress.run;
    if (!r) return;
    pushHist(r);
    r.placed = [];
    r.moves = 0;
    Object.assign(s.ui, { hint: null, justPlaced: -1, sel: -1 });
  });
  countOnStop(run(), 'resets');
  sfx.lift();
}

function checkWin(): void {
  const r = run();
  if (!r.level) return;
  const path = findRoute(gridNow(), r.level.hero, r.level.goal, r.level.stars);
  if (!path) return;
  mut((s) => {
    s.ui.busy = true;
  });
  hush();
  setTimeout(
    () =>
      mut((s) => {
        s.ui.walking = path as PathStep[];
      }),
    380,
  );
}

/** Called by the board as the hero scoops up a star sand on the way */
export function pickStar(i: number): void {
  mut((s) => {
    if (!s.ui.picked.includes(i)) s.ui.picked.push(i);
  });
  sfx.star();
}

/** Called by the board once the hero has walked over to the goal */
export function walkDone(at: { x: number; y: number; flip: boolean }): void {
  mut((s) => {
    s.ui.walking = null;
    s.ui.heroAt = at;
    s.ui.cheer = true;
  });
  sfx.win();
  setTimeout(onWin, 800);
}

function onWin(): void {
  stopCleared(run());
  const last = run().si === STAGES - 1;
  mut((s) => {
    const cur = s.progress.run;
    if (!cur) return;
    s.progress.tokens += 1;
    cur.earned += 1;
    cur.phase = last ? 'done' : 'branch';
    // The first stop cleared in a zone puts its first postcard in the collection
    const first = !s.progress.seen.includes(placeSeen(cur.zone as PlaceId));
    if (first) s.progress.seen.push(placeSeen(cur.zone as PlaceId));
    if (last) {
      s.progress.clears[cur.zone] = (s.progress.clears[cur.zone] ?? 0) + 1;
      const was = s.progress.open;
      cur.opened = openFor(s.progress.clears).filter((id) => !was.includes(id));
      s.progress.open = ZONES.map((Z) => Z.id).filter((id) => was.includes(id) || cur.opened?.includes(id));
    }
    s.ui.modal = { kind: 'win', last, card: first ? 0 : null };
  });
  // The next stop is built while the coin shows and the next-stop card is read
  if (!last) {
    const r = run();
    prepareLevel(stageCfg(r.zi, r.si + 1, r.plan[r.si + 1] ?? []), stageSeed(r, r.si + 1, 0));
  }
  sfx.coin();
}

export function afterWin(): void {
  if (run().phase === 'done') finishRun();
  // A long while of play rests here, between stops, rather than in the middle of building a road
  else if (!restBetweenStops()) nextStop();
}

/** Sets off for the next stop, which was already being built while the coin showed */
export function nextStop(): void {
  sfx.hello();
  mut((s) => {
    const r = s.progress.run;
    if (!r) return;
    if (r.phase === 'branch') {
      r.si += 1;
      r.phase = 'choose';
    }
    r.rerolls = 0;
    s.ui.modal = null;
  });
  void buildStage();
}

function finishRun(): void {
  const r = run();
  const unlocked = (r.opened ?? []).map((id) => ZONES.findIndex((Z) => Z.id === id)).filter((i) => i >= 0);
  // The zone's second and third journeys each bring one more of its postcards
  const times = getState().progress.clears[r.zone] ?? 0;
  track('run_end', { zone: r.zone, times, opened: unlocked.length });
  const card = times === 2 || times === 3 ? times - 1 : null;
  mut((s) => {
    s.progress.run = null;
    s.ui.busy = false;
    s.ui.modal = { kind: 'done', zi: r.zi, earned: r.earned, unlocked, card };
  });
}

// ---------- hint & reroll ----------
let solCache: { level: unknown; sols: ReturnType<typeof solve>['sols'] } | null = null;

/** Shows the next step of a solution. `free` is the first-level demonstration, which costs no hint shell. */
export function hint(free = false): void {
  const st = getState();
  const r = st.progress.run;
  if (st.ui.busy || !r?.level || (!free && r.shell <= 0)) return;
  const cost = free ? 0 : 1;
  const lv = r.level;
  if (solCache?.level !== lv) solCache = { level: lv, sols: solve(lv, 60).sols };
  const sols = solCache.sols;
  if (!sols.length) return;
  const have = r.placed.map(placeKey);
  let best = sols[0];
  let bestN = -1;
  for (const sol of sols) {
    const keys = new Set(sol.map(placeKey));
    const n = have.filter((k) => keys.has(k)).length;
    if (n > bestN) {
      bestN = n;
      best = sol;
    }
  }
  const want = new Set(best.map(placeKey));
  const wrong = r.placed.map((_, i) => i).filter((i) => !want.has(have[i]));
  if (lv.tide && !wrong.length && waterAt(lv, r.moves + best.length - bestN) > waterAt(lv, best.length)) {
    say(TIDE_TOO_HIGH, 3000, true);
    return;
  }
  if (wrong.length) {
    const pi = wrong.find((i) => canLift(lv, r.placed, i)) ?? wrong[0];
    mut((s) => {
      if (s.progress.run) s.progress.run.shell -= cost;
      s.ui.hint = { type: 'lift', pi };
    });
    if (cost) countOnStop(r, 'hints');
    say(LIFT_FIRST, 2400, true);
    return;
  }
  const g = gridNow();
  const haveSet = new Set(have);
  const miss = best.filter((p) => !haveSet.has(placeKey(p)));
  const p = miss.find((q) => fits(g, q.t, q.o, q.x, q.y) && (q.y === 0 || !fits(g, q.t, q.o, q.x, q.y - 1)) && stable(g, q.t, q.o, q.x, q.y)) ?? miss[0];
  if (!p) return;
  const k = lv.inv.findIndex((t, i) => t === p.t && !r.placed.some((q) => q.k === i));
  mut((s) => {
    const cur = s.progress.run;
    if (!cur) return;
    cur.shell -= cost;
    if (k >= 0) cur.orient[k] = p.o;
    s.ui.hint = { type: 'put', p, k };
  });
  if (cost) countOnStop(r, 'hints');
  say(putLine(p.t), 2600, true);
}

export function reroll(): void {
  const st = getState();
  const conch = st.progress.run?.conch;
  if (st.ui.busy || conch === undefined || (conch !== null && conch <= 0)) return;
  mut((s) => {
    const r = s.progress.run;
    if (!r) return;
    if (r.conch !== null) r.conch -= 1;
    r.rerolls += 1;
  });
  countOnStop(run(), 'rerolls');
  sfx.pop();
  void buildStage();
}

// ---------- gacha & collection ----------
/** The machine on screen: what is left in it and what a capsule costs */
function machine() {
  const { progress: p, ui } = getState();
  return { series: ui.gseries, left: leftIn(ui.gseries, p), price: priceOf(ui.gseries, p, p.age) };
}

/**
 * A coin goes into the slot; once the capsule's price is in (one coin, or two in round 2 for children 6 and up), the
 * crank unlocks. The coins are only spent when a capsule actually comes out.
 */
export function insertCoin(): boolean {
  const st = getState();
  const { left, price } = machine();
  if (st.ui.pull !== 'idle' || st.progress.tokens < price || !left) return false;
  mut((s) => {
    s.ui.coins = Math.min(s.ui.coins + 1, price);
    if (s.ui.coins >= price) s.ui.pull = 'ready';
  });
  sfx.coinIn();
  return true;
}

/** The main button turns the crank by itself, for children who can't turn it yet */
export function autoTurn(): void {
  if (getState().ui.pull !== 'ready') return;
  mut((s) => {
    s.ui.spin += 1;
  });
}

/**
 * A full turn of the crank: a shisa in round 1, a decoration in round 2, drawn by the fair rule (never a repeat, rare
 * ones less often), and the capsule that physically fell out carries it. Returns its id, or null when no coin is in.
 */
export function releaseCapsule(color: string): string | null {
  const st = getState();
  const { series, price } = machine();
  const { owned, decor, tokens } = st.progress;
  if (st.ui.pull !== 'ready' || tokens < price) return null;
  const round = roundOf(series, st.progress);
  const got = round === 1 ? drawFromSeries(series, owned)?.id : drawDecor(series, decor)?.id;
  if (!got) return null;
  track('capsule_get', { series, round, item: got });
  mut((s) => {
    s.progress.tokens -= price;
    if (isDecor(got)) s.progress.decor.push(got);
    else s.progress.owned.push(got);
    s.ui.pull = 'drop';
    s.ui.coins = 0;
    s.ui.pulled = got;
    s.ui.capColor = color;
  });
  sfx.crank();
  return got;
}

/** The capsule has rolled down the chute into the tray */
export function capsuleOut(): void {
  if (getState().ui.pull !== 'drop') return;
  mut((s) => {
    s.ui.pull = 'out';
  });
  sfx.thunk();
}

export function openCapsule(): void {
  const { ui } = getState();
  const id = ui.pulled;
  if (ui.pull !== 'out' || !id) return;
  sfx.pop();
  mut((s) => {
    s.ui.modal = { kind: 'reveal', id, series: ui.gseries, color: ui.capColor ?? '#E2703A' };
  });
}

const closeReveal = () =>
  mut((s) => {
    s.ui.pull = 'idle';
    s.ui.pulled = null;
    s.ui.capColor = null;
    s.ui.modal = null;
  });

/** After a capsule opens: keep the new shisa (null), or put it in the pair right away to set out (0) or wait (1) */
export function finishReveal(role: 0 | 1 | null): void {
  const id = getState().ui.pulled;
  track('capsule_keep', { how: role === 0 ? 'set_out' : role === 1 ? 'wait' : 'keep' });
  closeReveal();
  if (role !== null && id) chooseRole(id, role);
  maybeUpgrade();
}

/** 「放到家裡」 on a decoration out of a capsule: it hops into the yard and the house opens */
export function sendToHouse(): void {
  const id = getState().ui.pulled;
  track('capsule_keep', { how: 'house' });
  closeReveal();
  if (!id) return;
  const placed = putInHouse(id);
  mut((s) => {
    s.ui.justIn = placed ? id : null;
  });
  go('house');
}

/**
 * A machine with all its shisa in goes up to round 2 while the player watches: once the last shisa's capsule has been
 * opened and kept, or on the next visit. Never with a capsule on its way out or a card open.
 */
export function maybeUpgrade(): void {
  const st = getState();
  const series = st.ui.gseries;
  if (st.ui.modal || st.ui.screen !== 'gacha' || st.ui.pull !== 'idle' || !readyToGoUp(series, st.progress)) return;
  mut((s) => {
    s.ui.modal = { kind: 'upgrade', series };
    s.progress.seen.push(upgradeSeen(series));
  });
  track('machine_up', { series });
  sfx.win();
}

// ---------- postcards ----------
/**
 * Shows a place's postcard: card `n`, or else the newest one earned (the first, as a preview, before any). `start` is
 * the zone to set off for from it (opened from the map), or null when it is read on arrival or in the collection.
 * Okinawa's card is collected by reading it; a zone's cards are earned by playing there.
 */
export function openPlace(id: PlaceId, start: number | null, n?: number): void {
  mut((s) => {
    const p = s.progress;
    s.ui.modal = { kind: 'place', id, start, n: n ?? Math.max(cardsEarned(id, p.seen, p.clears) - 1, 0) };
    if (id === 'okinawa' && !p.seen.includes(placeSeen(id))) p.seen.push(placeSeen(id));
  });
}

/** Turns the open postcard to another of the place's cards */
export function showCard(n: number): void {
  mut((s) => {
    if (s.ui.modal?.kind === 'place') s.ui.modal.n = n;
  });
}

export function openCredits(): void {
  mut((s) => {
    s.ui.modal = { kind: 'credits' };
  });
}

/** Done reading: on arrival, carry on into the stage's new-block cards; otherwise just close */
export function ackPlace(): void {
  const st = getState();
  const r = st.progress.run;
  if (st.ui.screen === 'play' && r?.phase === 'play' && r.level) showNextIntro();
  else closeModal();
}

/** "出發" on a postcard opened from the map */
export function setOffFrom(zi: number): void {
  closeModal();
  requestRun(zi);
}

// ---------- the opening story ----------
/** The title screen's button: on to the map, where a new player is asked who is playing and then shown the story */
export function enterGame(): void {
  // The title says 繼續 to someone who has played here before (seen the story), 開始 to a new player
  track('title_go', { as: getState().progress.seen.includes('story') ? 'back' : 'new' });
  markTitleSeen();
  goHome();
  const p = getState().progress;
  if (p.age !== null && !p.seen.includes('story')) openStory();
}

export function openStory(): void {
  hush();
  mut((s) => {
    s.ui.story = true;
    s.ui.modal = null;
  });
}

/** Leaves the story; `go` sets straight off on the next journey (or carries on the unfinished one) */
export function closeStory(go: boolean, zi: number): void {
  mut((s) => {
    s.ui.story = false;
    if (!s.progress.seen.includes('story')) s.progress.seen.push('story');
  });
  if (!go) return;
  const r = getState().progress.run;
  if (r && r.phase !== 'done') resumeRun();
  else startRun(zi);
}

/** Back to playing: carry on the unfinished journey, or open the map to pick one */
export function goPlay(): void {
  const r = getState().progress.run;
  if (r && r.phase !== 'done') resumeRun();
  else goHome();
}

/** Switching machines is fine before the crank turns; a coin already in the slot comes back */
export function setSeries(id: Series['id']): void {
  const p = getState().ui.pull;
  if (p !== 'idle' && p !== 'ready') return;
  mut((s) => {
    s.ui.gseries = id;
    s.ui.pull = 'idle';
    s.ui.coins = 0;
  });
  maybeUpgrade();
}

export function openAbout(): void {
  mut((s) => {
    s.ui.modal = { kind: 'about' };
  });
}

export function askRole(id: string): void {
  mut((s) => {
    s.ui.modal = { kind: 'role', id };
  });
}

/** role 0 = the one that sets out (open mouth), 1 = the one waiting (closed mouth) */
export function chooseRole(id: string, role: 0 | 1): void {
  mut((s) => {
    s.progress.pair = pairWith(s.progress.pair, id, role);
    // A shisa that was in the yard of 西薩的家 climbs up onto the roof
    s.progress.house.placed = s.progress.house.placed.filter((p) => !s.progress.pair.includes(p.id));
    s.ui.modal = null;
  });
  sfx.hello();
}
