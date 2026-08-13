'use client';

import { useEffect, useState } from 'react';

// Stands in for any live UI (store updates, timers, analytics) that keeps
// re-rendering the tree and thereby re-pinging pending prefetch tasks.
export function Ticker() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 300);
    return () => clearInterval(id);
  }, []);
  return <p>tick: {tick}</p>;
}
