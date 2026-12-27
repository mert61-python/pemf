// Author: mertaygn, cglrgrkn
/**
 * INC-A-73 (Y730, YAYIN KAPISI) — örnek seansın Durdur'u, eşleştirilmemiş telefondan cihazda SÜREN GERÇEK seansı bitirmez.
 * INC-A-69 (2) durdurmayı tanıtımda da gerçeğe yolluyor; `/api/session/stop` ise ANAHTARSIZ çalışır (LE1 · Ö.4-Y8: 200, seans biter). Eşleşmemiş
 * telefonda gerçek görüntü boş olduğundan "gerçek kart sürerken öğretici açılmaz" kuralı da işlemez.
 *  - Sunucu bu telefonu REDDETTİYSE (kimlik isteyen uç 401) örnek Durdur yalnız örnek seansı bitirir.
 *  - Eşleşmiş telefonda INC-A-69 (2) AYNEN: başlatma uçuştayken basılan Durdur'un yinelemesi gider — canlı görüntü okunamasa da.
 *  - ACİL DURDUR her durumda gerçeğe gider.
 *  - INC-A-74 (1): o istek eşleşme anahtarını taşır ve yanıtsız cihazda 8 sn sonra bırakılır (öteki çağrılar gibi).
 * GERÇEK: apiClient · geçit · tanıtım deposu · performEmergencyStop. SAHTE: sunucu (kimlik kuralı `security/auth.py` ile aynı; o kural
 * `backend/server/tests/test_LE1_LAN_YALNIZ_eslestirilmis_cihaz_Y329.py`'de ölçülür).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.20:8000/api", bridgeBaseUrl: "http://192.168.1.20:8000/api", websocketUrl: "ws://x", apiToken: "ANAHTAR" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: () => true }));

import { apiGet, apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { ESLESMEMIS_KODU, ESLESMEMIS_TEKRAR_MS, eslesmeTamam } from "@/services/eslesmeDurumu";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const MUAF = ["/session/stop", "/hardware/emergency_stop", "/hardware/command", "/operators/verify"];
const YERELDE = { detail: "Bu cihaz eşleştirilmemiş", kod: ESLESMEMIS_KODU };
const UZAKTA = { detail: "Geçersiz API anahtarı" }; // tünel reddi `kod` TAŞIMAZ

/** Cihaz: eşleşmemiş telefona yalnız durdurma açık; durdurma süren seansı kimin başlattığına bakmadan bitirir. */
const cihaz = { eslesmis: true, seansSuruyor: false, ret: YERELDE as object };
let yazilan: string[] = [];
let baslatmaYaniti: Promise<void> = Promise.resolve();
const yanit = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const sunucu = async (u: string, i?: RequestInit) => {
  const yol = u.replace("http://192.168.1.20:8000/api", "");
  if (i?.method === "POST") yazilan.push(yol);
  if (yol === "/operators/verify") return yanit(401, { detail: "PIN hatalı" });
  if (!cihaz.eslesmis && !MUAF.includes(yol)) return yanit(401, cihaz.ret);
  if (yol === "/session/start") {
    cihaz.seansSuruyor = true;
    await baslatmaYaniti;
    return yanit(200, { status: "success", session: { id: 7 } });
  }
  if (MUAF.includes(yol)) {
    cihaz.seansSuruyor = false;
    return yanit(200, { status: "success", confirmed: true });
  }
  return yanit(200, { status: "success", coils: [] });
};
const fetchMock = jest.fn(sunucu);

/** Canlı veri sağlayıcısının yenilemesi (`LiveDataContext.refresh` ile aynı çağrı) — tanıtımda da gerçek sunucuya gider. */
const canliVeri = () => apiGet("/dashboard-snapshot", null, { silent: true, gercek: true });
const ornekSeans = () => apiPost("/session/start", { patient_name: "Pamuk", duration_minutes: 5 }, null);
const durdur = () => apiPost("/session/stop", {}, null, { silent: true, durdurma: true });
const bobinleriDurdur = () => apiPost("/coil/batch", { coil_ids: [1], start: false }, null, { durdurma: true });

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(async () => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockReset().mockImplementation(sunucu);
  jest.spyOn(console, "error").mockImplementation(() => {});
  tanitimDeposu.kapat("kullanici");
  eslesmeTamam();
  Object.assign(cihaz, { eslesmis: true, seansSuruyor: false, ret: YERELDE });
  baslatmaYaniti = Promise.resolve();
  await canliVeri(); // önceki testin reddi taşınmaz
  yazilan = [];
});
afterEach(() => jest.restoreAllMocks());

