// Author: mertaygn, cglrgrkn
import { Link } from 'react-router-dom'
import { COMPANY, FAQ, FAQ_KUMELERI } from '../config'
import { SayfaBasi } from '../components/SayfaParcalari'
import { useTranslation } from 'react-i18next'

/** SSS kümesi → başlığının katalog anahtarı. */
const KUME_BASLIGI = { once: 'destek.kume.once', seans: 'destek.kume.seans', uyelik: 'destek.kume.uyelik' } as const

export default function Support() {
  const { t } = useTranslation()
  return (
    <>
      <SayfaBasi baslik={t('destek.baslik')} giris={t('destek.aciklama')} />

      <section className="bolum">
        <div className="mx-auto max-w-6xl space-y-14 px-5 sm:px-6">
          {FAQ_KUMELERI.map((kume) => (
            <div key={kume} className="grid gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
              <h2>{t(KUME_BASLIGI[kume])}</h2>
              <div className="border-b border-border">
                {FAQ.filter((f) => f.kume === kume).map((f) => (
                  <details key={f.q} className="group border-t border-border">
                    <summary className="flex items-center justify-between gap-4 py-4 text-lg font-bold [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span aria-hidden="true" className="shrink-0 text-2xl leading-none text-primary transition-transform group-open:rotate-45">
                        +
                      </span>
                    </summary>
                    <p className="max-w-2xl pb-6 text-muted">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bolum bolum-derin">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <h2>{t('destek.yardim.baslik')}</h2>
          <p className="mt-4 max-w-2xl text-muted">
            {t('destek.yardim.aciklama')}
          </p>
          {/* Metin denetimi 2026-08-20: destek sayfasında TELEFON yoktu (config'te var, yalnız
              alt bilgide görünüyordu) ve yanıt süresi yazmıyordu — tek çıkış e-postaydı. */}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <a href={`mailto:${COMPANY.email}`} className="btn-primary">{COMPANY.email}</a>
            <a href={`tel:${COMPANY.phone.replace(/\s/g, '')}`} className="btn-ghost">{COMPANY.phone}</a>
            <Link to="/download" className="btn-ghost">{t('ortak.indirDugmesi')}</Link>
          </div>
          <p className="mt-5 text-base text-muted">
            {t('destek.yardim.saatler')}
          </p>
        </div>
      </section>
    </>
  )
}
