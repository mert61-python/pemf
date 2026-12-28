// Author: mertaygn, cglrgrkn
/**
 * INC-E-30 (Y663, A:G5b-1b DG-3 → E:G5b-5) — geri yükleme bağlantı kopması / zaman aşımıyla düşünce ekran kullanıcıya EYLEM olarak
 * "birkaç dakika sonra Seans Geçmişi'ni yenileyin" diyordu; B4 Geçmiş kabuğu (A:G5b-1a) Seans Geçmişi ile AI Geçmişi'ni tek "Geçmiş"
 * öğesinde sekmeli topladı → menüde "Seans Geçmişi" YOK (yol: Geçmiş › Seanslar). Hekim kayıtlarının geldiğini doğrulamak için olmayan bir
 * öğe arıyordu (işlem cihazda sürerken "tekrarlamayın" uyarısıyla birlikte — yanlış yer tekrar denemeye iter, kayıt çoğalır: D2.E03).
 * Yol ARAYÜZ kataloğundan okunur (`kabuk.menu.gecmis` › `kabuk.gecmis.seanslar`): menü yeniden adlandırılırsa bu kapı kırmızı olur.
 * Sunucu eşi `yedek.hata.geriYuklemeSuruyor` INC-D-39'da düzeldi (backend/server/tests/test_INCD39_sunucu_metni_GERCEK_menu_yolunu_soyler.py).
 */
import i18n from "i18next";
import trAyarlar from "@/i18n/tr/ayarlar.json";
import enAyarlar from "@/i18n/en/ayarlar.json";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { iceAktarmaAgHatasiMesaji, iceAktarmaZamanAsimiMesaji } from "@/services/veriTasima";

// Arayüzde artık OLMAYAN menü adları (B4 öncesi). Katalogdan okunmaz: ölü anahtarlar silindi (INC-A-29), ad yine de geri girmesin.
const OLU_MENU: Record<"tr" | "en", string[]> = {
  tr: ["Seans Geçmişi", "AI Geçmişi"],
  en: ["Session History", "AI History"],
};

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

async function dil(d: "tr" | "en"): Promise<void> {
  if (d === "en") __bayrakTestiAyarla(true);
  await i18n.changeLanguage(d);
}

const gercekYol = (): string => `${i18n.t("kabuk.menu.gecmis")} › ${i18n.t("kabuk.gecmis.seanslar")}`;

it("INC-E-30: kapının kendisi körleşmesin — arayüzdeki gerçek yol 'Geçmiş › Seanslar' / 'History › Sessions'", async () => {
  await dil("tr");
  expect(gercekYol()).toBe("Geçmiş › Seanslar");
  await dil("en");
  expect(gercekYol()).toBe("History › Sessions");
});

describe.each(["tr", "en"] as const)("INC-E-30 (%s): geri yükleme hata metni menüdeki GERÇEK yolu söyler", (d) => {
  it.each([
    ["bağlantı koptu", iceAktarmaAgHatasiMesaji],
    ["zaman aşımı", iceAktarmaZamanAsimiMesaji],
  ])("%s", async (_ad, mesaj) => {
    await dil(d);
    const m = mesaj();
    expect(m).toContain(gercekYol());
    for (const eski of OLU_MENU[d]) expect(m).not.toContain(eski);
  });
});

it("INC-E-30: ayarlar kataloğunun (TR + EN) HİÇBİR değeri arayüzde olmayan eski Geçmiş menü adını söylemez", () => {
  const degerler = (o: unknown, yol: string, cikti: [string, string][]): [string, string][] => {
    if (typeof o === "string") cikti.push([yol, o]);
    else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) degerler(v, yol ? `${yol}.${k}` : k, cikti);
    return cikti;
  };
  const bulunan: string[] = [];
  for (const [d, katalog] of [["tr", trAyarlar], ["en", enAyarlar]] as const) {
    for (const [yol, v] of degerler(katalog, "", [])) {
      for (const eski of OLU_MENU[d]) if (v.includes(eski)) bulunan.push(`${d} ayarlar.${yol}: ${eski}`);
    }
  }
  expect(bulunan).toEqual([]);
});
