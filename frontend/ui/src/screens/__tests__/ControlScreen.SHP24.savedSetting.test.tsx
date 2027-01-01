// Author: mertaygn, cglrgrkn
/**
 * SHP-24 (Y554 / Y557 · B:G7b) — Kontrol "Kayıtlı ayarım" sekmesi. Sözleşme:
 *  - YÜKLEME ≠ BAŞLATMA: yüklemek seans / bobin / sürüş kipi ucu ÇAĞIRMAZ; değerler Manuel sekmesinde GÖRÜNÜR, seansı kullanıcı başlatır.
 *  - Kayıt hasta verisi taşımaz: gövde yalnız `ad` + `ayar`; seçili hastanın adı gitmez; ad kutusu "hayvan adı yazmayın" der (INC-E-4).
 *  - GEÇ GELEN VERİ: bağlantı sonradan gelince liste istenir; yükleme yanıtı beklerken seans başladıysa / sekme değiştiyse değerler
 *    ezilmez; sürüş kipi farkı canlı durumdan her çizimde hesaplanır.
 * GERÇEK: ControlScreen + SavedSetting + sessionPlans + bobin kartları + AppNavProvider. SAHTE: ağ, seans servisi, canlı durum, kimlik.
 */
const mockApiPost = jest.fn(async (..._a: unknown[]) => null);
const mockOnay = jest.fn(async (..._a: unknown[]) => true);
const mockStart = jest.fn(async (..._a: unknown[]) => true);
const mockTost = jest.fn((..._a: unknown[]) => true);
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockTost(...a) }));
let mockAktif = false;
let mockBagli = true;
let mockKip: (boolean | null)[] = [false, false, false, false, false, true, true];
/** Kartın bildirdiği kip (`unipolar`); null = bildirmedi. */
let mockKartKipi: boolean[] | null = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: (...a: unknown[]) => mockApiPost(...a), platformAlert: jest.fn(),
  platformConfirm: (...a: unknown[]) => mockOnay(...a), authHeaders: jest.fn(() => ({ "X-API-Key": "anahtar" })),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk" },
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
        id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0,
        bipolarYetenek: id < 6, unipolarIstek: mockKip[id - 1], ...(mockKartKipi ? { unipolar: mockKartKipi[id - 1] } : {}),
      })),
    },
    wsConnected: mockBagli, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockProfil = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockProfil }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AppNavProvider } from "@/context/AppNavContext";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { ControlScreen } from "@/screens/ControlScreen";
import type { SablonAyari } from "@/services/sessionPlans";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { openCoilRows, pause, textOf, wideWindow } from "./controlScreenKit";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const AYAR: SablonAyari = {
  frequency: 87, duty: 47, phase: 30, duration_minutes: 12, coil_ids: [1, 3, 5], bobin_parametreleri: [], unipolar: null, baslatma_turu: "toplu",
};
const sablon = (kimlik: string, ad: string, ayar: Partial<SablonAyari> = {}) => ({
  kimlik, ad, ayar: { ...AYAR, ...ayar }, olusturma: "2026-12-24T10:00:00+00:00", son_kullanim: null, kullanim_sayisi: 0,
});
const A = "aaaaaaaaaaaa";
const B = "bbbbbbbbbbbb";
type Yanit = { ok: boolean; status: number; json: () => Promise<unknown> };
const yanit = (govde: unknown, status = 200): Yanit => ({ ok: status < 400, status, json: async () => govde });
let depo: ReturnType<typeof sablon>[] = [];
let ozel: ((yontem: string, yol: string) => unknown) | null = null;
let istekler: { yontem: string; yol: string; govde: any; baslik: any }[] = [];

beforeEach(() => {
  mockAktif = false; mockBagli = true;
  mockKip = [false, false, false, false, false, true, true]; mockKartKipi = null;
  mockApiPost.mockClear(); mockStart.mockClear(); mockTost.mockClear();
  mockOnay.mockReset().mockResolvedValue(true);
  depo = [sablon(A, "Kısa seans"), sablon(B, "Bobin denemesi", {
    baslatma_turu: "bobin", coil_ids: [1, 2],
    bobin_parametreleri: [
      { coil_id: 1, frequency: 60, duty: 20, phase: 0, duration_minutes: 8 },
      { coil_id: 2, frequency: 75, duty: 35, phase: 90, duration_minutes: null },
    ],
  })];
  ozel = null; istekler = [];
  global.fetch = jest.fn(async (url: unknown, init: { method?: string; body?: string; headers?: unknown } = {}) => {
    const yol = String(url).replace("http://127.0.0.1:8123/api", "");
    const yontem = init.method ?? "GET";
    istekler.push({ yontem, yol, govde: init.body ? JSON.parse(init.body) : undefined, baslik: init.headers });
    const o = ozel?.(yontem, yol);
    if (o !== undefined) return o;
    const m = /^\/seans-sablonlari\/([0-9a-f]{12})(\/yukle)?$/.exec(yol);
    if (yontem === "GET") return yanit({ sablonlar: depo, azami: 50 });
    if (yontem === "POST" && !m) return yanit({ sablon: sablon("cccccccccccc", JSON.parse(init.body!).ad) }, 201);
    return yanit(yontem === "DELETE" ? { silindi: m![1] } : { sablon: depo.find((s) => s.kimlik === m![1]) });
  }) as unknown as typeof fetch;
});

