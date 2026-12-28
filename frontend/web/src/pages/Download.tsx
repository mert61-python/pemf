// Author: mertaygn, cglrgrkn
import type { FC } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CLIENT, DOWNLOAD_HOST, LAUNCHER_STEPS, MODULES, FREE_MODE } from '../config'
import { Windows, Apple, Linux, Android, Download } from '../components/Icons'
import { KabinNotu, Levha, type LevhaSatiri, SayfaBasi } from '../components/SayfaParcalari'
import { useDownloadGate, DownloadGateNote } from '../components/DownloadGate'
import { DownloadStats } from '../components/DownloadStats'
import type { DownloadTarget } from '../lib/download'
import { useTranslation } from 'react-i18next'

function PlatformCard({
  Icon,
  label,
  os,
  target,
  ready,
  altTarget,
  altLabel,
  alt2Target,
  alt2Label,
  primary,
  version,
  sizeMB,
}: {
  Icon: FC<{ className?: string }>
  label: string
  os: string
  /** URL yerine HEDEF anahtarı: adres çözümü tek yerde (lib/download.ts) kalsın. */
  target: DownloadTarget
  ready: boolean
  altTarget?: DownloadTarget
  altLabel?: string
  alt2Target?: DownloadTarget
  alt2Label?: string
  primary?: boolean
  /** Bu HEDEFİN sürümü — `CLIENT.version` DEĞİL (Android kartı 1.9.x yazıp 2.3.x APK veriyordu). */
  version: string
  /** D6.42: bu HEDEFİN kurulum dosyası boyutu (MB). Yalnız ölçülmüş hedefte verilir (Windows); yoksa boyut satırı ÇİZİLMEZ — uydurma sayı yok. */
  sizeMB?: number
}) {
  const { t } = useTranslation()
  const { loading, gated, download } = useDownloadGate()
  const altlar = (
    <>
      {altTarget && altLabel && (
        /* #20-followup: alt-link (AppImage) kendi appImageReady kapısına sahip → ana `ready` (.deb)
           koşuluna BAĞLAMA (aksi halde AppImage yalnız .deb de hazırsa görünür = bağımsız-yayın bozulur).
           Bu alt paketler de AYRI birer indirmedir → kapının DIŞINDA bırakılırsa arka kapı olurdu. */
        <button
          type="button"
          onClick={() => download(altTarget)}
          disabled={loading}
          className="tap mt-2 justify-center underline underline-offset-4 disabled:opacity-60"
        >
          {altLabel}
        </button>
      )}
      {alt2Target && alt2Label && (
        <button
          type="button"
          onClick={() => download(alt2Target)}
          disabled={loading}
          className="tap justify-center underline underline-offset-4 disabled:opacity-60"
        >
          {alt2Label}
        </button>
      )}
    </>
  )
  if (!ready) {
    /* Hazır olmayan platform TEK SATIR: ad + "Yakında" + haber ver (sürüm / tarih / gereksinim sözü yok — henüz sunulmuyor).
       Metin denetimi 2026-08-20: devre dışı düğme hiçbir ÇIKIŞ sunmuyordu; e-posta bağlantısı bu yüzden var. */
    return (
      <div className="flex flex-wrap items-center gap-x-4 border-t border-border text-muted lg:col-span-2">
        <Icon className="h-5 w-5" />
        <span className="font-bold text-fg">{label}</span>
        <span>{t('indirme.yakinda')}</span>
        {/* ⚠️ href STATİK: `download-gate-wiring.test.ts` bu dosyada dinamik `href={...}`
            YASAKLAR — indirme kapısını atlayan bir bağlantı böyle sızabilir. Platform adını
            konuya gömmek yerine sabit konu kullanıyoruz (kapı korunur, kullanıcı yine yazar). */}
        <a
          href="mailto:ibiatechnology@gmail.com?subject=Yeni%20platform%20s%C3%BCr%C3%BCm%C3%BC%20haber%20ver"
          /* [W adım 9 / site-11] Dokunma alanı 44 px (`.tap`). */
          className="tap ml-auto text-fg underline underline-offset-4"
        >
          {t('indirme.haberVer')}
        </a>
        {altlar}
      </div>
    )
  }
  return (
    <div className={`card flex flex-col p-6 sm:p-8 ${primary ? 'border-primary' : ''}`}>
      <div className="flex items-center gap-4">
        <Icon className={primary ? 'h-12 w-12' : 'h-9 w-9'} />
        <div>
          <h2 className={primary ? 'text-4xl' : 'text-3xl'}>{label}</h2>
          <div className="text-muted">{os}</div>
        </div>
      </div>
      {/* Kapı: giriş yoksa modal açılır, giriş bitince indirme KENDİLİĞİNDEN başlar (ikinci tık yok).
          Görünen yazı = okunan ad (WCAG 2.5.3) → `aria-label` yok. */}
      <button
        type="button"
        onClick={() => download(target)}
        /* D5.37: responsive kapısının /download kritiği BU düğmeye pinli (`main [data-kapi='indir']`) — yalnız birincil kart. */
        data-kapi={primary ? 'indir' : undefined}
        disabled={loading}
        aria-busy={loading}
        className={`mt-6 ${primary ? 'btn-primary text-lg' : 'btn-ghost'} disabled:cursor-wait disabled:opacity-60`}
      >
        <Download className="h-5 w-5" />
        {gated ? t('indirme.girisYapipIndir', { label }) : t('indirme.icinIndir', { label })}
      </button>
      {/* Hesap adımı asıl düğmenin YANINDA söylenir (LISTE 16): düğmeye basınca açılan pencere sürpriz olmasın. */}
      {primary && <DownloadGateNote />}
      {altlar}
      <ul className="mt-5 space-y-2 text-base text-muted">
        <li>{t('indirme.surumTarih', { surum: version, tarih: CLIENT.releaseDate })}</li>
        {/* İNDİRME BOYUTU (metin denetimi 2026-08-20): dört kartın hiçbirinde boyut yoktu;
            kullanıcı ne indireceğini bilmiyordu. Kurulum dosyası ile asıl uygulama + modeller ayrı
            ayrı söylenir (asıl uygulama kurulum sırasında iner). D6.42: boyut HEDEFE özel (Windows —
            WebView2 gömülü); ölçülmemiş hedefte satır çizilmez. */}
        {(target === 'android' || sizeMB) && (
          <li>{target === 'android' ? t('indirme.telefonaTekDosya') : t('indirme.kurulumDosyasi', { sizeMB })}</li>
        )}
        {/* İki kart iki farklı sürüm gösteriyordu (1.9.32 ↔ 2.3.18) ve sebebi yazmıyordu;
            ayrıca telefon uygulamasının masaüstünün yanında mı çalıştığı hiç yazmıyordu. */}
        {target === 'android' && (
          <>
            <li>{DOWNLOAD_HOST.androidRolNotu}</li>
            <li>{DOWNLOAD_HOST.androidVersionNote}</li>
          </>
        )}
        {/* Eskiden düz "SHA-256 doğrulanır" yazıyordu; sitede yayımlanan bir hash yok, bu yüzden
            ziyaretçi indirdiği kurulum dosyasını KENDİSİ doğrulayamıyordu. İfadeyi gerçekte olan
            şeye bağla: bütünlük doğrulaması client'ın indirdiği uygulama paketi için yapılıyor. */}
        <li>{t('indirme.butunluk')}</li>
      </ul>
    </div>
  )
}

