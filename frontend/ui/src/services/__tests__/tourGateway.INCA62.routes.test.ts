// Author: mertaygn, cglrgrkn
/**
 * INC-A-62 (1) + INC-A-58 (1) — TANITIM GEÇİDİ KAPISI: uygulamanın kaynağındaki HER yazma isteği (apiPost / apiDelete / modül istemcisi /
 * `korunanFetch` POST) sınıflıdır ve sınıfı GERÇEK geçit + GERÇEK tanıtım deposuyla ölçülür:
 *  SAHTE   örnek yanıt, ağ YOK · GERCEK gerçek sunucuya gider (kimlik / dil / hata günlüğü) · RET gönderilmez ve çağıran BAŞARI GÖRMEZ ·
 *  DURDUR  (`durdurma: true`) örnek seans yokken gerçek sunucuya gider (INC-A-69 (2)); örnek seans varsa çağıran örnek yanıtı görür, istek
 *          gerçeğe de gider — bu uygulamadan gerçek bir başlatma çıktıysa (`tourGateway.INCA76`); sunucunun reddettiği (eşleşmemiş)
 *          telefon `tourGateway.INCA73.pairing`, gerçek yanıtın okunması `tourGateway.DA33.stopResponse`.
 * Yeni bir yazma ucu eklenince liste eksik kalır → KIRMIZI (sınıfı bilerek seçilir). Y709: tanınmayan yazma sessizce başarı dönmez.
 */
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";

jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://x" },
}));
const mockTost = jest.fn();
jest.mock("@/services/toastBridge", () => ({ ...jest.requireActual("@/services/toastBridge"), emitToast: (...a: unknown[]) => mockTost(...a) }));

const mockIndir = jest.fn(async () => ({ uri: "/tmp/r.pdf", status: 500 }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "/tmp/", makeDirectoryAsync: jest.fn(async () => undefined), downloadAsync: () => mockIndir(), deleteAsync: jest.fn(async () => undefined) }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));

import { apiDelete, apiPost } from "@/services/apiClient";
import { downloadFileWithAuth } from "@/services/downloadFile";
import { korunanFetch } from "@/services/plainHttpGate";
import { ESLESMEMIS_KODU, eslesmeDinle } from "@/services/pairingState";
import { tanitimDeposu } from "@/tutorial/tourCard";

