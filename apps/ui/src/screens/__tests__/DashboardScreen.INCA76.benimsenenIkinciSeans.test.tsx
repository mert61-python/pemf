// Author: mertaygn, cglrgrkn
/**
 * INC-A-76 (5) (Y736 · XS-G8.5-2) — Ana Ekran'da başka istemciden BENİMSENEN İKİNCİ seansın gözlem notu o seansa aittir.
 * Seanslar bilgisayardan art arda başlatılır, telefon Ana Ekran'da açıktır. Canlı görüntü seansın adını hemen, 2 sn'lik mutabakat seans
 * no'sunu sonradan verir. KUSUR (a:G8.5 tek başına): biten seansın no'su kancada kalıyor, yeni no gelince yeni hayvanın adı "öncekinin adı"
 * sayılıp düşüyordu → not adsız; mutabakattan önce durdurulursa ÖNCEKİ hayvanın kaydına yazılırdı. Düzeltme `useSessionControl.benimse`
 * (INC-B-46 (2)) + `useGozlemNotuKenari` (INC-A-74 (3)) BİRLİKTE; ikisinin birleşimini yalnız bu dosya ölçer.
 * GERÇEK: DashboardScreen, useSessionControl, useGozlemNotuKenari, apiClient, seans kartı. SAHTE: `fetch`, canlı görüntü, not penceresi.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api", bridgeBaseUrl: "http://127.0.0.1:65530/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ObservationNotesModal: (p: { visible: boolean; session: unknown }) => (p.visible ? <Text testID="gozlem-penceresi">{JSON.stringify(p.session)}</Text> : null),
  };
});
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false, connectionQuality: "live", haveRealData: true,
    sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DashboardScreen } from "@/screens/DashboardScreen";

type Cizim = ReturnType<typeof render>;
/** Cihazda süren seansın no'su (`/session/active`); yoksa null. */
let suren: number | null = null;
const yanit = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });

/** Canlı görüntü: `ad` verildiyse o hayvanla seans sürüyor. */
function goruntu(aktif: boolean, ad: string) {
  mockSnap = {
    gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: ad, species: ad ? "Kedi" : "" }, notifications: [], system: {},
    activeTreatment: { isActive: aktif, mode: aktif ? "Otomatik" : "", frequencyHz: 15, intensityMt: 1.2, remainingMin: 30, elapsedSec: 0, durationSec: 1800 },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: aktif, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
      objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] })),
  };
}
const ilerle = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const ciz = async (u: Cizim) => {
  u.rerender(<DashboardScreen />);
  await ilerle(0);
};
/** Seans bilgisayardan başlatıldı: canlı görüntü hemen, no mutabakatla gelir. */
async function uzaktanBaslat(u: Cizim, no: number, ad: string) {
  suren = no;
  goruntu(true, ad);
  await ciz(u);
}
async function uzaktanBitir(u: Cizim) {
  suren = null;
  goruntu(false, "");
  await ciz(u);
  await ilerle(2100); // mutabakat kapanışı öğrenir
}
/** Telefondan Durdur; sunucu HTTP yanıtından ÖNCE hastayı boşaltıp yayınlar (INC-A-53 (2a)). */
async function durdurVeNotuAc(u: Cizim) {
  await act(async () => {
    goruntu(true, "");
    u.rerender(<DashboardScreen />);
    fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
  });
  await ilerle(0);
  goruntu(false, "");
  await ciz(u);
  await act(async () => void fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac")));
  return JSON.parse(u.getByTestId("gozlem-penceresi").props.children as string) as { patientName: string; dbSessionId: number | null };
}

beforeEach(() => {
  jest.useFakeTimers();
  suren = null;
  (globalThis as { fetch?: unknown }).fetch = jest.fn(async (u: string) => {
    if (u.endsWith("/session/active")) return yanit(suren === null ? { is_active: false } : { is_active: true, db_session_id: suren, elapsed_sec: 0 });
    if (u.endsWith("/session/stop")) suren = null;
    return yanit({ status: "success" });
  });
});
afterEach(() => jest.useRealTimers());

describe("INC-A-76 (5) — benimsenen ikinci seansın notu", () => {
  /** 41 no'lu 'Pamuk' seansı bitti, 42 no'lu 'Boncuk' seansı başladı; ikisi de bilgisayardan. */
  async function ikinciSeans() {
    goruntu(false, "");
    const u = render(<DashboardScreen />);
    await ilerle(0);
    await uzaktanBaslat(u, 41, "Pamuk");
    await ilerle(2100);
    await uzaktanBitir(u);
    await uzaktanBaslat(u, 42, "Boncuk");
    return u;
  }

  it("KRİTİK SIRA: no mutabakatla geldikten sonra durdurulur → notta ikinci hayvanın adı ve no'su", async () => {
    const u = await ikinciSeans();
    await ilerle(2100);
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: 42 });
  });

  it("KRİTİK SIRA: no henüz öğrenilmeden durdurulur → not ÖNCEKİ hayvanın kaydına (41) bağlanmaz", async () => {
    expect(await durdurVeNotuAc(await ikinciSeans())).toMatchObject({ patientName: "Boncuk", dbSessionId: null });
  });
});
