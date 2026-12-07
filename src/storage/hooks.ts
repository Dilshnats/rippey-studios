import { useCallback, useEffect, useRef, useState } from 'react';
import type { StoreName } from './backend';
import { subscribe } from './repo';

/**
 * Loads data with `loader` and reloads whenever any of `stores` changes.
 * Returns undefined until the first load finishes.
 */
export function useLive<T>(stores: StoreName[], loader: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const reload = useCallback(() => {
    let alive = true;
    loaderRef.current().then((v) => alive && setValue(v));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const cancel = reload();
    const unsubs = stores.map((s) => subscribe(s, () => reload()));
    return () => {
      cancel();
      unsubs.forEach((u) => u());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stores.join(','), ...deps]);
  return value;
}