type Sinif = "SAHTE" | "GERCEK" | "RET" | "DURDUR";
const DUR = { start: false }; // bobin DURDURMA gövdesi
/** Kaynaktaki yazma (yöntem + yol kalıbı; HAM = `korunanFetch` POST) → sınıf [+ örnek gövde]. */
const YAZMALAR: Record<string, Sinif | [Sinif, unknown]> = {
  // Oturum / kimlik · dil tercihi · hata günlüğü — yutulursa çıkış, kilit ve PIN sessizce işlemez (DG-4 / GUV-6)
  "DELETE /auth/desktop-session": "GERCEK", "POST /auth/desktop-session": "GERCEK", "HAM /auth/exchange": "GERCEK",
  "POST /operators/lock": "GERCEK", "POST /operators/verify": "GERCEK", "POST /settings/arayuz-dili": "GERCEK", "POST /client/error": "GERCEK",
  // Gerçek durdurma / bırakma: tanıtımdan ÖNCE başlamış iş durdurulabilir kalır
  "POST /hardware/emergency_stop": "GERCEK", "POST /hardware/emergency_stop?source=exit": "GERCEK", "POST /ai/pro/hazirlik/durdur": "GERCEK", "POST /ikiz/kamera/durdur": "GERCEK",
  "POST /moduller/durdur": "GERCEK", "POST /moduller/birak": "GERCEK",
  // Sahte kart + örnek kayıt
  "POST /session/start": ["SAHTE", { patient_name: "Pamuk", duration_minutes: 5 }], "POST /session/notes": "SAHTE",
  // Durdurma: tanıtımda da yutulmaz
  "POST /session/stop": "DURDUR", "POST /hardware/command": ["DURDUR", { command: "stop_all_coils" }], "POST /coil/batch": ["DURDUR", DUR],
  "POST /coil/<coilId>/control": ["DURDUR", DUR], "POST /coil/<id>/control": ["DURDUR", DUR], "POST /ai/pro/stop": "DURDUR",
  "POST /patients": ["SAHTE", { name: "Yeni" }], "POST /hardware/auto_preset": "SAHTE", "POST /ai/log": ["SAHTE", { patient_id: "tanitim-ornek-1" }],
  // Tanıtımda yapılmaz
  "POST /session/interrupted/<session.id>/seen": "RET", // tanıtımda satır zaten çizilmez
  "POST /session/parametre_guncelle": "RET", // seanssız; seans sürerken SAHTE — aşağıda ayrıca
  "POST /hardware/reset_pwm": "RET", "POST /hardware/selftest": "RET", "POST /coil/surus_kipi": "RET",
  "POST <SIFIRLA_YOLU> @EstopLatchBand.tsx": "RET", "POST /operators/enroll": "RET",
  "POST /auth/eslesmis-cihazlar/<encodeURIComponent(c.kimlik)>/kaldir": "RET", "POST /auth/eslestirme-kodu/yenile": "RET",
  "POST /patients/<id>/delete": "RET", "POST /patients/delete_all": "RET", "POST /patients/delete_bulk": "RET",
  "POST /history/delete": "RET", "POST /history/update_notes": "RET", // yalnız ÖRNEK kayıtta SAHTE (`tourCard.INCA57.history`)
  "POST /history/delete_bulk": "RET",
  "POST /history/csv_kaydet": "RET", // tanıtımda çağrılmaz da (`resultExport.csvIndir` tarayıcı yolunu kullanır)
  "POST <uc> @reportFolder.ts": "RET", // klasör açma uçları (`/history/raporlar_klasoru/ac`, `/history/pemf_vet_klasoru/ac`): tek yardımcıdan gider
  "POST /history/<seansId>/sensor_konumu": "RET", "DELETE /history/<seansId>/sensor_konumu/<kayitId>": "RET", "POST /session/sensor_konumu": "RET",
  "POST /ai/log/delete": "RET", "POST /ai/log/delete_all": "RET", "POST /ai/log/delete_bulk": "RET", "POST /ai/log/review": "RET",
  "POST /ai/disease": "RET", "POST /ai/disease/kidney": "RET", "POST /ai/vision/scratch/isit": "RET",
  "HAM /ai/vision/landmark": "RET", "HAM /ai/sound/cat": "RET", "HAM /ai/vision/scratch": "RET", "HAM /ai/vision/cat_organ": "RET", "HAM /ai/vision/em_fantom": "RET",
  "HAM /ai/vision/em_petri": "RET", "HAM /ai/vision/histopath": "RET", "HAM /ai/vision/kidney_ct": "RET", "HAM /ai/rna/kidney": "RET", "HAM /ai<endpoint>": "RET",
  "HAM /ai<yol>": "RET", // görüntü modüllerinin ortak isteği (`analizGonder`); modüllerin uçları yukarıda tek tek
  "HAM /seans-sablonlari<yol>": "RET", // ad değiştirme / silme; kaydetme + yükleme örnek listede (`tourCard.SHP24.savedSetting`)
  "HAM /ai/ai_pro/frame": "RET", "HAM /settings/kabin-kamerasi<yol>": "RET",
  "POST /ai/pro/approve": "RET", "POST /ai/pro/calibrate": "RET", "POST /ai/pro/hazirlik/baslat": "RET", "POST /ai/pro/kalibrasyon/isaret": "RET",
  "POST /ai/pro/kalibrasyon/kare": "RET", "POST /ai/pro/organ": "RET", "POST /ai/pro/propose": "RET", "POST /ai/pro/reject": "RET", "POST /ai/pro/start": "RET",
  "POST /ai/pro/surdur": "RET",
  "POST /access/refresh": "RET", // tanıtımda çağrılmaz da: örnek veride her şey açıktır (`AccessContext`)
  "POST /ikiz/kamera/baslat": "RET", "POST /moduller/<encodeURIComponent(kimlik)>/sec": "RET", "POST /moduller/baslat": "RET",
  "POST /moduller/gorunurluk": "RET", "POST /moduller/uygula": "RET",
  "POST /data/export": "RET", "POST /data/import": "RET", "POST /notifications/clear": "RET", "POST /settings/": "RET", "POST /settings/retention": "RET",
  "POST /settings/kabin-kamerasi": "RET", "POST /settings/kabin-kamerasi/tara": "RET", "POST /system/recovery-ack": "RET",
  "POST /system/recovery-code/kaydet": "RET",
  // Yolu değişken yardımcılar: kalibrasyon kartlarının uçları + modül istemcisinin içi (uçları yukarıda tek tek)
  "POST <yol> @CabinCalibrationPack.tsx": "RET", "POST <yol> @CabinCalibrationCard.tsx": "RET", "POST <yol> @modules.ts": "RET",
  // Simülasyon sayfasının Elmer işleri (`studioBridge.ts` tablosu; hepsi `/simulation/`): tanıtımda indirme ve hesap başlamaz
  "POST <call.path> @useStudioBridge.ts": "RET", "DELETE <call.path> @useStudioBridge.ts": "RET",
};

