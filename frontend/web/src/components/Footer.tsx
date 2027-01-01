// Author: mertaygn, cglrgrkn
import { Link } from 'react-router-dom'
import { BRAND, COMPANY, copyrightYear, LEGAL_DOCS, NAV, tibbiUyari } from '../config'
import { Logo } from './Icons'
import LangButton from './LangButton'
import { useTranslation } from 'react-i18next'
import { dilSecimiGorunur } from '../i18n'

export default function Footer() {
  const { t } = useTranslation()
  return (
    <footer className="border-t border-border">
      <div className="mx-auto max-w-6xl 2xl:max-w-7xl px-5 py-12 sm:px-6">
        <div className="flex flex-col gap-10 lg:flex-row lg:justify-between lg:gap-16">
          {/* Marka + satıcı kimliği (yasal zorunlu — 6563 sy. Kanun) */}
          <div className="max-w-sm">
            <div className="flex items-center gap-2.5">
              <Logo className="h-7.5 w-7.5 text-primary" />
              <div className="font-baslik text-xl font-bold">{BRAND.name}</div>
            </div>
            <div className="mt-3 space-y-0.5 text-sm leading-relaxed text-muted">
              <div className="text-fg">{COMPANY.legalName}</div>
              <div>{COMPANY.address}, {COMPANY.city}</div>
              {/* Telefon YOKSA hiç gösterilmez — boş "Tel:" satırı kırık görünür (2026-08-07). */}
              <div>{COMPANY.phone ? t('ortak.altBilgi.tel', { telefon: COMPANY.phone }) : ""}{COMPANY.email}</div>
              <div>{t('ortak.altBilgi.vergiDairesi')}{COMPANY.taxOffice}{t('ortak.altBilgi.vkn')}{COMPANY.taxNo}</div>
              <div>{t('ortak.altBilgi.mersis')}{COMPANY.mersis}</div>
            </div>
          </div>

          {/* Menü + Yasal bağlantılar */}
          {/* [W adım 9 / site-16] Bağlantı yüksekliği 44 px (.tap); satır aralığı `gap-y-0` ile
              telafi edildi → altbilgi görsel olarak büyümüyor. */}
          {/* [W adım 10 / site-16] 320 px'te iki sütun her birine 120 px bırakıyor ve
              "İptal, İade ve Cayma Hakkı" üç satıra sarıyordu. 360 px altında tek sütun. */}
          <div className="flex flex-col gap-8 text-base text-muted sm:flex-row sm:gap-16">
            <nav aria-label={t('ortak.altBilgi.menuAdi')} className="flex flex-col">
              <div className="mb-1 font-baslik text-lg font-bold text-fg">{t('ortak.menu')}</div>
              {NAV.map((n) => (
                <Link key={n.to} to={n.to} className="tap hover:text-fg">{t(n.anahtar)}</Link>
              ))}
            </nav>
            <nav aria-label={t('ortak.altBilgi.yasalAdi')}>
              <div className="mb-1 font-baslik text-lg font-bold text-fg">{t('ortak.altBilgi.yasal')}</div>
              {/* Yasal bağlantılar iki sütun: yedi satırlık tek liste telefonda altbilgiyi bir ekran uzatıyordu. */}
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 min-[360px]:gap-x-6 sm:gap-x-8">
              {LEGAL_DOCS.map((d) => (
                <Link key={d.slug} to={`/${d.slug}`} className="tap hover:text-fg">{d.title}</Link>
              ))}
              </div>
            </nav>
          </div>
        </div>

        {/* Tıbbi/veteriner sorumluluk uyarısı */}
        <p className="mt-10 max-w-4xl border-t border-border pt-6 text-sm leading-relaxed text-muted">
          {tibbiUyari()}
        </p>

        <div className="mt-6 flex flex-col gap-3 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
          <div>
            © {copyrightYear()} {COMPANY.legalName}{t('ortak.altBilgi.haklar')}
          </div>
          {/* YH B4: dil seçici her sayfada ve her genişlikte görünür (mobilde üst menü kapalıyken de) */}
          {dilSecimiGorunur() && (
            <div className="flex items-center gap-2">
              <span>{t('ortak.dil.altBilgi')}</span>
              <LangButton testId="dil-dugmesi-altbilgi" />
            </div>
          )}
        </div>
      </div>
    </footer>
  )
}
