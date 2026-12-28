// Author: mertaygn, cglrgrkn
/**
 * UX-073 (Y562, LİSTE-243-TAMAM) — uygulama kolu (AuthScreen): çevrimdışı ilk girişte "Sunucuya ulaşılamadı…" doğru ama ilk girişte
 * internetin ŞART olduğu, sonra gerekmediği hiçbir yerde yazmıyordu. Öneri (sahip onaylı): giriş altına "İlk girişte bir kez internet
 * gerekir; sonra cihaz internetsiz çalışır." Giriş ve kayıt kipinde görünür (ikisi de sunucuya gider). Başlatıcı kolu C:G5-L.
 * ⚠️ MUTASYON: not kalkarsa KIRMIZI.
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
import { dilSec } from "@/i18n";
import { AuthScreen } from "@/screens/AuthScreen";

const NOT_TR = "İlk girişte bir kez internet gerekir; sonra cihaz internetsiz çalışır.";
const depo = { setItem: async () => undefined };
afterEach(async () => {
  await act(async () => {
    await dilSec("tr", depo);
  });
});

describe("UX-073 — ilk giriş internet notu", () => {
  it("KRİTİK: giriş kipinde not görünür", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    expect(u.queryAllByText(NOT_TR)).toHaveLength(1);
  });

  it("kayıt kipinde de görünür", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    fireEvent.press(u.getAllByText("Kayıt Ol")[0]);
    expect(u.queryAllByText(NOT_TR)).toHaveLength(1);
  });

  it("şifre sıfırlama kipinde YOK (not ilk girişe dair; sıfırlama ayrı akış)", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    fireEvent.press(u.getByText("Şifremi unuttum?"));
    expect(u.queryAllByText(NOT_TR)).toHaveLength(0);
  });

  it("EN", async () => {
    await act(async () => {
      await dilSec("en", depo);
    });
    const u = render(<AuthScreen />);
    await act(async () => {});
    expect(u.queryAllByText("Internet is needed once, for the first sign-in; after that the device works offline.")).toHaveLength(1);
  });
});
