// Author: mertaygn, cglrgrkn
/** UX-043: sonuç dışa aktarma yardımcısı — CSV biçimi + bilgisayar / tarayıcı / telefon kolları (indir / panoya kopyala) + hata → null. */
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a) }));
let mockDesktop = false;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockDesktop }));
const mockYaz = jest.fn(async () => undefined);
const mockPaylas = jest.fn(async () => undefined);
const mockPaylasVar = jest.fn(async () => true);
jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///onbellek/",
  EncodingType: { UTF8: "utf8" },
  writeAsStringAsync: (...a: unknown[]) => (mockYaz as any)(...a),
}));
jest.mock("expo-sharing", () => ({
  isAvailableAsync: () => mockPaylasVar(),
  shareAsync: (...a: unknown[]) => (mockPaylas as any)(...a),
}));

import { Platform, Share } from "react-native";
import i18n from "@/i18n";
import { csvIndir, csvMetni, panoyaKopyala } from "@/utils/resultExport";

const BOM = "\ufeff";

afterEach(() => {
  jest.restoreAllMocks();
  mockYaz.mockReset().mockResolvedValue(undefined);
  mockPaylas.mockReset().mockResolvedValue(undefined);
  mockPaylasVar.mockReset().mockResolvedValue(true);
  mockPost.mockReset();
  mockDesktop = false;
});

describe("csvMetni", () => {
  afterEach(async () => { await i18n.changeLanguage("tr"); });

  it("İngilizce: ayraç virgül, ondalık nokta; başlık + satırlar, CRLF; null / undefined boş; ayraç / tırnak / satır sonu tırnaklanır", async () => {
    await i18n.changeLanguage("en");
    expect(csvMetni(["a", "b"], [[1, null], [undefined, "x,y"], ['de "q"', "s\nt"], ["r\rs", 0], [-43.6, "k; l"]])).toBe(
      'a,b\r\n1,\r\n,"x,y"\r\n"de ""q""","s\nt"\r\n"r\rs",0\r\n-43.6,k; l\r\n',
    );
  });
  it("BG10: Türkçe Excel sütunlara ayırsın — ayraç noktalı virgül, ondalık virgül; `sep=` satırı yok", () => {
    expect(csvMetni(["a", "b"], [[-43.6, 12.25], [7, null], ["1.5", "x,y"], ["k; l", 'de "q"'], ["s\nt", "r\rs"]])).toBe(
      'a;b\r\n-43,6;12,25\r\n7;\r\n1.5;x,y\r\n"k; l";"de ""q"""\r\n"s\nt";"r\rs"\r\n',
    );
  });
  it("satır yoksa yalnız başlık", () => {
    expect(csvMetni(["tümör"], [])).toBe("tümör\r\n");
  });
});

