# frontend/ui/ — Mobil + Web Uygulama Kaynağı (React Native / Expo) · **ANA KAYNAK**

Uygulamanın **tek yetkili kaynağıdır**. Buradan **iki** çıktı üretilir:
1. **Android APK / iOS IPA** (mobil uygulama),
2. **Web bundle** (`expo export --platform web` → `frontend/ui/dist`) — backend'in `localhost:8000/` kökünden servis ettiği React arayüz.

> `package.json` adı: **`pemf-responsive-frontend`**. Expo `~58`, React Native `0.88.2`, React `19`, expo-router.
> Tek kod tabanı → **Web + Android + iOS**. Üç profil (Evcil Hayvan Sahibi · Veteriner · Araştırma) UI'yi role göre uyarlar.

> ⚠️ **Burayı düzenle.** Arayüzün tek kaynağı bu klasör; `npm run export:web` çıktısı `frontend/ui/dist`'te kalır, spec ve kaynaktan koşan backend onu okur (eski kök ayna C6'da kalktı, 2026-12-26).
>
> **Tek depo (2026-08-18):** `frontend/ui/` artık `mert61-python/pemf` içinde izleniyor (eski ayrı
> `pemf-frontend` deposu silindi; 46 commit'lik eski geçmişi bu depoda YOK — yalnız geliştirme makinesinde
> gitignore'lu `frontend/ui/.git.arsiv-20260818-1647/` dizininde durur; ayrı bir git bundle'ı alınmadı).
> CI: kök [`.github/workflows/frontend.yml`](../../.github/workflows/frontend.yml) (yol filtreli).

---

## Dizin yapısı (`src/`)

| Yol | İçerik |
|---|---|
| `src/PemfApp.tsx` | Kök uygulama bileşeni |
| `src/screens/` | 13 ekran: Auth, Welcome, Dashboard (Ana Ekran — B2 iş kartları `src/components/domain/HomeCards.tsx`), Control, Patient, SensorMonitor, TreatmentHistory, KpiDashboard, Settings, AiHub, AiHistory, DemaSimulator, Gecmis (Geçmiş kabuğu: Seanslar + Yapay zekâ sekmeleri; içerik TreatmentHistory / AiHistory) |
| `src/services/` | Backend/bulut istemcileri: `apiClient.ts`, `authApi.ts`, `supabaseAuth.ts`, `desktopSession.ts` (masaüstü client→app oturum devri; çift giriş yok), `wsClient.ts`, `discovery.ts` (mDNS), `deviceRegistry.ts`, `deviceData.ts` (başka cihaza geçince öncekinin hastası ve listeleri bırakılır), `installedProfiles.ts`, `therapyLimits.ts`, `updates.ts`, `config.ts` |
| `src/components/` | `ui/` · `domain/` · `ai/` · `notice/` · `visual/` |
| `src/tutorial/` | Tanıtım (öğretici) kipi: adım motoru, web'de ekran karartması, telefon uygulamasında düğmenin çevresinde halka, örnek kart, kayıt — cihazı sürmez |
| `src/context/` | React context'leri: Access (klinik modülleri ve rol, 2.4.5) · AppNav · Auth · Entitlement · LiveData · Operator · ShellLayout · UserMode *(tekil `context/`, `contexts/` değil)* |
| `src/hooks/`, `src/config/`, `src/theme/`, `src/types/`, `src/utils/` | Hook'lar, yapılandırma, tema (premium tasarım token'ları), tipler, yardımcılar |
| `app/` | expo-router girişi (`_layout.tsx`, `index.tsx`) |
| `android/` | **Tam native Android projesi** — APK build kökü (`build.gradle`, `gradlew`, `app/`) |
| `modules/` | Yerel Android modülleri: `apk-installer` (uygulama içi güncelleme kurulumu) · `session-watch` (seans sürerken telefon kilitliyken de haber; ayar kapalı gelir) · `file-opener` (indirilen PDF'i telefonun görüntüleyicisinde açar). Değişince APK yeniden derlenir |
| `babel.config.js` | Derleme kuralı: ekranlarda yazılan `accessibilityState` web'de `aria-*` olur (`src/utils/ariaState.ts`); elle `aria-*` yazılmaz |
| `scripts/export-web.js` | Web çıktısını derlemeye özel boş önbellekle alır (ortak Metro önbelleği `app.json` değişikliğini görmez, eski sürümü gömer) |
| `scripts/postexport-web.js` | `export:web` sonrası web bundle'ı backend'e uygun hale getirir |

## Komutlar (geliştirme)

```bash
npm ci --legacy-peer-deps   # bağımlılıklar, yalnız kilitten (myenv/embedded ile ilgisi yok — bu Node tarafı)
npm run web                 # Expo web dev server (:3001)
npm run export:web          # web bundle üret → frontend/ui/dist  (boş önbellek + postexport-web.js; çıplak `expo export` KULLANMAYIN)
npm run android / ios       # cihaz/emülatör
npm test / lint / typecheck # jest · eslint · tsc
```

## Build & yayın (özet — tam reçete [`../../docs/BUILD.md`](../../docs/BUILD.md))

| Çıktı | Nasıl | Sonuç |
|---|---|---|
| **APK** | `.\tools\build\build_apk.ps1` (guii kökünden; betik: [`../../tools/build/build_apk.ps1`](../../tools/build/build_apk.ps1)) | `assets\release\PEMF_Vet_Mobil.apk` |
| **iOS IPA (App Store / TestFlight)** | `npx eas build -p ios --profile production` (EAS bulut) | expo.dev → `.ipa` |
| **iOS deneme (TestFlight'sız)** | `npx eas device:create` (iPhone'u kaydet) → `npx eas build -p ios --profile preview` (EAS bulut) | expo.dev kurulum bağlantısı; yalnız kayıtlı iPhone'lara kurulur |
| **Web UI** | `npm run export:web` → `frontend\ui\dist` → kurulu uygulamada denemek için `robocopy /MIR` ile `_internal\frontend\dist` | Backend `/` kökünden servis eder |

## ⚠️ Dikkat

- **Sürüm:** `frontend/ui/app.json`'daki sürüm/`androidVersionCode` **elle değil** — [`tools/version/versions.json`](../../tools/version/versions.json) tek-kaynağından `tools/build/sync_versions.ps1` yazar. `androidVersionCode` her yayında artmalı (Play Store şartı, geri alınamaz).
- **`gradlew clean` YAPMA** → `react-native-async-storage` codegen bozulur. `build_apk.ps1` zaten clean yapmaz.
- **APK MAX_PATH:** guii derin bir yolda → ninja/CMake ANSI-260 sınırını aşar. `build_apk.ps1` kaynağı kısa köke (`C:\pb`) aynalayıp orada derleyerek çözer (`LongPathsEnabled` tek başına yetmez).
- **Web değişikliği** yalnız burada export edilir; `npm run export:web` yeniden koşmadıkça backend eski `frontend/ui/dist`'i sunar.

---
İlgili: [proje geneli](../../.github/README.md) · [mimari](../../docs/ARCHITECTURE.md) · [build rehberi](../../docs/BUILD.md)
