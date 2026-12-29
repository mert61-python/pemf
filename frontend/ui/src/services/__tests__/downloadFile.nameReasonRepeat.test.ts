/**
 * İndirme servisi: BG21 (dosyanın adı kimin, hangi günün) · BG88 (neden yazsın) · BG92 (çift basışta tek dosya) · DA-48 (telefonda PDF:
 * Aç + Paylaş) · #84 KVKK (geçici dosya kalmasın). SAHTE: fetch, expo-file-system, expo-sharing, Alert, AppState, yerel açma modülü.
 */
const mockFetch = jest.fn();
const mockFs = {
  makeDirectoryAsync: jest.fn(async () => undefined),
  downloadAsync: jest.fn(),
  moveAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
  readAsStringAsync: jest.fn(),
  getContentUriAsync: jest.fn(async (u: string) => `content://pemf${u}`),
};
const mockShare = jest.fn(async () => undefined);
const mockOpen = jest.fn();
let mockCanOpen = true;
let mockOS = "android";
const mockAlert = jest.fn();
let mockStateListener: ((s: string) => void) | null = null;
const mockRemove = jest.fn();
jest.mock("react-native", () => ({
  Platform: { get OS() { return mockOS; } },
  Alert: { alert: (...a: unknown[]) => mockAlert(...a) },
  AppState: { addEventListener: (_: string, f: (s: string) => void) => { mockStateListener = f; return { remove: mockRemove }; } },
}));
jest.mock("expo-file-system/legacy", () => ({ ...Object.fromEntries(
  ["makeDirectoryAsync", "downloadAsync", "moveAsync", "deleteAsync", "readAsStringAsync", "getContentUriAsync"].map((k) => [k, (...a: unknown[]) => (mockFs as unknown as Record<string, (...b: unknown[]) => unknown>)[k](...a)]),
), cacheDirectory: "/tmp/" }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: async () => true, shareAsync: (...a: unknown[]) => mockShare(...(a as [])) }));
jest.mock("../../../modules/file-opener", () => ({ canOpenFiles: () => mockCanOpen, openFile: (...a: unknown[]) => mockOpen(...a) }));
const mockConfig = { apiBaseUrl: "https://klinik.example.com/api", apiToken: "" };
jest.mock("@/services/config", () => ({ get serviceConfig() { return mockConfig; } }));

import i18n from "i18next";
import { downloadFileWithAuth } from "@/services/downloadFile";
import { setOnayIsleyici, type OnayIstegi } from "@/services/okBridge";
import { clearReportCache } from "@/services/reportCache";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const API = "https://klinik.example.com/api";
const YEREL = "http://localhost:8000/api";
let toasts: [string, string | undefined][] = [];
const toast = (m: string, t?: "success" | "error" | "info") => { toasts.push([m, t]); };
const anchor = { href: "", download: "", click: jest.fn(), remove: () => undefined };
let clock = 1_000_000;

const reply = (o: { status?: number; type?: string; name?: string; json?: unknown; text?: string }) => ({
  ok: (o.status ?? 200) < 400,
  status: o.status ?? 200,
  headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? o.type ?? "application/pdf" : h.toLowerCase() === "content-disposition" ? o.name ?? null : null) },
  json: async () => { if (o.json === undefined) throw new SyntaxError("Unexpected token <"); return o.json; },
  text: async () => o.text ?? "",
  blob: async () => ({ size: 10 }),
});
const phoneReply = (o: { status?: number; headers?: Record<string, string> } = {}) =>
  mockFs.downloadAsync.mockImplementation(async (_: string, to: string) => ({ uri: to, status: o.status ?? 200, headers: o.headers ?? { "Content-Type": "application/pdf" } }));
/** Aç / Paylaş penceresinde `label` düğmesine basar. */
const press = (label: string) =>
  mockAlert.mockImplementation((_t: string, _m: string, buttons: { text: string; onPress: () => void }[]) => buttons.find((b) => b.text === label)!.onPress());