describe("eşleştirilmemiş telefon", () => {
  it.each([["klinik ağında", YERELDE], ["uzaktan (ret kodsuz)", UZAKTA]])(
    "KRİTİK: %s — cihazda gerçek seans sürerken örnek Durdur'a basılır → gerçek istek 0, gerçek seans SÜRER, örnek seans biter", async (_ad, ret) => {
      Object.assign(cihaz, { eslesmis: false, seansSuruyor: true, ret });
      await canliVeri();
      tanitimDeposu.ac(null, DIL);
      await ornekSeans();
      expect(await durdur()).toMatchObject({ status: "success", tanitim: true });
      expect(await bobinleriDurdur()).toMatchObject({ status: "success", tanitim: true }); // Kontrol › Durdur'un ikinci isteği
      expect(yazilan).toEqual([]);
      expect(cihaz.seansSuruyor).toBe(true);
      expect(tanitimDeposu.durum().seans).toBeNull();
    });

  it("KRİTİK SIRA: eşleşme örnek seans SÜRERKEN kaldırılır (ret geç gelir) → Durdur gerçeğe gitmez", async () => {
    tanitimDeposu.ac(null, DIL);
    await ornekSeans();
    Object.assign(cihaz, { eslesmis: false, seansSuruyor: true });
    await canliVeri();
    await durdur();
    expect([yazilan, cihaz.seansSuruyor]).toEqual([[], true]);
  });

  it("KRİTİK: ACİL DURDUR yine gerçeğe gider — dört adımın hepsi; gerçek seans durur", async () => {
    Object.assign(cihaz, { eslesmis: false, seansSuruyor: true });
    await canliVeri();
    tanitimDeposu.ac(null, DIL);
    await ornekSeans();
    expect(await performEmergencyStop()).toMatchObject({ confirmed: true });
    expect([...yazilan].sort()).toEqual(["/hardware/command", "/hardware/emergency_stop", "/hardware/emergency_stop", "/session/stop"]);
    expect(cihaz.seansSuruyor).toBe(false);
    expect(tanitimDeposu.acikMi()).toBe(false);
  });

  it.each([["canlı veri 503 döner", "/dashboard-snapshot", 503], ["anahtarsız açık bir uç yanıt verir", "/operators", 200]])(
    "KRİTİK SIRA: retten sonra %s → eşleşmiş SAYILMAZ, örnek Durdur gerçeğe gitmez", async (_ad, yol, durum) => {
      Object.assign(cihaz, { eslesmis: false, seansSuruyor: true });
      await canliVeri();
      const simdi = Date.now();
      jest.spyOn(Date, "now").mockReturnValue(simdi + ESLESMEMIS_TEKRAR_MS); // ret belleği (30 sn) doldu: istek yeniden ağa çıkar
      fetchMock.mockImplementationOnce(async () => yanit(durum, {}));
      await apiGet(yol, null, { silent: true, gercek: true });
      expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining(yol), expect.anything());
      tanitimDeposu.ac(null, DIL);
      await ornekSeans();
      await durdur();
      expect([yazilan, cihaz.seansSuruyor]).toEqual([[], true]);
    });

  it("SIRA: kodla eşleşince (canlı veri okunur) örnek Durdur yeniden gerçeğe de gider", async () => {
    cihaz.eslesmis = false;
    await canliVeri();
    tanitimDeposu.ac(null, DIL);
    await ornekSeans();
    cihaz.eslesmis = true;
    eslesmeTamam(); // `pairing.cihazaBaglan`
    await canliVeri();
    await durdur();
    expect(yazilan).toEqual(["/session/stop"]);
  });
});

