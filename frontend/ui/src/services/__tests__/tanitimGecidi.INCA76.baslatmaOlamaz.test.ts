// Author: mertaygn, cglrgrkn
/**
 * INC-A-76 (1) + (2) (Y736) — INC-A-73'ün kalan iki kenarı: örnek Durdur başkasının SÜREN seansını bitirmez, ama gerçekte başlamış
 * olabilecek işin durdurması da örnekte KALMAZ.
 *  (1) Düz-HTTP kapısının engellediği istemcide (tarayıcı arayüzü `http://KLINIK-PC:8000` ya da `*.local` ile açtı) kimlik isteyen hiçbir
 *      istek ağa çıkmaz → 401 hiç öğrenilmez. Orada gerçekte başlatma da YAPILAMAZ: örnek Durdur örnekte kalır. Uygulama açıldığından beri
 *      ağa tek bir başlatma çıktıysa bu kanıt yoktur → durdurma GİDER.
 *  (2) Sunucunun reddi, reddedilen adres + anahtara aittir: eşleşme tamamlanınca ya da adres / anahtar değişince ret düşer.
 *  (3) DA-32 (INC-A-78 DG-G86-1 / 2): retler adres başına AYRI tutulur (A → B → A dönüşü, geç gelen kabul); reddedilen ya da başlatamayan
 *      yazma "başlatmış olabilir" kanıtı değildir.
 *  (4) DA-40 (INC-A-77): bu uygulamadan ağa başlatma çıkmadıysa eşleşmiş telefonda da örnek Durdur örnekte kalır.
 * ACİL DURDUR ve tanıtım dışındaki Durdur hiçbirine bakmaz (Ö.4-Y8).
 * GERÇEK: apiClient · geçit · tanıtım deposu · düz-HTTP kapısı · performEmergencyStop · eşleşme durumu. SAHTE: sunucu (`security/auth.py`
 * kuralı) ve yapılandırma. Modül belleği (ağa çıkan başlatma, ret) her testte SIFIRDAN: `kur` bütün modülleri yeniden yükler.
 */
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "", bridgeBaseUrl: "", websocketUrl: "ws://x", apiToken: "ANAHTAR" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: () => true }));

const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const YEREL = "http://192.168.1.20:8000/api";
const MUAF = ["/session/stop", "/hardware/emergency_stop", "/hardware/command"];
const yanit = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

/** Cihaz: durdurma anahtarsız çalışır ve süren seansı kimin başlattığına bakmadan bitirir; öteki uçlar anahtar ister. */
const cihaz = { eslesmis: true, seansSuruyor: false };
let yazilan: string[] = [];
let asili: ((r: Response) => void)[] = [];
let baslatmaAsili = false;
const fetchMock = jest.fn(async (u: string, i?: RequestInit): Promise<Response> => {
  const yol = u.replace(/^https?:\/\/[^/]+\/api/, "");
  if (i?.method === "POST") yazilan.push(yol);
  if (MUAF.includes(yol)) {
    cihaz.seansSuruyor = false;
    return yanit(200, { status: "success", confirmed: true });
  }
  if (!cihaz.eslesmis) return yanit(401, { detail: "Geçersiz API anahtarı" });
  if (yol === "/session/start" && baslatmaAsili) return new Promise((coz) => void asili.push(coz));
  return yanit(200, { status: "success", coils: [] });
});

/** Uygulama bu adresle SIFIRDAN açıldı. */
function kur(taban: string) {
  jest.resetModules();
  const { serviceConfig } = require("@/services/config") as typeof import("@/services/config");
  serviceConfig.apiBaseUrl = taban;
  const { apiGet, apiPost } = require("@/services/apiClient") as typeof import("@/services/apiClient");
  const { tanitimDeposu } = require("@/ogretici/tanitimKarti") as typeof import("@/ogretici/tanitimKarti");
  tanitimDeposu.seridiBagla();
  return {
    serviceConfig,
    depo: tanitimDeposu,
    eslesmeTamam: (require("@/services/eslesmeDurumu") as typeof import("@/services/eslesmeDurumu")).eslesmeTamam,
    acilDurdur: (require("@/services/emergencyStop") as typeof import("@/services/emergencyStop")).performEmergencyStop,
    canliVeri: () => apiGet("/dashboard-snapshot", null, { silent: true, gercek: true }),
    baslat: () => apiPost("/session/start", { duration_minutes: 5 }, null, { silent: true }),
    yaz: (yol: string) => apiPost(yol, {}, null, { silent: true }),
    durdur: () => apiPost("/session/stop", {}, null, { silent: true, durdurma: true }),
    bobinleriDurdur: () => apiPost("/coil/batch", { coil_ids: [1], start: false }, null, { silent: true, durdurma: true }),
  };
}
type Uygulama = ReturnType<typeof kur>;
/** Gerçek başlatma ağa çıktı, yanıtı karar vermiyor (504): seans başlamış OLABİLİR. */
async function belirsizBaslatma(u: Uygulama) {
  fetchMock.mockImplementationOnce(async () => yanit(504, {}));
  await u.baslat();
}
/** Tanıtım açılır, örnek seans başlar. */
async function ornekSeans(u: Uygulama) {
  u.depo.ac(null, DIL);
  await u.baslat();
  yazilan = [];
}

beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  jest.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(cihaz, { eslesmis: true, seansSuruyor: false });
  baslatmaAsili = false;
  asili = [];
  yazilan = [];
});
afterEach(() => jest.restoreAllMocks());

describe("(1) düz-HTTP kapısının engellediği istemci", () => {
  describe.each([["makine adı", "http://KLINIK-PC:8000/api"], ["*.local", "http://klinik.local:8000/api"]])("%s", (_ad, taban) => {
    it("KRİTİK: cihazda gerçek seans sürerken örnek Durdur → gerçek istek 0, gerçek seans SÜRER, örnek seans biter", async () => {
      const u = kur(taban);
      cihaz.seansSuruyor = true;
      await u.canliVeri(); // kapıda durur: ret öğrenilemez
      await ornekSeans(u);
      expect(await u.durdur()).toMatchObject({ status: "success", tanitim: true });
      expect(await u.bobinleriDurdur()).toMatchObject({ status: "success", tanitim: true });
      expect([yazilan, cihaz.seansSuruyor, u.depo.durum().seans]).toEqual([[], true, null]);
    });

    it("KRİTİK SIRA (DA-45 · TD-G86-1): burada DENENEN gerçek başlatma ağa çıkmaz → kanıt değildir, örnek Durdur örnekte kalır", async () => {
      const u = kur(taban);
      await u.baslat();
      await u.yaz("/coil/3/control");
      expect(yazilan).toEqual([]);
      cihaz.seansSuruyor = true;
      await ornekSeans(u);
      expect(await u.durdur()).toMatchObject({ status: "success", tanitim: true });
      expect([yazilan, cihaz.seansSuruyor]).toEqual([[], true]);
    });

    it("KRİTİK: ACİL DURDUR dört isteğiyle gerçeğe gider", async () => {
      const u = kur(taban);
      cihaz.seansSuruyor = true;
      await ornekSeans(u);
      expect(await u.acilDurdur()).toMatchObject({ confirmed: true });
      expect([...yazilan].sort()).toEqual(["/hardware/command", "/hardware/emergency_stop", "/hardware/emergency_stop", "/session/stop"]);
      expect(cihaz.seansSuruyor).toBe(false);
    });

    it("KRİTİK: tanıtım kapalıyken ve tanıtımda örnek seans yokken Durdur gerçeğe gider", async () => {
      const u = kur(taban);
      await u.durdur();
      u.depo.ac(null, DIL);
      await u.durdur();
      expect(yazilan).toEqual(["/session/stop", "/session/stop"]);
    });
  });

  it.each([["klinik ağı", YEREL], ["https tünel", "https://abc.trycloudflare.com/api"]])("KARŞIT: %s — gerçek başlatma ağa çıktıysa örnek Durdur gerçeğe de gider", async (_ad, taban) => {
    const u = kur(taban);
    await belirsizBaslatma(u);
    await ornekSeans(u);
    await u.durdur();
    expect(yazilan).toEqual(["/session/stop"]);
  });

  it("KRİTİK SIRA: başlatma izinli adresten ağa çıktı, yanıt gelmeden adres makine adına çevrildi → kanıt yok, durdurma GİDER", async () => {
    const u = kur(YEREL);
    baslatmaAsili = true;
    const baslatma = u.baslat();
    u.serviceConfig.apiBaseUrl = "http://KLINIK-PC:8000/api";
    await ornekSeans(u);
    cihaz.seansSuruyor = true; // sunucu başlatmayı işledi
    asili[0](yanit(504, {}));
    await baslatma;
    await u.durdur();
    expect([yazilan, cihaz.seansSuruyor]).toEqual([["/session/stop"], false]);
  });

  it("izinli adreste yalnız DURDURMA çıktıysa başlatma sayılmaz: adres makine adına çevrilince örnek Durdur örnekte kalır", async () => {
    const u = kur(YEREL);
    await u.durdur();
    u.serviceConfig.apiBaseUrl = "http://KLINIK-PC:8000/api";
    await ornekSeans(u);
    await u.durdur();
    expect(yazilan).toEqual([]);
  });
});

