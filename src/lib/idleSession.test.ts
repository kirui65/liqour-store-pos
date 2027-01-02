import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDLE_TIMEOUT_MS, watchIdleSession } from './idleSession';

afterEach(() => vi.useRealTimers());

describe('idle session lock', () => {
  it('allows five complete minutes before locking exactly once', () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const stop = watchIdleSession(onIdle, new EventTarget());
    vi.advanceTimersByTime(299999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
    expect(onIdle).toHaveBeenCalledOnce();
    stop();
  });

  it.each(['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'])('counts %s as activity', event => {
    vi.useFakeTimers();
    const target = new EventTarget();
    const onIdle = vi.fn();
    const stop = watchIdleSession(onIdle, target);
    vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
    target.dispatchEvent(new Event(event));
    vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledOnce();
    stop();
  });

  it('checks elapsed time after sleep instead of extending the session', () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    const onIdle = vi.fn();
    const stop = watchIdleSession(onIdle, target);
    vi.setSystemTime(Date.now() + IDLE_TIMEOUT_MS);
    target.dispatchEvent(new Event('focus'));
    expect(onIdle).toHaveBeenCalledOnce();
    stop();
  });

  it('cleans up timers and listeners', () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    const onIdle = vi.fn();
    watchIdleSession(onIdle, target)();
    target.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
    expect(onIdle).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