export default function DownloadPage() {
  const { t } = useTranslation()
  const [sp] = useSearchParams()
  const success = sp.get('checkout') === 'success'
  const gereksinimler: LevhaSatiri[] = [
    { ad: t('ana.bilin.kabin'), deger: <KabinNotu /> },
    {
      ad: t('ana.bilin.bilgisayar'),
      deger: [CLIENT.downloads.windows.os, t('indirme.gereksinim.ram'), t('indirme.gereksinim.disk'), t('indirme.gereksinim.internet')].map((s) => (
        <span key={s} className="block">{s}</span>
      )),
    },
    { ad: t('ana.bilin.telefon'), deger: CLIENT.downloads.android.os },
  ]
  return (
    <>
      {success && (
        <div className="mx-auto max-w-6xl px-5 pt-6 sm:px-6">
          <div className="rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-success">
            {t('indirme.abonelikBasladi')}
          </div>
        </div>
      )}
      <SayfaBasi baslik={t('ana.hero.vurgu')} giris={t('indirme.baslaticiAciklama')} />

      <section className="py-10 sm:py-14">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          {/* Kapı yalnız İNDİRME DÜĞMELERİNE uygulanır; sayfanın kalanı (gereksinimler, kurulum
              adımları, profiller) herkese açık kalır — aksi halde arama motoru boş sayfa görür. */}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <PlatformCard Icon={Windows} label="Windows" os={CLIENT.downloads.windows.os} target="windows" ready={CLIENT.downloads.windows.ready} version={CLIENT.downloads.windows.version} sizeMB={CLIENT.downloads.windows.sizeMB} primary />
            <PlatformCard Icon={Android} label="Android" os={CLIENT.downloads.android.os} target="android" ready={CLIENT.downloads.android.ready} version={CLIENT.downloads.android.version} />
            <PlatformCard Icon={Linux} label="Linux" os={CLIENT.downloads.linux.os} target="linux" ready={CLIENT.downloads.linux.ready} altTarget={CLIENT.downloads.linux.appImageReady ? 'linux-appimage' : undefined} altLabel={t('indirme.appImage')} alt2Target={CLIENT.downloads.linux.rpmReady ? 'linux-rpm' : undefined} alt2Label=".rpm (Fedora / RHEL)" version={CLIENT.downloads.linux.version} />
            <PlatformCard Icon={Apple} label="macOS" os={CLIENT.downloads.macos.os} target="macos" ready={CLIENT.downloads.macos.ready} version={CLIENT.downloads.macos.version} />
          </div>
          {/* Kullanım sayacı DÜĞMELERDEN SONRA (Y767 madde 4): asıl işin önüne geçmez, yeri baştan ayrılıdır. */}
          <DownloadStats />
        </div>
      </section>

      {/* Kurulum adımları + gereksinimler */}
      <section className="bolum bolum-derin">
        <div className="mx-auto grid max-w-6xl items-start gap-12 px-5 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div>
            <h2>{t('ana.kurulum.baslik')}</h2>
            <ol className="mt-7 border-b border-border">
              {LAUNCHER_STEPS.map((s) => (
                <li key={s.step} className="border-t border-border py-4">
                  <h3>{s.title}</h3>
                  <p className="mt-1 text-muted">{s.desc}</p>
                </li>
              ))}
            </ol>
          </div>
          <Levha baslik={t('indirme.gereksinim.baslik')} satirlar={gereksinimler} />
        </div>
      </section>

      {/* Kurulumda profil seçimi (client içinde) */}
      <section className="bolum">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <h2>{t('indirme.profil.baslik')}</h2>
          <p className="mt-4 max-w-2xl text-muted">{t('indirme.profil.aciklama')}</p>
          <div className="mt-9 grid gap-x-10 gap-y-8 md:grid-cols-3">
            {MODULES.map((m) => (
              <div key={m.id} className="border-t-2 border-border-strong pt-4">
                <h3>{m.name}</h3>
                <p className="mt-2 text-muted">{m.tagline}</p>
                <p className="mt-3">
                  {t('indirme.profil.indirmeBoyutu', { gb: m.sizeGB.toFixed(1) })} ·{' '}
                  <span className="font-bold text-primary">
                    {FREE_MODE ? t('indirme.profil.ucretsiz') : m.included ? t('ana.dahil') : t('ana.ekAylik', { addonMonthly: m.addonMonthly })}
                  </span>
                </p>
              </div>
            ))}
          </div>
          <p className="mt-7 text-base text-muted">
            {FREE_MODE ? (
              <>{t('indirme.profil.testOnce')}<span className="font-bold text-fg">{t('indirme.profil.testVurgu')}</span>{t('indirme.profil.testSonra')}</>
            ) : (
              <>{t('indirme.profil.planOnce')}{' '}
              <a href="/pricing" className="text-fg underline underline-offset-4">{t('ortak.nav.fiyatlandirma')}</a>{t('indirme.profil.planSonra')}</>
            )}
          </p>
        </div>
      </section>
    </>
  )
}
