// Author: mertaygn, cglrgrkn
/**
 * INC-A-61 (2) (Y708 · DG-3 / GUV-4 / GUV-5 / TD-1 / TD-2, YÜKSEK — YAYINI TIKAR) — tanıtım engeli kayan ACİL DURDUR'un görünme nedenlerinden
 * ikisini bilmiyordu: geliştirici modülü sürüşü (parametre vardı, üründe HİÇ verilmiyordu) ve TEYİTSİZ durdurma. Tanıtım bu durumlarda
 * açılıyor, sahte görüntü `estopTeyit: null` yazıp çubuğu ekrandan KALDIRIYORDU.
 * ÇAPRAZ KAPI (INCA39 kalıbı): GERÇEK LiveDataProvider + GERÇEK GlobalEmergencyStop + GERÇEK tanıtım deposu — çubuk görünürken tanıtım HİÇBİR
 * durumda açılamaz; tanıtım açıkken neden doğarsa AYNI çizimde gerçek görüntü gelir, çubuk görünür, tanıtım kapanır.
 */
const mockApiPost = jest.fn(async (_p: string, _b?: unknown, _fb?: unknown): Promise<unknown> => ({ status: "success" }));
const mockApiGet = jest.fn(async (_p: string, fb: unknown): Promise<unknown> => fb);
jest.mock("@/services/apiClient", () => ({
  apiGet: (p: string, fb: unknown) => mockApiGet(p, fb),
  apiPost: (p: string, b: unknown, fb: unknown) => mockApiPost(p, b, fb),
  platformAlert: jest.fn(),
  tanitimGecidiKur: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockBasis = { confirmed: true, kartReddetti: false, calisiyordu: true as boolean | undefined };
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn(async () => mockBasis) }));
const mockWs: { onMessage?: (m: unknown) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, onState: (c: boolean) => void) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { tanitimDeposu, useTanitimEngeli } from "@/ogretici/tanitimKarti";
import { modulApi } from "@/services/moduller";

const bobinler = (calisan: number[] = []) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: calisan.includes(id), stm32Driven: true }));
const anlik = (o: Record<string, unknown> = {}) => ({
  type: "snapshot",
  data: {
    gateway: "online", mqtt: "devre_disi", stm: "online", patient: { name: "Gerçek Hasta", species: "", breed: "", owner: "" },
    activeTreatment: { mode: "", isActive: false }, coils: bobinler(), notifications: [], sessions: [], system: {}, ...o,
  },
});

let engel: ReturnType<typeof useTanitimEngeli> = null;
/** Her çizim: (sahte kart gösteriliyor mu, hasta adı) — "aynı çizimde" iddiası ara çizimleri de görür. */
let cizimler: { sahte: boolean; hasta: string }[] = [];
function Yakala() {
  const v = useLiveData();
  engel = useTanitimEngeli(v.gercekSnapshot ?? v.snapshot, v.donanimBelirsiz === true);
  cizimler.push({ sahte: v.tanitimAcik === true, hasta: v.snapshot.patient?.name ?? "" });
  return <Text testID="sahte">{String(v.tanitimAcik)}</Text>;
}
type U = ReturnType<typeof render>;
const cubuk = (u: U) => u.queryByTestId("acil-durdur-cubugu") !== null;
const gonder = (m: unknown) => act(async () => mockWs.onMessage?.(m));
const ciz = async () => {
  mockWs.onMessage = undefined;
  const u = render(
    <LiveDataProvider>
      <Yakala />
      <GlobalEmergencyStop />
    </LiveDataProvider>,
  );
  await waitFor(() => expect(mockWs.onMessage).toBeDefined());
  await act(async () => mockWs.onState?.(true));
  await gonder(anlik());
  return u;
};
const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };

/** Çubuğun BÜTÜN görünme nedenleri — her biri gerçek yoldan doğurulur. */
const NEDENLER: [string, "gercekSuruyor" | "teyitsiz", (u: U) => Promise<void>][] = [
  ["bobin çalışıyor", "gercekSuruyor", async () => void (await gonder(anlik({ coils: bobinler([3]) })))],
  ["seans etkin", "gercekSuruyor", async () => void (await gonder(anlik({ activeTreatment: { mode: "Manuel", isActive: true } })))],
  ["bobin çalışırken STM koptu (belirsiz)", "gercekSuruyor", async () => {
    await gonder(anlik({ coils: bobinler([1]) }));
    await gonder(anlik({ stm: "offline" }));
  }],
  ["geliştirici modülü sürüyor (canlı görüntüde yok)", "gercekSuruyor", async () => void (await act(async () => void (await modulApi.baslat())))],
  ["durdurma TEYİTSİZ, bobin çalışıyordu (backend)", "teyitsiz", async () => void (await gonder(anlik({ estopTeyit: { teyitli: false, calisiyordu: true, zaman: 5 } })))],
  ["durdurma TEYİTSİZ, eski backend (alan yok)", "teyitsiz", async () => void (await gonder(anlik({ estopTeyit: { teyitli: false, zaman: 5 } })))],
  ["çubuğun KENDİ basışı doğrulanamadı (backend iletisi gelmedi)", "teyitsiz", async (u) => {
    mockBasis = { confirmed: false, kartReddetti: false, calisiyordu: true };
    await gonder(anlik({ coils: bobinler([1]) }));
    await act(async () => void fireEvent.press(u.getByTestId("acil-durdur-cubugu")));
    await gonder(anlik()); // bobinler running:false yayınlandı — teyit YOK
  }],
];

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  mockBasis = { confirmed: true, kartReddetti: false, calisiyordu: true };
  engel = null;
  cizimler = [];
});
afterEach(async () => {
  await act(async () => {
    tanitimDeposu.kapat("kullanici");
    await modulApi.durdur();
  });
});