beforeEach(() => {
  toasts = [];
  clock += 60_000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
  mockOS = "android"; mockCanOpen = true; mockStateListener = null;
  mockConfig.apiBaseUrl = API;
  jest.clearAllMocks();
  mockFs.deleteAsync.mockResolvedValue(undefined);
  mockAlert.mockReset(); mockFetch.mockReset();
  mockOpen.mockReset().mockResolvedValue(true);
  mockFs.readAsStringAsync.mockReset();
  (globalThis as Record<string, unknown>).fetch = mockFetch;
  (globalThis as Record<string, unknown>).URL = Object.assign(
    function (u: string, b?: string) { return new (jest.requireActual("url").URL)(u, b); },
    { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined },
  );
  (globalThis as Record<string, unknown>).document = { createElement: () => anchor, body: { appendChild: () => undefined } };
});
afterEach(() => jest.restoreAllMocks());

describe("BG21 — dosyanın adını sunucu verir", () => {
  it.each([
    ["ASCII ad", 'attachment; filename="PEMF_Rapor_Boncuk_2026-12-28.pdf"', "PEMF_Rapor_Boncuk_2026-12-28.pdf"],
    ["tırnaksız ad", "attachment; filename=PEMF_History.csv", "PEMF_History.csv"],
    ["Türkçe harfli ad", "attachment; filename*=utf-8''PEMF_Rapor_%C5%9Eeker_2026-12-28.pdf", "PEMF_Rapor_Şeker_2026-12-28.pdf"],
    ["yol ayracı temizlenir", 'attachment; filename="..\\..\\a b.pdf"', ".._.._a_b.pdf"],
    ["bozuk kodlama → çağıranın adı", "attachment; filename*=utf-8''%E0%A4%A.pdf", "Benim_Raporum_Ş.pdf"],
    ["ad verilmemiş → çağıranın adı", undefined, "Benim_Raporum_Ş.pdf"],
  ])("tarayıcı: %s", async (_ad, header, expected) => {
    mockOS = "web";
    mockFetch.mockResolvedValue(reply({ name: header }));
    await downloadFileWithAuth(`${API}/history/export_pdf`, "Benim Raporum Ş.pdf", toast);
    expect(anchor.download).toBe(expected);
    expect(toasts).toEqual([[T("seans.indir.baslatildi", { safeName: expected }), "success"]]);
  });

  it("telefon: dosya paylaşılmadan önce sunucunun adını alır", async () => {
    mockCanOpen = false;
    phoneReply({ headers: { "content-disposition": "attachment; filename*=utf-8''PEMF_Rapor_%C5%9Eeker_2026-12-28.pdf" } });
    await downloadFileWithAuth(`${API}/history/export_pdf`, "Rapor.pdf", toast);
    expect(mockFs.moveAsync).toHaveBeenCalledWith({ from: "/tmp/reports/Rapor.pdf", to: "/tmp/reports/PEMF_Rapor_Şeker_2026-12-28.pdf" });
    expect(mockShare).toHaveBeenCalledWith("/tmp/reports/PEMF_Rapor_Şeker_2026-12-28.pdf");
    expect(mockFs.deleteAsync).toHaveBeenCalledWith("/tmp/reports/PEMF_Rapor_Şeker_2026-12-28.pdf", { idempotent: true });
  });

  it("telefon: ad aynıysa dosya taşınmaz", async () => {
    mockCanOpen = false;
    phoneReply();
    await downloadFileWithAuth(`${API}/history/export_pdf`, "Rapor.pdf", toast);
    expect(mockFs.makeDirectoryAsync).toHaveBeenCalledWith("/tmp/reports/", { intermediates: true });
    expect(mockFs.moveAsync).not.toHaveBeenCalled();
    expect(mockShare).toHaveBeenCalledWith("/tmp/reports/Rapor.pdf");
  });
});

