// Author: mertaygn, cglrgrkn
/**
 * G5b-1b (B2) — Ana Ekran saf kuralları: tek cihaz özeti (UX-008 / UX-007) ve geç gelen liste yorumu (UX-003 / 042 / 071).
 * Özet güvenlik sırası: eşleşme → bağlantı → kart (uyumsuz / doğrulanıyor / bekleniyor) → bobin verisi → hazır.
 * "Okunamadı" BOŞ sayılmaz: okunamayan liste boş sayılsaydı dolu kurulumda "ilk kurulum" karşılaması çıkardı.
 */
import i18n from "i18next";
import { cihazOzeti, cihazYok, ilkKurulumMu, listeDurumu } from "@/utils/anaEkran";

const t = i18n.t.bind(i18n);
const HAZIR = { wsConnected: true, eslesmemis: false, donanim: "online" as const, bagli: 7, toplam: 7 };

describe("cihazOzeti — tek satır, güvenlik sırası", () => {
  it("hazır: 'Cihaz hazır · 7/7 bobin bağlı' (iyi)", () => {
    expect(cihazOzeti(t, HAZIR)).toEqual({ ton: "iyi", metin: "Cihaz hazır · 7/7 bobin bağlı" });
  });
  it("eksik bobin: aynı metin, UYARI tonu", () => {
    expect(cihazOzeti(t, { ...HAZIR, bagli: 5 })).toEqual({ ton: "uyari", metin: "Cihaz hazır · 5/7 bobin bağlı" });
  });
  it("bobin verisi yok: 'bekleniyor' (hazır DEMEZ)", () => {
    expect(cihazOzeti(t, { ...HAZIR, bagli: 0, toplam: 0 })).toEqual({ ton: "uyari", metin: t("ana.bobinVerisiBekleniyor") });
  });
  it("kart yazılımı uyumsuz → TEHLİKE (yeşil 'hazır' YALAN olurdu — TD1)", () => {
    expect(cihazOzeti(t, { ...HAZIR, donanim: "error" })).toEqual({
      ton: "tehlike",
      metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmUyumsuz")}`,
    });
  });
  it("kart uyumu doğrulanıyor → uyarı 'Bilinmiyor'", () => {
    expect(cihazOzeti(t, { ...HAZIR, donanim: "warning" }).metin).toBe(`${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBilinmiyor")}`);
  });
  it.each(["offline", "devre_disi"] as const)("KRİTİK (BG80): kart yok (%s) → ne yapılacağı yazar", (d) => {
    expect(cihazOzeti(t, { ...HAZIR, donanim: d })).toEqual({ ton: "uyari", metin: "Cihaz bulunamadı. USB kablosunu ve gücünü kontrol edin." });
  });
  it("GEÇ GELEN: canlı durum hiç gelmediyse 'bulunamadı' denmez, 'bekleniyor' denir; gelince döner", () => {
    const g = { ...HAZIR, donanim: "offline" as const };
    expect(cihazOzeti(t, { ...g, veriGeldi: false })).toEqual({ ton: "uyari", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBekleniyor")}` });
    expect(cihazOzeti(t, { ...g, veriGeldi: true }).metin).toBe(t("ana.cihaz.bulunamadi"));
  });
  it("KRİTİK (kablo çıktı): sunucu 'offline' değil 'warning' yollar → 'Cihaz bulunamadı'; aynı değer kart takılıyken 'yazılımı doğrulanamadı'dır", () => {
    const g = { ...HAZIR, donanim: "warning" as const };
    expect(cihazOzeti(t, { ...g, kart: "warning" })).toEqual({ ton: "uyari", metin: t("ana.cihaz.bulunamadi") });
    expect(cihazOzeti(t, { ...g, kart: "online" }).metin).toBe(`${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBilinmiyor")}`);
    expect([cihazYok({ ...g, kart: "warning" }), cihazYok({ ...g, kart: "online" }), cihazYok({ ...g, kart: "warning", veriGeldi: false }), cihazYok({ ...g, kart: "warning", wsConnected: false })]).toEqual([true, false, false, false]);
  });
  it.each(["online", "warning", "error"] as const)("TG 9: kart takılıysa (%s) 'cihaz yok' sayılmaz; bağlantı yokken de iddia edilmez", (d) => {
    expect(cihazYok({ wsConnected: true, donanim: d })).toBe(false);
    expect(cihazYok({ wsConnected: false, donanim: "offline" })).toBe(false);
  });
  it("UX-101: bağlantı yok → 'Cihaza bağlı değil' (kart / bobin bayat değeri hazır DEMEZ)", () => {
    expect(cihazOzeti(t, { ...HAZIR, wsConnected: false })).toEqual({ ton: "uyari", metin: "Cihaza bağlı değil" });
  });
  it("SHP-6: eşleşmemiş + soket kapalı → TEHLİKE + eylem 'Önce cihaza bağlanın.'", () => {
    expect(cihazOzeti(t, { ...HAZIR, wsConnected: false, eslesmemis: true })).toEqual({ ton: "tehlike", metin: "Önce cihaza bağlanın." });
  });
  it("KARŞIT: eşleşmemiş bayrağı varken soket AÇIKSA (başka cihazın 401'i) özet normal", () => {
    expect(cihazOzeti(t, { ...HAZIR, eslesmemis: true }).ton).toBe("iyi");
  });
});

describe("listeDurumu — geç gelen yanıtın tek yorumu", () => {
  it("zarflı başarı → ilk N", () => {
    expect(listeDurumu({ status: "success", data: [1, 2, 3, 4] }, true, 3)).toEqual({ tur: "tamam", liste: [1, 2, 3] });
  });
  it("zarflı hata / dizi olmayan veri / null → OKUNAMADI (boş değil)", () => {
    expect(listeDurumu({ status: "error", data: [] }, true, 3)).toEqual({ tur: "okunamadi" });
    expect(listeDurumu({ status: "success", data: { detail: "x" } }, true, 3)).toEqual({ tur: "okunamadi" });
    expect(listeDurumu(null, true, 3)).toEqual({ tur: "okunamadi" });
    expect(listeDurumu("metin", true, 3)).toEqual({ tur: "okunamadi" });
  });
  it("çıplak dizi (geçmiş ucu) → ilk N; çıplak nesne → okunamadı", () => {
    expect(listeDurumu([{ id: 1 }, { id: 2 }], false, 5)).toEqual({ tur: "tamam", liste: [{ id: 1 }, { id: 2 }] });
    expect(listeDurumu({}, false, 5)).toEqual({ tur: "okunamadi" });
  });
});

describe("ilkKurulumMu — karşılama YALNIZ okunmuş BOŞ listede", () => {
  it("boş liste → evet; dolu / yükleniyor / okunamadı → hayır", () => {
    expect(ilkKurulumMu({ tur: "tamam", liste: [] })).toBe(true);
    expect(ilkKurulumMu({ tur: "tamam", liste: [1] })).toBe(false);
    expect(ilkKurulumMu({ tur: "yukleniyor" })).toBe(false);
    expect(ilkKurulumMu({ tur: "okunamadi" })).toBe(false);
  });
});

// INC-A-56 (3) (Y701 · R4a16-MET-3): ACİL DURDUR TEYİTSİZ ya da mandal kuruluyken özet "Cihaz hazır" DEMEZ — çağıranın verdiği güvenlik metni
// (kritik / güvenlik kataloğundan, yalnız okunur) tehlike tonuyla; bağlantı / kart sorunları yine önce.
describe("cihazOzeti — ACİL DURDUR teyitsiz / mandal", () => {
  it("KRİTİK: güvenlik uyarısı varsa 'hazır' yerine o metin (tehlike); enerjili durumdan da önce", () => {
    expect(cihazOzeti(t, { ...HAZIR, estopUyari: "⚠️ ACİL DURDURMA DOĞRULANAMADI" })).toEqual({ ton: "tehlike", metin: "⚠️ ACİL DURDURMA DOĞRULANAMADI" });
    expect(cihazOzeti(t, { ...HAZIR, calisiyor: true, estopUyari: "KİLİTLİ" })).toEqual({ ton: "tehlike", metin: "KİLİTLİ" });
  });
  it("KARŞIT: bağlantı yokken bağlantı iletisi önce; uyarı yoksa (null) eski davranış", () => {
    expect(cihazOzeti(t, { ...HAZIR, wsConnected: false, estopUyari: "x" }).metin).toBe(t("ana.cihazaBagliDegil"));
    expect(cihazOzeti(t, { ...HAZIR, estopUyari: null }).ton).toBe("iyi");
  });
});
