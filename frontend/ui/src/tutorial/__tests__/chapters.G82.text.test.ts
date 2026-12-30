// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §2 — öğretici bölümlerinin BİÇİM kapısı (her profil / cihaz; E:G8.3 bölümleri kaydedilince onları da ölçer):
 * bölüm ≤ 10 adım · balon ≤ 20 sözcük · kimlikler tekil ve bölüm adıyla başlar · her metin TR + EN dolu ve FARKLI · dokunuş adımının hedefi var.
 * + bölümler TEK noktadan kaydedilir (INC-A-64 (1)): uygulama yüklenince defter dolu, ikinci kayıt çoğaltmaz.
 */
let mockModul: unknown = null;
jest.mock("@/services/noticeBridge", () => ({ expoBildirimModulu: () => mockModul }));

import { Platform } from "react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { bolumleriKaydet } from "@/tutorial/sections";
import { bolumler, defteriBosalt, kayitliBolumler } from "@/tutorial/registry";
import type { Bolum, Cihaz, Hedef } from "@/tutorial/engine";
import { acilDurdurEtiketiMi } from "@/tutorial/gauge";
import { ornekAraclari } from "@/tutorial/exampleTools";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { serviceConfig } from "@/services/config";

const PROFILLER = ["veterinarian", "researcher", "pet_owner"] as const;
const CIHAZLAR: Cihaz[] = ["masaustu", "telefon"];
const hepsi = (): [string, Bolum][] => PROFILLER.flatMap((p) => CIHAZLAR.flatMap((c) => kayitliBolumler(p, c).map((b) => [`${p}/${c}/${b.id}`, b] as [string, Bolum])));
const dilde = async (dil: string, f: () => string) => {
  await i18n.changeLanguage(dil);
  return f();
};

beforeAll(() => {
  __bayrakTestiAyarla(true);
  defteriBosalt();
  bolumleriKaydet();
  bolumleriKaydet();
});
afterAll(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

it("veteriner bölümleri iki cihazda da kayıtlı, sırasıyla ve bir kez", () => {
  expect(kayitliBolumler("veterinarian", "masaustu").map((b) => b.id)).toEqual(["v1", "v2", "v3", "v4", "v5", "v6", "v7", "sim"]); // sim: ortak Simülasyon bölümü (Y812)
  expect(kayitliBolumler("veterinarian", "telefon").map((b) => b.id)).toEqual(["vt1", "vt2", "vt3", "vt4", "sim"]);
});

it.each([["tr", /alt menü|alttaki (Seans|Deney|Geçmiş)/i], ["en", /bottom menu|(Session|Experiment|History) (below|at the bottom)/i]])(
  "KRİTİK (DA-37 · PLT-4) %s: telefonda menünün YERİ söylenmez — yan tutulunca solda bir şerittir", async (dil, yerSozu) => {
    await i18n.changeLanguage(dil);
    const sozler = PROFILLER.flatMap((p) => kayitliBolumler(p, "telefon")).flatMap((b) => b.adimlar.map((a) => a.metin()));
    expect(sozler.length).toBeGreaterThan(20);
    expect(sozler.filter((s) => yerSozu.test(s))).toEqual([]);
    await i18n.changeLanguage("tr");
  });

describe("KRİTİK: bölüm yalnız öğeleri o kurulumda VARSA listelenir (geç gelen bilgi: her soruşta yeniden bakılır)", () => {
  const listede = (id: string, c: Cihaz) => bolumler("veterinarian", c).some((b) => b.id === id);
  const adres = serviceConfig.apiBaseUrl;
  const isletim = Platform.OS;
  const kur = (os: string, taban: string) => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: os });
    serviceConfig.apiBaseUrl = taban;
  };
  afterEach(() => {
    kur(isletim, adres);
    mockModul = null;
  });

  it.each([
    ["cihazın kendi ekranı", "web", "http://127.0.0.1:8000/api", true],
    ["tarayıcıdan uzaktan", "web", "http://192.168.1.20:8000/api", false],
    ["telefon / tablet uygulaması (taban keşiften önce loopback)", "android", "http://127.0.0.1:8000/api", false],
  ])("V6 (telefonu bağlama): %s", (_ad, os, taban, beklenen) => {
    kur(os, taban);
    expect(listede("v6", "masaustu")).toBe(beklenen);
    expect(listede("v7", "masaustu")).toBe(true);
  });

  it("VT3 (bildirimler): yalnız bildirim gösterebilen uygulamada", () => {
    expect(listede("vt3", "telefon")).toBe(false);
    mockModul = {};
    expect(listede("vt3", "telefon")).toBe(true);
  });
});

