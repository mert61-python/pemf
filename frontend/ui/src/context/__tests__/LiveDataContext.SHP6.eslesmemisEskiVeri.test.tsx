// Author: mertaygn, cglrgrkn
/**
 * SHP-6 (2) · GÜVENLİK (istem 136 G1; sahip 21-12: "eşleşmeyi kaldırdım, yeşil görünüyor, hâlâ canlı yazıyor").
 * ==========================================================================================================
 * Eşleşmesi kaldırılan telefon cihazın ESKİ canlı durumunu göstermeyi sürdürüyordu (hasta adı, çalışan bobin, "Cihaz Ağı" yeşil):
 * backend artık o soketi 1008 ile kapatıyor (backend/server/tests/test_SHP6_…), telefonda ise son anlık görüntü ekranda kalıyordu.
 * İSTENEN: eşleştirilmemiş sinyali (`eslesmeDurumu`) + canlı soket KAPALI → anlık görüntü boşalır, `haveRealData` false.
 * GEÇ GELEN VERİ: sinyal ve soket kapanışı İKİ SIRADA da gelir; açık ve geçerli bir soket varken (başka cihazın 401'i) veri SİLİNMEZ.
 * ACİL DURDUR: bobin çalışırken eşleşme düşerse kayan düğme "(bağlantı yok)" ile KALIR (eşleştirmesiz çalışır — backend anahtarsız).
 * Sahte olan yalnız WS taşıması (mesajlar enjekte edilir) + ağ servisleri.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "t",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "b",
}));

const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { Text } from "react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { eslesmeGerekli, eslesmeTamam } from "@/services/eslesmeDurumu";

function Probe() {
  const { snapshot, haveRealData, eslesmemis, wsConnected } = useLiveData();
  const calisan = (snapshot.coils ?? []).filter((c) => c?.running).length;
  return (
    <Text testID="durum" accessibilityHint={String(wsConnected)}>
      {[snapshot.gateway, snapshot.stm, snapshot.patient?.name || "-", calisan, String(haveRealData), String(eslesmemis)].join("|")}
    </Text>
  );
}

const bobin = (id: number, running: boolean) => ({
  id, running, connected: true, stm32Driven: id <= 7, frequencyHz: running ? 87 : 0, dutyCycle: running ? 40 : 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const CANLI = {
  type: "snapshot",
  data: {
    gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline",
    patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 1)),
    notifications: [], system: {},
  },
};

const durum = (u: ReturnType<typeof render>) => String(u.getByTestId("durum").props.children);
const acik = (u: ReturnType<typeof render>) => String(u.getByTestId("durum").props.accessibilityHint);
const soket = async (acik: boolean) => act(async () => mockWs.onState?.(acik));
const gonder = async (m: unknown) => act(async () => mockWs.onMessage?.(m));

async function canliEkran() {
  const u = render(
    <LiveDataProvider>
      <Probe />
      <GlobalEmergencyStop />
    </LiveDataProvider>,
  );
  await act(async () => {}); // saklı anahtar yüklendi → soket kuruldu (`connectPemfWebSocket` çağrıldı)
  await soket(true);
  await gonder(CANLI);
  expect(durum(u)).toBe("online|online|Boncuk|1|true|false"); // aparat: gerçek canlı durum ekranda
  expect(acik(u)).toBe("true"); // aparat: soket AÇIK sayılıyor
  return u;
}

beforeEach(() => act(() => eslesmeTamam()));
afterEach(() => act(() => eslesmeTamam()));

describe("SHP-6 (2) — eşleşmesi kaldırılan telefon eski canlı durumu göstermez", () => {
  it("KRİTİK (sinyal ÖNCE, soket SONRA kapanır): soket kapanınca hasta adı / bobin / 'Cihaz Ağı' silinir, veri 'gerçek' sayılmaz", async () => {
    const u = await canliEkran();
    await act(async () => eslesmeGerekli());
    expect(durum(u)).toBe("online|online|Boncuk|1|true|true"); // soket hâlâ açık: başka cihazın 401'i canlı veriyi silmez
    await soket(false); // backend 1008 ile kapattı
    expect(durum(u)).toBe("offline|offline|-|0|false|true");
  });

  it("KRİTİK (soket ÖNCE kapanır, sinyal SONRA gelir): sinyal gelince silinir", async () => {
    const u = await canliEkran();
    await soket(false);
    expect(durum(u)).toBe("online|online|Boncuk|1|true|false"); // KARŞIT: yalnız kopma son değerleri silmez (eski davranış)
    await act(async () => eslesmeGerekli());
    expect(durum(u)).toBe("offline|offline|-|0|false|true");
  });

  it("GÜVENLİK: bobin çalışırken eşleşme düşerse kayan ACİL DURDUR '(bağlantı yok)' ile EKRANDA KALIR", async () => {
    const u = await canliEkran();
    expect(u.queryAllByLabelText(/acil durdur/i).length).toBeGreaterThanOrEqual(1);
    await soket(false);
    await act(async () => eslesmeGerekli());
    expect(durum(u)).toBe("offline|offline|-|0|false|true");
    expect(u.queryAllByLabelText(/acil durdur/i).length).toBeGreaterThanOrEqual(1);
    expect(u.queryByText(/bağlantı yok/)).not.toBeNull();
  });

  it("KARŞIT: yeniden eşleşip soket açılınca yeni canlı durum GÖRÜNÜR (silme yapışkan değil)", async () => {
    const u = await canliEkran();
    await soket(false);
    await act(async () => eslesmeGerekli());
    await act(async () => eslesmeTamam());
    await soket(true);
    await gonder(CANLI);
    expect(durum(u)).toBe("online|online|Boncuk|1|true|false");
  });
});

// INC-G1-12 (erken inceleme G1-SHP6-1, DÜŞÜK · SHP-6 gerilemesi): eşleşme düşünce anlık görüntü mockSnapshot'a çevriliyor, ACİL DURDUR'un
// teyit / mandal alanları SİLİNİYORDU. Teyitsiz ACİL DURDUR'dan sonra (D1.E04: backend running:false yayınlar, STM çevrimiçi → useStmBelirsiz
// kilidi sıfır) kayan düğmeyi yalnız `estopTeyit.teyitli=false` tutuyordu → eşleşme kaldırılınca düğme KAYBOLUYORDU. Güvenlik durumu (teyit +
// mandal) cihazın ESKİ canlı verisi değildir; eşleşme düşse de korunur (dürüst: "durdurma doğrulanamadı" sürer).
function MandalProbe() {
  const { snapshot } = useLiveData();
  return <Text testID="mandal">{String(snapshot.estopMandali?.aktif === true)}</Text>;
}

describe("INC-G1-12 — eşleşme düşünce ACİL DURDUR teyit / mandal durumu silinmez", () => {
  it("KRİTİK: teyitsiz ACİL DURDUR sonrası (bobinler running:false, STM çevrimiçi) eşleşme düşerse kayan ACİL DURDUR EKRANDA KALIR", async () => {
    const u = render(
      <LiveDataProvider>
        <Probe />
        <MandalProbe />
        <GlobalEmergencyStop />
      </LiveDataProvider>,
    );
    await act(async () => {});
    await soket(true);
    await gonder({
      type: "snapshot",
      data: {
        ...CANLI.data,
        coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, false)),
        estopTeyit: { teyitli: false, calisiyordu: true, zaman: 5 },
        estopMandali: { aktif: true, neden: "manual", zaman: 5 },
      },
    });
    expect(u.queryAllByLabelText(/acil durdur/i).length).toBeGreaterThanOrEqual(1); // aparat: yalnız teyitsizlik tutuyor
    await soket(false);
    await act(async () => eslesmeGerekli());
    expect(durum(u)).toBe("offline|offline|-|0|false|true"); // eski canlı veri (hasta, bobin, ağ) yine silindi
    expect(u.queryAllByLabelText(/acil durdur/i).length).toBeGreaterThanOrEqual(1);
    expect(u.getByTestId("mandal").props.children).toBe("true"); // mandal da korunur (gözlem notu / Sıfırla akışı)
  });
});
