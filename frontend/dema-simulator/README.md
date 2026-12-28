# DEMA Terapi Simülatörü — tanıtım / eğitim aracı

Manyetik alanın dokudaki etkisini fikir verecek biçimde canlandıran tek sayfalık bir React + Vite uygulaması: solda bobin, alan
çizgileri ve deri / yağ dokusu / kas kesiti, sağda ayarlar (frekans, yoğunluk, animasyon). Renkleri ve ölçüleri uygulamanınkiyle
aynıdır; yazı tipi pakettedir (`src/fonts/`), sayfa internete bağlanmaz. **Tanıtım/eğitim amaçlıdır, cihaz davranışını temsil
etmez** (sahip kararı A-37): cihaza bağlanmaz, bobin sürmez, ölçüm göstermez. Dayanaksız uyumluluk iddiası ve fiziksel
modeli olmayan alan göstergesi D1.91'de kaldırıldı. Dizin CANLI — silinmez (D5.36 kapısı:
[`tools/ci/tests/test_silinecek_sanilan_dizinler_CANLI.py`](../../tools/ci/tests/test_silinecek_sanilan_dizinler_CANLI.py)).

> Bu dosya eskiden Google AI Studio şablonunun İngilizce README'siydi (yerelde çalıştırma + Gemini API anahtarı
> talimatı). Simülatörün kaynağı Gemini'yi ÇAĞIRMAZ (`src/` içinde `@google/genai` / `GEMINI_API_KEY` kullanımı yok);
> çalıştırmak için anahtar GEREKMEZ. Şablon artığı `vite.config.ts` `GEMINI_API_KEY` tanımı, AI Studio HMR anahtarı ve
> `.env.example` kaldırıldı (Y211 · S-D67.8). Kullanılmayan `@google/genai` paket kaydı da `package.json` ve kilit dosyasından
> kaldırıldı (YH-A2, 2026-11-16, `npm uninstall @google/genai`).

## Üründe nerede

- **Derleme:** kurulum paketi hazırlanırken [`tools/build/build_installer.ps1`](../../tools/build/build_installer.ps1) "Adım 4.6"
  bu dizinde `npm ci` → `npm run lint` (tip denetimi) → `npm run build` koşar; çıktı `dist/` (depoda TAKİPSİZ, `.gitignore`).
- **Paketleme:** [`tools/build/PEMF_Backend_onedir.spec`](../../tools/build/PEMF_Backend_onedir.spec) `dist/`i gömmeden önce
  [`tools/build/dema_iddia_denetimi.py`](../../tools/build/dema_iddia_denetimi.py) ile denetler; A-37 ile çelişen bayat bir
  `dist` derlemeyi DURDURUR (yeniden `npm run build`).
- **Sunum:** backend `dist/`i `/simulator` yolundan sunar (`backend/server/src/pemf_backend/api/api_server.py`, "DEMA Simülatörü host etme");
  arayüzün DEMA ekranı (`frontend/ui/src/screens/DemaSimulatorScreen.tsx`) onu `/simulator/index.html?dil=…` ile çerçevede açar.

## Dil

Metinler `src/i18n/tr.json` ve `src/i18n/en.json`'da (i18next YOK; `src/i18n/index.ts`). Sayfa dili `?dil=tr|en`, yoksa
tarayıcı dili; İngilizce bayrağı (`src/i18n/bayrak.ts`) kapalıyken her durumda Türkçe. Yeni metin iki dilde eklenir.

## Geliştirme

Önkoşul: Node.js.

```bash
npm install
npm run dev      # Vite geliştirme sunucusu (:3000)
npm run lint     # tsc --noEmit
npm run build    # dist/ — ürüne giren çıktı
```

## Kapılar

- [`frontend/ui/tests/test_D191_dema_simulator_A37_tanitim_etiketi_iddiasiz.py`](../../frontend/ui/tests/test_D191_dema_simulator_A37_tanitim_etiketi_iddiasiz.py) — etiket ve iddiasız kaynak; bayat `dist` derlemeyi durdurur.
- [`tools/i18n/tests/test_i18n_dema_altyapi.py`](../../tools/i18n/tests/test_i18n_dema_altyapi.py), [`frontend/ui/tests/test_dema_iletileri_P1.py`](../../frontend/ui/tests/test_dema_iletileri_P1.py) — dil altyapısı ve katalog.
- [`frontend/ui/tests/test_dema_README_GERCEGI_anlatir_L1_7_7.py`](../../frontend/ui/tests/test_dema_README_GERCEGI_anlatir_L1_7_7.py) — bu belge.
