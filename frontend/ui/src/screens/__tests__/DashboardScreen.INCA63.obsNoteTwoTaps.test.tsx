// Author: mertaygn, cglrgrkn
/**
 * INC-A-63 (Y708 · erken inceleme A:G8.1) — Ana Ekran gözlem notunun iki kalan kenarı:
 *  DG-11: Durdur bilerek kilitlenmez (D1.82 · Y47). İki basışta İLK isteğin geç gelen "başarısız" yanıtı, süren / başarılı İKİNCİ basışın
 *         "kendi durdurdum" işaretini de siliyordu → not hiç sunulmuyordu. KURAL: her basış yalnız KENDİ işaretini geri alır.
 *  XS-3:  dokunulmamış not satırı sonraki (başka yerde başlatılan) seansın bitişinde yeniden çıkıyordu → yazılan not ÖNCEKİ hastanın kaydına
 *         giderdi. KURAL (Kontrol'le aynı, INC-B-40 (3)): yeni seans başlayınca dokunulmamış satır düşer; AÇIK pencerenin notu silinmez.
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
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ObservationNotesModal: (p: { visible: boolean; session: unknown; onClose: () => void }) =>
      p.visible ? <Text testID="gozlem-penceresi" onPress={p.onClose}>{JSON.stringify(p.session)}</Text> : null,
  };
});
let mockKanca: Record<string, unknown>;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(), ...mockKanca,
  }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: "live", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { DashboardScreen } from "@/screens/DashboardScreen";

const TEDAVI = { mode: "Otomatik", frequencyHz: 15, intensityMt: 1.2, durationSec: 1800 };
const bobinler = (calisiyor: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: calisiyor, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const anlik = (ad: string, calisiyor: boolean) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: ad, species: "Kedi" },
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: bobinler(calisiyor), notifications: [], system: {},
});
type U = ReturnType<typeof render>;
const satir = (u: U) => u.queryByTestId("ana-gozlem-satiri");
const pencere = (u: U) => {
  const el = u.queryByTestId("gozlem-penceresi");
  return el ? (JSON.parse(el.props.children as string) as Record<string, unknown>) : null;
};
const kartDurdur = (u: U) => fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
const durum = async (u: U, ad: string, dbSessionId: number, suruyor: boolean, ek: Record<string, unknown> = {}) => {
  mockKanca = { ...mockKanca, isActive: suruyor, treatment: suruyor ? TEDAVI : null, dbSessionId, ...ek };
  mockSnap = anlik(ad, suruyor);
  u.rerender(<DashboardScreen />);
  await act(async () => {});
};
const baslat = (ad: string, dbSessionId: number, ek: Record<string, unknown> = {}) => {
  mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId, durdurmaTeyitsiz: () => false, ...ek };
  mockSnap = anlik(ad, true);
  return render(<DashboardScreen />);
};
/** Her Durdur basışı ayrı istek: yanıtı test verir. */
const istekler = () => {
  const coz: ((v: boolean) => void)[] = [];
  return { coz, stopSession: jest.fn(() => new Promise<boolean>((r) => void coz.push(r))) };
};

describe("DG-11 — iki kez basılan Durdur", () => {
  it.each([
    ["ilk istek geç 'başarısız' döner, ikinci başarılı", [[0, false], [1, true]]],
    ["ikinci istek önce 'başarısız' döner, ilk sonra başarılı", [[1, false], [0, true]]],
  ] as [string, [number, boolean][]][])("KRİTİK SIRA: %s → seans bitince not SUNULUR", async (_ad, yanitlar) => {
    const { coz, stopSession } = istekler();
    const u = baslat("Boncuk", 60, { stopSession });
    kartDurdur(u);
    kartDurdur(u);
    expect(coz).toHaveLength(2);
    for (const [no, ok] of yanitlar) await act(async () => coz[no](ok));
    await durum(u, "Boncuk", 60, false);
    expect(satir(u)).not.toBeNull();
  });

  it("KARŞIT: iki istek de başarısız → seans sonra başka yerde biterse not SORULMAZ (oradaki not ezilmez)", async () => {
    const { coz, stopSession } = istekler();
    const u = baslat("Boncuk", 61, { stopSession });
    kartDurdur(u);
    kartDurdur(u);
    await act(async () => coz[0](false));
    await act(async () => coz[1](false));
    await durum(u, "Boncuk", 61, false);
    expect(satir(u)).toBeNull();
    expect(pencere(u)).toBeNull();
  });

  it("KARŞIT SIRA: önceki seansın geç 'başarısız' yanıtı SONRAKİ seansın basışını geri almaz", async () => {
    const { coz, stopSession } = istekler();
    const u = baslat("Boncuk", 62, { stopSession });
    kartDurdur(u);
    await durum(u, "Boncuk", 62, false);
    await durum(u, "Pamuk", 63, true);
    kartDurdur(u);
    await act(async () => coz[0](false));
    await durum(u, "Pamuk", 63, false);
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    expect(pencere(u)).toMatchObject({ patientName: "Pamuk", dbSessionId: 63 });
  });
});

describe("XS-3 — dokunulmamış not satırı sonraki seansa kalmaz", () => {
  it("KRİTİK SIRA: A durduruldu (satır dokunulmadı) → B başka yerde başlar ve biter → A'nın satırı geri GELMEZ", async () => {
    const u = baslat("Boncuk", 70);
    kartDurdur(u);
    await durum(u, "Boncuk", 70, false);
    expect(satir(u)).not.toBeNull();
    await durum(u, "Pamuk", 71, true);
    await durum(u, "Pamuk", 71, false);
    expect(satir(u)).toBeNull();
    expect(pencere(u)).toBeNull();
  });

  it("KARŞIT: AÇILMIŞ pencerenin notu silinmez — B bitince A'nın penceresi A'nın adı ve kaydıyla geri gelir", async () => {
    const u = baslat("Boncuk", 72);
    kartDurdur(u);
    await durum(u, "Boncuk", 72, false);
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac"));
    await durum(u, "Pamuk", 73, true);
    expect(pencere(u)).toBeNull(); // seans sürerken pencere kayan ACİL DURDUR'u örtmez
    await durum(u, "Pamuk", 73, false);
    expect(`${pencere(u)?.patientName} ${pencere(u)?.dbSessionId}`).toBe("Boncuk 72");
  });
});
