# PEMF Vet — Web Sitesi (Vercel)

Veteriner **PEMF Vet Client** için indirme/tanıtım sitesi. Vite + React + TypeScript + Tailwind v4.
Kullanıcı buradan **client’ı (Windows kurulum dosyası ~287 MB — NSIS launcher + gömülü WebView2 çevrimdışı kurucusu; tek kaynak
`assets/release/manifest.json` `launcher.size`)** indirir; asıl uygulama ve AI modelleri (seçilen profillere göre ~1,5–5 GB) client içinden iner.

## Ürün modeli (siteyi anlamak için)

**3 katman:** Website (bu proje, Vercel) → **Client/Launcher** (~287 MB Windows kurulum dosyası, indirilir, next-next kurulur; profil seçilir, modeller iner, “Başlat” ile açılır, masaüstü kısayolları) → **Uygulama** (büyük, gömülü; React web arayüzü). Mobil ayrıdır (App/Play Store).

**İki bağımsız eksen:**
- **Kullanım profili = NE kurulur** (Ev Sahibi · Veteriner · Araştırma) — çoklu seçim, **client içinde**; yalnız seçilen AI modelleri iner.
- **Üyelik seviyesi = JETON hakkı** — Başlangıç / Kullandıkça Öde / Pro / **Pro+**. 1 jeton = 1 yapay zekâ analizi; her seviye aylık bir jeton hakkı verir (devretmez), satın alınan jeton süresizdir. (Eski “işlem önceliği / kuyruk / gerçek-zamanlı” çerçevesi sahip kararıyla kaldırıldı — 2026-08-20; tek kaynak `src/config.ts` `JETON`.)

**Fiyat politikası:** Ücretli seviyeler aylık abonelik (jeton hakkı) + isteğe bağlı **Kullandıkça Öde** (aylık ücret yok, yalnız harcanan jeton faturalanır). Ev Sahibi + Veteriner profili seviyeye **dahil**; **Araştırma** ağır olduğu için **+₺390/ay eklenti**. ⚠️ Satış şu an **kapalı** (`FREE_MODE = true`): tüm profiller ücretsiz/indirilebilir, ücret etiketleri gizli — iyzico canlıya geçince `false` yapılır.

## Yapı

```
src/
├── config.ts            → TÜM içerik & fiyatlar (tek yerden düzenle)
├── main.tsx / App.tsx   → router + layout (ScrollToTop + ErrorBoundary + AuthProvider)
├── index.css            → Tasarım sistemi (Tailwind v4 @theme: koyu yeşil zemin, sarı vurgu, açık "levha"; Roboto + Roboto Condensed)
├── context/
│   ├── AuthContext.tsx  → Supabase oturumu (React context)
│   └── AuthModal.tsx    → giriş / kayıt / şifre-sıfırlama modali
├── lib/                 → yardımcılar: pageMeta (başlık / açıklama), pageHtml (derlemede sayfa başına HTML), supabase (istemci), checkout, download, token, planPrice, os, usageStats, authErrors, accountSecurity (şifre, hesap silme), adminApi + adminText (yönetim çağrıları ve yazıları)
├── assets/fonts/         → yazı tipi alt kümeleri (WOFF2) + Roboto lisansı — siteden sunulur, dış istek yok
├── components/
│   ├── Icons.tsx        → SVG ikon seti + Logo
│   ├── CabinDrawing.tsx  → ilk ekrandaki kabin çizimi (7 numaralı bobin; ÖLÇÜ / alan değeri KONMAZ — depo herkese açık, Y767)
│   ├── PageParts.tsx → sayfa başı, levha, program görüntüsü (dile göre), "kabin gerekir" notu
│   ├── Header.tsx / Footer.tsx
│   ├── AccountButton.tsx → hesap menüsü (giriş/çıkış, abonelik iptali, jeton bakiyesi)
│   ├── DownloadButtons.tsx / DownloadGate.tsx → indirme butonları + oturum kapısı (indirmeden önce giriş)
│   ├── DownloadStats.tsx → kullanım sayacı (Supabase usage_counts() RPC'si; sayı geç gelse de yeri ayrılıdır)
│   ├── AppScreenshots.tsx → telefon çerçeveli uygulama ekran görüntüsü galerisi
│   ├── ErrorBoundary.tsx → hata sınırı
│   ├── LauncherMock.tsx → başlatıcı önizlemesi (saf CSS)
│   ├── PackageBuilder.tsx → profil seçim + boyut/ücret tahmini
│   └── admin/           → yönetim sayfasının bölümleri (`usePanel.ts`: okuma, değişiklik gönderme, ileti)
└── pages/
    ├── Home.tsx         → kabin çizimi + kabini olan / olmayan + seans ekranı + kurulum adımları + "kurmadan önce bilin"
    ├── Features.tsx     → özellik özeti + program ekranları + telefon galerisi + başlatıcı önizlemesi
    ├── Pricing.tsx      → seviyeler + karşılaştırma tablosu + profiller + eklentiler
    ├── Download.tsx     → Windows / Android kartları + sayaç + kurulum adımları + sistem gereksinimleri + profiller
    ├── Pay.tsx        → iyzico ödeme/abonelik akışı (/odeme)
    ├── Legal.tsx        → yasal belge sayfaları (LEGAL_DOCS'tan üretilir)
    ├── ResetPassword.tsx → şifre sıfırlama (/sifre-sifirla)
    ├── Account.tsx      → «Hesabım» (/hesap)
    ├── Admin.tsx        → yönetim sayfası (/admin; aşağıdaki «Yönetim sayfası»)
    ├── Support.tsx      → SSS (üç küme: `FAQ_KUMELERI`) + iletişim
    └── NotFound.tsx     → 404
api/                     → Vercel serverless (iyzico abonelik + jeton): checkout · callback · webhook · cancel · tokens (+ _lib/iyzico·util, _types)
public/                  → favicon, share.jpg (paylaşım görseli), app-screens/{tr,en} (program görüntüleri), screenshots/ (telefon galerisi)
vercel.json              → SPA rewrite + güvenlik başlıkları (CSP/HSTS) + asset cache
```

