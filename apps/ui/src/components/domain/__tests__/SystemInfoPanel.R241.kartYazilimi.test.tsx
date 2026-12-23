/**
 * İstem 110 R1 (tezgâh 09-12, sahip: "DDS v2.6 / uyum satırı nerede?") — Ayarlar › Sistem Bilgisi'nde "Kart yazılımı: DDS v2.x
 * (uyumlu)" bilgi satırı (saha desteği). 2.4.0 sürümü hiçbir yerde göstermiyordu (uyum bandı yalnız UYUMSUZken).
 * Değer canlı durumdan (`stmUyum.surum` + `uyumlu`); kart bağlı değilse / bağlantı bayatsa / sürüm bilinmiyorsa "—" (yanlış güvence yok).
 * GERÇEK: SystemInfoPanel. SAHTE: canlı veri bağlamı (girdi).
 */
let mockCanli: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));
// UX-032: panel toplam seansı geçmiş istatistiğinden okur — bu kapı ağa çıkmaz.
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => null) }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { SystemInfoPanel } from "@/components/domain/SystemInfoPanel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const canli = (stmUyum: unknown, ek: Record<string, unknown> = {}) => {
  mockCanli = {
    snapshot: { stm: "online", system: { softwareVersion: "2.4.1" }, stmUyum },
    connectionQuality: "live", haveRealData: true, ...ek,
  };
};
const satir = (u: ReturnType<typeof render>) => u.getByTestId("sistem-kart-yazilimi");

afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

it("KRITIK: uyumlu kart → 'Kart yazılımı' satırı 'DDS v2.6 (uyumlu)'", () => {
  canli({ uyumlu: true, kod: null, surum: "DDS v2.6" });
  const u = render(<SystemInfoPanel />);
  expect(u.getByText(T("ayarlar.sistemBilgi.kartYazilimi"))).toBeTruthy();
  expect(satir(u).props.children).toBe("DDS v2.6 (uyumlu)");
});

it("KRITIK: uyumsuz / doğrulanıyor durumları da sürümle söylenir", () => {
  canli({ uyumlu: false, kod: "FW-PAKET", surum: "DDS v2.3" });
  const u = render(<SystemInfoPanel />);
  expect(satir(u).props.children).toBe(T("ayarlar.sistemBilgi.kartYazilimiUyumsuz", { surum: "DDS v2.3" }));
  u.unmount();
  canli({ uyumlu: null, kod: "FW-KIMLIK", surum: "DDS v2.6" });
  const v = render(<SystemInfoPanel />);
  expect(satir(v).props.children).toBe(T("ayarlar.sistemBilgi.kartYazilimiDogrulaniyor", { surum: "DDS v2.6" }));
});

it("KARŞIT: sürüm bilinmiyor / kart bağlı değil / bağlantı bayat → '—'", () => {
  for (const [uyum, ek] of [
    [{ uyumlu: true, surum: "" }, {}],
    [null, {}],
    [{ uyumlu: true, surum: "DDS v2.6" }, { connectionQuality: "stale" }],
  ] as const) {
    canli(uyum, ek);
    const u = render(<SystemInfoPanel />);
    expect(satir(u).props.children).toBe("—");
    u.unmount();
  }
  canli({ uyumlu: true, surum: "DDS v2.6" });
  mockCanli = { ...mockCanli, snapshot: { ...(mockCanli.snapshot as object), stm: "offline" } };
  const w = render(<SystemInfoPanel />);
  expect(satir(w).props.children).toBe("—");
});

it("EN: satır İngilizce", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  canli({ uyumlu: true, surum: "DDS v2.6" });
  const u = render(<SystemInfoPanel />);
  expect(u.getByText("Board firmware")).toBeTruthy();
  expect(satir(u).props.children).toBe("DDS v2.6 (compatible)");
});
