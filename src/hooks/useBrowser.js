import { useEffect, useState } from 'react';

/** Keeps the screen on while `active`. The lock is lost whenever the tab is hidden. */
export const useWakeLock = (active) => {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined;
    let lock = null;
    let ended = false;
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (ended) next.release();
        else lock = next;
      } catch {
        // Low battery mode refuses the lock; nothing we can do about it.
      }
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', acquire);
      lock?.release();
    };
  }, [active]);
};

export const useNow = (interval = 1000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
};