const Kabuk = () => <AppNavProvider navigateTo={() => {}}><ControlScreen /></AppNavProvider>;
type Ekran = ReturnType<typeof render>;
const bekle = () => act(async () => {});
/** Ayarın ad / güncelle / sil düğmeleri satırın ⋮ düğmesiyle açılır; kapalıysa önce o basılır. */
const bas = async (u: Ekran, id: string) => {
  laterPress(); // her basış ayrı ve bilinçli: aynı düğmeye çift dokunuş koruması devreye girmesin
  const ayarDugmesi = /^sablon-(?:ad|guncelle|sil)-([0-9a-f]{12})$/.exec(id);
  if (ayarDugmesi && !u.queryByTestId(id)) await act(async () => { fireEvent.press(u.getByTestId(`sablon-diger-${ayarDugmesi[1]}`)); });
  await act(async () => { fireEvent.press(u.getByTestId(id)); });
};
/** Kayıtlı ayarım sekmesi; telefonda kaydetme bölümü düğmeyle açılır. */
const kayitliSekme = async (u: Ekran) => {
  await bas(u, "kontrol-sekme-sablon");
  if (u.queryByTestId("sablon-kaydet-ac")) await bas(u, "sablon-kaydet-ac");
};
/** Manuel sekmesi; telefonda bobin satırları açılır. */
const manuelSekme = async (u: Ekran) => {
  await bas(u, "kontrol-sekme-manual");
  openCoilRows(u);
  await pause();
};
async function sekmeAc(): Promise<Ekran> {
  const u = render(<Kabuk />);
  await bekle();
  await kayitliSekme(u);
  return u;
}
const seciliMi = (u: Ekran, id: number) =>
  u.getAllByRole("button").find((d) => d.props.accessibilityState?.selected !== undefined /* DA-10: sürüş kipi kutusu da "Bobin N" der */ && d.props.accessibilityLabel?.startsWith(T("kontrol.ekran.bobinSecimEtiketi", { id, secim: "", baglanti: "" }).split(",")[0]))
    ?.props.accessibilityState.selected;
const surusUclari = () => [...istekler.map((i) => i.yol), ...mockApiPost.mock.calls.map((c) => String(c[0]))]
  .filter((y) => /session|coil|hardware|surus|emergency/.test(y));
const SABLON_YOLU = /^\/seans-sablonlari/;