## Yönetim sayfası (`/admin`, 2.4.5)

Klinikleri, modülleri, analizleri, kişileri ve rolleri yönetir; son değişiklikleri gösterir. Veri tabanı tarafı `infra/supabase/module_rights.sql`
(kurallar: `backend/server/src/pemf_backend/database/README.md` «Erişim hakları»).

- **Yalnız sistem yöneticisi görür.** Öteki herkes, girişsiz kişi ve SQL canlıya alınmadan önce herkes olağan «Sayfa bulunamadı»yı görür. Adres menüde ve
  `sitemap.xml`'de yoktur, `BILINEN_YOLLAR`'a eklenmez: başlığı ve `noindex` etiketi bilinmeyen adresinkiyle aynıdır. Asıl denetim sunucudadır: her çağrıda yetkiye yeniden bakar.
- Sayfanın kodu ve yazıları ayrı dosyadır, siteyi gezen indirmez (ölçen: `src/__tests__/admin-not-in-main-file.test.ts`). Bu yüzden `admin.*` anahtarını kullanan
  modül `i18n`'i `src/i18n/adminResources.ts`'ten alır. Adresin kendisi (`/admin`) ana dosyada okunabilir; gizli sayılmaz.
- İlk yönetici SQL Editor'den eklenir: `select panel_platform_admin('<e-posta>');`
- Ekranda yalnız sunucudan okunan değer durur; değişiklikten sonra yeniden okunur ve sonuç sunucunun yanıtından yazılır. Yeni düğme `panel.run(...)` ile çağırır.
- Birden çok kişiyi etkileyen değişiklik (kliniği ya da modülü kapatma, kişiyi çıkarma, rolün izni) önce sorar: `ConfirmButton` / `ConfirmBox`.
- Analiz ve modül listesinde `null` = tamamı (sonradan eklenenler de), `[]` = hiçbiri. İkisi ayrı düğmedir.
- SQL'e yeni bir işlev, ret kodu ya da kayıt işlemi eklenirse sayfada karşılığı istenir (`frontend/web/tests/test_admin_page_sql_contract.py`).

## İçeriği düzenleme

