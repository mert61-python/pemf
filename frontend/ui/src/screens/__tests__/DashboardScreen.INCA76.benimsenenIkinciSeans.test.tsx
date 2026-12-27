// Author: mertaygn, cglrgrkn
/**
 * INC-A-76 (5) (Y736 · XS-G8.5-2) — Ana Ekran'da başka istemciden BENİMSENEN İKİNCİ seansın gözlem notu o seansa aittir.
 * Seanslar bilgisayardan art arda başlatılır, telefon Ana Ekran'da açıktır. Canlı görüntü seansın adını hemen, 2 sn'lik mutabakat seans
 * no'sunu sonradan verir. KUSUR (a:G8.5 tek başına): biten seansın no'su kancada kalıyor, yeni no gelince yeni hayvanın adı "öncekinin adı"
 * sayılıp düşüyordu → not adsız; mutabakattan önce durdurulursa ÖNCEKİ hayvanın kaydına yazılırdı. Düzeltme `useSessionControl.benimse`
 * (INC-B-46 (2)) + `useGozlemNotuKenari` (INC-A-74 (3)) BİRLİKTE; ikisinin birleşimini yalnız bu dosya ölçer.
 * DA-01 / DA-02 (2.4.4): birinci seansın bittiği hiç görülmeden başlayan ikinci seans (`useSeansBenimseme`) — ikinci `describe`.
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
let mockBagli = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockBagli, eslesmemis: false, sonVeriZamani: null, telemetryStale: false, connectionQuality: "live", haveRealData: true,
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
  mockBagli = true;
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

/**
 * DA-01 (INC-A-78 · TD-G86-4) — kanca BİRİNCİ seansın bittiğini HİÇ görmeden ikincisi başlar (telefon arkada / iki mutabakat arası: `isActive`
 * düşmez). Eskiden ad canlı görüntüden hemen, no 2 sn sonra geliyordu; arada durdurulursa Boncuk'un notu Pamuk'un kaydına (41) yazılırdı.
 */