describe("yükleme ≠ başlatma", () => {
  it("düğme başlatmadığını söyler: bilgisayarda adında, telefonda altındaki notta ve iki yerde de sesli okumada", async () => {
    const u = await sekmeAc();
    const button = () => u.getByTestId(`sablon-yukle-${A}`);
    expect(textOf(button())).toBe("Yükle");
    expect(u.queryByText(T("kontrol.sablon.baslik"))).toBeNull(); // telefonda adı sekmede yazar
    expect(u.queryByText(/yüklemek seansı başlatmaz/i)).not.toBeNull();
    expect(button().props.accessibilityLabel).toBe("Kısa seans ayarını yükle — seansı başlatmaz");
    u.unmount();
    wideWindow();
    const wide = await sekmeAc();
    expect(textOf(wide.getByTestId(`sablon-yukle-${A}`))).toBe("Yükle (başlatmaz)");
    expect(wide.queryByText(T("kontrol.sablon.baslik"))).not.toBeNull();
    jest.restoreAllMocks();
  });

  it("KRİTİK: yükle → değerler Manuel sekmesinde GÖRÜNÜR, seans / bobin / kip ucu ÇAĞRILMAZ; Başlat o değerlerle sürer", async () => {
    const u = await sekmeAc();
    expect(within(u.getByTestId(`sablon-${A}`)).queryByText("87 Hz · duty %47 · faz 30° · 12 dk · bobin 1–5")).toBeNull();
    expect(within(u.getByTestId(`sablon-${A}`)).queryByText("87 Hz · duty %47 · faz 30° · 12 dk · bobin 1, 3, 5")).not.toBeNull();
    await bas(u, `sablon-yukle-${A}`);
    expect(u.queryByTestId("kontrol-sablon")).toBeNull();
    expect(u.queryByTestId("kontrol-gelismis-icerik")).not.toBeNull(); // duty / faz katı AÇIK gelir
    const icerik = within(u.getByTestId("kontrol-gelismis-icerik"));
    expect(icerik.queryByDisplayValue("47")).not.toBeNull();
    expect(icerik.queryByDisplayValue("30")).not.toBeNull();
    openCoilRows(u);
    expect(u.queryAllByDisplayValue("87")).toHaveLength(8); // üst satır + 7 kart (kartlar üst satırı izler)
    expect(u.queryAllByDisplayValue("12")).toHaveLength(8);
    expect([1, 2, 3, 4, 5, 6, 7].filter((id) => seciliMi(u, id))).toEqual([1, 3, 5]);
    expect(u.queryByText(T("kontrol.sablon.yuklendi", { ad: "Kısa seans", dugme: T("kontrol.ekran.topluBaslat") }))).not.toBeNull();
    expect(surusUclari()).toEqual([]);
    expect(mockStart).not.toHaveBeenCalled();
    expect(istekler.every((i) => SABLON_YOLU.test(i.yol))).toBe(true);
    await pause();
    await bas(u, "kontrol-toplu-baslat");
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0][0]).toMatchObject({ frequency: 87, duty: 47, phase: 30, durationMinutes: 12, coilIds: [1, 3, 5] });
  });

  it("KRİTİK: bobin kartlı ayar kartlara yazılır; 'Bobin Ayarlarıyla Başlat' söylenir ve kart değerleriyle sürer", async () => {
    const u = await sekmeAc();
    const kart = within(u.getByTestId(`sablon-${B}`));
    expect(kart.queryByText("Bobin 1: 60 Hz · duty %20 · faz 0° · 8 dk")).not.toBeNull();
    expect(kart.queryByText("Bobin 2: 75 Hz · duty %35 · faz 90° · 12 dk")).not.toBeNull();
    await bas(u, `sablon-yukle-${B}`);
    openCoilRows(u);
    expect(u.queryAllByDisplayValue("60")).toHaveLength(1);
    expect(u.queryAllByDisplayValue("75")).toHaveLength(1);
    expect(u.queryByText(T("kontrol.sablon.yuklendi", { ad: "Bobin denemesi", dugme: T("kontrol.ekran.bobinAyarlariylaBaslat") }))).not.toBeNull();
    expect(mockStart).not.toHaveBeenCalled();
    await pause();
    await bas(u, "kontrol-bobin-ayarlariyla-baslat");
    expect((mockStart.mock.calls[0][0] as { bobinParametreleri: unknown }).bobinParametreleri).toEqual([
      { coilId: 1, frequency: 60, duty: 20, phase: 0, durationMinutes: 8 },
      { coilId: 2, frequency: 75, duty: 35, phase: 90, durationMinutes: 12 },
    ]);
  });

  it("bobin listesi boş ayar (bütün bobinler) → yedi bobin seçili", async () => {
    depo = [sablon(A, "Hepsi", { coil_ids: [] })];
    const u = await sekmeAc();
    await bas(u, `sablon-yukle-${A}`);
    expect([1, 2, 3, 4, 5, 6, 7].filter((id) => seciliMi(u, id))).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("KRİTİK SIRA: yükleme yanıtı beklerken seans BAŞLADI → değerler yazılmaz, sekme değişmez", async () => {
    let coz: ((v: Yanit) => void) | undefined;
    ozel = (_y, yol) => (yol.endsWith("/yukle") ? new Promise((c) => { coz = c; }) : undefined);
    const u = await sekmeAc();
    await bas(u, `sablon-yukle-${A}`);
    mockAktif = true;
    u.rerender(<Kabuk />);
    await bekle();
    await act(async () => { coz?.(yanit({ sablon: depo[0] })); });
    expect(u.queryByTestId("kontrol-sablon")).not.toBeNull();
    expect(u.queryByTestId("sablon-seans-var")).not.toBeNull();
    expect(u.getByTestId(`sablon-yukle-${A}`).props.accessibilityState.disabled).toBe(true);
    await manuelSekme(u);
    expect(u.queryByDisplayValue("87")).toBeNull();
  });

  it("KRİTİK SIRA: yanıt beklerken kullanıcı Manuel'e geçti → sonradan gelen yanıt değerleri EZMEZ", async () => {
    let coz: ((v: Yanit) => void) | undefined;
    ozel = (_y, yol) => (yol.endsWith("/yukle") ? new Promise((c) => { coz = c; }) : undefined);
    const u = await sekmeAc();
    await bas(u, `sablon-yukle-${A}`);
    await manuelSekme(u);
    await act(async () => { coz?.(yanit({ sablon: depo[0] })); });
    expect(u.queryAllByDisplayValue("87")).toHaveLength(0);
    expect(u.queryByTestId("kontrol-sablon-yuklendi")).toBeNull();
  });

  it("yüklendi satırı kapatılır ve seans başlayınca kalkar (biten seansta geri gelmez)", async () => {
    const u = await sekmeAc();
    await bas(u, `sablon-yukle-${A}`);
    fireEvent(u.getByTestId("kontrol-sablon-yuklendi"), "layout", { nativeEvent: { layout: { height: 60 } } });
    await bas(u, "kontrol-sablon-yuklendi-kapat");
    expect(u.queryByTestId("kontrol-sablon-yuklendi")).toBeNull();
    expect(u.getByTestId("held-space").props.style).toEqual({ height: 60 }); // 2.4.5: altındaki kutular ve Başlat parmağın altına kaymaz
    await kayitliSekme(u);
    await bas(u, `sablon-yukle-${A}`);
    expect(u.queryByTestId("kontrol-sablon-yuklendi")).not.toBeNull();
    for (const aktif of [true, false]) {
      mockAktif = aktif;
      u.rerender(<Kabuk />);
      await bekle();
      expect(u.queryByTestId("kontrol-sablon-yuklendi")).toBeNull();
    }
  });

  it("KRİTİK (GEÇ GELEN): kip farkı canlı durumdan her çizimde — kartınki sonradan değişince uyarı gelir, eşitlenince kalkar; kip YAZILMAZ", async () => {
    depo = [sablon(A, "Kipli", { unipolar: [true, false, false, false, false, true, true, true], coil_ids: [1, 3, 5, 8] })]; // 8: kartın kipi yok
    mockKip = [null, null, null, null, null, null, null];
    const u = await sekmeAc();
    await bas(u, `sablon-yukle-${A}`);
    const uyari = () => u.queryByText(T("kontrol.sablon.kipFarkli", { liste: "1" }));
    expect(uyari()).toBeNull(); // kartın kipi bilinmiyor → fark İDDİA edilmez
    mockKip = [false, true, false, false, false, true, true]; // bobin 2 de farklı ama ayarda seçili değil
    u.rerender(<Kabuk />);
    await bekle();
    expect(uyari()).not.toBeNull();
    mockKip = [true, true, false, false, false, true, true];
    u.rerender(<Kabuk />);
    await bekle();
    expect(uyari()).toBeNull();
    expect(surusUclari()).toEqual([]);
  });
});

