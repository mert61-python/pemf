// Author: mertaygn, cglrgrkn
/**
 * UX-032 (istem 134 UX1, V) — Sistem Bilgileri "Toplam Seans 0 seans" diyordu, geçmişte 13 seans varken. Ölçüldü: `snapshot.system.totalSessions`
 * backend canlı durumunda 0 ile kurulur ve HİÇBİR yerde artırılmaz (ne saydığı belirsizdi). KAPI: değer seans geçmişinin istatistiğinden
 * (`/history/statistics` → `total_sessions`, profil başlığına göre süzülü — Geçmiş ekranıyla AYNI kaynak); okunana dek / okunamazsa "—"
 * (uydurulmaz). GEÇ GELEN VERİ (S-242.5): yanıt sonradan gelir; bağlantı canlanınca ve seans bitince yeniden okunur; eski yanıt yazılmaz.
 */
let mockCanli: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCanli }));
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn() }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { SystemInfoPanel } from "@/components/domain/SystemInfoPanel";

const mockGet = apiGet as jest.Mock;
const canli = (o: { canliMi?: boolean; seans?: boolean; toplam?: number } = {}) => {
  mockCanli = {
    snapshot: { stm: "online", system: { softwareVersion: "2.4.3", totalSessions: o.toplam ?? 0 }, activeTreatment: { isActive: o.seans === true } },
    connectionQuality: o.canliMi === false ? "offline" : "live",
    haveRealData: true,
  };
};
const deger = (u: ReturnType<typeof render>) => u.getByTestId("sistem-toplam-seans").props.children as string;
let cozucular: ((v: unknown) => void)[];

beforeEach(() => {
  canli();
  cozucular = [];
  mockGet.mockReset();
  mockGet.mockImplementation(() => new Promise((r) => cozucular.push(r)));
});

it("KRİTİK: değer geçmiş istatistiğinden — canlı durum 0 derken geçmişte 13 seans → '13 seans'", async () => {
  const u = render(<SystemInfoPanel />);
  expect(mockGet).toHaveBeenCalledWith("/history/statistics", null, { silent: true });
  await act(async () => cozucular[0]({ total_sessions: 13 }));
  expect(deger(u)).toBe("13 seans");
});

it("GEÇ GELEN VERİ: yanıt gelmeden '—' (0 seans DEĞİL); okunamayan / sayı olmayan yanıt '—'", async () => {
  const u = render(<SystemInfoPanel />);
  expect(deger(u)).toBe("—");
  await act(async () => cozucular[0](null));
  expect(deger(u)).toBe("—");
  canli({ canliMi: false });
  u.rerender(<SystemInfoPanel />);
  canli();
  u.rerender(<SystemInfoPanel />);
  await act(async () => cozucular[cozucular.length - 1]({ total_sessions: "13" }));
  expect(deger(u)).toBe("—");
});

it("GEÇ GELEN VERİ: bağlantı canlanınca yeniden okunur (çevrimdışı açılış → bağlantı gelir → doğru toplam)", async () => {
  canli({ canliMi: false });
  const u = render(<SystemInfoPanel />);
  await act(async () => cozucular[0](null));
  canli();
  u.rerender(<SystemInfoPanel />);
  expect(mockGet).toHaveBeenCalledTimes(2);
  await act(async () => cozucular[1]({ total_sessions: 4 }));
  expect(deger(u)).toBe("4 seans");
});

it("GEÇ GELEN VERİ: seans bitince yeniden okunur (yeni seans toplama girer)", async () => {
  canli({ seans: true });
  const u = render(<SystemInfoPanel />);
  await act(async () => cozucular[0]({ total_sessions: 4 }));
  expect(deger(u)).toBe("4 seans");
  canli({ seans: false });
  u.rerender(<SystemInfoPanel />);
  expect(mockGet).toHaveBeenCalledTimes(2);
  await act(async () => cozucular[1]?.({ total_sessions: 5 }));
  expect(deger(u)).toBe("5 seans");
});

it("KARŞIT: eski (geçersizleşmiş) yanıt yenisinin üstüne YAZILMAZ; söküldükten sonra gelen yanıt yazılmaz", async () => {
  canli({ seans: true });
  const u = render(<SystemInfoPanel />);
  canli({ seans: false });
  u.rerender(<SystemInfoPanel />);
  expect(mockGet).toHaveBeenCalledTimes(2);
  await act(async () => cozucular[1]?.({ total_sessions: 5 }));
  await act(async () => cozucular[0]({ total_sessions: 4 }));
  expect(deger(u)).toBe("5 seans");
  u.unmount();
  const v = render(<SystemInfoPanel />);
  v.unmount();
  await act(async () => cozucular[cozucular.length - 1]({ total_sessions: 99 }));
});