const KOK = path.resolve(__dirname, "../..");
function kaynaklar(d: string, acc: string[] = []): string[] {
  for (const ad of fs.readdirSync(d)) {
    const tam = path.join(d, ad);
    if (fs.statSync(tam).isDirectory()) {
      if (ad !== "__tests__" && ad !== "node_modules") kaynaklar(tam, acc);
    } else if (/\.tsx?$/.test(ad) && !ad.endsWith(".d.ts")) acc.push(tam);
  }
  return acc;
}

/** İfadenin yol kalıpları: sabit parça AYNEN, değişken `<ad>`; koşullu ifade iki kalıp. */
function kaliplar(e: ts.Expression): string[] {
  if (ts.isParenthesizedExpression(e)) return kaliplar(e.expression);
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isConditionalExpression(e)) return [...kaliplar(e.whenTrue), ...kaliplar(e.whenFalse)];
  if (ts.isBinaryExpression(e)) return kaliplar(e.left).flatMap((a) => kaliplar(e.right).map((b) => a + b));
  if (ts.isTemplateExpression(e)) return [e.head.text + e.templateSpans.map((s) => `<${s.expression.getText()}>${s.literal.text}`).join("")];
  return [`<${e.getText()}>`];
}

/** Çağrıyı saran işlevlerdeki `const <ad> = "…"` değeri (modüllerin `CK` sabiti); bulunmazsa ifadenin kendisi. */
function sabitDegeri(e: ts.Expression): ts.Expression {
  for (let n: ts.Node = e; ts.isIdentifier(e) && n; n = n.parent) {
    if (!ts.isBlock(n)) continue;
    for (const s of n.statements.filter(ts.isVariableStatement))
      for (const v of s.declarationList.declarations) if (v.name.getText() === e.text && v.initializer && ts.isStringLiteralLike(v.initializer)) return v.initializer;
  }
  return e;
}
/** AI ekranının ortak istek yardımcıları: ilk bağımsız değişken `/ai` altındaki uçtur. */
const AI_ISTEKLERI = ["analizGonder", "goruntuGonder"];