describe("(2) sunucunun reddi, reddedilen adres + anahtara aittir", () => {
  /** Telefon eşleşmemişken canlı veri 401 aldı. */
  async function reddedilmis() {
    const u = kur(YEREL);
    cihaz.eslesmis = false;
    await u.canliVeri();
    return u;
  }
  const durdurmaGitti = async (u: Uygulama) => {
    await belirsizBaslatma(u);
    await ornekSeans(u);
    await u.durdur();
    return yazilan;
  };

  it("KARŞIT: adres, anahtar ve eşleşme aynıysa ret sürer → örnek Durdur örnekte kalır", async () => {
    expect(await durdurmaGitti(await reddedilmis())).toEqual([]);
  });

  it("KRİTİK SIRA: eşleşme tamamlandı, canlı veri henüz okunmadı; gerçek başlatma zaman aşımına uğradı → yinelenen STOP gider", async () => {
    const u = await reddedilmis();
    cihaz.eslesmis = true;
    u.eslesmeTamam(); // `pairing.cihazaBaglan` — cihaz aynı anahtarı verdi
    baslatmaAsili = true;
    const baslatma = u.baslat();
    await ornekSeans(u);
    cihaz.seansSuruyor = true;
    asili[0](yanit(504, {})); // karar vermeyen yanıt
    await baslatma;
    await u.durdur();
    expect([yazilan, cihaz.seansSuruyor]).toEqual([["/session/stop"], false]);
  });

  it.each([
    ["cihaz adresi", { apiBaseUrl: "http://192.168.1.77:8000/api" }],
    ["eşleştirme anahtarı", { apiToken: "YENI" }],
  ])("KRİTİK SIRA: %s değişince eski ret yeni istemciye taşınmaz", async (_ad, yeni) => {
    const u = await reddedilmis();
    Object.assign(u.serviceConfig, yeni);
    expect(await durdurmaGitti(u)).toEqual(["/session/stop"]);
  });

  it("KRİTİK SIRA: eski adresin GEÇ gelen reddi yeni adrese yazılmaz", async () => {
    const u = kur(YEREL);
    let coz: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((c) => (coz = c)));
    const okuma = u.canliVeri();
    u.serviceConfig.apiBaseUrl = "http://192.168.1.77:8000/api";
    coz(yanit(401, {}));
    await okuma;
    expect(await durdurmaGitti(u)).toEqual(["/session/stop"]);
  });

  it("KRİTİK: canlı veri okunamıyorken gerçek BAŞLATMA 401 aldıysa da reddedilmiştir → örnek Durdur örnekte kalır", async () => {
    const u = kur(YEREL);
    cihaz.eslesmis = false;
    await u.baslat();
    expect(await durdurmaGitti(u)).toEqual([]);
  });

  const OTEKI = { apiBaseUrl: "http://192.168.1.77:8000/api" };
  it("KRİTİK SIRA (DA-32): adres A → B → A dönerse A'nın reddi unutulmaz", async () => {
    const u = await reddedilmis();
    Object.assign(u.serviceConfig, OTEKI);
    await u.canliVeri(); // B de reddetti
    u.serviceConfig.apiBaseUrl = YEREL; // canlı veri henüz yeniden okunmadı
    expect(await durdurmaGitti(u)).toEqual([]);
  });

  it("KRİTİK SIRA (DA-32): eski adresin GEÇ gelen kabulü yeni adresin reddini silmez", async () => {
    const u = kur(YEREL);
    let coz: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((c) => (coz = c)));
    const okuma = u.canliVeri();
    Object.assign(u.serviceConfig, OTEKI);
    cihaz.eslesmis = false;
    await u.canliVeri();
    coz(yanit(200, { coils: [] }));
    await okuma;
    expect(await durdurmaGitti(u)).toEqual([]);
  });
});

