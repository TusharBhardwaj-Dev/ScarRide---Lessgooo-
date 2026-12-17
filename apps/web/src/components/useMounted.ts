'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** true only after hydration; avoids theme mismatches between server and client. */
export function useMounted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