describe("eşleşmiş telefon — INC-A-69 (2) korunur", () => {
  /** Gerçek başlatma uçuşta → Durdur → tanıtım + örnek seans açılır → başlatma yanıtı gelir → kanca STOP'u yineler (D1.82 / Y47). */
  async function uctaykenTanitim(canliVeriKopuk: boolean) {
    let coz = () => {};
    baslatmaYaniti = new Promise((r) => (coz = r));
    const baslatma = apiPost("/session/start", { duration_minutes: 5 }, null);
    await durdur();
    tanitimDeposu.ac(null, DIL);
    await ornekSeans();
    if (canliVeriKopuk) {
      fetchMock.mockImplementation(async (u, i) => (u.endsWith("/dashboard-snapshot") ? yanit(503, { detail: "x" }) : sunucu(u, i)));
      await canliVeri();
    }
    cihaz.seansSuruyor = true; // sunucu başlatmayı ilk STOP'tan SONRA işledi
    coz();
    await baslatma;
    yazilan = [];
    await durdur();
  }

  it.each([["canlı veri akıyor", false], ["canlı veri okunamıyor (503)", true]])("KRİTİK: %s — yinelenen STOP gerçeğe gider (1 istek), bobinler durur", async (_ad, kopuk) => {
    await uctaykenTanitim(kopuk);
    expect([yazilan, cihaz.seansSuruyor]).toEqual([["/session/stop"], false]);
  });

  it("KRİTİK SIRA: canlı veri reddi bayat kaldıysa (yeni anahtar henüz okunmadı) KABUL EDİLEN başlatma eşleşmenin kanıtıdır → STOP gider", async () => {
    cihaz.eslesmis = false;
    await canliVeri();
    cihaz.eslesmis = true; // eşleşti; canlı veri henüz yenilenmedi
    await uctaykenTanitim(false);
    expect([yazilan, cihaz.seansSuruyor]).toEqual([["/session/stop"], false]);
  });

  it.each([["/coil/batch", { coil_ids: [3], start: true }], ["/coil/3/control", { start: true }]])(
    "KRİTİK SIRA: bayat retten sonra bobin başlatma (%s) kabul edildiyse durdurması gider", async (yol, govde) => {
      cihaz.eslesmis = false;
      await canliVeri();
      cihaz.eslesmis = true;
      await apiPost(yol, govde, null);
      tanitimDeposu.ac(null, DIL);
      await ornekSeans();
      yazilan = [];
      await apiPost(yol, { ...govde, start: false }, null, { durdurma: true });
      expect(yazilan).toEqual([yol]);
    });

  it("KARŞIT: başka uçların 401'i (yanlış operatör PIN'i) eşleşmeyi düşürmez", async () => {
    await apiPost("/operators/verify", { pin: "0000" }, null, { silent: true });
    tanitimDeposu.ac(null, DIL);
    await ornekSeans();
    yazilan = [];
    await durdur();
    expect(yazilan).toEqual(["/session/stop"]);
  });
});

it("KRİTİK (INC-A-76 (6)): örnek seans sürerken canlı veri okuması `gercek` istenmese de GERÇEK cihazdan gelir (hesaptan çıkış ona bakar)", async () => {
  tanitimDeposu.ac(null, DIL);
  await ornekSeans();
  fetchMock.mockResolvedValueOnce(yanit(200, { gercek: true }));
  expect(await apiGet("/dashboard-snapshot", null, { silent: true })).toEqual({ gercek: true }); // `hesapGecisi.onaySonrasiEngel`
});

describe("INC-A-74 (1) — gerçeğe giden durdurma isteği", () => {
  afterEach(() => jest.useRealTimers());
  const sonIstek = () => fetchMock.mock.calls.at(-1)![1] as RequestInit;

  it("KRİTİK: cihaz yanıt vermezse 8 sn'de iptal edilir, kimlik başlığını taşır; ekranda hata çıkmaz", async () => {
    tanitimDeposu.ac(null, DIL);
    await ornekSeans();
    jest.useFakeTimers();
    fetchMock.mockImplementation((_u, i) => new Promise((_coz, reddet) => i?.signal?.addEventListener("abort", () => reddet(new Error("iptal")))));
    expect(await durdur()).toMatchObject({ status: "success", tanitim: true });
    expect(sonIstek().headers).toMatchObject({ "X-API-Key": "ANAHTAR" });
    await jest.advanceTimersByTimeAsync(7999);
    expect(sonIstek().signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(sonIstek().signal?.aborted).toBe(true);
  });

  it.each([["yanıt geldi", async () => yanit(200, {})], ["bağlantı koptu", async () => { throw new TypeError("Failed to fetch"); }]])(
    "%s → sayaç durur, istek sonradan iptal edilmez", async (_ad, cevap) => {
      tanitimDeposu.ac(null, DIL);
      await ornekSeans();
      jest.useFakeTimers();
      fetchMock.mockImplementation(cevap);
      await durdur();
      await jest.advanceTimersByTimeAsync(0);
      expect(jest.getTimerCount()).toBe(0);
      await jest.advanceTimersByTimeAsync(9000);
      expect(sonIstek().signal?.aborted).toBe(false);
    });
});