describe("csvIndir", () => {
  it("telefon: paylaşım varsa önbelleğe BOM'lu yazar ve paylaşım sayfasını açar → 'shared'; bilgisayardaki uç aranmaz", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    mockDesktop = true;
    expect(await csvIndir("f.csv", "a\r\n")).toEqual({ place: "shared", name: "f.csv" });
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockYaz).toHaveBeenCalledWith("file:///onbellek/f.csv", BOM + "a\r\n", { encoding: "utf8" });
    expect(mockPaylas).toHaveBeenCalledWith("file:///onbellek/f.csv", expect.objectContaining({ mimeType: "text/csv", dialogTitle: "f.csv" }));
  });
  it("telefon: paylaşım yoksa yazmaz → null", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    mockPaylasVar.mockResolvedValue(false);
    expect(await csvIndir("f.csv", "a")).toBeNull();
    expect(mockYaz).not.toHaveBeenCalled();
  });
  it("telefon: yazma hatası yutulmaz → null", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    mockYaz.mockRejectedValue(new Error("disk"));
    expect(await csvIndir("f.csv", "a")).toBeNull();
    expect(mockPaylas).not.toHaveBeenCalled();
  });
  describe("web", () => {
    const g = globalThis as any;
    const old = { document: g.document, URL: g.URL };
    let clicked: { href: string; download: string }[] = [];
    let blob: any = null;
    let link: any;
    beforeEach(() => {
      jest.replaceProperty(Platform, "OS", "web");
      jest.useFakeTimers();
      clicked = [];
      blob = null;
      link = { href: "", download: "", click: () => clicked.push({ href: link.href, download: link.download }), remove: jest.fn() };
      g.document = { createElement: jest.fn(() => link), body: { appendChild: jest.fn() } };
      g.URL = { createObjectURL: jest.fn((b: any) => { blob = b; return "blob:1"; }), revokeObjectURL: jest.fn() };
    });
    afterEach(() => { Object.assign(g, old); jest.useRealTimers(); });

    it("başka bilgisayarın tarayıcısı: Blob (BOM + metin, text/csv) + <a download> tıklanır, URL 10 sn SONRA bırakılır → 'downloads'", async () => {
      expect(await csvIndir("petri.csv", "x\r\n")).toEqual({ place: "downloads", name: "petri.csv" });
      expect(mockPost).not.toHaveBeenCalled(); // uzak sunucu dosyayı KENDİ klasörüne yazardı, kullanıcı göremezdi
      expect(clicked).toEqual([{ href: "blob:1", download: "petri.csv" }]);
      expect(link.remove).toHaveBeenCalled();
      jest.advanceTimersByTime(9999);
      expect(g.URL.revokeObjectURL).not.toHaveBeenCalled(); // WebView2 indirmeyi tıklamadan sonra başlatır
      jest.advanceTimersByTime(1);
      expect(g.URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
      expect(blob.type).toBe("text/csv;charset=utf-8");
      // text() BOM'u yutar → baytlara bak: EF BB BF + metin
      const bayt = new Uint8Array(await blob.arrayBuffer());
      expect(Array.from(bayt.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
      expect(Buffer.from(bayt.slice(3)).toString("utf8")).toBe("x\r\n");
      expect(mockYaz).not.toHaveBeenCalled();
    });
    it.each<[string, unknown, string]>([
      ["sunucunun verdiği ad", { status: "success", ad: "petri_17.csv", yol: "C:\\x\\petri_17.csv" }, "petri_17.csv"],
      ["ad gelmezse istenen ad", { status: "success" }, "petri.csv"],
    ])("KRİTİK (2.4.5 #25) bilgisayar uygulaması: Raporlar klasörüne sunucu yazar, tarayıcı indirmesi başlamaz — %s", async (_n, reply, name) => {
      mockDesktop = true;
      mockPost.mockResolvedValue(reply);
      expect(await csvIndir("petri.csv", "x;y\r\n")).toEqual({ place: "reports", name });
      expect(mockPost.mock.calls).toEqual([["/history/csv_kaydet", { ad: "petri.csv", metin: "x;y\r\n" }, null, { silent: true }]]);
      expect(clicked).toEqual([]);
    });
    it.each<[string, unknown]>([["eski sunucuda uç yok", null], ["sunucu yazamadı", { status: "error" }]])("KRİTİK (2.4.5 #25): %s → dosya kaybolmaz, İndirilenler'e iner", async (_n, reply) => {
      mockDesktop = true;
      mockPost.mockResolvedValue(reply);
      expect(await csvIndir("petri.csv", "x")).toEqual({ place: "downloads", name: "petri.csv" });
      expect(clicked).toHaveLength(1);
    });
  });
});

describe("panoyaKopyala", () => {
  it("web: navigator.clipboard.writeText → 'kopyalandi'", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const yaz = jest.fn(async () => undefined);
    const g = globalThis as any;
    const eski = g.navigator;
    g.navigator = { clipboard: { writeText: yaz } };
    try {
      expect(await panoyaKopyala("abc")).toBe("kopyalandi");
      expect(yaz).toHaveBeenCalledWith("abc");
    } finally {
      g.navigator = eski;
    }
  });
  it("web: pano API'si yoksa → null (sessiz başarı YOK)", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const g = globalThis as any;
    const eski = g.navigator;
    g.navigator = {};
    try {
      expect(await panoyaKopyala("abc")).toBeNull();
    } finally {
      g.navigator = eski;
    }
  });
  it("telefon: sistem paylaşım sayfası (metinle) → 'paylasildi'; reddedilirse → null", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    const paylas = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" } as any);
    expect(await panoyaKopyala("satır")).toBe("paylasildi");
    expect(paylas).toHaveBeenCalledWith({ message: "satır" });
    paylas.mockRejectedValue(new Error("iptal"));
    expect(await panoyaKopyala("satır")).toBeNull();
  });
});
