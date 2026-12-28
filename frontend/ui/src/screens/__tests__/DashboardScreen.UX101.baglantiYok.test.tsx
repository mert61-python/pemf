// Author: mertaygn, cglrgrkn
/**
 * UX-101 (istem 134 UX1, V) — "Wi-Fi gitti; kırmızı yazı 'gerçek değil' diyor ama altında 'Sistem Hazır · 7/7 Bağlı · Donanım ●' yazıyor."
 * Rozet İngilizce "OFFLINE". KARAR (LISTE §2): bağlantı yokken eski değerler SOLUK + "son bilinen HH:MM"; "Sistem Hazır" yerine "Cihaza
 * bağlı değil"; kırmızı bant (kabuk) KALIR. Kontrol'de Başlat pasif: ControlScreen.UX101.baslatPasif.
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
      gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
        objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] })),
      notifications: [], system: {},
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

import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { colors } from "@/theme/tokens";

const SON = new Date(2026, 11, 22, 0, 52).getTime();
const soluk = (u: ReturnType<typeof render>) => ((StyleSheet.flatten(u.getByTestId("ana-olcumler").props.style) ?? {}) as { opacity?: number }).opacity;
const ozet = (u: ReturnType<typeof render>) => u.getByTestId("ana-cihaz-ozeti").props.children as string;
// G5b-1b (UX-007 / UX-008): boşta ölçüler + rozetler "Ayrıntı ▸" altında KATLI — eski değerleri görmek için açılır.
const ayrintiAc = (u: ReturnType<typeof render>) => fireEvent.press(u.getByTestId("ana-ayrinti"));

describe("UX-101 — bağlantı yokken Ana Ekran eski değerleri 'gerçek' gibi sunmaz", () => {
  it("KRİTİK: çevrimdışı → 'Cihaza bağlı değil' (Sistem / Cihaz hazır DEĞİL), değerler soluk, 'son bilinen 00:52', rozet 'BAĞLI DEĞİL'", () => {
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    expect(u.queryByText("Sistem Hazır")).toBeNull();
    expect(u.queryByText(/Cihaz hazır/)).toBeNull();
    expect(ozet(u)).toBe("Cihaza bağlı değil");
    expect(u.queryByText("BAĞLI DEĞİL")).not.toBeNull();
    expect(u.queryByText("OFFLINE")).toBeNull();
    // katlıyken eski değer HİÇ çizilmez (gerçek gibi sunulamaz)
    expect(u.queryByTestId("ana-olcumler")).toBeNull();
    ayrintiAc(u);
    expect(u.queryByText("Son bilinen değerler · 00:52")).not.toBeNull();
    expect(soluk(u) ?? 1).toBeLessThanOrEqual(0.5);
    // "Donanım ●" yeşil DEĞİL: kartın durumu bilinmiyor → uyarı rengi
    expect((StyleSheet.flatten(u.getByText("Donanım").props.style) as { color: string }).color).toBe(colors.warn);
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
    expect((StyleSheet.flatten(u.getByText("Donanım").props.style) as { color: string }).color).toBe(colors.good);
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
// bağlantı yokken ağ geçidinin durumu da BİLİNMİYOR → uyarı rengi; bağlantı gelince gerçek durum (sıra iki yönde). G5b-1b: rozet ayrıntıda.
describe("INC-A-5 — bağlantı yokken 'Cihaz Ağı' rozeti yeşil kalmaz", () => {
  const renk = (u: ReturnType<typeof render>) => (StyleSheet.flatten(u.getByText("Cihaz Ağı").props.style) as { color: string }).color;
  it("KRİTİK: çevrimdışı → 'Cihaz Ağı' uyarı rengi (bayat 'online' yeşil DEĞİL)", () => {
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    expect(renk(u)).toBe(colors.warn);
  });
  it("KRİTİK SIRA: önce bağlı (yeşil) → bağlantı GİTSİN → uyarı; GELSİN → yeşil", () => {
    mockCanli = { wsConnected: true, sonVeriZamani: SON };
    const u = render(<DashboardScreen />);
    ayrintiAc(u);
    expect(renk(u)).toBe(colors.good);
    mockCanli = { wsConnected: false, sonVeriZamani: SON };
    u.rerender(<DashboardScreen />);
    expect(renk(u)).toBe(colors.warn);
    mockCanli = { wsConnected: true, sonVeriZamani: SON + 1000 };
    u.rerender(<DashboardScreen />);
    expect(renk(u)).toBe(colors.good);
  });
});
