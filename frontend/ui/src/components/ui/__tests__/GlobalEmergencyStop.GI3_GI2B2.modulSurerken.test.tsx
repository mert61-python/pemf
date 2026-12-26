// Author: mertaygn, cglrgrkn
/**
 * GI3 GI2-B.2 (DÜŞÜK) — geliştirici MODÜLÜ sürerken Kontrol dışına geçilince kayan ACİL DURDUR GÖRÜNÜR (yalnız görünürlük).
 * ==================================================================================================================================
 * ÖLÇÜLEN KUSUR (uç 3e4ae26d): modül paneli (Kontrol sekmesi) "Başlat"la sürücüyü sürdürür; operatör başka ekrana geçince panel sökülür
 * ama modül SÜRMEYE devam eder. Kayan düğmenin görünürlüğü yalnız canlı anlık görüntüden (bobin `running`, `activeTreatment`, STM
 * belirsizliği, teyitsiz durdurma) — modül sürüşü orada YOK → kabukta hiçbir ACİL DURDUR çizilmiyordu.
 * Düzeltme: modül sürüşü istemcide izlenir (`services/moduller` — başlat / durdur / bırak / seç / gizle yanıtları + `/moduller/durum`
 * `surucu.bobin`); sürüş sürerken kayan düğme görünür ve durumu yoklar (sürücü "bobin: false" deyince ya da etkin modül kalmayınca kalkar).
 * ACİL DURDUR davranışı bit bit aynı (`performEmergencyStop`; sunucu modüllere zaten yayar).
 * SAHTE (en alt kat): apiClient (`/moduller/*` URL tablosu), canlı veri (boşta), `performEmergencyStop`, kabuk süsleri.
 * GERÇEK: AppShell, GlobalEmergencyStop, örnek modül paneli, `useModul`, `modulApi`.
 */
type Yanit = { durum: number; govde: unknown };
let mockTablo: Record<string, Yanit> = {};
const mockCagri: string[] = [];
function mockYanitla(yol: string, opts?: { onHttpError?: (d: number, m?: string, ham?: unknown) => void }) {
  mockCagri.push(yol);
  const y = mockTablo[yol];
  if (!y) return null;
  if (y.durum >= 400) {
    opts?.onHttpError?.(y.durum, undefined, y.govde);
    return null;
  }
  return y.govde;
}
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (yol: string, _fb: unknown, opts?: never) => mockYanitla(yol, opts)),
  apiPost: jest.fn(async (yol: string, _g: unknown, _fb: unknown, opts?: never) => mockYanitla(yol, opts)),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true, calisiyordu: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline", patient: null,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, frequencyHz: 0, dutyCycle: 0, measuredFields: [] })),
      notifications: [], system: {},
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import OrnekPanel from "@/moduller/ornek/Panel";
import { performEmergencyStop } from "@/services/emergencyStop";
import { modulApi } from "@/services/moduller";
import type { RouteKey } from "@/types/domain";

const SURUYOR = { durum: 200, govde: { etkin: "ornek", canli: true, hata: null, surucu: { bobin: true } } };
const DURDU = { durum: 200, govde: { etkin: "ornek", canli: true, hata: null, surucu: { bobin: false } } };
const kabuk = (rota: RouteKey, icerik: React.ReactNode) => (
  <AppShell activeRoute={rota} title="T" subtitle="" onRouteChange={jest.fn()}>
    {icerik}
  </AppShell>
);
const durdurmaSayisi = (u: ReturnType<typeof render>) => u.queryAllByLabelText(/acil durdur/i).length;
const bekle = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
};

let hataSus: jest.SpyInstance;
beforeEach(async () => {
  mockTablo = { "/moduller/baslat": { durum: 200, govde: {} }, "/moduller/durdur": { durum: 200, govde: {} }, "/moduller/durum": DURDU };
  await modulApi.durdur(); // önceki testin sürüşü sıfırlanır (modül düzeyi durum dosya içinde paylaşılır)
  mockCagri.length = 0;
  (performEmergencyStop as jest.Mock).mockClear();
  hataSus = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  hataSus.mockRestore();
  jest.useRealTimers();
});

/** Kontrol'deki modül panelinden "Başlat" → sürücü sürüyor; sonra operatör başka rotaya geçer (panel sökülür). */
async function modulBaslatVeAyril(u: ReturnType<typeof render>) {
  await bekle();
  mockTablo["/moduller/durum"] = SURUYOR;
  await act(async () => {
    fireEvent.press(u.getByTestId("modul-ornek-baslat"));
  });
  await bekle();
  expect(mockCagri).toContain("/moduller/baslat"); // aparat: başlatma GERÇEKTEN gitti
  u.rerender(kabuk("patients", <></>));
  await bekle();
}

it("KIRMIZI (GI2-B.2): modül sürerken başka ekrana geçilince kayan ACİL DURDUR GÖRÜNÜR ve basınca AYNI durdurma yolu", async () => {
  const u = render(kabuk("control", <OrnekPanel />));
  await modulBaslatVeAyril(u);
  expect(durdurmaSayisi(u)).toBe(1);
  await act(async () => {
    fireEvent.press(u.getByLabelText(/acil durdur/i));
  });
  expect(performEmergencyStop).toHaveBeenCalledTimes(1);
});

it("sürücü 'bobin: false' bildirince (yoklama) kayan düğme KALKAR; etkin modül kalmayınca da", async () => {
  jest.useFakeTimers();
  const u = render(kabuk("control", <OrnekPanel />));
  await modulBaslatVeAyril(u);
  expect(durdurmaSayisi(u)).toBe(1);
  mockTablo["/moduller/durum"] = DURDU;
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  await bekle();
  expect(durdurmaSayisi(u)).toBe(0);
  // yeniden başlat → görünür; sonra sunucu "etkin modül yok" (ör. Ayarlar'dan gizlendi / bırakıldı) → kalkar
  u.rerender(kabuk("control", <OrnekPanel />));
  await modulBaslatVeAyril(u);
  expect(durdurmaSayisi(u)).toBe(1);
  mockTablo["/moduller/durum"] = { durum: 409, govde: { detail: { kod: "etkinModulYok", alan: "" } } };
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
  await bekle();
  expect(durdurmaSayisi(u)).toBe(0);
});

it("karşıt: panelden 'Durdur' → kayan düğme çizilmez; modül hiç sürmediyse boşta kabukta ACİL DURDUR yok (gürültü yok)", async () => {
  const u = render(kabuk("control", <OrnekPanel />));
  await bekle();
  expect(durdurmaSayisi(u)).toBe(0);
  await modulBaslatVeAyril(u);
  expect(durdurmaSayisi(u)).toBe(1);
  u.rerender(kabuk("control", <OrnekPanel />));
  mockTablo["/moduller/durum"] = DURDU;
  await act(async () => {
    fireEvent.press(u.getByTestId("modul-ornek-durdur"));
  });
  await bekle();
  u.rerender(kabuk("patients", <></>));
  await bekle();
  expect(durdurmaSayisi(u)).toBe(0);
});
