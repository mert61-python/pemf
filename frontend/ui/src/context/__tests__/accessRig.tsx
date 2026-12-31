// Author: mertaygn, cglrgrkn
/**
 * Hak bilgisinin testteki kaynağı. Ekran her zaman bilgisiz (= her şey açık) çizilir; bilgi `give(…)` ile SONRADAN gelir, `give(null)` geri alır:
 * böylece her kilit testi "veri geç gelir" sırasını da ölçer.
 */
import React, { useState } from "react";
import { act } from "@testing-library/react-native";
import { AccessContext } from "@/context/AccessContext";
import { readAccess } from "@/services/accessInfo";
import { accessBody } from "@/services/__tests__/accessBody";

export const rights = { refresh: jest.fn(async () => undefined), refreshIfStale: jest.fn() };
let publish: (body: ReturnType<typeof accessBody> | null) => void;

/** Hak bilgisi geldi (`accessBody` alanları) ya da kalktı (`null`: kilit kapandı, tanıtıma geçildi). */
export const give = (o: Parameters<typeof accessBody>[0] | null): void => act(() => publish(o ? accessBody(o) : null));

export function Rights({ children, start = null }: { children: React.ReactNode; start?: Parameters<typeof accessBody>[0] | null }) {
  const [body, setBody] = useState(() => (start ? accessBody(start) : null));
  publish = setBody;
  return <AccessContext.Provider value={{ on: !!body, view: body ? readAccess(body) : null, failed: false, loading: false, ...rights }}>{children}</AccessContext.Provider>;
}