it("her bölüm: ≤ 10 adım, en az bir '?' ekranı; adım kimlikleri tekil ve bölümün adıyla; dokunuş adımının hedefi var", () => {
  const sorun = hepsi().flatMap(([ad, b]) => [
    ...(b.adimlar.length >= 1 && b.adimlar.length <= 10 ? [] : [`${ad}: ${b.adimlar.length} adım`]),
    ...(b.ekranlar.length > 0 ? [] : [`${ad}: '?' ekranı yok`]),
    ...(new Set(b.adimlar.map((a) => a.id)).size === b.adimlar.length ? [] : [`${ad}: yinelenen kimlik`]),
    ...b.adimlar.filter((a) => !a.id.startsWith(`${b.id}.`) || (a.beklenen === "hedef" && !a.hedef)).map((a) => `${ad}/${a.id}`),
  ]);
  expect(sorun).toEqual([]);
});

it("KRİTİK: her başlık ve balon TR + EN dolu, iki dilde farklı ve ≤ 20 sözcük", async () => {
  const sorun: string[] = [];
  for (const [ad, b] of hepsi()) {
    for (const [kimlik, f] of [["başlık", b.baslik], ...b.adimlar.map((a) => [a.id, a.metin] as const)] as [string, () => string][]) {
      const [tr, en] = [await dilde("tr", f), await dilde("en", f)];
      if (!tr.trim() || !en.trim() || tr === en) sorun.push(`${ad}/${kimlik}: "${tr}" ↔ "${en}"`);
      for (const m of [tr, en]) if (m.split(/\s+/).length > 20) sorun.push(`${ad}/${kimlik}: ${m.split(/\s+/).length} sözcük — ${m}`);
    }
  }
  expect(sorun).toEqual([]);
});

/**
 * DA-45 (E-G8.3 TD-G83-6): balonun ELLE yazdığı düğme / sekme / seçenek adı → ürünün o öğede çizdiği katalog anahtarı. Hedefi aynı anahtardan
 * okuyan adımda ürün adı değişince hedef yeni öğeyi bulur, balon eski adı söylemeyi sürdürürdü.
 */
const URUN_ADLARI: Record<string, () => string[]> = {
  "v1.a3": () => [i18n.t("hasta.sozluk.klinik.ekle")], "vt2.a2": () => [i18n.t("hasta.sozluk.klinik.ekle")],
  "v1.a3h": () => [i18n.t("kontrol.hedef.dokuIyilesmesi")], "vt2.a2h": () => [i18n.t("kontrol.hedef.dokuIyilesmesi")],
  "v1.a9": () => [i18n.t("kabuk.menu.gecmis")], "vt4.a1": () => [i18n.t("kabuk.menu.gecmis"), i18n.t("kabuk.menu.dahaFazla")], "vt4.a1g": () => [i18n.t("kabuk.menu.dahaFazla"), i18n.t("kabuk.menu.gecmis")], "a1.a10": () => [i18n.t("kabuk.menu.gecmis")],
  "at1.a4": () => [i18n.t("kabuk.menu.gecmis"), i18n.t("kabuk.menu.dahaFazla")], "vt1.a4": () => [i18n.t("kabuk.menu.seans")],
  "v2.a4": () => [i18n.t("hasta.form.yasBirimAy")], "v2.a5": () => [i18n.t("ayarlar.kaydet")], "a4.a5": () => [i18n.t("ayarlar.kaydet")], "a4.a6": () => [i18n.t("hasta.sayfa.deneyBaslat")], "st1.a4": () => [i18n.t("ayarlar.kaydet")],
  "v3.a4": () => [i18n.t("guvenlik.mandal.sifirla")], "vt4.a3": () => [i18n.t("ortak.kapat")],
  "v5.a5": () => [i18n.t("ai.fgs.ayrintiAc").split(" — ")[0]],
  "v6.a1": () => [i18n.t("ayarlar.bolum.telefonlar")], "v6.a3": () => [i18n.t("ayarlar.eslesmisCihazlar.kaldir")],
  "vt3.a1": () => [i18n.t("ayarlar.bolum.bildirimler")], "vt3.a2": () => [i18n.t("ayarlar.bolum.bildirimler")],
  "a1.a4": () => [i18n.t("ai.modul.fantomTumor.ad")], "a2.a2": () => [i18n.t("ai.modul.petriKuyu.ad")],
  "a1.a8": () => [i18n.t("ai.pro.onay.ayrintilarAc").split(" — ")[0]], "a1.a9": () => [i18n.t("ai.pro.onay.onaylaBaslat")],
  "a2.a7": () => [i18n.t("ai.pro.onay.odak.yenidenHesapla")], "a3.a2": () => [i18n.t("ai.fgs.analiziBaslat")],
  "a3.a4": () => [i18n.t("ai.fantom.tumorleriGoster", { count: 6 }).split(" (")[0]], "st1.a1": () => [i18n.t("hasta.sozluk.sahip.ekle")],
};

