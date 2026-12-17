/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * HU-242.2 (b) (Y538 · LE2-2): eşleştirilmemiş telefonda Hastalar "Hastalar yüklenemedi. Bağlantıyı kontrol edin." diyordu — bağlantı VAR,
 * eksik olan eşleştirme kodu (şerit doğru eylemi söylüyordu, liste yanıltıyordu). SÖZLEŞME: sinyal (`eslesmeDurumu`) varken liste eylemi
 * söyler; GEÇ GELEN VERİ — sinyal liste hatasından SONRA gelse de metin yeniden hesaplanır; kodla eşleşince liste kendiliğinden yüklenir.
 * Gerçek bağlantı hatasında eski metin AYNEN; sunucunun 503 gerekçesi önce gelir (KP-5 · 17).
 * GERÇEK: AuthProvider, UserModeProvider, OperatorProvider, AppNavProvider, PatientScreen, apiClient, eslesmeDurumu. Sahte yalnız `fetch`.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/services/supabaseAuth", () => {
  const aparat = require("../../context/__tests__/operatorAparati");
  return {
    ...aparat.supabaseSahte(""),
    getCurrentSession: async () => ({ access_token: "x", user: { email: "dr.a@klinik.com", user_metadata: {} } }),
  };
});
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React, { act, useEffect } from "react";
import { View } from "react-native";
import { AuthProvider } from "@/context/AuthContext";
import { UserModeProvider, useUserMode } from "@/context/UserModeContext";
import { OperatorProvider } from "@/context/OperatorContext";
import { AppNavProvider } from "@/context/AppNavContext";
import { PatientScreen } from "@/screens/PatientScreen";
import { eslesmeGerekli, eslesmeTamam } from "@/services/eslesmeDurumu";
import { Sahne, sahteSunucu } from "../../context/__tests__/operatorAparati";

const A = "dr.a@klinik.com";
const ESLESMEMIS = "Bu cihaz eşleştirilmemiş — hastaları görmek için cihaz ekranındaki eşleştirme kodunu girin.";
const BAGLANTI = "Hastalar yüklenemedi. Bağlantıyı kontrol edin.";
const HASTA = { id: "p1", name: "HastaA", species: "Kedi", breed: "", age: 3, weight: 4, owner_name: "", owner_phone: "",
  operator_email: A, created_at: "2026-10-01 10:00:00" };

function Mod({ children }: { children: React.ReactNode }) {
  const { setUserMode, userMode } = useUserMode();
  useEffect(() => { setUserMode("veterinarian"); }, [setUserMode]);
  return userMode ? <>{children}</> : null;
}

let s: Sahne;
let hastaYaniti: "eslesmemis" | "ag" | "tamam" | "503" = "tamam";
let hastaIstegi = 0;
beforeEach(() => {
  jest.useFakeTimers();
  eslesmeTamam();
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  eslesmeTamam();
  jest.useRealTimers();
});

async function kur() {
  const sunucu = sahteSunucu([{ email: A, display_name: "Dr. A" }], (yol, _g, yontem) => {
    if (yontem === "GET" && yol === "/patients") {
      hastaIstegi++;
      if (hastaYaniti === "eslesmemis") return [401, { detail: "Bu cihaz eşleştirilmemiş — cihaz ekranındaki eşleştirme kodunu girin.", kod: "eslestirilmemis" }];
      if (hastaYaniti === "503") return [503, { detail: "Veritabanı açılamıyor — (arka uç)." }];
      if (hastaYaniti === "ag") throw new TypeError("Network request failed");
      return [200, { status: "success", data: [HASTA] }];
    }
    return undefined;
  });
  global.fetch = sunucu.fetchSahte as unknown as typeof fetch;
  await s.ciz(
    <AuthProvider>
      <UserModeProvider>
        <Mod>
          <OperatorProvider>
            <AppNavProvider navigateTo={() => undefined}>
              <View><PatientScreen /></View>
            </AppNavProvider>
          </OperatorProvider>
        </Mod>
      </UserModeProvider>
    </AuthProvider>,
  );
  // Ağ hatasında apiClient geri çekilmeli yeniden dener → sahte zamanı yeterince ilerlet
  for (let i = 0; i < 12; i++) await s.ilerlet(2500);
  await s.bosalt(10);
}

it("KRİTİK HU-242.2 (b): eşleşmemiş (401 + kod) → liste EŞLEŞTİRME eylemini söyler, 'Bağlantıyı kontrol edin' DEMEZ", async () => {
  hastaYaniti = "eslesmemis";
  await kur();
  expect(s.metin()).toContain(ESLESMEMIS);
  expect(s.metin()).not.toContain(BAGLANTI);
});

it("KRİTİK GEÇ GELEN VERİ: sinyal liste hatasından SONRA gelir → metin değişir; eşleşince liste KENDİLİĞİNDEN yüklenir", async () => {
  hastaYaniti = "ag";
  await kur();
  expect(s.metin()).toContain(BAGLANTI);
  await act(async () => {
    eslesmeGerekli();
  });
  await s.bosalt(5);
  expect(s.metin()).toContain(ESLESMEMIS);
  hastaYaniti = "tamam";
  const once = hastaIstegi;
  await act(async () => {
    eslesmeTamam();
  });
  await s.ilerlet(50);
  await s.bosalt(10);
  expect(hastaIstegi).toBe(once + 1); // "Tekrar dene"ye basmadan yeniden yüklendi
  expect(s.metin()).not.toContain(ESLESMEMIS);
  expect(s.metin()).not.toContain(BAGLANTI);
});

it("KARŞIT: gerçek bağlantı hatası eski metin; sunucunun 503 gerekçesi eşleşmemişken de ÖNCE gelir", async () => {
  hastaYaniti = "ag";
  await kur();
  expect(s.metin()).toContain(BAGLANTI);
  await s.sok();
  s = new Sahne();
  hastaYaniti = "503";
  await act(async () => {
    eslesmeGerekli();
  });
  await kur();
  expect(s.metin()).toContain("Veritabanı açılamıyor");
});