Metin/fiyat/link **tamamı `src/config.ts`** içinde:
- `CLIENT` / `DOWNLOAD_HOST` — sürüm, boyut, **indirme kaynağı** (GitHub Releases; `windowsTag` tek kaynak, asset adı etiketten türetilir). **Client’ı (ve app/deps katmanlarını) Vercel’e koymayın**; harici host’ta durmalı.
- `PLANS` — Başlangıç / Kullandıkça Öde / Pro / Pro+ (fiyat + `jetonHakki`). ⚠️ Eski `realtime`/`queue` alanları SİLİNDİ; ayrım artık jeton hakkına dayanır.
- `JETON` — jeton ücretlendirme modeli (plan hakları, işlem maliyeti, ek paketler, kullandıkça-öde). Tek kaynak.
- `MODULES` — Ev Sahibi / Veteriner / Araştırma (boyut + `included`/`addonMonthly`); `RESEARCH_ADDON` araştırma eklenti tarifesi.
- `FREE_MODE` — `true` iken satış kapalı: tüm profiller ücretsiz, ücret etiketleri gizli (iyzico canlıya geçince `false`).
- `COMPANY` — satıcı/şirket kimliği (yasal zorunlu, tek kaynak); `LEGAL_DOCS` — yasal sayfa slug/başlıkları (route + footer + `Legal.tsx` buradan üretilir); `MEDICAL_DISCLAIMER`.
- `NAV`, `ADDONS`, `COMPARE`, `FEATURES`, `LAUNCHER_STEPS`, `PATCH`, `FAQ`, `BRAND`.

