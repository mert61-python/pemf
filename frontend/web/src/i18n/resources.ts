/**
 * SİTE KATALOG KAYNAKLARI — `src/i18n/{tr,en}/<ad-alanı>.json` (arayüzle AYNI düzen ve kural; bkz. `frontend/ui/src/i18n/resources.ts`).
 * Yeni ad alanı: `tools/i18n/catalog.py adalani-ekle site <ad>` (iki dilin dosyasını açar, bu dosyayı günceller).
 */
import trOrtak from './tr/common.json'
import enOrtak from './en/common.json'
import trAna from './tr/home.json'
import enAna from './en/home.json'
import trEkranlar from './tr/screens.json'
import enEkranlar from './en/screens.json'
import trHata from './tr/error.json'
import enHata from './en/error.json'
import trBaslatici from './tr/launcher.json'
import enBaslatici from './en/launcher.json'
import trOzellikler from './tr/features.json'
import enOzellikler from './en/features.json'
import trDestek from './tr/support.json'
import enDestek from './en/support.json'
import trBulunamadi from './tr/notFound.json'
import enBulunamadi from './en/notFound.json'
import trHesap from './tr/account.json'
import enHesap from './en/account.json'
import trIndirme from './tr/download.json'
import enIndirme from './en/download.json'
import trIcerik from './tr/content.json'
import enIcerik from './en/content.json'
import trFiyat from './tr/price.json'
import enFiyat from './en/price.json'
import trOdeme from './tr/pay.json'
import enOdeme from './en/pay.json'
import trYasal from './tr/legal.json'
import enYasal from './en/legal.json'
import trAdmin from './tr/admin.json'
import enAdmin from './en/admin.json'

export const trKaynak = {
  ortak: trOrtak,
  ana: trAna,
  ekranlar: trEkranlar,
  hata: trHata,
  baslatici: trBaslatici,
  ozellikler: trOzellikler,
  destek: trDestek,
  bulunamadi: trBulunamadi,
  hesap: trHesap,
  indirme: trIndirme,
  icerik: trIcerik,
  fiyat: trFiyat,
  odeme: trOdeme,
  yasal: trYasal,
  admin: trAdmin,
}

export const enKaynak: typeof trKaynak = {
  ortak: enOrtak,
  ana: enAna,
  ekranlar: enEkranlar,
  hata: enHata,
  baslatici: enBaslatici,
  ozellikler: enOzellikler,
  destek: enDestek,
  bulunamadi: enBulunamadi,
  hesap: enHesap,
  indirme: enIndirme,
  icerik: enIcerik,
  fiyat: enFiyat,
  odeme: enOdeme,
  yasal: enYasal,
  admin: enAdmin,
}

export const kaynaklar = {
  tr: { translation: trKaynak },
  en: { translation: enKaynak },
} as const
