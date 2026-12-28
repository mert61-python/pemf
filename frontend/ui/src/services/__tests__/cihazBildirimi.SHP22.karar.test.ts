// Author: mertaygn, cglrgrkn
/**
 * SHP-22 / BLD-K (D:G6a) — saf karar işlevi `bildirimKarari`: profil (ev sahibi yalnız BLD-10, profil yoksa hiç) · kanal tercihi ·
 * BLD-5 ayrı seçim · ön planda yalnız Güvenlik · hasta adı gövdeden ÇIKAR · 60 sn kuralının telefon yüzü (aynı kimlik → aynı identifier,
 * tekrar sayacı) · bozuk ileti sessiz. ⚠️ MUTANT: ev sahibi dalı / ön plan dalı / ad çıkarma / tercih silinirse KIRILIR.
 */
import {
  bildirimKarari,
  bildirimSatirlari,
  cihazBildirimiAlirMi,
  kanalKimligi,
  VARSAYILAN_TERCIHLER,
  type CihazBildirimi,
  type KararBaglami,
} from "@/services/cihazBildirimi";

const t = (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k);
const b = (x: Partial<CihazBildirimi> = {}): CihazBildirimi => ({
  kimlik: "ab12-7",
  tur: "BLD-1",
  kanal: "guvenlik",
  duzey: "error",
  mesajlar: { tr: "Bobin 3 için STOP DOĞRULANAMADI", en: "STOP could not be confirmed for coil 3" },
  tekrar: 1,
  ...x,
});
const ctx = (x: Partial<KararBaglami> = {}): KararBaglami => ({
  mod: "veterinarian",
  tercih: { ...VARSAYILAN_TERCIHLER },
  onPlanda: false,
  dil: "tr",
  t,
  ...x,
});

