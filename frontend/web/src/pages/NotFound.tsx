// Author: mertaygn, cglrgrkn
import { Link } from 'react-router-dom'
import { NAV } from '../config'
import { useTranslation } from 'react-i18next'

export default function NotFound() {
  const { t } = useTranslation()
  return (
    <section className="mx-auto grid min-h-[60vh] max-w-2xl place-items-center px-4 py-20 text-center">
      <div>
        <p className="font-baslik text-xl font-bold text-primary">{t('bulunamadi.rozet')}</p>
        <h1 className="mt-3">{t('bulunamadi.baslik')}</h1>
        <p className="mx-auto mt-4 max-w-md text-muted">
          {t('bulunamadi.aciklama')}
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <Link to="/" className="btn-primary">{t('ortak.anaSayfayaDon')}</Link>
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className="bag text-muted">
              {t(n.anahtar)}
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
