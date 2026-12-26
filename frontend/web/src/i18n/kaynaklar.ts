/**
 * SİTE KATALOG KAYNAKLARI — `src/i18n/{tr,en}/<ad-alanı>.json` (arayüzle AYNI düzen ve kural; bkz. `frontend/ui/src/i18n/kaynaklar.ts`).
 * Yeni ad alanı: `tools/i18n/katalog.py adalani-ekle site <ad>` (iki dilin dosyasını açar, bu dosyayı günceller).
 */
import trOrtak from './tr/ortak.json'
import enOrtak from './en/ortak.json'
import trAna from './tr/ana.json'
import enAna from './en/ana.json'
import trEkranlar from './tr/ekranlar.json'
import enEkranlar from './en/ekranlar.json'
import trHata from './tr/hata.json'
import enHata from './en/hata.json'
import trBaslatici from './tr/baslatici.json'
import enBaslatici from './en/baslatici.json'
import trOzellikler from './tr/ozellikler.json'
import enOzellikler from './en/ozellikler.json'
import trDestek from './tr/destek.json'
import enDestek from './en/destek.json'
import trBulunamadi from './tr/bulunamadi.json'
import enBulunamadi from './en/bulunamadi.json'
import trHesap from './tr/hesap.json'
import enHesap from './en/hesap.json'
import trIndirme from './tr/indirme.json'
import enIndirme from './en/indirme.json'
import trIcerik from './tr/icerik.json'
import enIcerik from './en/icerik.json'
import trFiyat from './tr/fiyat.json'
import enFiyat from './en/fiyat.json'
import trOdeme from './tr/odeme.json'
import enOdeme from './en/odeme.json'
import trYasal from './tr/yasal.json'
import enYasal from './en/yasal.json'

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
}

export const kaynaklar = {
  tr: { translation: trKaynak },
  en: { translation: enKaynak },
} as const