it.each(["tr", "en"])("KRİTİK (DA-45): balonun andığı düğme, ürünün BUGÜNKÜ adıyla yazılı; tırnaklı her ad tabloda (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const metinler = new Map(hepsi().flatMap(([, b]) => b.adimlar.map((a) => [a.id, a.metin()] as const)));
  expect(Object.entries(URUN_ADLARI).flatMap(([adim, f]) => f().filter((ad) => !metinler.get(adim)?.includes(ad)).map((ad) => `${adim}: "${ad}" ↔ ${metinler.get(adim)}`))).toEqual([]);
  // Katalogdaki HAM metin: `{{yer tutucu}}` ürünün adını kendisi getirir, elle yazılmış ad tabloya girmeden geçmez.
  const ham = ["ogreticiVeteriner", "ogreticiArastirma", "ogreticiEvSahibi"].flatMap((alan) =>
    Object.entries(i18n.getResource(dil, "translation", alan) as Record<string, Record<string, string>>).flatMap(([bolum, m]) =>
      Object.entries(m).flatMap(([adim, s]) => [...s.replace(/"\{\{\w+\}\}"/g, "").matchAll(/"([^"]+)"/g)].map((x) => [`${bolum}.${adim}`, x[1]] as const))));
  expect(ham.length).toBeGreaterThan(6);
  expect(ham.filter(([adim, ad]) => !URUN_ADLARI[adim]?.().includes(ad))).toEqual([]);
});

it("telefonda dokunuş dinlenemez: [İleri] yolu — `yap` koşullu her adımı gerçekten tamamlar, sonraki adım örnek kartta hazırdır", () => {
  const birak = tanitimDeposu.seridiBagla();
  const sonuc = hepsi().flatMap(([ad, b]) => {
    tanitimDeposu.kapat("kullanici");
    tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" });
    const araclar = ornekAraclari(() => undefined);
    b.hazirla?.(araclar);
    return b.adimlar.filter((a) => {
      const once = a.tamam?.(tanitimDeposu.durum());
      a.yap?.(araclar);
      return a.tamam && (once || !a.tamam(tanitimDeposu.durum()));
    }).map((a) => `${ad}/${a.id}`);
  });
  birak();
  expect(sonuc).toEqual([]);
});

/** ACİL DURDUR öğesi mi — testID'yle de, okunan adıyla da verilmiş olsa (K-G84-3). */
const acilHedefi = (h: Hedef | null): boolean =>
  !!h && (typeof h === "string" ? h.includes("acil-durdur") : "ad" in h ? acilDurdurEtiketiMi(h.ad()) : ("ilk" in h ? h.ilk : h.kapsayan).some(acilHedefi));

it("KRİTİK (Y709): ACİL DURDUR yalnız GÖSTERİLİR — hiçbir adım ona dokunmayı istemez; V1'de Durdur'dan ÖNCE anlatılır", () => {
  expect([{ ad: () => i18n.t("guvenlik.acilDurdur.erisimEtiketi") }, "ana-acil-durdur", { kapsayan: ["x", "ana-acil-durdur"] }, { ilk: ["x", "ana-acil-durdur"] }, "ana-seans-karti"].map(acilHedefi)).toEqual([true, true, true, true, false]);
  const acil = hepsi().flatMap(([, b]) => b.adimlar.filter((a) => acilHedefi(a.hedef)));
  expect(acil.map((a) => a.id)).toEqual(["v1.a6", "v3.a1", "vt1.a2", "at1.a2", "at1.a2"]); // AT1: tablet uygulaması + telefon (K-e68)
  expect(acil.filter((a) => a.beklenen === "hedef" || a.yap)).toEqual([]);
  const sira = bolumler("veterinarian", "masaustu")[0].adimlar.map((a) => a.id);
  expect(sira.indexOf("v1.a6")).toBeLessThan(sira.indexOf("v1.a7"));
});
