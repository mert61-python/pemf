// Author: mertaygn, cglrgrkn
import i18n from "@/i18n";

/**
 * BG61 — Ayarlar › Veri Saklama metinleri: saklama süresi cihazdaki BÜTÜN kayıtlara uygulanır; araştırmada kayıt "örnek"tir → araştırmada
 * "hasta, örnek", veterinerde "hasta". İşlemin geri alınamazlığı ve onay koşulu iki dilde ve iki profilde AYNEN. Sayılı üç uyarı
 * (`maskeBekleyen`, `anonimBekleyen`, `anonimOnayli`) `SettingsScreen`'dedir: TR taban kapısı bölünmüş metni o dosyada arar.
 */
export interface RetentionWording {
  awaiting: string;
  lastRun: (at: string, count: number) => string;
}

export function retentionWording(researcher: boolean, gun: number): RetentionWording {
  return researcher
    ? {
        awaiting: i18n.t("ayarlar.saklamaArastirma.onayBekliyor", { gun }),
        lastRun: (zaman, sayi) => i18n.t("ayarlar.saklamaArastirma.sonTur", { zaman, sayi }),
      }
    : {
        awaiting: i18n.t("ayarlar.saklama.onayBekliyor", { gun }),
        lastRun: (zaman, sayi) => i18n.t("ayarlar.saklama.sonTur", { zaman, sayi }),
      };
}
