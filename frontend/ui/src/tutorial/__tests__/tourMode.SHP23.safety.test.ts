// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — TANITIM KİPİ GÜVENLİK KAPILARI (senaryo §1 + §10 kabul (1) / (2) / şart 2 / şart 3). GERÇEK apiClient + GERÇEK
 * performEmergencyStop + GERÇEK tanıtım deposu; sahte olan yalnız ağ (global fetch).
 *  (1) Tanıtımda gerçek kartı SÜREN hiçbir komut gitmez: seans başlat, bobin başlatma, hazır ayar, modül, AI Pro — fetch ÇAĞRILMAZ. Yalnız
 *      DURDURMA gerçek sunucuya da gider (INC-A-69 (2)): gerçekte başlamış işte yutulmaz; eşleşmemiş telefonda gitmez (INC-A-73).
 *  (2) Gerçek kayıt YAZILMAZ: hasta, not, AI günlüğü, geçmiş, silme — fetch ÇAĞRILMAZ; örnek kayıtlar tanıtım kapanınca SİLİNİR.
 *  (3) Gerçek ACİL DURDUR ÇALIŞIR: tanıtım açıkken bile dört adımın HEPSİ gerçek sunucuya gider; tanıtım "acilDurdur" ile kapanır.
 *  (4) Gerçek kart sürerken / belirsizken / mandal kuruluyken tanıtım AÇILMAZ.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://x" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));

import { apiDelete, apiGet, apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { tanitimGecidiAcik, tanitimGecidiKur } from "@/services/tourGateway";
import { ORNEK_HASTA_KIMLIGI, TANITIM_SEANS_KIMLIGI, tanitimDeposu, tanitimEngeli, tanitimSaatiniKur } from "@/tutorial/tourCard";
import type { DashboardSnapshot } from "@/types/domain";

const yanit = (govde: unknown, ok = true) => ({
  ok, status: ok ? 200 : 500, headers: { get: () => "application/json" },
  text: async () => JSON.stringify(govde), json: async () => govde,
});
const fetchMock = jest.fn(async (url: string) => yanit(url.includes("emergency_stop") ? { confirmed: true } : { status: "success", data: ["GERCEK"] }));
const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const yollar = () => fetchMock.mock.calls.map(([u]) => String(u).replace("http://127.0.0.1:8000/api", ""));

const GERCEK_BOS = {
  gateway: "online", mqtt: "devre_disi", stm: "online", patient: { name: "", species: "", breed: "", owner: "" },
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
  coils: [], sessions: [], notifications: [], system: {},
} as unknown as DashboardSnapshot;

let simdi = 1_000_000;
/** INC-A-61 (1): depo yalnız TANITIM şeridi takılıyken açılır — bu dosya katmanı çizmez, şeridi elle bağlar. */
beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockClear();
  simdi = 1_000_000;
  tanitimSaatiniKur(() => simdi);
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.kapanisiOkundu();
});
afterAll(() => tanitimSaatiniKur(null));

describe("SHP-23 (1) kabul (1) — tanıtımda gerçek kartı SÜREN hiçbir komut gitmez", () => {
  it.each([
    // Tanıyan sahte kart yanıtlar; tanımadığı yazma başarı DÖNMEZ (Y709 — bütün uçlar: `tourGateway.INCA62.routes`).
    ["/session/start", { patient_name: "Pamuk", mode: "Manuel", frequency: 15, duration_minutes: 10, coil_ids: [1, 2] }, true],
    ["/hardware/command", { command: "start_coil", params: { coil_id: 1 } }, false],
    ["/coil/batch", { coil_ids: [1], start: true }, false],
    ["/coil/3/control", { start: true }, false],
    ["/session/parametre_guncelle", { frequency: 20 }, false],
    ["/coil/surus_kipi", { kip: "tek" }, false],
    ["/moduller/baslat", { id: "m1" }, false],
    ["/ai/pro/start", {}, false],
    ["/hardware/selftest", {}, false],
    ["/hardware/estop_mandali/sifirla", {}, false],
  ])("KRİTİK: tanıtımda POST %s %j → ağ YOK (sahte kart: %s)", async (yol, govde, taniyor) => {
    expect(tanitimDeposu.ac(null, DIL)).toBeNull();
    const r = await apiPost<{ status?: string; tanitim?: boolean } | null>(yol, govde, null, { silent: true });
    expect(fetchMock).not.toHaveBeenCalled();
    if (taniyor) expect(r).toMatchObject({ status: "success", tanitim: true });
    else expect(r).toBeNull();
  });

  it("KARŞIT: tanıtım KAPALIYKEN aynı istek gerçek sunucuya gider (geçit yalnız tanıtımda)", async () => {
    await apiPost("/session/start", {}, null, { silent: true });
    expect(yollar()).toEqual(["/session/start"]);
  });
});