describe("INC-A-61 (2) ÇAPRAZ KAPI — ACİL DURDUR çubuğu görünürken tanıtım AÇILMAZ", () => {
  it.each(NEDENLER)("KRİTİK: %s → çubuk görünür, engel = %s, `ac` açmaz", async (_ad, beklenen, dogur) => {
    const u = await ciz();
    expect(cubuk(u)).toBe(false);
    expect(engel).toBeNull();
    await dogur(u);
    expect(cubuk(u)).toBe(true);
    expect(engel).toBe(beklenen);
    expect(tanitimDeposu.ac(engel)).toBe(beklenen);
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  // Belirsizlik kilidi yalnız gerçek sürüş görülünce kurulur; açık tanıtım o İLK iletide ("bobin çalışıyor") kapanır → STM satırı burada o sırayı ölçer (TD-4).
  it.each(NEDENLER.slice(0, 6))("KRİTİK SIRA: tanıtım AÇIKKEN %s → AYNI çizimde gerçek görüntü + çubuk, tanıtım kapanır", async (ad, beklenen, dogur) => {
    const u = await ciz();
    if (ad.includes("STM")) await gonder(anlik({ coils: bobinler([1]) })); // kilit gerçek sürüşle kurulur; aşağıda durdu denip açılır
    await gonder(anlik());
    await act(async () => void tanitimDeposu.ac(null, DIL));
    expect(String(u.getByTestId("sahte").props.children)).toBe("true");
    cizimler = [];
    await dogur(u);
    expect(cizimler.filter((c) => c.sahte)).toEqual([]);
    expect(cubuk(u)).toBe(true);
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(tanitimDeposu.durum().sonKapanis).toBe(beklenen === "teyitsiz" ? "acilDurdur" : "gercekKart");
  });

  it("KARŞIT: çubuk gerekmeyen durumlarda engel YOK — boşta · teyitli durdurma · boştayken verilen teyitsiz durdurma (Y227)", async () => {
    const u = await ciz();
    for (const estopTeyit of [undefined, { teyitli: true, calisiyordu: true, zaman: 1 }, { teyitli: false, calisiyordu: false, zaman: 2 }]) {
      await gonder(anlik({ estopTeyit }));
      expect(cubuk(u)).toBe(false);
      expect(engel).toBeNull();
    }
  });

  it("KARŞIT SIRA: çubuğun kendi teyitsizliği backend teyidiyle kalkar → engel de kalkar; çubuk sökülünce duyuru kalmaz", async () => {
    const u = await ciz();
    await NEDENLER[6][2](u);
    expect(engel).toBe("teyitsiz");
    await gonder(anlik({ estopTeyit: { teyitli: true, calisiyordu: true, zaman: 9 } }));
    expect(cubuk(u)).toBe(false);
    expect(engel).toBeNull();
    await NEDENLER[6][2](u);
    expect(engel).toBe("teyitsiz");
    u.unmount();
    await ciz();
    expect(engel).toBeNull();
  });
});

describe("INC-A-62 (2) (PLT-1 / DG-10) — sahte seans kayan ACİL DURDUR'un 'bağlantı yok' kilidini KURMAZ", () => {
  it("KRİTİK SIRA: kart takılı DEĞİL → tanıtım seansı sürer → çıkılır → hiç bobin sürülmedi: çubuk ASILI KALMAZ", async () => {
    const u = await ciz();
    await gonder(anlik({ stm: "offline" }));
    await act(async () => {
      tanitimDeposu.ac(null, DIL);
      tanitimDeposu.yanitla("POST", "/session/start", { patient_name: "Pamuk", duration_minutes: 10 });
    });
    expect(cubuk(u)).toBe(true); // tanıtım seansı: çubuk gösterilir (V1 "ACİL DURDUR" adımı)
    await act(async () => tanitimDeposu.kapat("kullanici"));
    expect(cubuk(u)).toBe(false);
    expect(engel).toBeNull();
  });

  it("KARŞIT: GERÇEK sürüş sırasında kopan STM kilidi AYNEN kurar (tanıtım arada açılıp kapanmış olsa da)", async () => {
    const u = await ciz();
    await act(async () => void tanitimDeposu.ac(null, DIL));
    await gonder(anlik({ coils: bobinler([2]) })); // gerçek sürüş → tanıtım kapandı
    await gonder(anlik({ stm: "offline" }));
    expect(cubuk(u)).toBe(true);
    expect(engel).toBe("gercekSuruyor");
  });
});