describe("DA-01 — birinci seansın bittiği görülmeden başlayan ikinci seansın notu", () => {
  async function ilkSeans(ad = "Pamuk") {
    goruntu(false, "");
    const u = render(<DashboardScreen />);
    await ilerle(0);
    await uzaktanBaslat(u, 41, ad);
    await ilerle(2100); // no 41 öğrenildi
    return u;
  }

  it("KRİTİK SIRA: görüntü VAR → YOK → VAR, mutabakat görmeden durdurulur → not 41'e BAĞLANMAZ", async () => {
    const u = await ilkSeans();
    goruntu(false, "");
    await ciz(u);
    await uzaktanBaslat(u, 42, "Boncuk");
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: null });
  });

  it("KRİTİK SIRA: görüntü hiç boşalmadı, yalnız hayvanın adı değişti → not 41'e BAĞLANMAZ", async () => {
    const u = await ilkSeans();
    await uzaktanBaslat(u, 42, "Boncuk");
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: null });
  });

  it("KRİTİK SIRA: aynı adlı hayvanla yeni seans (ad değişmez) → not 41'e BAĞLANMAZ", async () => {
    const u = await ilkSeans();
    goruntu(false, "");
    await ciz(u);
    await uzaktanBaslat(u, 42, "Pamuk");
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Pamuk", dbSessionId: null });
  });

  it("KRİTİK SIRA (geç gelen veri): no sonra öğrenilir → 42; mutabakat yeni seansta da SÜRER (uzakta bitince kart kapanır)", async () => {
    const u = await ilkSeans();
    await uzaktanBaslat(u, 42, "Boncuk");
    await ilerle(2100);
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: 42 });
    const v = await ilkSeans();
    await uzaktanBaslat(v, 42, "Boncuk");
    await uzaktanBitir(v);
    expect(v.queryByTestId("ana-seans-karti")).toBeNull();
  });

  it("KRİTİK SIRA: 41 için yola çıkmış mutabakat yanıtı 42 başladıktan SONRA gelir → eski no geri yazılmaz, yeni kart kapanmaz", async () => {
    const u = await ilkSeans();
    const birak: ((r: Response) => void)[] = [];
    const gercek = globalThis.fetch as unknown as (u: string) => Promise<Response>;
    (globalThis as { fetch?: unknown }).fetch = jest.fn((a: string) =>
      a.endsWith("/session/active") ? new Promise<Response>((coz) => { birak.push(coz); }) : gercek(a));
    await ilerle(2100);
    expect(birak.length).toBe(1);
    (globalThis as { fetch?: unknown }).fetch = gercek;
    await uzaktanBaslat(u, 42, "Boncuk");
    await act(async () => { birak[0](yanit({ is_active: true, db_session_id: 41, elapsed_sec: 5 })); });
    await ilerle(0);
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: null });
  });

  it("KRİTİK SIRA (DA-02 · DG-2): önceki seans ADSIZDI (AI Pro) → yeni hayvanın adı no'sundan önce gelse de notta durur", async () => {
    const u = await ilkSeans("");
    await uzaktanBaslat(u, 42, "Boncuk");
    await ilerle(2100);
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: 42 });
  });

  it("KRİTİK SIRA (DA-02 · DG-3): ad seans SIRASINDA değişti, sonraki seans adsız → ne eski ne yeni ad taşınır", async () => {
    const u = await ilkSeans("Boncuk");
    goruntu(true, "Boncuk (Van)"); // kayıt başka cihazda düzeltildi; seans aynı
    await ciz(u);
    await ilerle(2100);
    suren = 42;
    goruntu(true, "");
    await ciz(u);
    await ilerle(2100);
    expect(await durdurVeNotuAc(u)).toMatchObject({ patientName: "", dbSessionId: 42 });
  });

  it("KRİTİK SIRA: Durdur UÇUŞTAYKEN başka hayvanın seansı başlar → not durdurulan seansın çiftiyle (Pamuk, 41) kalır", async () => {
    const u = await ilkSeans();
    let bitir: ((r: Response) => void) | null = null;
    const gercek = globalThis.fetch as unknown as (a: string) => Promise<Response>;
    (globalThis as { fetch?: unknown }).fetch = jest.fn((a: string) =>
      a.endsWith("/session/stop") ? new Promise<Response>((coz) => { bitir = coz; }) : gercek(a));
    await act(async () => void fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi"))));
    await ilerle(0);
    goruntu(false, "");
    await ciz(u);
    await uzaktanBaslat(u, 42, "Boncuk"); // öteki cihaz
    await ilerle(2100); // mutabakat artık 42 diyor
    await act(async () => { bitir!(yanit({ status: "success" })); });
    suren = null;
    goruntu(false, "");
    await ciz(u);
    await act(async () => void fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac")));
    expect(JSON.parse(u.getByTestId("gozlem-penceresi").props.children as string)).toMatchObject({ patientName: "Pamuk", dbSessionId: 41 });
  });
});

describe("DA-05 (INC-B-49 DG-4) — canlı bağlantı YOKKEN durdurulan seansın adı", () => {
  async function kopuk(no: number) {
    goruntu(false, "");
    const u = render(<DashboardScreen />);
    await ilerle(0);
    await uzaktanBaslat(u, 41, "Pamuk");
    await ilerle(2100);
    mockBagli = false;
    await ciz(u);
    suren = no; // canlı görüntü donuk: hâlâ Pamuk
    await ilerle(2100);
    await act(async () => void fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi"))));
    await ilerle(0);
    mockBagli = true; // donuk görüntüde not satırı bekler (`useGozlemNotuGosterilebilir`); bağlantı gelince çıkar
    goruntu(false, "");
    await ciz(u);
    await act(async () => void fireEvent.press(u.getByTestId("ana-gozlem-satiri-ac")));
    return JSON.parse(u.getByTestId("gozlem-penceresi").props.children as string) as { patientName: string; dbSessionId: number | null };
  }

  it("KRİTİK SIRA: 41 (Pamuk) bitti, 42 başladı (no HTTP'den geldi, ad gelmedi) → not adsız, 42'ye", async () => {
    expect(await kopuk(42)).toMatchObject({ patientName: "", dbSessionId: 42 });
  });

  it("KARŞIT: aynı seans sürüyor → not Pamuk'un, 41'e", async () => {
    expect(await kopuk(41)).toMatchObject({ patientName: "Pamuk", dbSessionId: 41 });
  });
});