/** Dosyadaki yazma çağrıları: "POST /yol" / "DELETE /yol" / "HAM /yol"; yolu bütünüyle değişken olan çağrı dosya adıyla ("POST <uc> @Dosya"). */
function yazmalar(kaynak: string, ad: string): string[] {
  const sf = ts.createSourceFile(ad, kaynak, ts.ScriptTarget.Latest, true, ad.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const cikti: string[] = [];
  const gez = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const f = n.expression.text;
      const [a, b, c] = n.arguments;
      const yontem =
        f === "apiPost" ? "POST" : f === "apiDelete" ? "DELETE"
        : f === "cagir" && c?.kind === ts.SyntaxKind.FalseKeyword ? "POST"
        : f === "korunanFetch" && b && /\bmethod\s*:/.test(b.getText()) ? "HAM" : null;
      if (AI_ISTEKLERI.includes(f)) for (const k of kaliplar(sabitDegeri(a))) cikti.push(`HAM /ai${k}`);
      for (const k of yontem ? kaliplar(a) : []) {
        const yol = k.replace(/^<[^>]*>(\/api(?=\/))?/, ""); // sunucu tabanı
        cikti.push(`${yontem} ${yol || `${k} @${path.basename(ad)}`}`);
      }
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return cikti;
}

const BULUNAN = new Set(kaynaklar(KOK).flatMap((f) => yazmalar(fs.readFileSync(f, "utf8"), f)));

const gercekYanit = async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ status: "success", gercek: true }), { status: 200 });
const fetchMock = jest.fn(gercekYanit);
const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockReset().mockImplementation(gercekYanit); // tüketilmemiş tek seferlik yanıt sonraki teste SIZMAZ
  mockTost.mockClear();
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.ac(null, DIL);
});

it("KRİTİK: kaynaktaki HER yazma isteği sınıflı; listede olup kaynakta olmayan yok", () => {
  expect(BULUNAN.size).toBeGreaterThan(60); // tarayıcı çalışıyor
  expect([...BULUNAN].sort()).toEqual(Object.keys(YAZMALAR).sort());
});

it.each(Object.entries(YAZMALAR).map(([k, v]) => [k, ...(Array.isArray(v) ? v : [v, {}])] as [string, Sinif, unknown]))(
  "tanıtımda %s → %s", async (kalip, sinif, govde) => {
    const [yontem, ham] = kalip.replace(/ @.*$/, "").split(" ");
    const yol = ham.replace(/<[^>]*>/g, "1").replace(/^(?!\/)/, "/");
    const yedek = { yedek: true };
    let r: unknown;
    let kod = 200;
    if (yontem === "HAM") {
      const y = await korunanFetch(`http://127.0.0.1:8000/api${yol}`, { method: "POST", body: new FormData() });
      kod = y.status;
      r = await y.json();
    } else if (yontem === "DELETE") r = await apiDelete<unknown>(yol, yedek);
    else r = await apiPost<unknown>(yol, govde, yedek, sinif === "DURDUR" ? { durdurma: true } : undefined);
    const gercege = sinif === "GERCEK" || sinif === "DURDUR";
    expect(fetchMock).toHaveBeenCalledTimes(gercege ? 1 : 0);
    if (gercege) expect(String(fetchMock.mock.calls[0][0])).toBe(`http://127.0.0.1:8000/api${yol}`);
    else if (sinif === "SAHTE") expect(r).toMatchObject({ status: "success", tanitim: true });
    else if (yontem === "HAM") {
      expect(kod).toBe(409);
      expect(r).toEqual({ status: "error", tanitim: true, detail: "Tanıtımda bu işlem yapılmaz; gerçek cihaz ve kayıtlar değişmez." });
    } else {
      expect(r).toBe(yedek); // başarı DÖNMEZ
      expect(mockTost).toHaveBeenCalledWith("Tanıtımda bu işlem yapılmaz; gerçek cihaz ve kayıtlar değişmez.", "info");
    }
  });

/** Yolu değişken yardımcıların ÜRÜNDEKİ yolları (TD-5): yukarıdaki tablo onları "<…>" yerine "1" ile ölçer, o yol üründe yok. */
it.each([
  "/ai/vision/segmentation", "/ai/vision/thermal", "/ai/vision/reticulocytes", "/settings/kabin-kamerasi/kare", "/settings/kabin-kamerasi/canli/baslat",
  "/seans-sablonlari/gercek-ayar/yukle",
])("KRİTİK (INC-A-69 (7)): tanıtımda ham POST %s gerçek sunucuya GİTMEZ, 409 döner", async (yol) => {
  const y = await korunanFetch(`http://127.0.0.1:8000/api${yol}`, { method: "POST", body: "{}" });
  expect([y.status, fetchMock.mock.calls.length]).toEqual([409, 0]);
});

