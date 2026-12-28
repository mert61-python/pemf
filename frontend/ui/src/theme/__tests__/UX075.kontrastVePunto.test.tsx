// Author: mertaygn, cglrgrkn
/**
 * UX-075 (Y562, LİSTE-243-TAMAM) — seçili sekme / ana düğme yazısı OKUNUR ve en küçük yazı 12 px.
 * ====================================================================================================================
 * ÖLÇÜLEN KUSUR (istem 134 UX ölçüsü `ZINCIR\ux\olcu\*.jsonl`): seçili sekme ve ana düğme zemini `colors.primary` (#4F8CFF), yazısı
 * beyaz → kontrast 3,2 : 1 (WCAG AA metin tabanı 4,5 : 1) — "Benim Seanslarım", giriş sekmeleri ("Giriş Yap / Kayıt Ol"), "Görünenleri
 * PDF İndir", "Giriş Yap" gönder düğmesi. En küçük punto (`typography.small` = rf(11)) 320 px telefonda 10 px'e iniyordu.
 * DÜZELTME (tokens.ts TEK sahip): yeni `colors.primaryStrong` (= `gradients.primaryDeep` sonu #2F63D6, beyazla 5,4 : 1) SEÇİLİ ZEMİN
 * içindir; `colors.primary` YAZI / çizgi rengi olarak kalır (koyu zeminde 5,6 : 1 — ikisini tek renkte toplamak matematiksel olarak
 * olanaksız). `typography.small` / `caption` tabanı 12 (ölçekle AŞAĞI inmez).
 * ⚠️ MUTASYON: seçili zemin yeniden `colors.primary` olursa, `primaryStrong` açılırsa ya da punto tabanı kalkarsa KIRMIZI.
 * Cihaz ölçeğine göre punto tabanı: `UX075.punto.test.ts` (jest.resetModules React'i bu dosyada bozardı).
 * Öteki şeritlerin ekranlarındaki seçili zeminler (Hastalar · AI Geçmişi · dil seçici · ev sahibi "Kamerayı Aç") raporda [KOORDİNATÖR].
 */
jest.mock("@supabase/supabase-js", () => {
  const auth = {
    signInWithPassword: jest.fn(async () => ({ error: null })),
    signUp: jest.fn(async () => ({ data: { session: null }, error: null })),
    resetPasswordForEmail: jest.fn(async () => ({ error: null })),
    getSession: jest.fn(async () => ({ data: { session: null } })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
  };
  return { createClient: () => ({ auth }) };
});
const mockApiGet = jest.fn(async (_y: string, fb: unknown) => fb ?? null);
jest.mock("@/services/apiClient", () => ({
  apiGet: (y: string, fb: unknown) => mockApiGet(y, fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  apiDelete: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useKeyboard", () => ({
  useKeyboard: () => ({ acik: false, yukseklik: 0 }),
  KAV_BEHAVIOR_PENCERE: undefined,
  KAV_BEHAVIOR_MODAL: undefined,
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } },
    connectionQuality: "live",
    unreadCount: 0,
    reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { colors, typography } from "@/theme/tokens";
import { AuthScreen } from "@/screens/AuthScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";

/** WCAG 2.x göreli parlaklık + kontrast oranı (#RGB / #RRGGBB). */
function parlaklik(hex: string): number {
  const ham = hex.replace("#", "");
  const h = ham.length === 3 ? ham.split("").map((c) => c + c).join("") : ham;
  const k = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const d = k.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
}
function kontrast(a: string, b: string): number {
  const [x, y] = [parlaklik(a), parlaklik(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Metnin en yakın ZEMİNİ (backgroundColor taşıyan ata). */
function zemin(dugum: any): string | undefined {
  for (let d = dugum; d; d = d.parent) {
    const s = StyleSheet.flatten(d.props?.style) as { backgroundColor?: string } | undefined;
    if (s?.backgroundColor && s.backgroundColor !== "transparent") return s.backgroundColor;
  }
  return undefined;
}
function yaziRengi(dugum: any): string {
  return (StyleSheet.flatten(dugum.props.style) as { color: string }).color;
}

describe("UX-075 — belirteçler (tokens.ts)", () => {
  it("KRİTİK: seçili zemin belirteci beyaz yazıyla ≥ 4,5 : 1; `colors.primary` koyu zeminde YAZI olarak ≥ 4,5 : 1 kalır", () => {
    expect(typeof colors.primaryStrong).toBe("string");
    expect(kontrast(colors.white, colors.primaryStrong)).toBeGreaterThanOrEqual(4.5);
    expect(kontrast(colors.primary, colors.bg)).toBeGreaterThanOrEqual(4.5);
    // Belgelenen kusur: eski seçili zemin beyazla 4,5'in ALTINDA (belirteç neden ayrı).
    expect(kontrast(colors.white, colors.primary)).toBeLessThan(4.5);
  });

  it("varsayılan cihazda punto sırası: small ≤ caption < body < subtitle < title", () => {
    expect(typography.small).toBeLessThanOrEqual(typography.caption);
    expect(typography.caption).toBeLessThan(typography.body);
    expect(typography.body).toBeLessThan(typography.subtitle);
    expect(typography.subtitle).toBeLessThan(typography.title);
  });
});

describe("UX-075 — ekranlar (D şeridinin dosyaları)", () => {
  it("KRİTİK: giriş ekranı — seçili sekme ve 'Giriş Yap' gönder düğmesi yazısı zemininde ≥ 4,5 : 1", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    // Gönder düğmesi ancak geçerli girişle ETKİN (devre dışı zemini ayrı) — ölçü etkin hâlde.
    fireEvent.changeText(u.getByPlaceholderText("E-posta adresi"), "v@klinik.com");
    fireEvent.changeText(u.getByPlaceholderText("Şifre"), "Gizli1234");
    const [sekme, gonder] = u.getAllByText("Giriş Yap"); // sekme önce, gönder düğmesi sonra (ekran sırası)
    expect(zemin(gonder)).not.toBe(colors.panelSoft); // etkin (devre dışı zemini DEĞİL)
    for (const m of [sekme, gonder]) {
      const z = zemin(m);
      expect(z).toBeDefined();
      expect(kontrast(yaziRengi(m), z!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("KRİTİK: Seans Geçmişi — seçili 'Benim Seanslarım' ve 'Dışa aktar' düğmesi (SHP-10) yazısı zemininde ≥ 4,5 : 1", async () => {
    // UX-079 (R243 E:G5-H): boş geçmişte dışa aktarma / klasör düğmeleri GİZLİ → bu kapı en az bir seansla çizer.
    mockApiGet.mockImplementation(async (y: string, fb: unknown) =>
      y.startsWith("/history/?") ? (y.includes("cursor=") ? [] : [{ id: 1, patient_name: "Tekir", session_date: "2026-11-25", start_time: "10:00", session_status: "completed", operator_email: "a@x.com" }]) : fb ?? null,
    );
    const u = render(<TreatmentHistoryScreen />);
    await act(async () => {});
    // Çerçeveli düğmenin kendi zemini yoktur: arkasında sayfa zemini görünür (TG2e, tasarım s. 5).
    for (const [m, z] of [[u.getByText("Benim Seanslarım"), zemin(u.getByText("Benim Seanslarım"))], [u.getByText("Dışa aktar"), zemin(u.getByText("Dışa aktar")) ?? colors.background]] as const) {
      expect(z).toBeDefined();
      expect(kontrast(yaziRengi(m), z!)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
