// Author: mertaygn, cglrgrkn
import { BRAND, CLIENT } from '../config'
import CabinDrawing from './CabinDrawing'
import { Check, Logo, Refresh } from './Icons'
import { useTranslation } from 'react-i18next'

/* PEMF Vet Client önizlemesi: kodla çizilmiş pencere (ekran görüntüsü DEĞİL), 2.4.4 başlatıcısının kurulum sonrası ekranına göre (WS2).
 *
 * ⚠️ Gerçek başlatıcı ne gösteriyorsa o çizilir: üst çubukta ad, sürüm ve dil seçimi · solda "Hazır!", kurulu profiller, Başlat, Profilleri
 * değiştir, Ayarlar · sağda kabin çizimi · altta ünvan ve Destek. Onarma ve kaldırma artık Ayarlar menüsünün içindedir; tanıtım cümlesi yoktur.
 *
 * ⚠️ NEDEN EKRAN GÖRÜNTÜSÜ DEĞİL: gerçek başlatıcının hesap menüsünde OTURUM AÇMIŞ KULLANICININ E-POSTASI yazar ve görüntü her yayında bayatlar.
 * Burada kimlik alanı yoktur; sürüm ve ünvan tek kaynaktan gelir (`CLIENT.version`, `BRAND.company`).
 */
export default function LauncherMock() {
  const { t, i18n } = useTranslation()
  /** Dil düğmesi de sayfanın dilini gösterir (İngilizce yazılı pencerede "Türkçe" seçili görünmesin). */
  const en = i18n.language === 'en'
  return (
    <div className="maket overflow-hidden rounded-xl border border-border">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-2.5">
        <Logo className="h-6 w-6 shrink-0 text-primary" />
        <span className="font-bold">PEMF Vet</span>
        <span className="text-sm text-muted">{CLIENT.version}</span>
        <span className="ml-auto flex shrink-0 rounded-lg border border-border p-0.5 text-sm font-semibold">
          <span className={en ? 'px-2 py-1 text-muted' : 'maket-secili rounded-md px-2 py-1'} lang="tr">Türkçe</span>
          <span className={en ? 'maket-secili rounded-md px-2 py-1' : 'px-2 py-1 text-muted'} lang="en">English</span>
        </span>
      </div>

      <div className="grid items-center gap-6 px-5 py-9 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)] sm:px-7">
        <div>
          <div className="flex items-center gap-3 text-2xl font-bold">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-success text-success">
              <Check className="h-4 w-4" />
            </span>
            <span>{t('baslatici.hazir')}</span>
          </div>
          <p className="mt-2 text-base text-muted">{t('baslatici.hazirGovde')}</p>
          <ul className="mt-1 text-base text-muted">
            <li>{t('baslatici.profil.ev')}</li>
            <li>{t('baslatici.profil.arastirma')}</li>
            <li>{t('baslatici.profil.veteriner')}</li>
          </ul>
          <span className="mt-5 flex max-w-60 items-center justify-center gap-2 rounded-md bg-primary px-6 py-3 text-lg font-bold text-primary-fg">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 5v14l11-7z" />
            </svg>
            <span>{t('baslatici.baslat')}</span>
          </span>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 font-semibold">
            <span className="inline-flex items-center gap-2">
              <Refresh className="h-4 w-4" />
              <span>{t('baslatici.profilleriDegistir')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span>{t('baslatici.ayarlar')}</span>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="m7 10 5 5 5-5" />
              </svg>
            </span>
          </div>
        </div>
        <div className="hidden sm:block"><CabinDrawing sade /></div>
      </div>

      {/* Alt bilgi — ünvan TEK KAYNAK (`BRAND.company`) */}
      <div className="flex flex-wrap justify-between gap-x-4 px-4 py-2.5 text-sm text-muted">
        <span>© {BRAND.company}</span>
        <span>{t('baslatici.destek')}</span>
      </div>
    </div>
  )
}
