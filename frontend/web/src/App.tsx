// Author: mertaygn, cglrgrkn
import { lazy, Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Routes, Route, useLocation } from 'react-router-dom'
import Header from './components/Header'
import Footer from './components/Footer'
import Home from './pages/Home'
import DownloadPage from './pages/Download'
import Features from './pages/Features'
import Pricing from './pages/Pricing'
import Support from './pages/Support'
import Odeme from './pages/Pay'
import { LegalPage } from './pages/Legal'
import NotFound from './pages/NotFound'
import { LEGAL_DOCS } from './config'
import { AuthProvider } from './context/AuthContext'
import { AuthModalProvider } from './context/AuthModal'
import { ErrorBoundary } from './components/ErrorBoundary'
import ResetPassword from './pages/ResetPassword'
import AuthRoute from './pages/AuthRoute'
import Account from './pages/Account'
import PageMeta from './components/PageMeta'
import { loadAdmin } from './lib/loadAdmin'

const Admin = lazy(loadAdmin)

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    // `instant`: sitenin yumuşak kaydırması burada çalışırsa yeni sayfa SONUNDAN açılıp 0,5–1,4 sn yukarı akıyordu (WS3 ölçümü).
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname])
  return null
}

export default function App() {
  const { t } = useTranslation()
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AuthModalProvider>
          <div className="flex min-h-svh flex-col">
            {/* Klavye / ekran okuyucu: üst menüyü atlayıp içeriğe geçer (WCAG 2.4.1); yalnız odaklanınca görünür. */}
            <a className="atla" href="#icerik">{t('ortak.icerigeGec')}</a>
            <ScrollToTop />
            {/* YH B2 / B3: sayfa başlığı + açıklama + Open Graph / Twitter + canonical / hreflang etkin dilde */}
            <PageMeta />
            <Header />
            <main id="icerik" tabIndex={-1} className="flex-1 outline-none">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/download" element={<DownloadPage />} />
                <Route path="/features" element={<Features />} />
                <Route path="/pricing" element={<Pricing />} />
                <Route path="/odeme" element={<Odeme />} />
                {/* Şifre sıfırlama e-postasındaki link buraya döner. Eskiden `resetPassword`
                    `redirectTo` VERMEDEN çağrılıyordu → kullanıcı Supabase'in Site URL'ine
                    (mobil uygulamanın GitHub Pages sayfası) düşüyor, web sitesinde yeni şifre
                    belirleyecek bir ekran hiç yoktu. */}
                <Route path="/sifre-sifirla" element={<ResetPassword />} />
                {/* Masaüstü uygulamasının hesap bağlantıları (launcher/app/ui/index.html `WEB + "…"`).
                    2026-09-07: `/register` ve `/forgot` sitede YOKTU → "Sayfa bulunamadı". Sahadaki
                    uygulamalar bu yolları kullanıyor; kaldırılamaz. Kapı: launcher/tests/test_launcher_site_path_contract.py */}
                <Route path="/register" element={<AuthRoute kind="register" />} />
                <Route path="/kayit" element={<AuthRoute kind="register" />} />
                <Route path="/login" element={<AuthRoute kind="login" />} />
                <Route path="/giris" element={<AuthRoute kind="login" />} />
                <Route path="/forgot" element={<AuthRoute kind="forgot" />} />
                <Route path="/sifremi-unuttum" element={<AuthRoute kind="forgot" />} />
                <Route path="/hesap" element={<Account />} />
                <Route path="/support" element={<Support />} />
                {LEGAL_DOCS.map((d) => (
                  <Route key={d.slug} path={`/${d.slug}`} element={<LegalPage />} />
                ))}
                {/* Menüde ve site haritasında YOK; yetkisi olmayan herkes alttaki «sayfa bulunamadı»nın aynısını görür. */}
                <Route path="/admin" element={<Suspense fallback={<div className="min-h-[60vh]" />}><Admin /></Suspense>} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </main>
            <Footer />
          </div>
        </AuthModalProvider>
      </AuthProvider>
    </ErrorBoundary>
  )
}
