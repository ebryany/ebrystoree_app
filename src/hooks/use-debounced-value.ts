import { useEffect, useState } from "react";

/**
 * Menunda pembaruan nilai sampai pengguna berhenti mengetik selama `delayMs`,
 * mencegah burst request API pada setiap ketikan.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