describe("DA-60 — sürüş kipinin kaynağı ve yeri", () => {
  it("KRİTİK (B-G7b-TD-3): sunucu yeni açıldı, kip isteği hiç yazılmadı → kartın bildirdiği kip kullanılır: farkı söyler, yeni ayara yazılır", async () => {
    depo = [sablon(A, "Kipli", { unipolar: [true, false, false, false, false, true, true], coil_ids: [1, 3, 5] })];
    mockKip = [null, null, null, null, null, null, null];
    mockKartKipi = [false, false, false, false, false, true, true];
    const u = await sekmeAc();
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-ad"), "Yeni"); });
    await bas(u, "sablon-kaydet");
    expect(istekler.find((i) => i.yontem === "POST")!.govde.ayar.unipolar).toEqual(mockKartKipi);
    await bas(u, `sablon-yukle-${A}`);
    expect(u.queryByText(T("kontrol.sablon.kipFarkli", { liste: "1" }))).not.toBeNull();
  });

  it.each(["veterinarian", "researcher"])("KRİTİK (B-G7b-TD-2 · %s): Sürüş Kipi YALNIZ Manuel sekmesinde, 'Gelişmiş ▸' açıkken — ODAK iletilerindeki 'Manuel' yolu doğru", async (profil) => {
    mockProfil = profil;
    try {
      const u = render(<Kabuk />);
      await bekle();
      const sekmeler = u.getAllByTestId(/^kontrol-sekme-/).map((x) => x.props.testID as string);
      expect([...new Set(sekmeler)].sort()).toEqual(["kontrol-sekme-aipro", "kontrol-sekme-automatic", "kontrol-sekme-manual", "kontrol-sekme-sablon"]);
      const gorulen: string[] = [];
      for (const s of new Set(sekmeler)) {
        await bas(u, s);
        const gelismis = u.queryByTestId("kontrol-gelismis");
        if (gelismis && !u.queryByTestId("kontrol-gelismis-icerik")) {
          expect(u.queryByText(T("kontrol.surus.baslik"))).toBeNull(); // katlıyken başlığı da yok
          await act(async () => { fireEvent.press(gelismis); });
        }
        if (u.queryByText(T("kontrol.surus.baslik"))) gorulen.push(s);
      }
      expect(gorulen).toEqual(["kontrol-sekme-manual"]);
    } finally {
      mockProfil = "veterinarian";
    }
  });
});

describe("BG61 — araştırmada ayar adı ipucu", () => {
  beforeEach(() => { mockProfil = "researcher"; });
  afterEach(() => { mockProfil = "veterinarian"; });

  it("KRİTİK: 'hasta / sahip' yazmaz; kişi ya da hayvan adı yazılmaması yine söylenir (kaydederken ve adını değiştirirken)", async () => {
    const u = await sekmeAc();
    const kart = within(u.getByTestId("sablon-kaydet-karti"));
    const ipucu = /kişi ya da hayvan adı yazmayın\. Kayıt bir örneğe bağlı değildir/;
    expect(kart.queryAllByText(ipucu)).toHaveLength(1);
    expect(kart.getByTestId("sablon-ad").props.placeholder).toBe("ör. Kısa deney 10 dk");
    expect(u.queryAllByText(/hastaya bağlı|sahip adı/)).toHaveLength(0);
  });

  it("KRİTİK (Y861): ayar yüklemek «deneyi» başlatmaz; yüklenince de «deney BAŞLAMADI» yazar", async () => {
    const u = await sekmeAc();
    expect(u.getByText(/^Yüklemek deneyi BAŞLATMAZ/)).toBeTruthy();
    expect(u.getByLabelText("Kısa seans ayarını yükle — deneyi başlatmaz")).toBeTruthy();
    await bas(u, `sablon-yukle-${A}`);
    expect(u.getByText(/"Kısa seans" yüklendi — deney BAŞLAMADI/)).toBeTruthy();
    expect(mockTost.mock.calls.map(String).join()).toContain("Deney BAŞLAMADI");
    expect(mockStart).not.toHaveBeenCalled();
  });
});

