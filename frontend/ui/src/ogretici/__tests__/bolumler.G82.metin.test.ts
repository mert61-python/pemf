// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §2 — öğretici bölümlerinin BİÇİM kapısı (her profil / cihaz; E:G8.3 bölümleri kaydedilince onları da ölçer):
 * bölüm ≤ 10 adım · balon ≤ 20 sözcük · kimlikler tekil ve bölüm adıyla başlar · her metin TR + EN dolu ve FARKLI · dokunuş adımının hedefi var.
 * + bölümler TEK noktadan kaydedilir (INC-A-64 (1)): uygulama yüklenince defter dolu, ikinci kayıt çoğaltmaz.
 */
let mockModul: unknown = null;
jest.mock("@/services/bildirimKoprusu", () => ({ expoBildirimModulu: () => mockModul }));

import { Platform } from "react-native";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { bolumleriKaydet } from "@/ogretici/bolumler";
import { bolumler, defteriBosalt, kayitliBolumler } from "@/ogretici/kayit";
import type { Bolum, Cihaz } from "@/ogretici/motor";
import { ornekAraclari } from "@/ogretici/ornekAraclar";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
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
  expect(kayitliBolumler("veterinarian", "masaustu").map((b) => b.id)).toEqual(["v1", "v2", "v3", "v4", "v5", "v6", "v7"]);
  expect(kayitliBolumler("veterinarian", "telefon").map((b) => b.id)).toEqual(["vt1", "vt2", "vt3", "vt4"]);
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

it("KRİTİK (Y709): ACİL DURDUR yalnız GÖSTERİLİR — hiçbir adım ona dokunmayı istemez; V1'de Durdur'dan ÖNCE anlatılır", () => {
  const acil = hepsi().flatMap(([, b]) => b.adimlar.filter((a) => typeof a.hedef === "string" && a.hedef.includes("acil-durdur")));
  expect(acil.map((a) => a.id)).toEqual(["v1.a6", "v3.a1", "vt1.a2", "at1.a2", "at1.a2"]); // AT1: tablet uygulaması + telefon (K-e68)
  expect(acil.filter((a) => a.beklenen === "hedef" || a.yap)).toEqual([]);
  const sira = bolumler("veterinarian", "masaustu")[0].adimlar.map((a) => a.id);
  expect(sira.indexOf("v1.a6")).toBeLessThan(sira.indexOf("v1.a7"));
});