describe("ret, çağıranın istediği biçimde söylenir", () => {
  it("silent → tost yok; gerekceyiCagiranGosterir → yalnız onHttpError(409, neden)", async () => {
    await apiPost("/hardware/selftest", {}, null, { silent: true });
    const hata = jest.fn();
    await apiPost("/hardware/selftest", {}, null, { gerekceyiCagiranGosterir: true, onHttpError: hata });
    expect(mockTost).not.toHaveBeenCalled();
    expect(hata).toHaveBeenCalledWith(409, "Tanıtımda bu işlem yapılmaz; gerçek cihaz ve kayıtlar değişmez.", undefined, expect.objectContaining({ kind: "other", status: 409 }));
  });

});

/** INC-A-69 (2) — D1.82 / Y47 "son söz durdurmanındır": gerçekte başlamış işin durdurması tanıtım açılınca sahte kartta kalmaz. */
describe("durdurma tanıtımda da GERÇEK sunucuya gider", () => {
  const DURDURMALAR = Object.entries(YAZMALAR).flatMap(([k, v]) => {
    const [sinif, govde] = Array.isArray(v) ? v : [v, {}];
    return sinif === "DURDUR" ? [[k.split(" ")[1].replace(/<[^>]*>/g, "3"), govde] as [string, unknown]] : [];
  });
  const giden = () => fetchMock.mock.calls.map(([u]) => String(u).replace("http://127.0.0.1:8000/api", ""));
  /** Gerçek başlatma ağa çıktı, ardından tanıtım + örnek seans açıldı. */
  const gercekBaslatmaVeOrnekSeans = async () => {
    tanitimDeposu.kapat("kullanici");
    await apiPost("/session/start", { duration_minutes: 5 }, null);
    tanitimDeposu.ac(null, DIL);
    await apiPost("/session/start", { duration_minutes: 5 }, null);
    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ status: "success" }), { status: 200 }));
  };

  it.each(DURDURMALAR)("KRİTİK: %s — örnek seans YOKKEN çağıran GERÇEK yanıtı görür (başarı uydurulmaz)", async (yol, govde) => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "kart yanıt vermiyor" }), { status: 409 }));
    const hata = jest.fn();
    expect(await apiPost(yol, govde, null, { silent: true, durdurma: true, onHttpError: hata })).toBeNull();
    expect(giden()).toEqual([yol]);
    expect(hata).toHaveBeenCalledWith(409, "kart yanıt vermiyor", expect.anything(), expect.objectContaining({ kind: "other" }));
  });

  it.each(DURDURMALAR.filter(([y]) => !y.startsWith("/ai/")))(
    "KRİTİK: %s — örnek seans varken de gider; çağıran örnek yanıtı görür", async (yol, govde) => {
      await gercekBaslatmaVeOrnekSeans();
      expect(await apiPost(yol, govde, null, { durdurma: true })).toMatchObject({ status: "success", tanitim: true });
      expect(giden()).toEqual([yol]);
      expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify(govde) });
      expect(mockTost).not.toHaveBeenCalled();
    });

  it("örnek seansı Durdur bitirir; ardından gelen bobin durdurmaları da örnek yanıt görür ve gider (Kontrol › Durdur sırası)", async () => {
    await gercekBaslatmaVeOrnekSeans();
    await apiPost("/session/stop", {}, null, { durdurma: true });
    expect(tanitimDeposu.durum().seans).toBeNull();
    expect(await apiPost("/coil/batch", { start: false }, null, { durdurma: true })).toMatchObject({ tanitim: true });
    expect(giden()).toEqual(["/session/stop", "/coil/batch"]);
  });

  it("KARŞIT: örnek seansın bobin durdurması 401 alsa da eşleştirme rehberi AÇILMAZ; başlatma ve bayraksız istek gerçeğe gitmez", async () => {
    const rehber = jest.fn();
    const birak = eslesmeDinle(rehber);
    await gercekBaslatmaVeOrnekSeans();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ kod: ESLESMEMIS_KODU, detail: "x" }), { status: 401 }));
    await apiPost("/coil/batch", { start: false }, null, { durdurma: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(rehber).not.toHaveBeenCalled();
    birak();
    tanitimDeposu.ac(null, DIL); // doğrulanmayan durdurma tanıtımı kapattı (DA-33)
    fetchMock.mockClear();
    await apiPost("/coil/3/control", { start: true }, null);
    await apiPost("/session/stop", {}, null);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("bobin komutu + canlı parametre: yalnız tanıtım seansı sürerken örnek yanıt", () => {
  it("seanssız BAŞLAT ret; seansta kabul ve frekans örnek karta işlenir", async () => {
    expect(await apiPost("/coil/3/control", { start: true }, null)).toBeNull();
    await apiPost("/session/start", { frequency: 10, duration_minutes: 5, coil_ids: [3] }, null);
    expect(await apiPost("/coil/3/control", { start: true }, null)).toMatchObject({ status: "success" });
    expect(await apiPost("/session/parametre_guncelle", { frequency: 22 }, null)).toMatchObject({ status: "success" });
    expect(tanitimDeposu.durum().seans?.frekansHz).toBe(22);
    expect(await apiPost("/session/parametre_guncelle", {}, null)).toMatchObject({ status: "success" });
    expect(tanitimDeposu.durum().seans?.frekansHz).toBe(22); // frekanssız güncelleme değeri silmez
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("XS-2 — yapay zekâ kaydı isteğin BAŞLADIĞI kipe göre", () => {
  const TABAN = "http://127.0.0.1:8000/api";
  it("KRİTİK: gerçek hastada başlayan analizin kaydı tanıtım AÇIKKEN gerçeğe yazılır (kayıp yok)", async () => {
    await apiPost("/ai/log", { patient_id: "u-mia", result_detail: { fgs_total: 2 } }, null);
    await apiPost("/ai/log", { patient_id: "", result_detail: {} }, null); // hasta seçilmeden yapılan gerçek analiz
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["örnek hasta", "/ai/log", { patient_id: "tanitim-ornek-1" }],
    ["örnek hastayla seans", "/session/start", { patient_id: "tanitim-hasta-2" }],
    ["örnek seansın notu", "/session/notes", { session_id: -1, notes: "x" }],
    ["örnek hasta yolu", "/patients/tanitim-ornek-1/delete", {}],
    ["örnek seans yolu", "/history/-2/sensor_konumu", null],
  ])("KRİTİK: %s — tanıtım KAPANDIKTAN sonra gelen yazma gerçeğe gitmez, sessizdir", async (_ad, yol, govde) => {
    tanitimDeposu.kapat("kullanici");
    expect(await apiPost(yol, govde, null)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockTost).not.toHaveBeenCalled();
  });

  it("KARŞIT: tanıtım kapalıyken gerçek kayıtlar gider", async () => {
    tanitimDeposu.kapat("kullanici");
    await apiPost("/session/notes", { session_id: 12, notes: "x" }, null);
    await apiPost("/patients/9f-tanitim-1/delete", {}, null);
    await korunanFetch(`${TABAN}/ai/vision/landmark`, { method: "POST", body: new FormData() });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("KRİTİK (DA-45 · TD-9): hasta seçilmeden tanıtımda istenen analiz SONUÇ üretmez → kayda yazılacak örnek analiz yoktur", async () => {
    const y = await korunanFetch(`${TABAN}/ai/vision/landmark`, { method: "POST", body: new FormData() });
    const govde = await y.json();
    expect([y.ok, govde.status]).toEqual([false, "error"]); // `logAiResult` yalnız başarılı yanıtta koşar
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("KRİTİK: gerçek analizin 429 yinelemesi (AYNI gövde) tanıtıma düşmez; yeni gövde düşer", async () => {
    tanitimDeposu.kapat("kullanici");
    const govde = new FormData();
    await korunanFetch(`${TABAN}/ai/vision/scratch`, { method: "POST", body: govde });
    tanitimDeposu.ac(null, DIL);
    await korunanFetch(`${TABAN}/ai/vision/scratch`, { method: "POST", body: govde });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await korunanFetch(`${TABAN}/ai/vision/scratch`, { method: "POST", body: new FormData() })).status).toBe(409);
    expect((await korunanFetch(`${TABAN}/ai/vision/scratch`, { method: "POST" })).status).toBe(409);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gövdesi JSON olmayan ham istek de tanıtımda reddedilir — istek patlamaz", async () => {
    const kodlar = [new FormData(), "metin", undefined].map((body) => korunanFetch(`${TABAN}/ai/vision/scratch`, { method: "POST", body }).then((y) => y.status, String));
    expect(await Promise.all(kodlar)).toEqual([409, 409, 409]);
  });
});

describe("rapor indirme (PDF / CSV)", () => {
  const YOK = "Tanıtımda dosya oluşturulmaz. Gerçek seansta rapor burada açılır.";
  beforeEach(() => mockIndir.mockClear());
  it("KRİTİK: tanıtımda rapor İSTENMEZ (gerçek geçmişin dosyası inmez), 'kaydedildi' DENMEZ; örnek seansın raporu kapandıktan sonra da istenmez", async () => {
    const tost = jest.fn();
    const kaydedildi = jest.fn();
    await downloadFileWithAuth("http://127.0.0.1:8000/api/history/export_pdf?session_ids=12", "r.pdf", tost, { kaydedildi });
    tanitimDeposu.kapat("kullanici");
    await downloadFileWithAuth("http://127.0.0.1:8000/api/history/export_pdf?session_ids=-2", "r.pdf", tost, { kaydedildi });
    await downloadFileWithAuth("http://127.0.0.1:8000/api/history/-2/coil_runs.csv", "r.csv", undefined);
    expect(tost.mock.calls).toEqual([[YOK, "info"], [YOK, "info"]]);
    expect(kaydedildi).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockIndir).not.toHaveBeenCalled();
  });

  it("KARŞIT: tanıtım kapalıyken gerçek rapor istenir (tireli tarih örnek kimlik SANILMAZ)", async () => {
    tanitimDeposu.kapat("kullanici");
    await downloadFileWithAuth("http://127.0.0.1:8000/api/history/export_pdf?session_ids=12&from=2026-12-01", "r.pdf");
    expect(mockIndir).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["history/export_pdf?session_ids=-2", false],
    ["history/export_pdf?session_ids=12,-2&from=2026-12-01", false],
    ["history/export_pdf?lang=tr&session_ids=12%2C-2", false],
    ["ai/log/-1/report.pdf", false],
    ["history/export_pdf?session_ids=12&offset=-5", true],
    ["ai/log/export.csv?tz=-3&patient_id=9f-1", true],
    ["ikiz/raporlar/-3/rapor.pdf", true], // örnek kaydın eksi kimliği yalnız hasta, seans ve değerlendirme yollarında olur
  ])("KRİTİK (DA-39): tanıtım kapalıyken %s → gerçeğe gider mi: %s — eksi sayı yalnız KİMLİK yerinde örnektir", async (yol, gider) => {
    tanitimDeposu.kapat("kullanici");
    await downloadFileWithAuth(`http://127.0.0.1:8000/api/${yol}`, "r.pdf");
    expect(mockIndir).toHaveBeenCalledTimes(gider ? 1 : 0);
  });
});

describe("korunanFetch okuma + yerel adres", () => {
  it("GET: depo biliyorsa örnek, bilmiyorsa gerçek; yerel dosya (blob: / file:) geçide girmez", async () => {
    const y = await korunanFetch("http://127.0.0.1:8000/api/patients?limit=5");
    expect(y.status).toBe(200);
    expect(await y.json()).toMatchObject({ data: [{ name: "Pamuk" }] });
    expect(fetchMock).not.toHaveBeenCalled();
    await korunanFetch("http://127.0.0.1:8000/api/system/info", { headers: {} });
    await korunanFetch("blob:http://127.0.0.1/x");
    await korunanFetch("file:///x/api/patients");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
