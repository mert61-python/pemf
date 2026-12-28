// Author: mertaygn, cglrgrkn
/**
 * UX-101 (istem 134 UX1, V) — "Wi-Fi gitti; kırmızı yazı 'gerçek değil' diyor ama altında 'Sistem Hazır · 7/7 Bağlı · Donanım ●' yazıyor."
 * KARAR (LISTE §2): bağlantı yokken eski değerler SOLUK + "son bilinen HH:MM"; "Sistem Hazır" yerine "Cihaza
 * bağlı değil"; kırmızı bant (kabuk) KALIR. Kontrol'de Başlat pasif: ControlScreen.UX101.baslatPasif.
 * TG2b (tasarım s. 11, 165): ayrı rozetler kalktı; cihazın durumu cihaz satırında, ağ ve donanım durumu "Sistem durumu" panelinde yazar. Eski
 * değer artık bobin tablosundadır (boşta ayrı ölçü kutusu yok) → soluk olan odur.
 * GEÇ GELEN VERİ (S-242.5): bağlantı ekran açıkken gelir / gider → gösterge bağlantı değerinin ATANDIĞI her çizimde yeniden hesaplanır
 * (sıra testi: önce çevrimdışı sonra bağlı · önce bağlı sonra çevrimdışı).
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
let mockCanli: { wsConnected: boolean; eslesmemis?: boolean; sonVeriZamani?: number | null };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", internet: "online", patient: null,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
        objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] })),
      notifications: [], system: {}, espEtkin: true,
    },
    connectionQuality: mockCanli.wsConnected ? "live" : "offline",
    haveRealData: false, telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, ...mockCanli,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));

import { fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";

const SON = new Date(2026, 11, 22, 0, 52).getTime();
const soluk = (u: ReturnType<typeof render>) => ((StyleSheet.flatten(u.getByTestId("coil-table-values").props.style) ?? {}) as { opacity?: number }).opacity;
/** "Sistem durumu" panelindeki satırın değeri. */
const durum = (u: ReturnType<typeof render>, ad: string) => {
  const yazilar = within(u.getByTestId("sistem-durumu")).getAllByText(/./).map((x) => x.props.children as string);
  return yazilar[yazilar.indexOf(ad) + 1];
};
const ozet = (u: ReturnType<typeof render>) => u.getByTestId("ana-cihaz-ozeti").props.children as string;
// G5b-1b (UX-007 / UX-008): boşta ölçüler + rozetler "Ayrıntı" altında KATLI — eski değerleri görmek için açılır.
const ayrintiAc = (u: ReturnType<typeof render>) => fireEvent.press(u.getByTestId("ana-ayrinti"));

describe("UX-101 — bağlantı yokken Ana Ekran eski değerleri 'gerçek' gibi sunmaz", () => {
  it("KRİTİK: çevrimdışı → 'Cihaza bağlı değil' (Sistem / Cihaz hazır DEĞİL), değerler soluk, 'son bilinen 00:52', donanım 'Bilinmiyor'", () => {
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    expect(u.queryByText("Sistem Hazır")).toBeNull();
    expect(u.queryByText(/Cihaz hazır/)).toBeNull();
    expect(ozet(u)).toBe("Cihaza bağlı değil");
    expect(u.getByTestId("ana-cihaz-ozeti-alt").props.children).toBe(i18n.t("ana.cihaz.bobinBilinmiyor"));
    // katlıyken eski değer HİÇ çizilmez (gerçek gibi sunulamaz)
    expect(u.queryByTestId("coil-table")).toBeNull();
    ayrintiAc(u);
    expect(u.queryByText("Son bilinen değerler · 00:52")).not.toBeNull();
    expect(soluk(u) ?? 1).toBeLessThanOrEqual(0.5);
    // Donanım "Aktif" DEĞİL: kartın durumu bilinmiyor
    expect(durum(u, "Donanım Sürücüsü")).toBe("Bilinmiyor");
  });

  it("çevrimdışı ve hiç gerçek veri yoksa saat yazılmaz: 'Değerler doğrulanamadı'", () => {
    mockCanli = { wsConnected: false, sonVeriZamani: null };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    expect(u.queryByText("Değerler doğrulanamadı")).not.toBeNull();
    expect(u.queryByText(/Son bilinen/)).toBeNull();
  });

  it("KARŞIT: bağlıyken 'Cihaz hazır · 7/7 bobin bağlı', soluk değil, 'son bilinen' YOK", () => {
    mockCanli = { wsConnected: true, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    expect(ozet(u)).toBe("Cihaz hazır · 7/7 bobin bağlı");
    ayrintiAc(u);
    expect(u.queryByText(/Son bilinen/)).toBeNull();
    expect(soluk(u) ?? 1).toBe(1);
    expect(durum(u, "Donanım Sürücüsü")).toBe("Aktif");
  });

  it("KRİTİK SIRA (veri geç gelir): önce çevrimdışı çiz, sonra bağlantı GELSİN → gösterge kalkar", () => {
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    expect(ozet(u)).toBe("Cihaza bağlı değil");
    expect(u.queryByText(/Son bilinen/)).not.toBeNull();
    mockCanli = { wsConnected: true, sonVeriZamani: SON + 5000 };
    u.rerender(<DashboardScreen />);
    expect(u.queryByText("Cihaza bağlı değil")).toBeNull();
    expect(u.queryByText(/Son bilinen/)).toBeNull();
    expect(ozet(u)).toBe("Cihaz hazır · 7/7 bobin bağlı");
  });

  it("KRİTİK SIRA: önce bağlı çiz, sonra bağlantı GİTSİN → gösterge çizilir", () => {
    mockCanli = { wsConnected: true, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    u.rerender(<DashboardScreen />);
    expect(u.queryByText("Son bilinen değerler · 00:52")).not.toBeNull();
    expect(ozet(u)).toBe("Cihaza bağlı değil");
  });
});

// INC-A-5 (erken inceleme A-PLT-3): "Cihaz Ağı" rozeti bayat `snapshot.gateway` ile YEŞİL kalıyordu (Donanım rozeti uyarıya çekilmişti) —
// bağlantı yokken ağ geçidinin durumu da BİLİNMİYOR; bağlantı gelince gerçek durum (sıra iki yönde). TG2b: rozetin bilgisi "Cihaz Köprüsü" satırında.
describe("INC-A-5 — bağlantı yokken ağ geçidi 'Aktif' kalmaz", () => {
  const KOPRU = "Cihaz Köprüsü";
  it("KRİTİK: çevrimdışı → 'Bilinmiyor' (bayat 'online' Aktif DEĞİL)", () => {
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    expect(durum(u, KOPRU)).toBe("Bilinmiyor");
  });
  it("KRİTİK SIRA: önce bağlı (Aktif) → bağlantı GİTSİN → Bilinmiyor; GELSİN → Aktif", () => {
    mockCanli = { wsConnected: true, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    expect(durum(u, KOPRU)).toBe("Aktif");
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    u.rerender(<DashboardScreen />);
    expect(durum(u, KOPRU)).toBe("Bilinmiyor");
    mockCanli = { wsConnected: true, sonVeriZamani: SON + 1000 };
    u.rerender(<DashboardScreen />);
    expect(durum(u, KOPRU)).toBe("Aktif");
  });
});
