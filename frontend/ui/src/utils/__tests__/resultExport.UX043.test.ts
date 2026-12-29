// Author: mertaygn, cglrgrkn
/** UX-043: sonuç dışa aktarma yardımcısı — CSV biçimi + web / telefon kolları (indir / panoya kopyala) + hata → false. */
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
  it("telefon: paylaşım varsa önbelleğe BOM'lu yazar ve paylaşım sayfasını açar → true", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    expect(await csvIndir("f.csv", "a\r\n")).toBe(true);
    expect(mockYaz).toHaveBeenCalledWith("file:///onbellek/f.csv", BOM + "a\r\n", { encoding: "utf8" });
    expect(mockPaylas).toHaveBeenCalledWith("file:///onbellek/f.csv", expect.objectContaining({ mimeType: "text/csv", dialogTitle: "f.csv" }));
  });
  it("telefon: paylaşım yoksa yazmaz → false", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    mockPaylasVar.mockResolvedValue(false);
    expect(await csvIndir("f.csv", "a")).toBe(false);
    expect(mockYaz).not.toHaveBeenCalled();
  });
  it("telefon: yazma hatası yutulmaz → false", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    mockYaz.mockRejectedValue(new Error("disk"));
    expect(await csvIndir("f.csv", "a")).toBe(false);
    expect(mockPaylas).not.toHaveBeenCalled();
  });
  it("web: Blob (BOM + metin, text/csv) + <a download> tıklanır, URL 10 sn SONRA bırakılır → true", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    jest.useFakeTimers();
    const tiklanan: { href: string; download: string }[] = [];
    const a: any = { href: "", download: "", click: () => tiklanan.push({ href: a.href, download: a.download }), remove: jest.fn() };
    const g = globalThis as any;
    const eskiDoc = g.document;
    const eskiURL = g.URL;
    let blob: any = null;
    g.document = { createElement: jest.fn(() => a), body: { appendChild: jest.fn() } };
    g.URL = { createObjectURL: jest.fn((b: any) => { blob = b; return "blob:1"; }), revokeObjectURL: jest.fn() };
    try {
      expect(await csvIndir("petri.csv", "x\r\n")).toBe(true);
      expect(tiklanan).toEqual([{ href: "blob:1", download: "petri.csv" }]);
      expect(a.remove).toHaveBeenCalled();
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
    } finally {
      g.document = eskiDoc;
      g.URL = eskiURL;
      jest.useRealTimers();
    }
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
