// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §2 (E:G8.3) — araştırma + ev sahibi bölümlerinin ve Gösterim adımlarının BİÇİM kapısı; işlevler doğrudan çağrılır:
 * profil × cihaz kaydı ve sırası · ≤ 10 adım · balon ≤ 20 sözcük · kimlikler tekil ve bölümün adıyla · TR + EN dolu ve FARKLI ·
 * dokunuş adımının hedefi var · ACİL DURDUR'a dokunma istenmez · telefonda [İleri] (`yap`) adımı gerçekten tamamlar ·
 * seçim adımı yalnız aydınlatılan seçeneği ister · `acan` aynı bölümün ÖNCEKİ dokunuş adımını gösterir (Y727) ·
 * ders ürünün BUGÜN gösterdiğini söyler, cihazın düzenini ve dosyanın yerini varsaymaz (INC-E-41); TR ve EN aynı bilgiyi verir (INC-E-43 / 45).
 */
import { Platform } from "react-native";

import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { bolumleriKaydet } from "@/tutorial/sections";
import { ARASTIRMA_BILGISAYAR, ARASTIRMA_TABLET, ARASTIRMA_TELEFON, kaydetArastirma } from "@/tutorial/sections/research";
import { EV_SAHIBI_BILGISAYAR, EV_SAHIBI_TELEFON, kaydetEvSahibi } from "@/tutorial/sections/petOwner";
import { GOSTERIM, kaydetGosterim } from "@/tutorial/sections/demo";
import { gosterimBolumu, gosterimiBosalt } from "@/tutorial/demo";
import { bolumler, defteriBosalt, kayitliBolumler } from "@/tutorial/registry";
import type { Adim, Bolum, Cihaz, Hedef } from "@/tutorial/engine";
import { acilDurdurEtiketiMi } from "@/tutorial/gauge";
import { ornekAraclari } from "@/tutorial/exampleTools";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu } from "@/tutorial/tourCard";

const HEPSI: readonly Bolum[] = [...ARASTIRMA_BILGISAYAR, ...ARASTIRMA_TELEFON, ...EV_SAHIBI_TELEFON, ...EV_SAHIBI_BILGISAYAR, GOSTERIM.masaustu, GOSTERIM.telefon];
const kimlikler = (p: "researcher" | "pet_owner" | "veterinarian", c: Cihaz) => kayitliBolumler(p, c).map((b) => b.id);
const dilde = async (dil: string, f: () => string) => {
  await i18n.changeLanguage(dil);
  return f();
};
const sozcuk = (m: string) => m.split(/\s+/).length;

beforeAll(() => __bayrakTestiAyarla(true));
beforeEach(() => {
  defteriBosalt();
  gosterimiBosalt();
  for (const kaydet of [kaydetArastirma, kaydetEvSahibi, kaydetGosterim]) {
    kaydet();
    kaydet(); // ikinci kayıt çoğaltmaz
  }
});
afterEach(() => i18n.changeLanguage("tr"));
afterAll(() => __bayrakTestiAyarla(null));

it("bölümler kendi profilinde ve cihazında, sırasıyla ve bir kez kayıtlı", () => {
  expect(kimlikler("researcher", "masaustu")).toEqual(["at1", "a1", "a2", "a3", "a4"]);
  expect(kimlikler("researcher", "telefon")).toEqual(["at1"]);
  expect(kimlikler("pet_owner", "telefon")).toEqual(["st1", "st2", "st3", "st4"]);
  expect(kimlikler("pet_owner", "masaustu")).toEqual(["sp1"]);
  expect([kimlikler("veterinarian", "masaustu"), kimlikler("veterinarian", "telefon")]).toEqual([[], []]);
});

it("KRİTİK (Y722): uygulamanın tek kayıt noktası araştırma, ev sahibi ve Gösterim'i de kaydeder — yoksa bu profillerde tanıtım hiç görünmez", () => {
  defteriBosalt();
  gosterimiBosalt();
  bolumleriKaydet();
  expect((["masaustu", "telefon"] as const).map((c) => [kimlikler("researcher", c), kimlikler("pet_owner", c), gosterimBolumu(c, null)?.id])).toEqual([
    [["at1", "a1", "a2", "a3", "a4", "sim"], ["sp1"], "gosterim"], [["at1", "sim"], ["st1", "st2", "st3", "st4"], "gosterim"],
  ]);
});