## Geliştirme

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc + vite build → dist/
npm run preview    # dist/ önizleme
```

## Site güncelleme / Deploy

**Git bağlı — TEK DEPO (2026-08-18'den beri):** bu klasör `mert61-python/pemf` deposunun
**`frontend/web/` alt dizinidir** (eski ayrı `pemf-vet-web` deposu silindi; 38 commit'lik eski
geçmişi bu depoda YOK — yalnız geliştirme makinesinde gitignore'lu `frontend/web/.git.arsiv-20260818-1647/`
dizininde durur; ayrı bir git bundle'ı henüz alınmadı, A-39 kararı onu ayrı arşive almayı öngörür). Vercel projesi tek depoya bağlı:
**Root Directory = `frontend/web`**, üretim dalı **`production-hardening`** → her push'ta
otomatik production deploy (canlı: https://pemf-vet-web.vercel.app). Vercel Vite'ı otomatik
algılar (Build: `npm run build`, Output: `dist`); `vercel.json` SPA yönlendirmesini halleder.
**Ignored Build Step** ayarlı: siteye dokunmayan commit'ler build tetiklemez (ölçüldü: son 40
commit'in 39'u site dışıydı). CI: kök `.github/workflows/site.yml` (**Node 22 şart** —
Node 20'de supabase-js "yerleşik WebSocket yok" ile düşer).

> ⚠️ **Ignored Build Step SIĞ-KLONA DAYANIKLI olmalı** (2026-08-19'da öğrenildi): Vercel
> repo'yu `--depth=10` ile klonlar. Firmware'e arka arkaya çok commit atınca Vercel'in
> "önceki deploy" olarak hatırladığı sha bu 10-commit penceresinin dışına düştü; komut
> `git diff <sha>` yapınca **`fatal: bad object`** verip deploy'u "Error"a düşürdü (canlı
> site etkilenmedi — Error yayınlanmaz, ama her push'ta hata maili geldi). Komut artık
> önce `git cat-file -e <sha>` ile objeyi test ediyor; yoksa (sığ klon) DERLE tarafına
> düşüyor. Tam komut Vercel projesi ayarlarında (`commandForIgnoringBuildStep`).

### İş akışı — siteyi güncellemek
```bash
# guii kökünden — içerik genellikle frontend/web/src/config.ts (sürüm, fiyat, link…)
git add -A frontend/web
git commit -m "açıklama"
git push                 # → site-ci koşar + Vercel otomatik deploy eder (~1-2 dk)
```
Hepsi bu. Deploy'u izlemek: Vercel panosu → pemf-vet-web → Deployments.

> ⚠️ **ALTIN KURAL — değişikliği HER ZAMAN commit + push et.** Sadece `vercel --prod` (CLI) ile deploy edip commit’lemezsen repo geride kalır → bir sonraki push canlı siteyi **ESKİ koda döndürür**. (Sürüm-etiketi “mayını” tam bu yüzden oluşmuştu: CLI-deploy’lar commit’siz kalınca repo 1.9.5’te takıldı.)

**CLI (yedek — normalde gerekmez):**
```bash
npm i -g vercel
vercel login      # TERMINAL’de device-code + tarayıcıda onay (vercel.com’a web-girişi CLI’yi authlamaz)
vercel --prod     # production’a doğrudan deploy
```
Git bağlı olduğu için CLI’yi yalnız acil bir tek-seferlik durumda kullan; kullanırsan **hemen ardından commit + push** et ki repo geri kalmasın.

Framework preset: **Vite** · Build: `npm run build` · Output dir: `dist`.

## Tasarım sistemi
"Kabin önde" yönü (sahip seçimi, Y767 · 2026-12): koyu yeşil zemin (`--color-bg`), sarı vurgu (`--color-primary`), kurulum bilgisi için açık renkli
"levha" (`.levha`); başlıklar **Roboto Condensed**, metin **Roboto** (alt küme WOFF2, siteden sunulur — dış yazı tipi sunucusu yok), Tailwind v4.
Token'lar `src/index.css` `@theme` içinde; yazı / zemin karşıtlığı ≥ 4,5 (`frontend/web/tests/test_site_appearance_WS1.py` hesaplar).

- **Alan haritası, alan değeri (mT) ve kabin ölçüsü siteye KONMAZ** (depo herkese açık; Y767). Program görüntüsü eklerken `public/app-screens/{tr,en}` ve
  `cabinDrawing.WS1.test.tsx`'teki ad listesi birlikte güncellenir.
- Her program görüntüsü iki ende durur: tam boy `<ad>.webp` ve küçük boy `<ad>-<en>.webp` (800; `session` 960, `session-phone` 300). Tarayıcı `EkranGorseli`'ye
  verilen `sizes`'a göre seçer; görüntünün sayfadaki eni değişirse `sizes` de değişir.
- Her sayfanın statik HTML'i derlemede üretilir (`src/lib/pageHtml.ts` → `dist/<yol>/index.html`): başlık ve açıklama JavaScript'siz de doğrudur.

## vercel.json — güvenlik başlıklarının gerekçesi

> ⚠️ `vercel.json` **yorum kabul etmez**: şemada olmayan `"//"` anahtarı deploy'u
> `Invalid vercel.json - should NOT have additional property "//"` ile düşürür
> (2026-08-06'da bu şekilde patladı). Gerekçe bu yüzden burada tutuluyor.

- **Neden başlık var:** sitede Supabase oturumu `localStorage`'da tutuluyor ve `/odeme`
  sayfası iyzico ödeme formunu `createContextualFragment` ile gömüp script çalıştırıyor.
  Hiçbir başlık yokken sayfa iframe'e alınabiliyordu (ödeme/hesap ekranında clickjacking)
  ve HSTS olmadığı için ilk istek düz HTTP'ye düşürülebiliyordu.
- **CSP:** iyzico ödeme formu kendi script/iframe'ini enjekte eder → `iyzipay.com`
  host'larına izin verilir. `frame-ancestors 'none'` modern tarayıcılarda
  `X-Frame-Options`'ın yerini tutar. `'unsafe-inline'` iyzico formunun gereğidir;
  kaldırılırsa ödeme adımı çalışmaz.

## Kullanım sayacı (2026-08-13; eskiden indirme sayacı)

İndir (`/download`) sayfasındaki sayaç (`DownloadStats.tsx`) Supabase `usage_counts()` RPC'sinden
beslenir (`src/lib/usageStats.ts`; SQL: [`supabase_usage_counter.sql`](../../backend/server/src/pemf_backend/database/supabase_usage_counter.sql)).
Gösterilen iki sayı: e-postası doğrulanmış hesap ("Kayıtlı kullanıcı") ve son 30 günde bağlanan cihaz
("Aktif cihaz (30 gün)"). İkisi farklı şeyi ölçer, toplanmaz; kurulu cihaz TOPLAMI bilerek gösterilmez
(yeniden kurulum yeni cihaz kimliği üretir, toplam şişer).

- Eskiden kaynak GitHub Releases `download_count` idi; o sayı "kaç kişi" değil "kaç indirme"dir
  (oto-güncelleme kurulum dosyasını her sürümde yeniden indirir) — bu yüzden bırakıldı.
- Veri çekilemezse (RPC yok / ağ) bölüm **hiç gösterilmez**; uydurma ya da eski sayı gösterilmez.
- Sayaç tarayıcıdan yalnız Supabase'e bağlanır; GitHub API'sine çağrı YOK. Bu yüzden CSP `connect-src`
  `'self'` + Supabase + iyzico kökenleriyle sınırlıdır — kullanılmayan köken eklenmez
  (kapı: `src/__tests__/csp-connect-origins.D6_28.test.ts`).
