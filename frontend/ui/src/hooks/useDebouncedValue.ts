// Author: mertaygn, cglrgrkn
import { useEffect, useState } from "react";

/** Değer `delayMs` boyunca değişmeyince onu verir (yazarken her harfte istek gitmesin). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
