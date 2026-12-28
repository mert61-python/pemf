// Author: mertaygn, cglrgrkn
/**
 * SHP-6 (2) (istem 136 G1) — Ana Ekran'ın cihaz satırı: eşleşmesi kaldırılmış telefon, soketi de kapalıyken "bağlı değil" değil kırmızı
 * "EŞLEŞTİRİLMEMİŞ" der (cihaz ağda; eksik olan eşleşme — "Düğme etiketi gerçeği söylesin"). Açık ve geçerli soket varken (başka cihazın
 * 401'i) cihaz bağlıdır. TG2b (tasarım s. 9, 165): ayrı CANLI / BAĞLI DEĞİL rozeti kalktı — aynı bilgi cihaz satırının başlığındadır.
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
let mockCanli: { wsConnected: boolean; gercekWsConnected?: boolean; eslesmemis?: boolean };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "offline", mqtt: "devre_disi", stm: "offline", internet: "offline", patient: null,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      coils: [], notifications: [], system: {},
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

import { render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { colors } from "@/theme/tokens";

const baslik = (u: ReturnType<typeof render>) => u.getByTestId("ana-cihaz-ozeti").props.children as string;
const renk = (u: ReturnType<typeof render>, metin: string) => StyleSheet.flatten(u.getByText(metin).props.style)?.color;

it("KRİTİK: eşleştirilmemiş + soket kapalı → cihaz satırının başlığı kırmızı 'EŞLEŞTİRİLMEMİŞ' ('Cihaza bağlı değil' / hazır değil)", () => {
  mockCanli = { wsConnected: false, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect(baslik(u)).toBe("EŞLEŞTİRİLMEMİŞ");
  expect(renk(u, "EŞLEŞTİRİLMEMİŞ")).toBe(colors.dangerText);
  // Alt satır ne yapılacağını söyler, "bağlı değil" demekle kalmaz.
  expect(u.getByTestId("ana-cihaz-ozeti-alt").props.children).toBe(i18n.t("ana.onceBaglanin"));
});

// INC-G1-11 (erken inceleme G1-PLT-4, DÜŞÜK · SHP-6): kırmızı metin (#EF4444) koyu kırmızı zeminde ≈ 3,7:1 idi — WCAG AA 4,5:1'in ALTINDA
// (güneşte / düşük parlaklıkta "telefon canlı sanılmasın" amacı zayıflıyordu). Başlık artık panel zemininde okunur kırmızı (`dangerText`).
const parlaklik = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: string, b: string) => {
  const [x, y] = [parlaklik(a), parlaklik(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
it("KRİTİK INC-G1-11: 'EŞLEŞTİRİLMEMİŞ' metni zemininde ≥ 4,5:1 (WCAG AA küçük metin)", () => {
  mockCanli = { wsConnected: false, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect(kontrast(String(renk(u, "EŞLEŞTİRİLMEMİŞ")), colors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(renk(u, "EŞLEŞTİRİLMEMİŞ")).not.toBe(colors.warn); // sarı "Cihaza bağlı değil" ile karışmaz
});

it("KARŞIT: eşleştirilmemiş sinyali var ama soket AÇIK ve geçerli → bağlı (başka cihazın 401'i bu bağlantıyı yalanlamaz)", () => {
  mockCanli = { wsConnected: true, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect([baslik(u) === "EŞLEŞTİRİLMEMİŞ", baslik(u) === "Cihaza bağlı değil"]).toEqual([false, false]);
});

it("KRİTİK SIRA (DA-37): tanıtımda (örnek kart 'bağlı') cihaz satırı gerçeği söyler: kopuk → eşleştirilmemiş → bağlı", () => {
  mockCanli = { wsConnected: true, gercekWsConnected: false };
  const u = render(<DashboardScreen />);
  expect(baslik(u)).toBe("Cihaza bağlı değil");
  mockCanli = { wsConnected: true, gercekWsConnected: false, eslesmemis: true };
  u.rerender(<DashboardScreen />);
  expect(baslik(u)).toBe("EŞLEŞTİRİLMEMİŞ");
  mockCanli = { wsConnected: true, gercekWsConnected: true };
  u.rerender(<DashboardScreen />);
  expect(["EŞLEŞTİRİLMEMİŞ", "Cihaza bağlı değil"]).not.toContain(baslik(u));
});

it("KARŞIT: eşleşmiş, soket kapalı → 'Cihaza bağlı değil' (sarı), eşleştirme DENMEZ", () => {
  mockCanli = { wsConnected: false };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("EŞLEŞTİRİLMEMİŞ")).toBeNull();
  expect(baslik(u)).toBe("Cihaza bağlı değil");
  expect(renk(u, "Cihaza bağlı değil")).toBe(colors.warn);
});
