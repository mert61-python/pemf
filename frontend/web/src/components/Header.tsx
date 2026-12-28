// Author: mertaygn, cglrgrkn
import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { BRAND, NAV } from '../config'
import { Logo, Menu, Close } from './Icons'
import AccountButton from './AccountButton'
import DilDugmesi from './DilDugmesi'
import { useTranslation } from 'react-i18next'

export default function Header() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-bg">
      <div className="mx-auto flex h-16 max-w-6xl 2xl:max-w-7xl items-center justify-between px-5 sm:px-6">
        <Link to="/" className="flex min-h-11 items-center gap-2.5" onClick={() => setOpen(false)}>
          <Logo className="h-7.5 w-7.5 text-primary" />
          <span className="font-baslik text-xl font-bold">{BRAND.name}</span>
        </Link>

        {/* [W adım 2 / site-1] Masaüstü navigasyonu lg (1024) kırılımına taşındı: 768-1023 px
            tablette bağlantılar + CTA aynı satıra sığmıyor, "PEMF Vet'i İndir" iki satıra
            kırılıyordu. Tablet kullanıcısı artık hamburger görüyor (dokunmatik için de uygun). */}
        <nav aria-label={t('ortak.menu')} className="mr-auto ml-6 hidden items-center gap-1 lg:flex">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `rounded-md px-3 py-2.5 transition-colors ${
                  isActive ? 'nav-secili' : 'text-muted hover:text-fg'
                }`
              }
            >
              {t(n.anahtar)}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          {/* I18N (Y161): dil düğmesi — İngilizce bayrağı kapalıyken hiç çizilmez. */}
          <DilDugmesi />
          <AccountButton />
          <Link to="/download" className="btn-primary dugme-kisa whitespace-nowrap">
            {t('ortak.indirDugmesi')}
          </Link>
        </div>

        <button
          className="grid h-11 w-11 place-items-center rounded-md text-muted hover:text-fg lg:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={t('ortak.menu')}
          aria-expanded={open}
        >
          {open ? <Close className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {open && (
        <div className="max-h-[calc(100svh-4rem)] overflow-y-auto border-t border-border bg-bg-soft lg:hidden">
          <nav aria-label={t('ortak.menu')} className="mx-auto flex max-w-6xl 2xl:max-w-7xl flex-col gap-1 px-5 py-4">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `rounded-md px-3 py-2.5 text-lg ${
                    isActive ? 'nav-secili' : 'text-muted'
                  }`
                }
              >
                {t(n.anahtar)}
              </NavLink>
            ))}
            <div className="mt-2 px-3">
              <AccountButton onNavigate={() => setOpen(false)} inline />
            </div>
            <div className="mt-2 px-3">
              <DilDugmesi testId="dil-dugmesi-mobil" />
            </div>
            <Link to="/download" onClick={() => setOpen(false)} className="btn-primary mt-2">
              {t('ortak.indirDugmesi')}
            </Link>
          </nav>
        </div>
      )}
    </header>
  )
}