describe("SHP-22 bildirimKarari", () => {
  it("KRİTİK: veteriner arkadayken güvenlik bildirimi → kanal / başlık / gövde / identifier / hedef", () => {
    expect(bildirimKarari(b(), ctx())).toEqual({
      identifier: "pemf-ab12-7",
      kanalId: "pemf-guvenlik",
      kanal: "guvenlik",
      baslik: "bildirim.kanal.guvenlik",
      govde: "Bobin 3 için STOP DOĞRULANAMADI",
      hedef: "kontrol",
    });
    expect(bildirimKarari(b(), ctx({ dil: "en" }))?.govde).toBe("STOP could not be confirmed for coil 3");
  });

  it("KRİTİK (BLD-K, Y731 b): ev sahibine hiçbiri gitmez (analiz hazır da); profil seçilmemişse hiçbiri", () => {
    expect(bildirimKarari(b(), ctx({ mod: "pet_owner" }))).toBeNull();
    expect(bildirimKarari(b({ tur: "BLD-10", kanal: "bilgi" }), ctx({ mod: "pet_owner" }))).toBeNull();
    expect(bildirimKarari(b({ tur: "BLD-10", kanal: "bilgi" }), ctx())?.hedef).toBe("gecmis"); // karşıt: uzman profiline gider
    expect(bildirimKarari(b(), ctx({ mod: null }))).toBeNull();
    expect(bildirimKarari(b(), ctx({ mod: undefined }))).toBeNull();
    expect(["researcher", "veterinarian", "pet_owner", null, undefined, ""].map(cihazBildirimiAlirMi)).toEqual([true, true, false, false, false, false]);
  });

  it("KRİTİK (BLD-K): bilinen hasta / sahip adı gövdede geçerse ÇIKARILIR (kilit ekranı)", () => {
    const k = bildirimKarari(b({ mesajlar: { tr: "Pamuk seansı durdu — Ayşe" } }), ctx({ gizliAdlar: ["Pamuk", " Ayşe ", null, "A", undefined] }));
    expect(k?.govde).toBe("— seansı durdu — —");
  });

  it("KRİTİK (INC-D-56 TD-1): ad yalnız BÜTÜN sözcükken çıkar — 'Bobi' adlı hayvan 'Bobin 3' uyarısını okunmaz yapmaz", () => {
    const g = (tr: string, ...gizliAdlar: string[]) => bildirimKarari(b({ mesajlar: { tr } }), ctx({ gizliAdlar }))?.govde;
    expect(g("Bobin 3 AŞIRI SICAKLIK", "Bobi")).toBe("Bobin 3 AŞIRI SICAKLIK");
    expect(g("Bobi: Bobin 3 durdu, Bobi'nin seansı kesildi", "Bobi")).toBe("—: Bobin 3 durdu, —'nin seansı kesildi");
    expect(g("Şimşek geldi; XŞimşek 1Şimşek Şimşek2 Şimşekğ kaldı (Şimşek)", "Şimşek")).toBe("— geldi; XŞimşek 1Şimşek Şimşek2 Şimşekğ kaldı (—)");
    expect(g("Ada Ada Ada", "Ada")).toBe("— — —");
    expect(g("Ali Veli durdu", "Ali Veli", "Ali")).toBe("— durdu");
    expect(g("A bobini durdu", "A")).toBe("A bobini durdu"); // tek harf ad sayılmaz (uyarıyı bozmasın)
  });

  it("tercih: kapalı kanal gösterilmez; BLD-5 ayrı seçim (varsayılan AÇIK)", () => {
    expect(bildirimKarari(b({ kanal: "seans", tur: "BLD-7" }), ctx({ tercih: { ...VARSAYILAN_TERCIHLER, seans: false } }))).toBeNull();
    expect(bildirimKarari(b(), ctx({ tercih: { ...VARSAYILAN_TERCIHLER, guvenlik: false } }))).toBeNull();
    const iki = b({ tur: "BLD-5", kanal: "seans" });
    expect(bildirimKarari(iki, ctx())).not.toBeNull();
    expect(bildirimKarari(iki, ctx({ tercih: { ...VARSAYILAN_TERCIHLER, ikiDakika: false } }))).toBeNull();
  });

  it("ön planda: Güvenlik düşer, Seans / Bilgi düşmez (zilde zaten görünür)", () => {
    expect(bildirimKarari(b(), ctx({ onPlanda: true }))).not.toBeNull();
    expect(bildirimKarari(b({ kanal: "seans", tur: "SEANS-BITTI" }), ctx({ onPlanda: true }))).toBeNull();
    expect(bildirimKarari(b({ kanal: "seans", tur: "SEANS-BITTI" }), ctx())?.kanalId).toBe("pemf-seans");
  });

  it("60 sn kuralının telefon yüzü: aynı kimlik → aynı identifier, tekrar > 1 gövdeye sayaç ekler", () => {
    const k = bildirimKarari(b({ tekrar: 3 }), ctx());
    expect(k?.identifier).toBe("pemf-ab12-7");
    expect(k?.govde).toBe('Bobin 3 için STOP DOĞRULANAMADI bildirim.tekrar:{"sayi":3}');
    expect(bildirimKarari(b({ tekrar: Number.NaN }), ctx())?.govde).toBe("Bobin 3 için STOP DOĞRULANAMADI");
  });

  it("hedef: BLD-8 → eşleşmiş cihazlar; dil EN metni yoksa TR, ikisi de yoksa / boşsa gösterilmez", () => {
    expect(bildirimKarari(b({ tur: "BLD-8" }), ctx())?.hedef).toBe("eslesme");
    expect(bildirimKarari(b({ mesajlar: { tr: "yalnız tr" } }), ctx({ dil: "en" }))?.govde).toBe("yalnız tr");
    expect(bildirimKarari(b({ mesajlar: { en: "only en" } }), ctx())?.govde).toBe("only en");
    expect(bildirimKarari(b({ mesajlar: { tr: "  " } }), ctx())).toBeNull();
    expect(bildirimKarari(b({ mesajlar: {} }), ctx())).toBeNull();
  });

  it("bozuk ileti sessizce gösterilmez", () => {
    for (const x of [null, undefined, 5, "x", {}, { ...b(), kimlik: "" }, { ...b(), kimlik: 3 }, { ...b(), tur: 1 }, { ...b(), kanal: "yok" }, { ...b(), mesajlar: null }])
      expect(bildirimKarari(x, ctx())).toBeNull();
    expect(kanalKimligi("bilgi")).toBe("pemf-bilgi");
  });
});

describe("bildirimSatirlari — Ayarlar › Bildirimler satırları (X-G6a-3, D:G6a2)", () => {
  it("KRİTİK: uzman profilleri hepsini görür; ev sahibinde (Y731 b) ve profil yokken boş → bölüm çizilmez", () => {
    const hepsi = ["guvenlik", "seans", "ikiDakika", "arkaPlan", "bilgi"];
    expect(bildirimSatirlari("veterinarian")).toEqual(hepsi);
    expect(bildirimSatirlari("researcher")).toEqual(hepsi);
    expect(bildirimSatirlari("pet_owner")).toEqual([]);
    expect(bildirimSatirlari(null)).toEqual([]);
    expect(bildirimSatirlari(undefined)).toEqual([]);
  });
});
