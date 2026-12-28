/**
 * @jest-environment jsdom
 */
/**
 * K6 (koordinatör 22-12 09:1x, A:G5-K raporu → E:G5b-5) — kabuk başlığındaki operatör ÇİPİ dokunma hedefi.
 * Ölçülen durum (`953c6d33`): çip yalnız `paddingVertical: rs(5)` + 11 pt yazı → ~26 px yükseklik; başlıktaki öteki
 * dokunulabilirler (zil, profil) `touch.min` tabanında. 320 px telefonda ölçek 0,85 olduğu için hedef daha da küçülür.
 * Kural: çipin yüksekliği ölçekle küçülmeyen `touch.min` (≥ 44 px) tabanında — `frontend/ui/tests/test_dokunma_hedefi_kapisi.py` cırcırı da düşer.
 * GERÇEK: AuthProvider, OperatorProvider, OperatorSwitcher, apiClient. Sahte yalnız `fetch` (sahteSunucu) ve Supabase istemcisi.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/supabaseAuth", () => require("../../../context/__tests__/operatorAparati").supabaseSahte("dr.a@klinik.com"));

import React from "react";
import { AuthProvider } from "@/context/AuthContext";
import { OperatorProvider } from "@/context/OperatorContext";
import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";
import { touch } from "@/theme/tokens";
import { Sahne, sahteSunucu } from "../../../context/__tests__/operatorAparati";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(async () => { await s.sok(); });

async function ciz(props: React.ComponentProps<typeof OperatorSwitcher>) {
  const { fetchSahte } = sahteSunucu([{ email: "dr.a@klinik.com", display_name: "Dr A" }]);
  global.fetch = fetchSahte as unknown as typeof fetch;
  await s.ciz(
    <AuthProvider>
      <OperatorProvider>
        <OperatorSwitcher {...props} />
      </OperatorProvider>
    </AuthProvider>,
  );
  await s.bosalt(10);
}

const cip = (): HTMLElement => {
  const el = document.querySelector('[data-testid="operator-cipi"]') as HTMLElement | null;
  if (!el) throw new Error("operatör çipi çizilmedi");
  return el;
};

test("KRİTİK: operatör çipi touch.min (≥ 44 px) yükseklik tabanında — geniş başlıkta", async () => {
  await ciz({ kip: "veterinarian" });
  const min = parseFloat(window.getComputedStyle(cip()).minHeight);
  expect(touch.min).toBeGreaterThanOrEqual(44);
  expect(min).toBeGreaterThanOrEqual(touch.min);
});

test("KRİTİK: dar başlıkta (telefon, `row`) ve yalnız simgede de taban korunur; ad satırı aşmaz", async () => {
  await ciz({ kip: "veterinarian", chip: "icon" });
  expect(parseFloat(window.getComputedStyle(cip()).minHeight)).toBeGreaterThanOrEqual(touch.min);
  expect(cip().textContent).toBe("");
  await ciz({ kip: "veterinarian", chip: "row" });
  const st = window.getComputedStyle(cip());
  expect(parseFloat(st.minHeight)).toBeGreaterThanOrEqual(touch.min);
  expect(st.maxWidth).toBe("100%");
});