describe("SHP-23 (1) kabul (2) — gerçek kayıt YAZILMAZ; örnek kayıtlar tanıtım kapanınca silinir", () => {
  it("KRİTİK: hasta / not / AI günlüğü / geçmiş / yedek / silme yazmaları ağa ÇIKMAZ", async () => {
    tanitimDeposu.ac(null, DIL);
    await apiPost("/patients", { name: "Yeni Kedi", species: "Kedi" }, null, { silent: true });
    await apiPost("/session/notes", { notes: "sakin" }, null, { silent: true });
    await apiPost("/ai/log", { module: "fgs", patient_id: ORNEK_HASTA_KIMLIGI }, null, { silent: true });
    await apiPost("/history/update_notes", { id: 1 }, null, { silent: true });
    await apiPost("/data/import", {}, null, { silent: true });
    await apiPost("/patients/delete_all", {}, null, { silent: true });
    await apiDelete("/patients/abc", null, { silent: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("KRİTİK: tanıtımda eklenen hasta ve biten seans YALNIZ tanıtım listesinde; kapanınca SİLİNİR, gerçek liste gerçek sunucudan", async () => {
    await apiPost("/session/start", {}, null, { silent: true }); // gerçekte başlamış iş: durdurma ona da gider (DA-32)
    fetchMock.mockClear();
    tanitimDeposu.ac(null, DIL);
    await apiPost("/patients", { name: "Yeni Kedi", species: "Kedi" }, null, { silent: true });
    await apiPost("/session/start", { patient_name: "Yeni Kedi", mode: "Manuel", frequency: 10, duration_minutes: 5 }, null, { silent: true });
    simdi += 30_000;
    await apiPost("/session/stop", {}, null, { silent: true, durdurma: true });
    expect(yollar()).toEqual(["/session/stop"]); // yalnız durdurma (INC-A-69 (2))
    fetchMock.mockClear();
    await apiPost("/session/notes", { notes: "sakin" }, null, { silent: true });
    const hastalar = await apiGet<{ data: { id: string; name: string }[] }>("/patients?limit=30", { data: [] });
    expect(hastalar.data.map((h) => h.name)).toEqual(["Yeni Kedi", "Pamuk"]);
    const gecmis = await apiGet<{ patient_name: string; patient_notes: string; id: number }[]>("/history/?limit=30", []);
    expect(gecmis).toHaveLength(1);
    expect(gecmis[0]).toMatchObject({ patient_name: "Yeni Kedi", patient_notes: "sakin" });
    expect(gecmis[0].id).toBeLessThan(0); // gerçek kimlikle çakışmaz
    expect(fetchMock).not.toHaveBeenCalled();
    tanitimDeposu.kapat("kullanici");
    expect(tanitimGecidiAcik()).toBe(false);
    expect(tanitimDeposu.durum().hastalar).toEqual([]); // bellekten de SİLİNDİ (yalnız gizlenmedi)
    expect(tanitimDeposu.durum().biten).toEqual([]);
    expect(tanitimDeposu.durum().seans).toBeNull();
    const gercek = await apiGet<{ data: unknown[] }>("/patients?limit=30", { data: [] }, { silent: true });
    expect(gercek.data).toEqual(["GERCEK"]);
    tanitimDeposu.ac(null, DIL);
    const yeniden = await apiGet<{ data: { id: string }[] }>("/patients", { data: [] });
    expect(yeniden.data.map((h) => h.id)).toEqual([ORNEK_HASTA_KIMLIGI]); // önceki tanıtımın kaydı TAŞINMAZ
    expect(await apiGet("/history/", [])).toEqual([]);
  });

  it("okuma: tanıtım deposunun bilmediği GET gerçek sunucudan YALNIZ okunur; `gercek` seçeneği tanıtımı atlar", async () => {
    tanitimDeposu.ac(null, DIL);
    await apiGet("/gateway/status", null, { silent: true });
    await apiGet("/patients", null, { silent: true, gercek: true });
    expect(yollar()).toEqual(["/gateway/status", "/patients"]);
  });
});

describe("SHP-23 (1) şart 3 — GERÇEK ACİL DURDUR tanıtımda da ÇALIŞIR", () => {
  it("KRİTİK: tanıtım açıkken performEmergencyStop'un DÖRT adımı da gerçek sunucuya gider; tanıtım 'acilDurdur' ile kapanır", async () => {
    tanitimDeposu.ac(null, DIL);
    await apiPost("/session/start", { patient_name: "Pamuk", mode: "Manuel", frequency: 15, duration_minutes: 10 }, null, { silent: true });
    expect(fetchMock).not.toHaveBeenCalled();
    const r = await performEmergencyStop();
    expect(r.confirmed).toBe(true);
    const giden = yollar();
    expect(giden.filter((y) => y === "/hardware/emergency_stop")).toHaveLength(2); // ham fetch (1. adım) + apiPost (2. adım)
    expect(giden).toContain("/hardware/command");
    expect(giden).toContain("/session/stop");
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(tanitimDeposu.durum().sonKapanis).toBe("acilDurdur");
    expect(tanitimGecidiAcik()).toBe(false);
  });

  it("KRİTİK: geçit ACİL DURDUR'u görünce KENDİSİ kapanır — geçidi kapatmayan bir tanıtım uygulamasında da yedek adımlar gerçeğe gider", async () => {
    const acilDurdurGecti = jest.fn(); // depoyu KAPATMAYAN geçit
    tanitimGecidiKur({ yanitla: () => ({ deger: { status: "success", tanitim: true } }), acilDurdurGecti });
    await performEmergencyStop();
    expect(acilDurdurGecti).toHaveBeenCalledTimes(1);
    const giden = yollar();
    expect(giden).toContain("/hardware/command");
    expect(giden).toContain("/session/stop");
    expect(tanitimGecidiAcik()).toBe(false);
  });

  it("KARŞIT: tanıtımın kendi 'Durdur'u (seans durdur) tanıtımı KAPATMAZ (yalnız ACİL DURDUR kapatır)", async () => {
    tanitimDeposu.ac(null, DIL);
    await apiPost("/session/stop", {}, null, { silent: true, durdurma: true });
    expect(tanitimDeposu.acikMi()).toBe(true);
  });
});

describe("SHP-23 (1) şart 2 — gerçek kart sürerken tanıtım AÇILMAZ", () => {
  const YOK = { belirsiz: false, modulSuruyor: false, yerelTeyitsiz: false };
  const bobin = (running: boolean) => ({ id: 1, running, connected: true });
  it.each([
    ["seans etkin", { activeTreatment: { isActive: true } }, {}, "gercekSuruyor"],
    ["bobin çalışıyor", { coils: [bobin(true)] }, {}, "gercekSuruyor"],
    ["STM belirsiz (A-59)", {}, { belirsiz: true }, "gercekSuruyor"],
    ["geliştirici modülü sürüyor", {}, { modulSuruyor: true }, "gercekSuruyor"],
    ["durdurma teyitsiz (backend)", { estopTeyit: { teyitli: false, calisiyordu: true } }, {}, "teyitsiz"],
    ["durdurma teyitsiz (bu istemcinin basışı)", {}, { yerelTeyitsiz: true }, "teyitsiz"],
    ["ACİL DURDUR mandalı", { estopMandali: { aktif: true } }, {}, "mandal"],
  ])("KRİTİK: %s → engel, `ac` AÇMAZ", (_ad, gercek, girdi, beklenen) => {
    const engel = tanitimEngeli(gercek as unknown as Partial<DashboardSnapshot>, { ...YOK, ...girdi });
    expect(engel).toBe(beklenen);
    expect(tanitimDeposu.ac(engel)).toBe(beklenen);
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(tanitimGecidiAcik()).toBe(false);
  });

  it("KARŞIT: boşta (bobin durmuş, seans yok) → engel YOK", () => {
    expect(tanitimEngeli({ coils: [bobin(false)] } as unknown as Partial<DashboardSnapshot>, YOK)).toBeNull();
    expect(tanitimEngeli({}, YOK)).toBeNull();
  });
});

describe("sahte kart — anlık görüntü ve seans yaşam döngüsü", () => {
  it("tanıtım seansı: başlat → sahte kart çalışır (seçili bobinler), geçen / kalan süre; süre dolunca etkin DEĞİL", async () => {
    tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk (örnek)", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" });
    const r = await apiPost<{ session: { db_session_id: number } }>("/session/start", {
      patient_name: "Pamuk (örnek)", mode: "Manuel", frequency: 15, intensity: 2, duration_minutes: 2, coil_ids: [2, 3],
    }, null as never);
    expect(r.session.db_session_id).toBe(TANITIM_SEANS_KIMLIGI);
    simdi += 30_000;
    // INC-A-61 (2) / Y708: mandal + teyit SAHTELENMEZ — gerçek değer AYNEN geçer.
    const gercekDurdurma = { estopMandali: { aktif: false, neden: "gerçek" }, estopTeyit: { teyitli: true, zaman: 3 } };
    const a = tanitimDeposu.anlikGoruntu({ ...GERCEK_BOS, ...gercekDurdurma } as unknown as DashboardSnapshot);
    expect(a).toMatchObject(gercekDurdurma);
    expect(a.activeTreatment).toMatchObject({ isActive: true, elapsedSec: 30, durationSec: 120, remainingMin: 2, mode: "Manuel", frequencyHz: 15 });
    expect(a.coils.filter((c) => c.running).map((c) => c.id)).toEqual([2, 3]);
    expect(a.patient).toMatchObject({ name: "Pamuk (örnek)", species: "Kedi" });
    expect(a.stm).toBe("online");
    expect(await apiGet("/session/active", null)).toMatchObject({ is_active: true, elapsed_sec: 30, db_session_id: TANITIM_SEANS_KIMLIGI });
    simdi += 200_000;
    const b = tanitimDeposu.anlikGoruntu(GERCEK_BOS);
    expect(b.activeTreatment.isActive).toBe(false);
    expect(b.coils.some((c) => c.running)).toBe(false);
    expect(await apiGet("/session/active", null)).toEqual({ is_active: false, hardware_running: false, running_coil_ids: [] });
  });

  it("INC-A-60: seans yokken GERÇEK hastanın adı tanıtımda GÖRÜNMEZ (son / önceki hasta); tanıtım seansında örnek hasta", async () => {
    tanitimDeposu.ac(null, DIL);
    const gercek = { ...GERCEK_BOS, patient: { name: "Gerçek Hasta", species: "Köpek", breed: "Golden", owner: "Ayşe" } } as DashboardSnapshot;
    expect(tanitimDeposu.anlikGoruntu(gercek).patient).toEqual({ name: "", species: "", breed: "", owner: "" });
    await apiPost("/session/start", { patient_name: "Pamuk" }, null);
    expect(tanitimDeposu.anlikGoruntu(gercek).patient).toEqual({ name: "Pamuk", species: "Kedi", breed: "", owner: "" });
  });

  it("seanssız anlık görüntüde seans yok; bobin listesi boşsa tüm bobinler; tanımsız gövde ve ad yedeği", async () => {
    tanitimDeposu.ac(null, DIL);
    expect(tanitimDeposu.anlikGoruntu(GERCEK_BOS).activeTreatment.isActive).toBe(false);
    await apiPost("/session/start", undefined, null);
    const a = tanitimDeposu.anlikGoruntu(GERCEK_BOS);
    expect(a.coils.filter((c) => c.running)).toHaveLength(7);
    expect(a.patient.name).toBe("Pamuk");
    expect(a.activeTreatment.durationSec).toBe(60); // en az 1 dk
    await apiPost("/hardware/command", { command: "stop_all_coils" }, null);
    expect(tanitimDeposu.anlikGoruntu(GERCEK_BOS).activeTreatment.isActive).toBe(false);
    expect(await apiGet<unknown[]>("/history", [])).toHaveLength(1);
  });

  it("not / durdurma seanssızken etkisiz; boş adlı hasta eklenmez; AI günlüğü boş; kapalıyken depo yanıtlamaz", async () => {
    expect(tanitimDeposu.yanitla("GET", "/patients")).toBeUndefined();
    tanitimDeposu.kapat("kullanici"); // kapalıyken kapat etkisiz
    tanitimDeposu.ac(null, DIL);
    await apiPost("/session/stop", {}, null);
    await apiPost("/session/notes", { notes: "x" }, null);
    await apiPost("/patients", { name: "  " }, null);
    expect((await apiGet<{ data: unknown[] }>("/patients", { data: [] })).data).toHaveLength(1);
    expect(await apiGet("/ai/log?limit=30", null)).toEqual({ status: "success", data: [] });
    expect(await apiGet("/history/", [])).toEqual([]);
  });

  it("listede olmayan hasta adıyla seans (tür boş) · notsuz not isteği · ırk / sahip alanlı ve alansız hasta ekleme", async () => {
    tanitimDeposu.ac(null, DIL);
    expect(await apiGet("/session/active", null)).toEqual({ is_active: false, hardware_running: false, running_coil_ids: [] }); // seans yok
    await apiPost("/session/start", { patient_name: "Bilinmeyen", duration_minutes: 3 }, null);
    expect(tanitimDeposu.anlikGoruntu(GERCEK_BOS).patient).toMatchObject({ name: "Bilinmeyen", species: "" });
    await apiPost("/session/stop", {}, null);
    await apiPost("/session/notes", {}, null);
    expect((await apiGet<{ patient_notes?: string }[]>("/history/", []))[0].patient_notes).toBe("");
    await apiPost("/patients", { name: "Tekir", breed: "Van", owner_name: "Ayşe" }, null);
    await apiPost("/patients", { name: "Sarman", owner: "Ali" }, null);
    const l = (await apiGet<{ data: { name: string; breed: string; owner: string; species: string }[] }>("/patients", { data: [] })).data;
    expect(l[0]).toMatchObject({ name: "Sarman", owner: "Ali", breed: "", species: "" });
    expect(l[1]).toMatchObject({ name: "Tekir", owner: "Ayşe", breed: "Van" });
  });

  it("geçidin kendi güvenlik yedeği: yanıtlamayan geçitte bile yazma ağa ÇIKMAZ; geçit kapalıyken DELETE gerçeğe gider", async () => {
    tanitimGecidiKur({ yanitla: () => undefined, acilDurdurGecti: jest.fn() });
    expect(await apiPost("/bilinmeyen/yazma", {}, null)).toBeNull();
    expect(await apiDelete("/bilinmeyen/silme", null)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    tanitimGecidiKur(null);
    await apiDelete("/patients/x", null, { silent: true });
    expect(yollar()).toEqual(["/patients/x"]);
  });

  it("örnek adlar yalnız çağırandan: verilmezse BOŞ (yerleşik ad yok — K-2)", async () => {
    tanitimDeposu.ac(null);
    expect((await apiGet<{ data: { name: string; species: string }[] }>("/patients", { data: [] })).data[0]).toMatchObject({ name: "", species: "" });
  });

  it("abonelik: aç / kapat dinleyiciyi uyarır; kapanış iletisi bir kez okunur", () => {
    const d = jest.fn();
    const birak = tanitimDeposu.abone(d);
    tanitimDeposu.ac(null, DIL);
    tanitimDeposu.kapat("gercekKart");
    expect(d).toHaveBeenCalledTimes(2);
    expect(tanitimDeposu.durum().sonKapanis).toBe("gercekKart");
    tanitimDeposu.kapanisiOkundu();
    expect(tanitimDeposu.durum().sonKapanis).toBeNull();
    tanitimDeposu.kapanisiOkundu();
    expect(d).toHaveBeenCalledTimes(3);
    birak();
    tanitimDeposu.ac(null, DIL);
    expect(d).toHaveBeenCalledTimes(3);
  });
});
