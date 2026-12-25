# apps/ui/ — Mobil + Web Uygulama Kaynağı (React Native / Expo) · **ANA KAYNAK**

Uygulamanın **tek yetkili kaynağıdır**. Buradan **iki** çıktı üretilir:
1. **Android APK / iOS IPA** (mobil uygulama),
2. **Web bundle** (`expo export --platform web` → `apps/ui/dist`) — backend'in `localhost:8000/` kökünden servis ettiği React arayüz.

> `package.json` adı: **`pemf-responsive-frontend`**. Expo `~56`, React Native `^0.85.3`, React `19`, expo-router.
> Tek kod tabanı → **Web + Android + iOS**. Üç profil (Evcil Hayvan Sahibi · Veteriner · Araştırma) UI'yi role göre uyarlar.

> ⚠️ **Burayı düzenle.** Depo kökündeki `../../frontend/` artık kaynak KOPYASI DEĞİL, yalnız `dist/` (yayınlanan web bundle) tutar; `npm run export:web` çıktısı oraya aynalanır ve backend `/` kökünden onu servis eder.
>
> **Tek depo (2026-08-18):** `apps/ui/` artık `mert61-python/pemf` içinde izleniyor (eski ayrı
> `pemf-frontend` deposu silindi; 46 commit'lik eski geçmişi bu depoda YOK — yalnız geliştirme makinesinde
> gitignore'lu `apps/ui/.git.arsiv-20260818-1647/` dizininde durur; ayrı bir git bundle'ı alınmadı).
> CI: kök [`.github/workflows/frontend.yml`](../../.github/workflows/frontend.yml) (yol filtreli).

---

## Dizin yapısı (`src/`)

| Yol | İçerik |
|---|---|
| `src/PemfApp.tsx` | Kök uygulama bileşeni |
| `src/screens/` | 13 ekran: Auth, Welcome, Dashboard (Ana Ekran — B2 iş kartları `src/components/domain/AnaEkranKartlari.tsx`), Control, Patient, SensorMonitor, TreatmentHistory, KpiDashboard, Settings, AiHub, AiHistory, DemaSimulator, Gecmis (Geçmiş kabuğu: Seanslar + Yapay zekâ sekmeleri; içerik TreatmentHistory / AiHistory) |
| `src/services/` | Backend/bulut istemcileri: `apiClient.ts`, `authApi.ts`, `supabaseAuth.ts`, `desktopSession.ts` (masaüstü client→app oturum devri; çift giriş yok), `wsClient.ts`, `discovery.ts` (mDNS), `deviceRegistry.ts`, `installedProfiles.ts`, `therapyLimits.ts`, `updates.ts`, `config.ts` |
| `src/components/` | `ui/` · `domain/` · `visual/` + `UpgradeModal.tsx` |
| `src/ogretici/` | Tanıtım (öğretici) kipi: adım motoru, ekran karartması, örnek kart, kayıt — cihazı sürmez |
| `src/context/` | React context'leri: AppNav · Auth · Entitlement · LiveData · Operator · ShellLayout · UserMode *(tekil `context/`, `contexts/` değil)* |
| `src/hooks/`, `src/config/`, `src/theme/`, `src/types/`, `src/utils/` | Hook'lar, yapılandırma, tema (premium tasarım token'ları), tipler, yardımcılar |
| `app/` | expo-router girişi (`_layout.tsx`, `index.tsx`) |
| `android/` | **Tam native Android projesi** — APK build kökü (`build.gradle`, `gradlew`, `app/`) |
| `scripts/postexport-web.js` | `export:web` sonrası web bundle'ı backend'e uygun hale getirir |

## Komutlar (geliştirme)

```bash
npm install                 # bağımlılıklar (myenv/embedded ile ilgisi yok — bu Node tarafı)
npm run web                 # Expo web dev server (:3001)
npm run export:web          # web bundle üret → apps/ui/dist  (postexport-web.js dahil)
npm run android / ios       # cihaz/emülatör
npm test / lint / typecheck # jest · eslint · tsc
```

## Build & yayın (özet — tam reçete [`../../BUILD.md`](../../BUILD.md))

| Çıktı | Nasıl | Sonuç |
|---|---|---|
| **APK** | `.\build_tools\build_apk.ps1` (guii kökünden; betik: [`../../build_tools/build_apk.ps1`](../../build_tools/build_apk.ps1)) | `release_assets\PEMF_Vet_Mobil.apk` |
| **iOS IPA** | `npx eas build -p ios --profile production` (EAS bulut) | expo.dev → `.ipa` |
| **Web UI** | `npm run export:web` → `apps\ui\dist` → `robocopy /MIR` ile `..\..\frontend\dist` + kurulu `_internal\frontend\dist` | Backend `/` kökünden servis eder |

## ⚠️ Dikkat

- **Sürüm:** `apps/ui/app.json`'daki sürüm/`androidVersionCode` **elle değil** — kök [`../../versions.json`](../../versions.json) tek-kaynağından `build_tools/sync_versions.ps1` yazar. `androidVersionCode` her yayında artmalı (Play Store şartı, geri alınamaz).
- **`gradlew clean` YAPMA** → `react-native-async-storage` codegen bozulur. `build_apk.ps1` zaten clean yapmaz.
- **APK MAX_PATH:** guii derin bir yolda → ninja/CMake ANSI-260 sınırını aşar. `build_apk.ps1` kaynağı kısa köke (`C:\pb`) aynalayıp orada derleyerek çözer (`LongPathsEnabled` tek başına yetmez).
- **Web değişikliği** yalnız burada export edilir; `frontend/dist`'e aynalanmadıkça backend eski UI'yi sunar.

---
İlgili: [proje geneli](../../README.md) · [mimari](../../docs/ARCHITECTURE.md) · [build rehberi](../../BUILD.md) · frontend/ (canlı mirror)