describe("kaydetme", () => {
  it("KRİTİK (2.4.5 #5): kesirli değer listede ve kaydedilecekler kartında dilin ondalık ayracıyla", async () => {
    depo = [sablon(A, "Schumann", { frequency: 7.83, duty: 12.5, bobin_parametreleri: [{ coil_id: 1, frequency: 9.5, duty: 33.5, phase: 0, duration_minutes: 20 }] })];
    const u = await sekmeAc();
    const list = textOf(u.getByTestId("kontrol-sablon"));
    expect(list).toContain("7,83 Hz · duty %12,5");
    expect(list).toContain("9,5 Hz · duty %33,5");
    await bas(u, `sablon-yukle-${A}`);
    await kayitliSekme(u);
    expect(textOf(u.getByTestId("sablon-kaydedilecek"))).toMatch(/^Frekans7,83 HzDuty · faz%12,5/);
  });
  it("KRİTİK: gövde yalnız ad + ayar; hasta adı / hedef / kip alanı YOK; değerler kaydetmeden önce görünür", async () => {
    const u = await sekmeAc();
    const kart = within(u.getByTestId("sablon-kaydet-karti"));
    expect(textOf(kart.getByTestId("sablon-kaydedilecek"))).toBe("Frekans100 HzDuty · faz%25 · 0°Süre20 dkBobin1–7");
    expect(kart.getByTestId("sablon-ad").props.placeholder).toMatch(/hayvan adı yazmayın/);
    expect(kart.queryByText(/hayvan ya da sahip adı yazmayın/)).not.toBeNull();
    expect(u.getByTestId("sablon-kaydet").props.accessibilityState.disabled).toBe(true); // ad yok
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-ad"), "  Sabah ayarı "); });
    await bas(u, "sablon-kaydet");
    const post = istekler.filter((i) => i.yontem === "POST");
    expect(post).toHaveLength(1);
    expect(post[0].yol).toBe("/seans-sablonlari");
    expect(post[0].baslik).toMatchObject({ "Content-Type": "application/json", "X-API-Key": "anahtar" });
    expect(post[0].govde).toEqual({
      ad: "Sabah ayarı",
      ayar: {
        frequency: 100, duty: 25, phase: 0, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], bobin_parametreleri: [],
        unipolar: [false, false, false, false, false, true, true], baslatma_turu: "toplu",
      },
    });
    expect(JSON.stringify(post[0].govde)).not.toContain("Boncuk");
    expect(u.queryByText(T("kontrol.sablon.kaydedildi", { ad: "Sabah ayarı" }))).not.toBeNull();
    expect(u.queryByTestId("sablon-kaydet-karti")).toBeNull(); // telefonda kaydedince bölüm kapanır; yeniden açılınca kutu boş
    await bas(u, "sablon-kaydet-ac");
    expect(u.getByTestId("sablon-ad").props.value).toBe("");
    expect(istekler.filter((i) => i.yontem === "GET")).toHaveLength(2); // liste tazelendi
    expect(surusUclari()).toEqual([]);
  });

  it("KRİTİK: Manuel sekmesinde değişen üst satır, seçim ve tek kart değeri kaydedilir (kart farklı → 'bobin'); kip bilinmiyorsa null", async () => {
    mockKip = [false, false, null, false, false, true, true];
    const u = render(<Kabuk />);
    await bekle();
    await manuelSekme(u);
    await act(async () => { fireEvent.changeText(u.getAllByDisplayValue("100")[0], "40"); }); // üst satır → kartlar izler
    for (const id of [4, 5, 6, 7]) {
      const dugme = u.getAllByRole("button").find((d) => d.props.accessibilityLabel?.startsWith(T("kontrol.ekran.bobinSecimEtiketi", { id, secim: "", baglanti: "" }).split(",")[0]));
      await act(async () => { fireEvent.press(dugme!); });
    }
    await act(async () => { fireEvent.changeText(u.getAllByDisplayValue("40")[2], "200"); }); // bobin 2'nin kartı
    await kayitliSekme(u);
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-ad"), "Karma"); });
    await bas(u, "sablon-kaydet");
    const ayar = istekler.find((i) => i.yontem === "POST")!.govde.ayar;
    expect(ayar).toMatchObject({ frequency: 40, coil_ids: [1, 2, 3], baslatma_turu: "bobin", unipolar: null });
    expect(ayar.bobin_parametreleri.map((b: { frequency: number }) => b.frequency)).toEqual([40, 200, 40]);
  });

  it("KRİTİK: geçersiz değer ya da bobin seçilmemişken kaydedilemez, nedeni ve yeri söylenir", async () => {
    const u = render(<Kabuk />);
    await bekle();
    await manuelSekme(u);
    await act(async () => { fireEvent.changeText(u.getAllByDisplayValue("100")[0], "abc"); });
    await kayitliSekme(u);
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-ad"), "X"); });
    expect(u.queryByText(T("kontrol.sablon.gecersiz", { ham: "abc", alan: T("kontrol.panel.frekansHz") }))).not.toBeNull();
    expect(u.getByTestId("sablon-kaydet").props.accessibilityState.disabled).toBe(true);
    await manuelSekme(u);
    await act(async () => { fireEvent.changeText(u.getByDisplayValue("abc"), "50"); });
    // INC-D-75 (6): bobin 5 kartının süresi 0 → "0" faz alanında da yazar; ileti alanı VE bobini söyler
    await act(async () => { fireEvent.changeText(u.getAllByDisplayValue("20")[5], "0"); }); // [0] üst satır
    await kayitliSekme(u);
    expect(textOf(u.getByTestId("sablon-kaydedilemez"))).toBe(`${T("kontrol.sablon.gecersizBobin", { ham: "0", alan: T("kontrol.panel.sureDk"), id: 5 })} ${T("kontrol.ekran.sureOlmaz")}`);
    await manuelSekme(u);
    await act(async () => { fireEvent.changeText(u.getAllByDisplayValue("20")[0], "15"); }); // üst satır → kartlar izler
    for (const id of [1, 2, 3, 4, 5, 6, 7]) {
      const dugme = u.getAllByRole("button").find((d) => d.props.accessibilityLabel?.startsWith(T("kontrol.ekran.bobinSecimEtiketi", { id, secim: "", baglanti: "" }).split(",")[0]));
      await act(async () => { fireEvent.press(dugme!); });
    }
    await kayitliSekme(u);
    expect(u.queryByText(T("kontrol.sablon.bobinYok"))).not.toBeNull();
    expect(istekler.filter((i) => i.yontem === "POST")).toHaveLength(0);
  });
});