describe("BG88 — indirme olmadıysa nedeni yazılır", () => {
  const FULL = "Diskte yer yok: dosya kaydedilemedi.";
  it("bilgisayar: sunucunun nedeni; neden yoksa durum kodu", async () => {
    mockOS = "web"; mockConfig.apiBaseUrl = YEREL;
    mockFetch.mockResolvedValueOnce(reply({ status: 507, json: { detail: FULL } }));
    await downloadFileWithAuth(`${YEREL}/history/export_pdf`, "r.pdf", toast);
    mockFetch.mockResolvedValueOnce(reply({ status: 507, json: { detail: [{ loc: ["query"] }] } }));
    await downloadFileWithAuth(`${YEREL}/history/export_pdf`, "r.pdf", toast);
    expect(toasts).toEqual([[FULL, "error"], [T("seans.indir.kaydedilemediDurum", { status: 507 }), "error"]]);
  });
  it("tarayıcı: sunucunun nedeni; gövde okunamıyorsa durum kodu", async () => {
    mockOS = "web";
    mockFetch.mockResolvedValueOnce(reply({ status: 507, json: { detail: FULL } })).mockResolvedValueOnce(reply({ status: 502 }));
    await downloadFileWithAuth(`${API}/history/export_pdf`, "r.pdf", toast);
    await downloadFileWithAuth(`${API}/history/export_pdf`, "r.pdf", toast);
    expect(toasts).toEqual([[FULL, "error"], [T("seans.indir.indirilemediDurum", { status: 502 }), "error"]]);
  });
  it("telefon: sunucunun nedeni; hata gövdesi paylaşılmaz ve silinir", async () => {
    phoneReply({ status: 507 });
    mockFs.readAsStringAsync.mockResolvedValue(JSON.stringify({ detail: FULL }));
    await downloadFileWithAuth(`${API}/history/export_pdf`, "r.pdf", toast);
    expect(toasts).toEqual([[FULL, "error"]]);
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockFs.deleteAsync).toHaveBeenCalledWith("/tmp/reports/r.pdf", { idempotent: true });
  });
  it.each([["Bu hastanın kaydı yok.", "Bu hastanın kaydı yok."], ["", null]])("telefon: kayıt yoksa dosya paylaşılmaz, ileti gösterilir (%j)", async (text, expected) => {
    phoneReply({ headers: { "Content-Type": "text/plain; charset=utf-8" } });
    mockFs.readAsStringAsync.mockResolvedValue(text);
    await downloadFileWithAuth(`${API}/history/export_csv`, "r.csv", toast);
    expect(toasts).toEqual([[expected ?? T("seans.gecmis.disaAktarilacakYok"), "info"]]);
    expect(mockShare).not.toHaveBeenCalled();
  });
});

