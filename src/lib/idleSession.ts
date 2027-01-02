export const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

export function watchIdleSession(onIdle: () => void, target: EventTarget = window) {
  let lastActivity = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'];

  const checkIdle = () => {
    clearTimeout(timer);
    if (stopped) return;
    const remaining = IDLE_TIMEOUT_MS - Math.max(0, Date.now() - lastActivity);
    if (remaining <= 0) {
      stopped = true;
      onIdle();
    } else {
      timer = setTimeout(checkIdle, remaining);
    }
  };
  const recordActivity = () => {
    if (!stopped) lastActivity = Date.now();
  };

  activityEvents.forEach(event => target.addEventListener(event, recordActivity, { passive: true }));
  target.addEventListener('visibilitychange', checkIdle);
  target.addEventListener('focus', checkIdle);
  checkIdle();

  return () => {
    stopped = true;
    clearTimeout(timer);
    activityEvents.forEach(event => target.removeEventListener(event, recordActivity));
    target.removeEventListener('visibilitychange', checkIdle);
    target.removeEventListener('focus', checkIdle);
  };
}
