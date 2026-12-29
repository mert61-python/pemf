// Author: mertaygn, cglrgrkn
/**
 * INC-A-40 X-2 (+ MET-2 a · R4a-9, Y668) — Ana Ekran araştırma "Son analizler › Tümü" Geçmiş'i Seanslar sekmesinde açıyordu (bağlantı
 * söylediği yere gitmiyordu). KURAL: AppNav'daki TEK KULLANIMLIK açılış sekmesi isteği (`gecmisIstegi`) Geçmiş açılınca uygulanır ve
 * TEMİZLENİR — menüden sonraki ziyaret varsayılan (ilk) sekmeyle açılır; profilin sekmesi olmayan istek uygulanmaz (erişilemeyen sekme ÇİZİLMEZ).
 */
let mockKip: string | null = "researcher";
let mockIstek: { current: string | null } | undefined;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () =>
    mockIstek
      ? { gecmisIstegiOku: () => mockIstek!.current, gecmisSekmesiIste: (s: string | null) => { mockIstek!.current = s; } }
      : {},
}));
jest.mock("@/lazyScreens", () => {
  const { Text } = require("react-native");
  const R = require("react");
  // Sekmeler açık ekranın araç satırındadır (`sections`).
  const ekran = (ad: string) => () => Promise.resolve({ default: (p: { sections?: unknown }) => R.createElement(R.Fragment, null, p.sections, R.createElement(Text, null, ad)) });
  return {
    tembelEkranlar: {
      TreatmentHistoryScreen: ekran("ICERIK:seanslar"),
      AiHistoryScreen: ekran("ICERIK:yapayZeka"),
    },
  };
});

import React from "react";
import { act, render } from "@testing-library/react-native";
import { HistoryScreen } from "@/screens/HistoryScreen";

const ciz = async () => {
  const u = render(<HistoryScreen />);
  await act(async () => {});
  return u;
};
const secili = (u: Awaited<ReturnType<typeof ciz>>, s: string) => u.getByTestId(`gecmis-sekme-${s}`).props.accessibilityState?.selected;

beforeEach(() => {
  mockKip = "researcher";
  mockIstek = { current: null };
});

describe("INC-A-40 X-2 — Geçmiş'in açılış sekmesi isteği", () => {
  it("KRİTİK: istek 'yapayZeka' → Analizler sekmesi seçili açılır ve istek TEMİZLENİR", async () => {
    mockIstek = { current: "yapayZeka" };
    const u = await ciz();
    expect(secili(u, "yapayZeka")).toBe(true);
    expect(secili(u, "seanslar")).toBe(false);
    expect(mockIstek.current).toBeNull();
    u.unmount();
    const ikinci = await ciz(); // menüden yeniden açılış: varsayılan
    expect(secili(ikinci, "seanslar")).toBe(true);
  });

  it("KARŞIT: istek yoksa / sağlayıcı yoksa ilk sekme (Seanslar)", async () => {
    const u = await ciz();
    expect(secili(u, "seanslar")).toBe(true);
    u.unmount();
    mockIstek = undefined;
    const v = await ciz();
    expect(secili(v, "seanslar")).toBe(true);
  });

  it("KARŞIT (B4 kapısı): profilin sekmesi olmayan istek uygulanmaz — ev sahibine 'seanslar' isteğiyle seans SIZMAZ", async () => {
    mockKip = "pet_owner";
    mockIstek = { current: "seanslar" };
    const u = await ciz();
    expect(await u.findByText("ICERIK:yapayZeka")).toBeTruthy();
    expect(u.queryByText("ICERIK:seanslar")).toBeNull();
  });
});