describe("BG92 — çift basış tek dosya", () => {
  const url = `${API}/history/export_pdf`;
  beforeEach(() => { mockOS = "web"; });

  it("KRİTİK (H4-B.3): dosya inerken gelen ikinci basış ikinci dosya istemez, indirmenin sürdüğünü söyler; başka dosya beklemez", async () => {
    let finish: (v: unknown) => void = () => undefined;
    mockFetch.mockReturnValueOnce(new Promise((r) => { finish = r; })).mockResolvedValue(reply({}));
    const first = downloadFileWithAuth(url, "r.pdf", toast);
    clock += 30_000;
    await downloadFileWithAuth(url, "r.pdf", toast);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(toasts).toEqual([[T("seans.indir.suruyor"), "info"]]);
    await downloadFileWithAuth(url, "r.pdf"); // iletisiz çağıran da düşmez
    await downloadFileWithAuth(`${API}/history/export_csv`, "r.csv", toast);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    finish(reply({}));
    await first;
  });

  it("dosya hemen indiyse 120 ms sonraki basış da ikinci dosya bırakmaz; bir saniye sonra yeniden indirilebilir", async () => {
    mockFetch.mockResolvedValue(reply({}));
    await downloadFileWithAuth(url, "r.pdf", toast);
    clock += 120;
    await downloadFileWithAuth(url, "r.pdf", toast);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(toasts).toHaveLength(1); // "başlatıldı" iletisi ekranda, ikincisi yazılmaz
    clock += 880;
    await downloadFileWithAuth(url, "r.pdf", toast);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("indirme başarısızsa hemen yeniden denenebilir", async () => {
    mockFetch.mockRejectedValueOnce(new Error("ağ")).mockResolvedValue(reply({}));
    await downloadFileWithAuth(url, "r.pdf", toast);
    await downloadFileWithAuth(url, "r.pdf", toast);
    expect(toasts.map(([, t]) => t)).toEqual(["error", "success"]);
  });
});

describe("H4-B.3 — yanıt vermeyen sunucu", () => {
  const MINUTE = 60_000;
  /** Sinyal kesilene dek bitmeyen iş (gerçek `fetch` / gövde okuma böyle davranır). */
  const stuck = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  /** Bilgisayarda dosyayı sunucu yazar: ileti, raporun sonradan klasöre düşebileceğini de söyler. */
  const timedOut = (base: string) => [T(base === YEREL ? "seans.indir.sureDolduRaporlar" : "seans.indir.sureDoldu", { dakika: 2 }), "error"];
  beforeEach(() => { jest.useFakeTimers({ doNotFake: ["Date"] }); mockOS = "web"; });
  afterEach(() => jest.useRealTimers());

  it.each([["tarayıcı", API], ["bilgisayar", YEREL]])("KRİTİK (%s): 2 dakika yanıt gelmezse beklemek bırakılır, neden yazılır, hemen yeniden denenebilir", async (_ad, base) => {
    mockConfig.apiBaseUrl = base;
    const url = `${base}/history/export_pdf`;
    mockFetch.mockImplementationOnce((_u: string, o: { signal: AbortSignal }) => stuck(o.signal));
    const first = downloadFileWithAuth(url, "r.pdf", toast);
    await jest.advanceTimersByTimeAsync(2 * MINUTE - 1);
    expect(toasts).toEqual([]);
    await jest.advanceTimersByTimeAsync(1);
    await first;
    expect(toasts).toEqual([timedOut(base)]);
    mockFetch.mockResolvedValue(reply({ json: { status: "success", yol: "C:/r.pdf", ad: "r.pdf" } }));
    await downloadFileWithAuth(url, "r.pdf", toast);
    expect(toasts[1][1]).toBe("success");
  });

  it.each([["tarayıcı", API], ["bilgisayar", YEREL]])("KRİTİK (%s): yanıt başlayıp dosya gelmezse de bırakılır; süre yanıtla yeniden başlar", async (_ad, base) => {
    mockConfig.apiBaseUrl = base;
    mockFetch.mockImplementationOnce(async (_u: string, o: { signal: AbortSignal }) => {
      await new Promise((r) => { setTimeout(r, 1.5 * MINUTE); });
      return { ...reply({}), blob: () => stuck(o.signal), json: () => stuck(o.signal) };
    });
    const first = downloadFileWithAuth(`${base}/history/export_pdf`, "r.pdf", toast);
    await jest.advanceTimersByTimeAsync(3 * MINUTE);
    expect(toasts).toEqual([]);
    await jest.advanceTimersByTimeAsync(0.5 * MINUTE);
    await first;
    expect(toasts).toEqual([timedOut(base)]);
  });

  it("biten indirmenin süresi arkada kalmaz", async () => {
    mockFetch.mockResolvedValue(reply({ status: 502 }));
    await downloadFileWithAuth(`${API}/history/export_pdf`, "r.pdf", toast);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("DA-48 — telefonda PDF: Aç + Paylaş", () => {
  const url = `${API}/history/export_pdf`;
  beforeEach(() => phoneReply());

  it("Aç: dosya telefonun görüntüleyicisinde açılır; paylaşım penceresi çıkmaz, dosya dönünce silinir", async () => {
    press(T("seans.indir.ac"));
    await downloadFileWithAuth(url, "Rapor.pdf", toast);
    expect(mockAlert.mock.calls[0].slice(0, 2)).toEqual([T("seans.indir.hazir"), "Rapor.pdf"]);
    expect(mockOpen).toHaveBeenCalledWith("content://pemf/tmp/reports/Rapor.pdf", "application/pdf");
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockFs.deleteAsync).not.toHaveBeenCalled(); // görüntüleyici okuyor
    mockStateListener!("background");
    expect(mockFs.deleteAsync).not.toHaveBeenCalled();
    mockStateListener!("active");
    expect(mockFs.deleteAsync).toHaveBeenCalledWith("/tmp/reports/", { idempotent: true });
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });

  it("Paylaş: paylaşım penceresi açılır, dosya hemen silinir", async () => {
    press(T("seans.indir.paylas"));
    await downloadFileWithAuth(url, "Rapor.pdf", toast);
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockShare).toHaveBeenCalledWith("/tmp/reports/Rapor.pdf");
    expect(mockFs.deleteAsync).toHaveBeenCalledWith("/tmp/reports/Rapor.pdf", { idempotent: true });
  });

  it("Kapat: ne açılır ne paylaşılır, dosya silinir", async () => {
    press(T("ortak.kapat"));
    await downloadFileWithAuth(url, "Rapor.pdf", toast);
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockFs.deleteAsync).toHaveBeenCalledWith("/tmp/reports/Rapor.pdf", { idempotent: true });
    expect(toasts).toEqual([]);
  });

  // GK6 YENİ-A10: sistem penceresi açıkken ACİL DURDUR basılamıyordu; uygulama içi pencere varken soru orada sorulur, düğmeler aynı işi yapar.
  it.each([["ac", true, 1, 0], ["paylas", false, 0, 1], ["kapat", false, 0, 0]] as const)("uygulama içi pencere takılıysa soru orada: %s", async (choice, open, opened, shared) => {
    const asked: OnayIstegi[] = [];
    setOnayIsleyici(async (q) => { asked.push(q); if (choice === "paylas") q.ikinci!.sec(); return open; });
    await downloadFileWithAuth(url, "Rapor.pdf", toast);
    setOnayIsleyici(null);
    expect(mockAlert).not.toHaveBeenCalled();
    const { baslik, govde, vazgecEtiketi, onayEtiketi, ikinci } = asked[0];
    expect([baslik, govde, vazgecEtiketi, ikinci!.etiket, onayEtiketi]).toEqual([T("seans.indir.hazir"), "Rapor.pdf", T("ortak.kapat"), T("seans.indir.paylas"), T("seans.indir.ac")]);
    expect([mockOpen.mock.calls.length, mockShare.mock.calls.length]).toEqual([opened, shared]);
  });

  it("PDF açan uygulama yoksa söylenir ve paylaşım penceresi açılır", async () => {
    press(T("seans.indir.ac"));
    mockOpen.mockResolvedValue(false);
    await downloadFileWithAuth(url, "Rapor.pdf", toast);
    expect(toasts).toEqual([[T("seans.indir.acanYok"), "info"]]);
    expect(mockShare).toHaveBeenCalledWith("/tmp/reports/Rapor.pdf");
    expect(mockStateListener).toBeNull();
  });

  it.each([["CSV", "Gecmis.csv", true], ["açma modülü olmayan telefon", "Rapor.pdf", false]])("%s: soru sorulmaz, doğrudan paylaşılır", async (_ad, name, canOpen) => {
    mockCanOpen = canOpen;
    await downloadFileWithAuth(url, name, toast);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockShare).toHaveBeenCalledWith(`/tmp/reports/${name}`);
  });
});

describe("#84 — geçici rapor klasörü", () => {
  it("telefonda silinir; silinemezse hata çıkmaz", async () => {
    mockFs.deleteAsync.mockRejectedValue(new Error("EBUSY"));
    await expect(clearReportCache()).resolves.toBeUndefined();
    expect(mockFs.deleteAsync).toHaveBeenCalledWith("/tmp/reports/", { idempotent: true });
  });
  it("bilgisayarda klasör yok, dokunulmaz", async () => {
    mockOS = "web";
    await clearReportCache();
    expect(mockFs.deleteAsync).not.toHaveBeenCalled();
  });
});
