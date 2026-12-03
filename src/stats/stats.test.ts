import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Run } from '../state/store';
import { installStatsGate, setStatsSwitch, statsSwitch, tookRange, track, view, waitRange } from './gauge';
import { clock, countOnStop, onStop, pathOf, stopCleared, stopLeft } from './play';

/** A localStorage that lives only for the test */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

const sent = { track: vi.fn(), view: vi.fn() };

beforeEach(() => {
  sent.track.mockReset();
  sent.view.mockReset();
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('gauge', sent);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sending statistics', () => {
  it('sends events and screens while the switch is on, as it is to begin with', () => {
    expect(statsSwitch()).toBe(true);
    track('run_start', { zone: 'naha', times: 0 });
    view('/map');
    expect(sent.track).toHaveBeenCalledWith('run_start', { zone: 'naha', times: 0 });
    expect(sent.view).toHaveBeenCalledWith('/map');
  });

  it('sends nothing once a grown-up turns the switch off, and sends again once it is back on', () => {
    setStatsSwitch(false);
    expect(localStorage.getItem('umami.disabled')).toBe('1');
    track('start_over');
    view('/map');
    expect(sent.track).not.toHaveBeenCalled();
    expect(sent.view).not.toHaveBeenCalled();
    setStatsSwitch(true);
    track('start_over');
    expect(sent.track).toHaveBeenCalledWith('start_over', undefined);
  });

  it('reads a device left out with ?notrack as switched off', () => {
    localStorage.setItem('umami.disabled', '1');
    expect(statsSwitch()).toBe(false);
  });

  it('sends nothing from a browser that asks not to be tracked', () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    track('start_over');
    expect(sent.track).not.toHaveBeenCalled();
  });

  it('holds back the tracker’s own sends through the gate it asks before each one', () => {
    installStatsGate();
    const gate = (globalThis as unknown as { shisaStatsGate: (type: string, payload: object) => object | null }).shisaStatsGate;
    const payload = { name: 'support' };
    expect(gate('event', payload)).toBe(payload);
    setStatsSwitch(false);
    expect(gate('event', payload)).toBeNull();
  });

  it('never throws when the kit is missing or fails', () => {
    vi.stubGlobal('gauge', undefined);
    expect(() => track('start_over')).not.toThrow();
    vi.stubGlobal('gauge', {
      track: () => {
        throw new Error('blocked');
      },
      view: () => {
        throw new Error('blocked');
      },
    });
    expect(() => track('start_over')).not.toThrow();
    expect(() => view('/map')).not.toThrow();
  });

  it('puts times into a handful of ranges', () => {
    expect([0, 29, 30, 59, 60, 119, 120, 299, 300, 599, 600, 3600].map(tookRange)).toEqual([
      '0-30s',
      '0-30s',
      '30-60s',
      '30-60s',
      '1-2m',
      '1-2m',
      '2-5m',
      '2-5m',
      '5-10m',
      '5-10m',
      '10m+',
      '10m+',
    ]);
    expect([0, 299, 300, 999, 1000, 2999, 3000].map(waitRange)).toEqual(['0-0.3s', '0-0.3s', '0.3-1s', '0.3-1s', '1-3s', '1-3s', '3s+']);
  });
});

describe('the stop tally', () => {
  let t = 0;
  const realNow = clock.now;
  beforeEach(() => {
    t = 0;
    clock.now = () => t;
  });
  afterEach(() => {
    clock.now = realNow;
  });

  const stop = (si: number) => ({ seed: 7, si, zone: 'naha' }) as Run;
  const lastSent = () => sent.track.mock.calls.at(-1);

  it('counts what was tried on the stop and how long it took', () => {
    onStop(stop(0));
    for (const what of ['moves', 'moves', 'moves', 'undos', 'resets', 'hints', 'hints', 'rerolls'] as const) countOnStop(stop(0), what);
    t = 75_000;
    stopCleared(stop(0));
    expect(lastSent()).toEqual(['stop_clear', { zone: 'naha', stop: 1, age: 'none', took: '1-2m', moves: 3, undos: 1, resets: 1, hints: 2, rerolls: 1 }]);
  });

  it('starts from nothing on the next stop', () => {
    onStop(stop(0));
    countOnStop(stop(0), 'moves');
    stopCleared(stop(0));
    onStop(stop(1));
    countOnStop(stop(1), 'hints');
    t = 10_000;
    stopCleared(stop(1));
    expect(lastSent()).toEqual(['stop_clear', { zone: 'naha', stop: 2, age: 'none', took: '0-30s', moves: 0, undos: 0, resets: 0, hints: 1, rerolls: 0 }]);
  });

  it('stops the clock while the child is away on the map, and carries on when they come back to the same stop', () => {
    onStop(stop(2));
    countOnStop(stop(2), 'moves');
    t = 20_000;
    stopLeft(stop(2));
    expect(lastSent()).toEqual(['stop_leave', expect.objectContaining({ stop: 3, took: '0-30s', moves: 1 })]);
    // Ten minutes on the map are not time on the stop
    t = 620_000;
    onStop(stop(2));
    countOnStop(stop(2), 'moves');
    t = 640_000;
    stopCleared(stop(2));
    expect(lastSent()).toEqual(['stop_clear', expect.objectContaining({ stop: 3, took: '30-60s', moves: 2 })]);
  });

  it('names each screen as a page, the opening story over any of them', () => {
    expect(pathOf({ ui: { screen: 'home', story: false } } as never)).toBe('/map');
    expect(pathOf({ ui: { screen: 'play', story: false } } as never)).toBe('/play');
    expect(pathOf({ ui: { screen: 'home', story: true } } as never)).toBe('/story');
  });
});