describe("INC-E-41 (2): AI Pro araştırma deneyi yalnız bilgisayarda (web) başlatılabilir", () => {
  beforeEach(() => bolumleriKaydet());
  const listelenen = (os: "web" | "android" | "ios", cihaz: Cihaz) => {
    const eski = jest.replaceProperty(Platform, "OS", os);
    const l = bolumler("researcher", cihaz).map((b) => b.id);
    eski.restore();
    return l;
  };

  it("tablet uygulaması A1 / A2'yi listelemez (ana düğme orada hep soluk), önce AT1'i (izleme ve durdurma, K-e68) gösterir; bilgisayarda A1–A4", () => {
    expect((["android", "ios"] as const).map((os) => listelenen(os, "masaustu"))).toEqual([["at1", "a3", "a4", "sim"], ["at1", "a3", "a4", "sim"]]);
    expect([listelenen("web", "masaustu"), listelenen("android", "telefon")]).toEqual([["a1", "a2", "a3", "a4", "sim"], ["at1", "sim"]]);
  });

  it("KRİTİK (K-e68): tablette ve telefonda AYNI dersin adımları; metin cihazın adını söylemez (tablette 'telefon' yazmaz)", async () => {
    expect(ARASTIRMA_TABLET.map((b) => [b.id, b.adimlar])).toEqual([["at1", ARASTIRMA_TELEFON[0].adimlar]]);
    const at1 = ARASTIRMA_TELEFON[0];
    for (const f of [at1.baslik, ...at1.adimlar.map((a) => a.metin)]) expect((await dilde("tr", f)) + (await dilde("en", f))).not.toMatch(/telefon|tablet|phone/i);
  });

  it.each(["tr", "en"])("DA-44: AI Pro deneyinin nerede başlatıldığını AT1 ve A3 söyler — 'AI Pro' diye (elle deney uygulamadan da başlar) (%s)", async (dil) => {
    await i18n.changeLanguage(dil);
    const soyleyen = [...ARASTIRMA_BILGISAYAR, ...ARASTIRMA_TELEFON].flatMap((b) => b.adimlar)
      .filter((a) => (dil === "tr" ? /AI Pro deneyi .*bilgisayarda/ : /AI Pro experiments (are started on the|start on the device's) computer/).test(a.metin()));
    expect(soyleyen.map((a) => a.id)).toEqual(["a3.a6", "at1.a4"]);
  });

  it.each([["web", "tr", "Panoya kopyala"], ["android", "tr", "Paylaş / kopyala"], ["ios", "en", "Share / copy"], ["web", "en", "Copy to clipboard"]] as const)(
    "DA-44 (INC-E-46 MET-1): A3 kopyalama düğmesini O platformda çizilen adıyla söyler (%s, %s)", async (os, dil, ad) => {
      await i18n.changeLanguage(dil);
      const eski = jest.replaceProperty(Platform, "OS", os);
      const metin = ARASTIRMA_BILGISAYAR[2].adimlar.find((a) => a.id === "a3.a5")!.metin();
      eski.restore();
      expect(metin).toContain(`"${ad}"`);
      expect(metin).toContain(`"${i18n.t("ai.disaAktar.csvIndir")}"`);
      expect(metin).not.toMatch(/kaydeder|saves/); // uygulamada dosya kaydedilmez, paylaşma penceresi açılır
    });
});

it("her bölüm: 1–10 adım; adım kimlikleri tekil ve bölümün adıyla; dokunuş adımının hedefi var; '?' ekranı yalnız Gösterim'de boş", () => {
  const sorun = HEPSI.flatMap((b) => [
    ...(b.adimlar.length >= 1 && b.adimlar.length <= 10 ? [] : [`${b.id}: ${b.adimlar.length} adım`]),
    ...((b.ekranlar.length > 0) === (b.id !== "gosterim") ? [] : [`${b.id}: '?' ekranı`]),
    ...(new Set(b.adimlar.map((a) => a.id)).size === b.adimlar.length ? [] : [`${b.id}: yinelenen kimlik`]),
    ...b.adimlar.filter((a) => !a.id.startsWith(`${b.id}.`) || (a.beklenen === "hedef" && !a.hedef)).map((a) => a.id),
  ]);
  expect(sorun).toEqual([]);
});

it("KRİTİK: her başlık ve balon TR + EN dolu, iki dilde farklı, ≤ 20 sözcük; doldurulmamış yer tutucu yok", async () => {
  const sorun: string[] = [];
  for (const b of HEPSI) {
    for (const [kimlik, f] of [[`${b.id} başlık`, b.baslik], ...b.adimlar.map((a) => [a.id, a.metin] as const)] as [string, () => string][]) {
      const [tr, en] = [await dilde("tr", f), await dilde("en", f)];
      if (!tr.trim() || !en.trim() || tr === en || /\{\{|ogretici(Arastirma|EvSahibi)\./.test(tr + en)) sorun.push(`${kimlik}: "${tr}" ↔ "${en}"`);
      for (const m of [tr, en]) if (sozcuk(m) > 20) sorun.push(`${kimlik}: ${sozcuk(m)} sözcük — ${m}`);
    }
  }
  expect(sorun).toEqual([]);
});

it.each(["tr", "en"])("sonuç satırı ve düğme adı ürünün KENDİ metninden (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const metin = (kimlik: string) => HEPSI.flatMap((b) => b.adimlar).find((a) => a.id === kimlik)!.metin();
  // INC-E-41 (1): sevk edilen model yüzü doğrulayamaz → ürünün ilk satırı HER ZAMAN nötr cümledir; koşulsuz "ağrı yok" güvencesi örnek olamaz.
  const notrSatir = i18n.t("ai.fgs.agriYokDogrulanmadi").replace("ℹ️ ", "");
  for (const kimlik of ["st2.a3", "sp1.a2"]) expect(metin(kimlik)).toContain(`"${notrSatir}"`);
  const kosulsuz = [
    i18n.t("ai.hayvanSahibi.ozet.agriYok"), i18n.t("ai.fgs.agriYok.baslik", { s: 1 }).split(" — ")[0],
    ...i18n.t("ai.hayvanSahibi.oneri.agriYok").split(/(?<=\.) /),
  ];
  expect(kosulsuz).toHaveLength(4);
  // Balonun «ÖRNEK» sonuç kartı da güvence yazabilir (`ornek`) → bu bölümlerde o kart yok.
  expect(HEPSI.flatMap((b) => b.adimlar).filter((a) => a.ornek === "agriYok" || kosulsuz.some((k) => a.metin().includes(k))).map((a) => a.id)).toEqual([]);
  expect(metin("st4.a4")).toContain(`"${i18n.t("ai.hastalik.teshisiBaslat")}"`);
  for (const kimlik of ["st3.a1", "sp1.a3"]) expect(metin(kimlik)).toContain(`"${i18n.t("ai.hayvanSahibi.veterinereGonder")}"`);
  // Telefonda sorunun KISA adı yazar → balon onu söyler (uzun ad ekranda yok).
  for (const s of ["ses", "belirti"] as const) expect(metin(`st4.${s}`)).toContain(`"${i18n.t(`ai.hayvanSahibi.kisa.${s}`)}"`);
  // INC-E-41 (5): kayıt kendiliğinden bitmez, sonuç kendiliğinden gelmez — iki dokunuş sırasıyla, ürünün düğme adlarıyla.
  const [durdur, degerlendir] = [`"${i18n.t("ai.ses.durdur")}"`, `"${i18n.t("ai.ses.sesiAnalizEt")}"`].map((ad) => metin("st4.a2").indexOf(ad));
  expect([durdur >= 0, degerlendir > durdur]).toEqual([true, true]);
  // INC-E-41 (4): "Tümörleri göster" yalnız liste uzunken çizilir → konumların zaten yazıldığı söylenir, düğme koşula bağlanır.
  const goster = i18n.t("ai.fantom.tumorleriGoster", { count: 6 }).split(" (")[0];
  expect(metin("a3.a4")).toMatch(new RegExp(dil === "tr" ? `konumlar.*çoksa.*"${goster}"` : `positions.*many tumors.*"${goster}"`));
});

it.each(["tr", "en"] as const)("INC-E-43 + INC-E-45 (2) (4): düğmenin yeri, onay koşulu, menünün biçim adları ve neyin gerekmediği iki dilde de söylenir (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const metin = (kimlik: string) => HEPSI.flatMap((b) => b.adimlar).find((a) => a.id === kimlik)!.metin();
  // INC-E-43: tanıtımda sonuç çizilmez → düğmenin "sonucun altında" olduğu, deneyin YALNIZ onayla başladığı söylenmeli.
  expect(metin("a3.a6")).toMatch(dil === "tr" ? /Sonucun altındaki AI Pro düğmesi .*yalnız siz onaylayınca başlar/ : /AI Pro button below the result .*only after approval/);
  // INC-E-46 MET-3: "yüz tam doğrulanamadı" iyi fotoğrafta da çıkar → sonuç YALNIZ ürünün "sonuç yok" satırında yoktur; ikisi karışmasın.
  expect(metin("st2.a5")).toContain(dil === "tr" ? 'Yalnız "Yüz net görünmüyor" yazarsa sonuç yoktur' : 'Only "The face is not clearly visible" means no result');
  expect(i18n.t("ai.hayvanSahibi.ozet.tespitYok").startsWith(dil === "tr" ? "Yüz net görünmüyor" : "The face is not clearly visible")).toBe(true);
  // INC-E-45 (2): [Dışa aktar] menüsünün indirme satırları hangi biçimi yazıyorsa ders de onları söyler (adında CSV geçen tek satır klasör açar).
  const bicimler = (["seans.gecmis.pdfIndir", "seans.gecmis.csvIndir"] as const).map((k) => i18n.t(k, { count: 2 }).match(/PDF|Excel|CSV/)?.[0]);
  expect(metin("a3.a7").match(/PDF|Excel|CSV/g)).toEqual(bicimler);
  // INC-E-45 (4): mikrofon izninden hemen sonra gelen "gerekmiyor" neyin gerekmediğini söyler.
  expect(metin("st4.a1")).toMatch(dil === "tr" ? /Şimdi kaydetmeniz gerekmiyor\./ : /No need to record now\./);
  // 2.4.5 #55 (Y805): petri dozu üründe açık → ders "kapalı olabilir" demez, öneri penceresini koşulsuz anlatır.
  expect(metin("a2.a6")).toMatch(dil === "tr" ? /^Öneri penceresinde plakanın haritası açılır/ : /^The recommendation window shows a plate map/);
  expect(HEPSI.flatMap((b) => b.adimlar).filter((a) => /petri dozu kapalı|Doz açıksa|sessions are off|With sessions on|Deneysel|Experimental —/.test(a.metin())).map((a) => a.id)).toEqual([]);
});

it.each(["tr", "en"])("INC-E-41 (6): ders menünün yerini ve PDF'in nereye gittiğini varsaymaz — pencere düzenine, platforma ve sunucunun yerine göre değişir (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const metinler = HEPSI.flatMap((b) => b.adimlar.map((a) => [a.id, a.metin()] as const));
  expect(metinler.filter(([, m]) => /alt menü|bottom menu|Raporlar klasör|Reports folder|Bilgisayardaki|photo on the computer/i.test(m))).toEqual([]);
  // Paylaşma penceresi yalnız telefon uygulamasında açılır (tarayıcıda dosya iner / kaydedilir) → koşulu söylenir.
  const pencere = metinler.filter(([, m]) => /paylaşma penceresi|share window/i.test(m));
  expect(pencere.map(([id]) => id)).toEqual(["st3.a2"]);
  expect(pencere[0][1]).toMatch(dil === "tr" ? /PEMF Vet uygulamasında paylaşma penceresi/ : /the PEMF Vet app opens the share window/);
  // Hekimin kararı SP1'de de söylenir (bilgisayar bölümünün tek "karar" cümlesi).
  expect(metinler.filter(([id, m]) => id.startsWith("sp1.") && /kararı veteriner hekiminiz verir|your veterinarian decides/i.test(m)).map(([id]) => id)).toEqual(["sp1.a3"]);
});

it.each(["tr", "en"])("KRİTİK (Y727): seçim adımı aydınlatılan seçeneği ürünün adıyla söyler, karanlıkta kalan seçeneği istemez (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const kucuk = (m: string) => m.toLocaleLowerCase(dil);
  const metin = (kimlik: string) => kucuk(HEPSI.flatMap((b) => b.adimlar).find((a) => a.id === kimlik)!.metin());
  const secimler: [string, string, string][] = [
    ["a4.a3", i18n.t("hasta.form.turFantom"), i18n.t("hasta.form.turPetri")],
    ["a4.a4", i18n.t("hasta.form.grupDeney"), i18n.t("hasta.form.grupKontrol")],
    ["st1.a3", i18n.t("hasta.form.turKedi"), i18n.t("hasta.form.turKopek")],
    ["st4.a3", `"${i18n.t("ai.hastalik.semptom.istahKaybi")}"`, i18n.t("ai.hastalik.semptom.kusma")],
  ];
  expect(secimler.filter(([k, istenen]) => !metin(k).includes(kucuk(istenen))).map(([k]) => k)).toEqual([]);
  expect(secimler.filter(([k, , oteki]) => metin(k).includes(kucuk(oteki))).map(([k]) => k)).toEqual([]);
  expect(metin("st1.a5")).toContain(kucuk(`"${i18n.t("hasta.sozluk.sahip.tekil")}"`));
});

it("KRİTİK (Y727): `acan` aynı bölümün ÖNCEKİ bir dokunuş adımını gösterir (yazım hatası → sürdürme kapalı forma düşerdi)", () => {
  const acanlar = HEPSI.flatMap((b) => (b.adimlar as (Adim & { acan?: string })[]).flatMap((a, i) => (a.acan ? [{ b, a, i, j: b.adimlar.findIndex((x) => x.id === a.acan) }] : [])));
  expect(acanlar.length).toBeGreaterThan(0);
  expect(acanlar.filter(({ b, i, j }) => j < 0 || j >= i || b.adimlar[j].beklenen !== "hedef").map(({ a }) => a.id)).toEqual([]);
});

it("KRİTİK: telefonda dokunuş dinlenemez — `yap` koşullu her adımı gerçekten tamamlar; örnek hasta doğru adımda / sahnede seçilir", () => {
  const birak = tanitimDeposu.seridiBagla();
  const secilen: Record<string, string | undefined> = {};
  const sorun = HEPSI.flatMap((b) => {
    tanitimDeposu.kapat("kullanici");
    tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" });
    const araclar = ornekAraclari((h) => void (secilen[b.id] = h?.id));
    b.hazirla?.(araclar);
    return b.adimlar.filter((a) => {
      const once = a.tamam?.(tanitimDeposu.durum());
      a.yap?.(araclar);
      return a.tamam && (once || !a.tamam(tanitimDeposu.durum()));
    }).map((a) => a.id);
  });
  birak();
  expect(sorun).toEqual([]);
  expect(Object.entries(secilen).filter(([, k]) => k === ORNEK_HASTA_KIMLIGI).map(([b]) => b).sort()).toEqual(["a1", "a2", "a3", "sp1", "st1", "st2", "st3", "st4"]);
});

it.each([["a4", ARASTIRMA_BILGISAYAR[3], "Fantom-1 (örnek)", "Fantom"], ["st1", EV_SAHIBI_TELEFON[0], "Mia (örnek)", "Kedi"]] as const)(
  "%s: boş bırakılan ad kutusuna yazılan örnek ad ile [Benim yerime yap]'ın kaydettiği kayıt aynı", (_id, b, ad, tur) => {
    const birak = tanitimDeposu.seridiBagla();
    tanitimDeposu.ac(null);
    expect(b.adimlar.map((a) => a.yaz?.()).filter(Boolean)).toEqual([ad]);
    b.adimlar.forEach((a) => a.yap?.(ornekAraclari(() => undefined)));
    expect(tanitimDeposu.durum().hastalar[0]).toMatchObject({ name: ad, species: tur });
    birak();
  });

it("A3 sahnesi: Geçmiş'te örnek bir deney var — uzaktaki bilgisayarda geçmiş boşken [Dışa aktar] hiç çizilmez", () => {
  const birak = tanitimDeposu.seridiBagla();
  tanitimDeposu.ac(null);
  ARASTIRMA_BILGISAYAR[2].hazirla?.(ornekAraclari(() => undefined));
  expect(tanitimDeposu.durum().biten).toHaveLength(1);
  birak();
});

it("KRİTİK (Y709): ACİL DURDUR yalnız GÖSTERİLİR — hiçbir adım ona dokunmayı istemez; Durdur'dan ÖNCE anlatılır", () => {
  // Okunan adıyla verilmiş hedef de sayılır (K-G84-3); Y832: şerit bilgisayarda çizilmeyebilir → `ilk` içindeki bütün hedefler ACİL DURDUR.
  const emergency = (h: Hedef | null): boolean =>
    !!h && (typeof h === "string" ? h.includes("acil-durdur") : "ad" in h ? acilDurdurEtiketiMi(h.ad()) : "ilk" in h && h.ilk.every(emergency));
  const acil = HEPSI.flatMap((b) => b.adimlar.filter((a) => emergency(a.hedef)));
  expect(acil.map((a) => a.id)).toEqual(["at1.a2", "gosterim.a3", "gosterim.a3"]);
  expect(acil.filter((a) => a.beklenen !== "anladim" || a.yap)).toEqual([]);
  const sira = ARASTIRMA_TELEFON[0].adimlar.map((a) => a.id);
  expect(sira.indexOf("at1.a2")).toBeLessThan(sira.indexOf("at1.a3"));
});

it("A2 (Y805): kart seçilince ders doğrudan plakayı koymaya geçer — «petri dozu kapalı» adımı yok", () => {
  expect(ARASTIRMA_BILGISAYAR[1].adimlar.map((a) => a.id)).toEqual(["a2.a1", "a2.a2", "a2.a4", "a2.a5", "a2.a6", "a2.a7"]);
});

it("AI Pro: kamera kutusu model kartından SONRA — kutu, kart seçilince çizilir; adım kartın adımına bağlı (yarıda kalırsa oradan sürer)", () => {
  for (const [b, model, kamera] of [[ARASTIRMA_BILGISAYAR[0], "a1.a4", "a1.a5"], [ARASTIRMA_BILGISAYAR[1], "a2.a2", "a2.a4"]] as const) {
    const [i, k] = [model, kamera].map((id) => b.adimlar.findIndex((a) => a.id === id));
    expect(b.adimlar[i].beklenen).toBe("hedef");
    expect(k).toBeGreaterThan(i);
    expect([b.adimlar[k].hedef, b.adimlar[k].beklenen, b.adimlar[k].acan]).toEqual(["ai-pro-kamera-kutusu", "ileri", model]);
  }
  // Örnek yalnız panelde sorulur (DA-11): hedef yazısıyla değil kimliğiyle verilir, üstteki kart geri gelse de ders onu göstermez (DA-45).
  expect(ARASTIRMA_BILGISAYAR[0].adimlar[1].hedef).toBe("aipro-ornek-sec");
});

describe("Gösterim kipi", () => {
  it("araştırma adımının hedefi: bilgisayarda AI Pro sekmesi, telefonda alt menü (sekme seans kartının altında menünün arkasında kalır)", () => {
    expect((["masaustu", "telefon"] as const).map((c) => GOSTERIM[c].adimlar[3].hedef)).toEqual(["kontrol-sekme-aipro", "menu-control"]);
  });

  it.each(["masaustu", "telefon"] as const)("%s: üç profil sırayla; örnek seans baştan sürer", (cihaz) => {
    const g = gosterimBolumu(cihaz, null);
    expect(g?.adimlar.map((a) => a.profil)).toEqual(["veterinarian", "veterinarian", "veterinarian", "researcher", "pet_owner", "pet_owner"]);
    const birak = tanitimDeposu.seridiBagla();
    tanitimDeposu.ac(null);
    g?.hazirla?.(ornekAraclari(() => undefined));
    expect(tanitimDeposu.durum().seans).not.toBeNull();
    birak();
  });

  it("kurulu olmayan profilin adımları atlanır; kalan metinler profil SAYISI söylemez", async () => {
    expect(gosterimBolumu("masaustu", new Set(["pet_owner"]))!.adimlar.map((a) => a.id)).toEqual(["gosterim.a5", "gosterim.a6"]);
    for (const a of GOSTERIM.masaustu.adimlar) {
      // `\b` yalnız ASCII harfleri tanır: /\büç\b/ "Üç profili" için hiç tutmaz (INC-E-41 (7)).
      expect(await dilde("tr", a.metin)).not.toMatch(/(^|[^\p{L}])üç([^\p{L}]|$)/iu);
      expect(await dilde("en", a.metin)).not.toMatch(/\bthree\b/i);
      // GK6 YENİ-C12: tek bölüm kuruluyken "Profilleri sırayla görelim" diye başlayıp tek profili gezip bitiyordu.
      expect(await dilde("tr", a.metin)).not.toMatch(/profiller/i);
      expect(await dilde("en", a.metin)).not.toMatch(/\bprofiles\b/i);
    }
  });
});
