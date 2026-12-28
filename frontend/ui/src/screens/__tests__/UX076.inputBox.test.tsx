// Author: mertaygn, cglrgrkn
/**
 * UX-076 (Y562) — giriş ekranının kutuları ≥ 44 px dokunma hedefi (ölçü 39 px idi: `paddingVertical: spacing.md` + 14 px yazı,
 * 320 px telefonda daha da az). Taban `touch.min` (ölçekle aşağı inmez, en az 44). Giriş + kayıt kipindeki BÜTÜN kutular.
 * ⚠️ MUTASYON: `styles.input` tabanı silinirse KIRMIZI. Ortak ilkeller: `components/ui/__tests__/UX076.target44.test.tsx`.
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
import { StyleSheet, TextInput } from "react-native";
import { touch } from "@/theme/tokens";
import { AuthScreen } from "@/screens/AuthScreen";

function kutular(u: ReturnType<typeof render>) {
  return u.UNSAFE_getAllByType(TextInput).map((k) => StyleSheet.flatten(k.props.style) as { minHeight?: number });
}

describe("UX-076 — giriş kutuları ≥ 44 px", () => {
  it("KRİTİK: giriş kipinde e-posta + şifre kutusu ≥ touch.min (≥ 44)", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    const k = kutular(u);
    expect(k.length).toBeGreaterThanOrEqual(2);
    expect(touch.min).toBeGreaterThanOrEqual(44);
    for (const s of k) expect(s.minHeight ?? 0).toBeGreaterThanOrEqual(touch.min);
  });

  it("KRİTİK: kayıt kipinde profil + klinik kutuları da ≥ touch.min", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    fireEvent.press(u.getAllByText("Kayıt ol")[0]);
    const k = kutular(u);
    expect(k.length).toBeGreaterThanOrEqual(8);
    for (const s of k) expect(s.minHeight ?? 0).toBeGreaterThanOrEqual(touch.min);
  });
});