describe("(2) + DA-45 (TD-G86-2) — aynı kural BAŞLATMANIN (POST) geç yanıtında da", () => {
  const B = "http://192.168.1.77:8000/api";
  /** A'ya giden başlatma uçuştayken adres B oldu. */
  async function gecYanit(bEslesmis: boolean, durum: number) {
    const u = kur(YEREL);
    baslatmaAsili = true;
    const eski = u.baslat();
    u.serviceConfig.apiBaseUrl = B;
    cihaz.eslesmis = bEslesmis;
    await u.canliVeri();
    asili[0](yanit(durum, {}));
    await eski;
    baslatmaAsili = false;
    await belirsizBaslatma(u);
    await ornekSeans(u);
    await u.durdur();
    return yazilan;
  }

  it("KRİTİK SIRA: A'nın GEÇ gelen 401'i B'yi reddedilmiş saymaz → durdurma gider", async () => {
    const u = kur(YEREL);
    baslatmaAsili = true;
    const eski = u.baslat();
    u.serviceConfig.apiBaseUrl = B; // canlı veri henüz okunmadı
    asili[0](yanit(401, {}));
    await eski;
    baslatmaAsili = false;
    await belirsizBaslatma(u);
    await ornekSeans(u);
    await u.durdur();
    expect(yazilan).toEqual(["/session/stop"]);
  });

  it("KRİTİK SIRA: A'nın GEÇ gelen 200'ü B'nin reddini silmez → örnek Durdur örnekte kalır", async () => {
    expect(await gecYanit(false, 200)).toEqual([]);
  });

  it("KARŞIT: B eşleşikse aynı sırada durdurma gider", async () => {
    expect(await gecYanit(true, 200)).toEqual(["/session/stop"]);
  });
});

describe("(3) + (4) 'bu uygulama gerçekte bir şey başlatmış olabilir' kanıtı", () => {
  const ornekDurdur = async (u: Uygulama) => {
    await ornekSeans(u);
    cihaz.seansSuruyor = true; // başka cihaz tam bu sırada başlattı; canlı veri henüz yenilenmedi
    expect(await u.durdur()).toMatchObject({ status: "success", tanitim: true });
    return [yazilan, cihaz.seansSuruyor];
  };

  it("KRİTİK (DA-40): eşleşmiş telefon hiçbir şey başlatmadıysa örnek Durdur başkasının seansını bitirmez", async () => {
    const u = kur(YEREL);
    await u.canliVeri();
    expect(await ornekDurdur(u)).toEqual([[], true]);
  });

  it("KRİTİK (DA-32): reddedilen başlatma ve başlatamayan yazma kanıt sayılmaz", async () => {
    const u = kur(YEREL);
    cihaz.eslesmis = false;
    await u.baslat(); // 401
    cihaz.eslesmis = true;
    u.eslesmeTamam();
    await u.yaz("/settings/");
    await u.yaz("/client/error");
    expect(await ornekDurdur(u)).toEqual([[], true]);
  });

  it.each(["/session/start", "/coil/batch", "/coil/3/control", "/ai/pro/start", "/ai/pro/surdur", "/hardware/selftest", "/moduller/baslat"])(
    "KRİTİK: bobinleri sürebilen %s ağa çıktıysa durdurma gider (son söz durdurmanındır)", async (yol) => {
      const u = kur(YEREL);
      await u.yaz(yol);
      expect(await ornekDurdur(u)).toEqual([["/session/stop"], false]);
    });

  it("başlatmanın üstünden bir dakika geçtiyse (yinelenecek durdurma yok) örnekte kalır; bir an öncesinde gider", async () => {
    const u = kur(YEREL);
    const an = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    await u.baslat();
    an.mockReturnValue(1_000_000 + 60_000);
    expect(await ornekDurdur(u)).toEqual([[], true]);
    an.mockReturnValue(1_000_000 + 59_999);
    await u.durdur();
    expect(yazilan).toEqual(["/session/stop"]);
  });

  it("KRİTİK SIRA: iki başlatmadan biri bitse de öteki UÇUŞTAYKEN durdurma gider", async () => {
    const u = kur(YEREL);
    baslatmaAsili = true;
    const ikisi = [u.baslat(), u.baslat()];
    asili[0](yanit(401, {}));
    await ikisi[0];
    u.eslesmeTamam(); // 401 ret bıraktı; ölçülen uçuştaki başlatmanın kanıtı
    expect(await ornekDurdur(u)).toEqual([["/session/stop"], false]);
    asili[1](yanit(200, {}));
    await ikisi[1];
  });
});