describe("INC-D-75 (9) + INC-B-46 (5) — yükleme kaydırılmış ekranda da görülür", () => {
  /** Yüklenince çıkan TEK ekran üstü ileti. */
  const ileti = async (u: Awaited<ReturnType<typeof sekmeAc>>): Promise<string> => {
    mockTost.mockClear();
    await kayitliSekme(u);
    await bas(u, `sablon-yukle-${A}`);
    expect(mockTost).toHaveBeenCalledTimes(1);
    expect(mockTost.mock.calls[0][1]).toBe("info");
    return String(mockTost.mock.calls[0][0]);
  };
  const YON = /aşağı|yukarı|alttaki|üstteki|below|above/i; // satırın yeri kaydırmaya bağlı: iletide yön sözcüğü yanlış olabilir
  afterEach(async () => { mockProfil = "veterinarian"; await act(async () => { await i18n.changeLanguage("tr"); }); });

  it.each([
    ["tr", "veterinarian", /^Seans BAŞLAMADI\./], ["en", "veterinarian", /^Session NOT started\./],
    ["tr", "researcher", /^Deney BAŞLAMADI\./], ["en", "researcher", /^Experiment NOT started\./],
  ] as const)("KRİTİK (%s · %s): kip farklı olsa da ileti üçünü de söyler — hangi ayar yüklendi, seans BAŞLAMADI, hangi düğme; yön sözcüğü yok", async (dil, profil, baslamadi) => {
    mockProfil = profil;
    const u = await sekmeAc();
    await act(async () => { await i18n.changeLanguage(dil); });
    for (const [unipolar, tur, dugme, kip] of [
      [null, "toplu", "kontrol.ekran.topluBaslat", null],
      [[true, true, true, false, false, true, true], "bobin", "kontrol.ekran.bobinAyarlariylaBaslat", "1, 3"], // seçili 1, 3, 5
    ] as const) {
      depo[0].ayar.unipolar = unipolar as never;
      depo[0].ayar.baslatma_turu = tur;
      const s = await ileti(u);
      expect(s).toMatch(baslamadi); // DA-09: 320 px + büyük yazıda son satır kesilse de en önemli söz BAŞTA
      expect(s).toContain('"Kısa seans"');
      expect(s).toContain(`"${T(dugme)}"`);
      expect(s).not.toMatch(YON);
      if (kip === null) expect(s).not.toMatch(/kipi|drive mode/i);
      else {
        expect(s).toMatch(dil === "tr" ? /sürüş kipi farklı/ : /drive mode differs/);
        expect(u.queryByText(T("kontrol.sablon.kipFarkli", { liste: kip }))).not.toBeNull(); // hangi bobinler: satırda
      }
    }
  });

  it.each(["tr", "en"])("KRİTİK (%s): 60 karakterlik ad, kipi farklı 6 bobin ve en uzun düğmeyle de ileti 4 satıra sığacak uzunlukta; ad kısalır, sonu (düğme) kesilmez", async (dil) => {
    const uzunAd = "Sabah uygulanan uzun seans, bel ve arka bacak bölgesi ayarı.";
    expect(uzunAd).toHaveLength(60); // sunucunun ad sınırı
    depo[0].ad = uzunAd;
    depo[0].ayar.coil_ids = [];
    depo[0].ayar.baslatma_turu = "bobin";
    // INC-B-48 (5) TD-2: her iletinin KENDİ sınırı — ortak sınırda eski (5 satıra taşan) normal ileti (119 harf) yeşil geçiyordu.
    const SINIR = dil === "tr" ? { normal: 110, kip: 120 } : { normal: 121, kip: 124 };
    const u = await sekmeAc();
    await act(async () => { await i18n.changeLanguage(dil); });
    // Bu iki metin 25-12'de uygulamanın kendi iletisinde ölçüldü (başsız Edge, 360 px, BÜYÜK harfli adla da): 4 satır. Satır sayısı harf
    // sayısından kesin çıkmaz (kırılma yeri değiştirir) → sınır ölçülen metinlerin boyu; metin UZARSA yeniden ölç. Bobin listesi iletide
    // yok, satırda: 7 bobinle 5 satıra taşıp düğme adını kesiyordu.
    const kipSatiri = T("kontrol.sablon.kipFarkli", { liste: "1, 2, 3, 4, 6, 7" });
    for (const [unipolar, tur] of [[null, "normal"], [[true, true, true, true, false, false, false], "kip"]] as const) { // kip aynı · 5 dışında hepsi farklı
      depo[0].ayar.unipolar = unipolar as never;
      const s = await ileti(u);
      expect(s).toContain('"Sabah uygulanan uzu…"');
      expect(s).toContain(`"${T("kontrol.ekran.bobinAyarlariylaBaslat")}"`);
      expect(s.length).toBeLessThanOrEqual(SINIR[tur]);
      // TD-3: ikinci turda çıkan GERÇEKTEN kip iletisi; bobin listesi boş ayar = bütün bobinler → satır altısını da sayar
      expect(/sürüş kipi farklı|drive mode differs/.test(s)).toBe(tur === "kip");
      expect(u.queryByText(kipSatiri) !== null).toBe(tur === "kip");
    }
    expect(u.queryByText(T("kontrol.sablon.yuklendi", { ad: uzunAd, dugme: T("kontrol.ekran.bobinAyarlariylaBaslat") }))).not.toBeNull(); // satırda ad TAM
  });
});

describe("INC-B-46 (5) — iletide adın sınırı", () => {
  it.each([
    ["Diz ve kalça ayarı 1", '"Diz ve kalça ayarı 1"'], // tam 20 harf: kısalmaz
    ["Diz ve kalça ayarı 12", '"Diz ve kalça ayarı …"'], // 21 harf: 19 + …
  ])("%s → %s", async (ad, beklenen) => {
    depo[0].ad = ad;
    const u = await sekmeAc();
    mockTost.mockClear();
    await bas(u, `sablon-yukle-${A}`);
    expect(String(mockTost.mock.calls[0][0]).includes(beklenen)).toBe(true);
  });
});

