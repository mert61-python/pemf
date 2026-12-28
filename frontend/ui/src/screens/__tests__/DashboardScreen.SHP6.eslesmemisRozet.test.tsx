// Author: mertaygn, cglrgrkn
/**
 * SHP-6 (2) (istem 136 G1) — Ana Ekran'ın bağlantı rozeti: eşleşmesi kaldırılmış telefon, soketi de kapalıyken "ÇEVRİMDIŞI" değil
 * kırmızı "EŞLEŞTİRİLMEMİŞ" der (cihaz ağda; eksik olan eşleşme — "Düğme etiketi gerçeği söylesin"). Açık ve geçerli soket varken
 * (başka cihazın 401'i) CANLI doğrudur. "Cihaz Ağı" rozeti boşalan anlık görüntüden (gateway offline) gelir — LiveDataContext.SHP6.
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
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { colors } from "@/theme/tokens";

const renk = (u: ReturnType<typeof render>, metin: string) => StyleSheet.flatten(u.getByText(metin).props.style)?.color;

it("KRİTİK: eşleştirilmemiş + soket kapalı → rozet kırmızı 'EŞLEŞTİRİLMEMİŞ' (ÇEVRİMDIŞI / CANLI değil)", () => {
  mockCanli = { wsConnected: false, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("CANLI")).toBeNull();
  expect(u.queryByText("BAĞLI DEĞİL")).toBeNull(); // UX-101: TR rozet "OFFLINE" → "BAĞLI DEĞİL"
  // INC-G1-11: "kırmızı" rozetin KENDİSİ (zemin + kenar); metin okunur kontrastta (aşağıda).
  type Dugum = { parent?: Dugum | null; props: { style?: unknown } };
  let n: Dugum | null | undefined = (u.getByText("EŞLEŞTİRİLMEMİŞ") as unknown as Dugum).parent;
  let rozet: { borderColor?: string; backgroundColor?: string } = {};
  for (let i = 0; i < 6 && n; i++, n = n.parent) {
    rozet = (StyleSheet.flatten(n.props.style as never) ?? {}) as typeof rozet;
    if (rozet.backgroundColor) break;
  }
  expect(rozet.borderColor).toBe(colors.danger);
  expect(rozet.backgroundColor).toBe(colors.dangerSoft);
});

// INC-G1-11 (erken inceleme G1-PLT-4, DÜŞÜK · SHP-6): kırmızı metin (#EF4444) koyu kırmızı zeminde (#481F28) ≈ 3,7:1 — 11 px kalın küçük metin
// için WCAG AA 4,5:1'in ALTINDA (güneşte / düşük parlaklıkta "telefon canlı sanılmasın" amacı zayıflıyordu). Öteki dangerSoft bantları açık metin
// kullanır. Yeni belirteç gerekmedi (tokens.ts D:G5-M'nin) — mevcut `colors.text`.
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
  expect(kontrast(String(renk(u, "EŞLEŞTİRİLMEMİŞ")), colors.dangerSoft)).toBeGreaterThanOrEqual(4.5);
  // Uygulamanın öteki dangerSoft bantlarıyla (StmUyumBandi, EstopMandalBandi) AYNI metin rengi — sarı "BAĞLI DEĞİL" ile karışmaz.
  expect(renk(u, "EŞLEŞTİRİLMEMİŞ")).toBe(colors.text);
});

it("KARŞIT: eşleştirilmemiş sinyali var ama soket AÇIK ve geçerli → CANLI (başka cihazın 401'i bu bağlantıyı yalanlamaz)", () => {
  mockCanli = { wsConnected: true, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("CANLI")).not.toBeNull();
  expect(u.queryByText("EŞLEŞTİRİLMEMİŞ")).toBeNull();
});

it("KRİTİK SIRA (DA-37): tanıtımda (örnek kart 'bağlı') cihaz satırı gerçeği söyler: kopuk → eşleştirilmemiş → bağlı", () => {
  const satir = () => ["CANLI", "BAĞLI DEĞİL", "EŞLEŞTİRİLMEMİŞ"].filter((m) => u.queryByText(m));
  mockCanli = { wsConnected: true, gercekWsConnected: false };
  const u = render(<DashboardScreen />);
  expect([satir(), u.getByTestId("ana-cihaz-ozeti").props.children]).toEqual([["BAĞLI DEĞİL"], "Cihaza bağlı değil"]);
  mockCanli = { wsConnected: true, gercekWsConnected: false, eslesmemis: true };
  u.rerender(<DashboardScreen />);
  expect(satir()).toEqual(["EŞLEŞTİRİLMEMİŞ"]);
  mockCanli = { wsConnected: true, gercekWsConnected: true };
  u.rerender(<DashboardScreen />);
  expect(satir()).toEqual(["CANLI"]);
  expect(u.getByTestId("ana-cihaz-ozeti").props.children).not.toBe("Cihaza bağlı değil");
});

it("KARŞIT: eşleşmiş, soket kapalı → eskisi gibi ÇEVRİMDIŞI (sarı; UX-101'den beri TR 'BAĞLI DEĞİL')", () => {
  mockCanli = { wsConnected: false };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("EŞLEŞTİRİLMEMİŞ")).toBeNull();
  expect(renk(u, "BAĞLI DEĞİL")).toBe("#f59e0b");
});