describe("liste, ad değiştirme, silme, hatalar", () => {
  it("KRİTİK (GEÇ GELEN): bağlantı yokken istek gitmez; bağlantı gelince liste kendiliğinden gelir", async () => {
    mockBagli = false;
    const u = await sekmeAc();
    expect(istekler).toHaveLength(0);
    // INC-D-75 (5): bitmeyen çark yerine nedeni ve ne olacağı söylenir
    expect(u.queryByText(T("kontrol.sablon.baglantiYok"))).not.toBeNull();
    expect(u.queryByLabelText(T("kontrol.sablon.aliniyor"))).toBeNull();
    let coz: (v: Yanit) => void = () => {};
    ozel = (y) => (y === "GET" ? new Promise((c) => { coz = c; }) : undefined);
    mockBagli = true;
    u.rerender(<Kabuk />);
    await bekle();
    expect(u.queryByText(T("kontrol.sablon.baglantiYok"))).toBeNull();
    expect(u.queryByLabelText(T("kontrol.sablon.aliniyor"))).not.toBeNull();
    await act(async () => { coz(yanit({ sablonlar: depo, azami: 50 })); });
    expect(u.queryByText("Kısa seans")).not.toBeNull();
    mockBagli = false; // liste geldikten sonra kopan bağlantı listeyi / satırı değiştirmez (kabuk şeridi söyler)
    u.rerender(<Kabuk />);
    await bekle();
    expect(u.queryByText("Kısa seans")).not.toBeNull();
    expect(u.queryByText(T("kontrol.sablon.baglantiYok"))).toBeNull();
  });

  it("KRİTİK SIRA: önce istenen listenin GEÇ yanıtı sonrakini ezmez", async () => {
    const cozucu: ((v: Yanit) => void)[] = [];
    ozel = (y) => (y === "GET" ? new Promise((c) => { cozucu.push(c); }) : undefined);
    const u = await sekmeAc();
    mockBagli = false; u.rerender(<Kabuk />); await bekle();
    mockBagli = true; u.rerender(<Kabuk />); await bekle();
    expect(cozucu).toHaveLength(2);
    await act(async () => { cozucu[1](yanit({ sablonlar: [depo[1]], azami: 50 })); });
    await act(async () => { cozucu[0](yanit({ sablonlar: [depo[0]], azami: 50 })); });
    expect(u.queryByText("Bobin denemesi")).not.toBeNull();
    expect(u.queryByText("Kısa seans")).toBeNull();
  });

  it("boş liste yönlendirir; ağ hatasında 'Yeniden dene' listeyi getirir", async () => {
    let dus = true;
    ozel = (y) => { if (y === "GET" && dus) throw new TypeError("ağ yok"); return undefined; };
    depo = [];
    const u = await sekmeAc();
    expect(u.queryByText(T("kontrol.sablon.hata.baglanti"))).not.toBeNull();
    expect(u.queryByTestId("sablon-bos")).toBeNull();
    dus = false;
    await bas(u, "sablon-yeniden-dene");
    expect(u.queryByTestId("sablon-hata")).toBeNull();
    expect(u.queryByTestId("sablon-bos")).not.toBeNull();
  });

  it("⋮ ikinci basışta satırın düğmelerini kapatır; telefonda kaydetme bölümü kapatılınca yazılan ad kaybolmaz", async () => {
    const u = await sekmeAc();
    await bas(u, `sablon-diger-${A}`);
    expect(u.queryByTestId(`sablon-sil-${A}`)).not.toBeNull();
    await bas(u, `sablon-diger-${A}`);
    expect(u.queryByTestId(`sablon-sil-${A}`)).toBeNull();
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-ad"), "Yarım kalan"); });
    await bas(u, "sablon-kaydet-karti-close");
    expect(u.queryByTestId("sablon-kaydet-karti")).toBeNull();
    await bas(u, "sablon-kaydet-ac");
    expect(u.getByTestId("sablon-ad").props.value).toBe("Yarım kalan");
  });

  it("ad değiştirme PUT ile yalnız adı gönderir; Vazgeç göndermez", async () => {
    const u = await sekmeAc();
    await bas(u, `sablon-ad-${A}`);
    await bas(u, "sablon-ad-vazgec");
    expect(u.queryByTestId("sablon-yeni-ad")).toBeNull();
    await bas(u, `sablon-ad-${A}`);
    expect(u.getByTestId("sablon-yeni-ad").props.value).toBe("Kısa seans");
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-yeni-ad"), " Yeni ad "); });
    await bas(u, "sablon-ad-kaydet");
    expect(istekler.filter((i) => i.yontem === "PUT")).toMatchObject([{ yol: `/seans-sablonlari/${A}`, govde: { ad: "Yeni ad" } }]);
    expect(u.queryByTestId("sablon-yeni-ad")).toBeNull();
  });

  it("KRİTİK (DA-14): 'Değerleri güncelle' onayda yazılacak değerleri gösterir; vazgeçilince istek YOK, onaylanınca PUT yalnız ayarı gönderir (ad gitmez)", async () => {
    const u = await sekmeAc();
    mockOnay.mockResolvedValueOnce(false);
    await bas(u, `sablon-guncelle-${A}`);
    const [baslik, govde, dugme] = mockOnay.mock.calls[0] as unknown as string[];
    expect([baslik, dugme]).toEqual(["Kayıtlı ayar güncellensin mi?", "Değerleri güncelle"]);
    expect(govde).toContain('"Kısa seans"');
    expect(istekler.filter((i) => i.yontem === "PUT")).toHaveLength(0);
    const listeIstegi = istekler.filter((i) => i.yontem === "GET").length;
    await bas(u, `sablon-guncelle-${A}`);
    const putlar = istekler.filter((i) => i.yontem === "PUT");
    expect(putlar.map((i) => [i.yol, Object.keys(i.govde)])).toEqual([[`/seans-sablonlari/${A}`, ["ayar"]]]);
    const yazilan = putlar[0].govde.ayar as SablonAyari;
    expect([yazilan.frequency, yazilan.duty, yazilan.phase, yazilan.duration_minutes, yazilan.coil_ids]).toEqual([100, 25, 0, 20, [1, 2, 3, 4, 5, 6, 7]]);
    expect(govde).toContain("100 Hz · duty %25 · faz 0° · 20 dk · bobin 1–7");
    expect(u.queryByText('"Kısa seans" güncellendi.')).not.toBeNull();
    expect(istekler.filter((i) => i.yontem === "GET")).toHaveLength(listeIstegi + 1);
    expect(surusUclari()).toEqual([]);
  });

  it("KRİTİK (DA-14): kartı farklı bobinlerin değerleri de onayda satır satır yazar (yazılacağın tamamı görülmeden üzerine yazılmaz)", async () => {
    const u = await sekmeAc();
    await manuelSekme(u);
    await act(async () => { fireEvent.changeText(u.getAllByDisplayValue("100")[2], "200"); }); // [0] üst satır → bobin 2'nin kartı
    await kayitliSekme(u);
    mockOnay.mockResolvedValueOnce(false);
    await bas(u, `sablon-guncelle-${A}`);
    const govde = (mockOnay.mock.calls[0] as unknown as string[])[1];
    expect(govde).toContain("bobin 1–7\nBobin 1: 100 Hz · duty %25 · faz 0° · 20 dk\nBobin 2: 200 Hz · duty %25 · faz 0° · 20 dk\n");
  });

  it("KARŞIT (DA-14): Manuel sekmesinde yazılacak ayar yoksa (bobin seçilmemiş) güncelleme düğmesi çizilmez; güncelleme düşerse hata eylem söyler", async () => {
    ozel = (y) => (y === "PUT" ? yanit({ detail: { kod: "yazilamadi", alan: "" } }, 503) : undefined);
    const u = await sekmeAc();
    await bas(u, `sablon-guncelle-${A}`);
    expect(within(u.getByTestId("sablon-hata")).queryByText(T("kontrol.sablon.hata.yazilamadi"))).not.toBeNull();
    expect(u.queryByText('"Kısa seans" güncellendi.')).toBeNull();
    await manuelSekme(u);
    for (const id of [1, 2, 3, 4, 5, 6, 7]) {
      if (seciliMi(u, id)) await act(async () => { fireEvent.press(u.getAllByRole("button").find((x) => x.props.accessibilityState?.selected && x.props.accessibilityLabel?.startsWith(`Bobin ${id}`))!); });
    }
    await kayitliSekme(u);
    expect(u.queryByText(T("kontrol.sablon.bobinYok"))).not.toBeNull();
    expect(u.queryByTestId(`sablon-guncelle-${A}`)).toBeNull();
  });

  it("KRİTİK: silme onay ister — vazgeçilince istek YOK, onaylanınca yalnız o ayar silinir", async () => {
    const u = await sekmeAc();
    mockOnay.mockResolvedValueOnce(false);
    await bas(u, `sablon-sil-${A}`);
    expect(mockOnay.mock.calls[0][1]).toContain("Kısa seans");
    expect(istekler.filter((i) => i.yontem === "DELETE")).toHaveLength(0);
    await bas(u, `sablon-sil-${A}`);
    expect(istekler.filter((i) => i.yontem === "DELETE").map((i) => i.yol)).toEqual([`/seans-sablonlari/${A}`]);
  });

  it.each([
    [409, { detail: { kod: "sinirDolu", alan: "" } }, "sinirDolu"],
    [409, { detail: { kod: "adKullaniliyor", alan: "ad" } }, "adKullaniliyor"],
    [422, { detail: [{ loc: ["body", "ad"], msg: "x" }] }, "adGecersiz"],
    [422, { detail: [{ loc: ["body", "ayar", "duty"], msg: "x" }] }, "genel"],
    [404, { detail: { kod: "sablonYok", alan: "" } }, "sablonYok"],
    [503, { detail: { kod: "yazilamadi", alan: "" } }, "yazilamadi"],
    [503, { detail: { kod: "okunamadi", alan: "" } }, "okunamadi"],
    [500, null, "genel"],
  ])("KRİTİK: %s %j → '%s' iletisi TR ve EN; ad kutusu silinmez", async (durum, govde, anahtar) => {
    ozel = (y) => (y === "POST" ? yanit(govde, durum) : undefined);
    const u = await sekmeAc();
    await act(async () => { fireEvent.changeText(u.getByTestId("sablon-ad"), "Ad"); });
    await bas(u, "sablon-kaydet");
    const tr = T(`kontrol.sablon.hata.${anahtar}`, { azami: 50 });
    expect(within(u.getByTestId("sablon-hata")).queryByText(tr)).not.toBeNull();
    expect(u.getByTestId("sablon-ad").props.value).toBe("Ad");
    expect(u.queryByTestId("sablon-yeniden-dene")).toBeNull();
    expect(istekler.filter((i) => i.yontem === "GET")).toHaveLength(anahtar === "sablonYok" ? 2 : 1);
    __bayrakTestiAyarla(true);
    try {
      await act(async () => { await i18n.changeLanguage("en"); });
      const en = T(`kontrol.sablon.hata.${anahtar}`, { azami: 50 });
      expect(en).not.toBe(tr);
      expect(within(u.getByTestId("sablon-hata")).queryByText(en)).not.toBeNull();
    } finally {
      await act(async () => { await i18n.changeLanguage("tr"); });
      __bayrakTestiAyarla(null);
    }
  });
});
