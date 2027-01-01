# Simülasyon sekmesi — PEMF / DEMA Studio

Uygulamanın Simülasyon sekmesinde açılan sayfa: Adnan Kaya'nın [PEMF / DEMA Studio](UPSTREAM.md) uygulaması (MIT) ve onu ürüne bağlayan
uyarlama katmanımız (sahip kararı Y812). Kabinin ve yedi bobinin 3B sahnesi (standart kediyle ya da kendi kedinizin ölçüsüyle), senaryo
karşılaştırma, hazır örnekler, voksel anatomi, tek bobinin Elmer hesabı, kedi oyunu ve bulmaca buradadır.

**Hesaplanmış değerlerdir, cihaz ölçümü değildir. Seans ayarı önermez.** Bu cümle her görünümde durur. Sayfa cihaza komut gönderemez, hasta
bilgisi almaz, internete bağlanmaz. Dizin CANLI — silinmez (D5.36 kapısı:
[`tools/ci/tests/test_dirs_thought_deletable_alive.py`](../../tools/ci/tests/test_dirs_thought_deletable_alive.py)).

## Dizin

| Yer | İçerik |
|---|---|
| `upstream/` | hocanın dosyaları, DEĞİŞTİRİLMEZ (`SHA256SUMS` ile denetlenir) — kaynak, sürüm ve yenileme: [`UPSTREAM.md`](UPSTREAM.md) |
| `tools/patches.ts` | hocanın dosyasında değişen her yer; tutmayan yama derlemeyi durdurur |
| `tools/theme.ts` | hocanın renkleri → programın renkleri; karşılığı olmayan renk derlemeyi durdurur |
| `tools/studio-plugin.ts` | `upstream/` + yamalar + sözlük + renkler + `src/` → `dist/` |
| `src/` | sayfaların düzeni (aşağıda), uygulama kanalı, canlı seans, Elmer bölümü, alan kaynağı, yazı tipi, iki dilin metinleri |
| `src/coil-map.json` | cihazın bobin numarası → sahnedeki bobin, yönü ve ölçüm kazancı (kanıt: [`test_studio_coil_map.py`](../ui/tests/test_studio_coil_map.py), kayıtlı tezgâh ölçümleriyle [`test_studio_gain_bench.py`](../ui/tests/test_studio_gain_bench.py)) |
| `src/drive-curve.json` | AI Pro'nun kabinde ölçülmüş doluluk → tepe akım eğrisi (canlı seans) |
| `unit-fields/` | yedi bobinin standart kedi içindeki \|E\| alanı (ikili dosya ve okuyucusu; ayrı iş parçacığında açılır, `src/unit-fields-worker.ts`) ve ölçüsü yazılan kedinin hazır ağı (`cat-mesh.npz`, sunucu okur); yoksa \|E\| seçilemez. \|B\| her durumda hocanın formülünden gelir. Yöntem, doğrulama ve sınırlar: [`unit-fields/README.md`](unit-fields/README.md) |
| `tests/` | `npm test` (hocanın testleri de koşar) |

## Sayfalar

Hocanın öğeleri ve hesapları durur, yerleri bizimdir (Y845): `src/layout.ts` onları sayfalara dağıtır, `src/views.ts` geçişi yönetir.

| Sayfa | Ne yapar | Kod |
|---|---|---|
| Başlangıç | sekmenin ne işe yaradığı, en sık dört iş, kayıtlı çalışmalar, hazır örnekler | `src/home.ts` |
| Canlı seans | cihazın o anki bobin ayarı sahnede; seans sürerken sayfa bununla açılır | `src/live-panel.ts` |
| Kabinde dene | bobin düğmeleri, yatış yeri, sonuç cümlesi, «önce / şimdi», geri alma, iki ayarın karşılaştırması; akım ve faz kapalı «İleri ayarlar»da | `src/cabin.ts`, `src/cabin-model.ts` |
| Kedimin ölçüsü | kabin sayfasının kendisi, seçili kedi sizin ölçünüzde: omuz–sağrı, kilo, isteğe bağlı sırt yüksekliği. Karşılaştırma, canlı seans, geri alma ve kayıt aynı kediyi kullanır | `src/cat-panel.ts`, `src/own-cat.ts` (ölçü → biçim → kabindeki yer), `src/scene-cats.ts`, `src/own-fields.ts` (\|E\| hesabı), `src/cat-text.ts` |
| Omurga kesitleri | doku kesitleri ve BT dosyası | `src/slice-frame.ts` |
| Kedi oyunu | hocanın oyunu ve bulmacası | — |
| Tek bobinin alan haritası | başlangıçta kapalı «İleri» bölümünden: hocanın tek bobinli Elmer hesabı (kabin değildir) | `src/layout.ts`, `src/elmer-panel.ts`, `src/map-state.ts` |

Sayfa kendi içinde kaymaz: boyunu bildirir, uygulamanın tek sayfası kayar (`src/frame.ts`). Bu yüzden stilde `vh` kullanılmaz.

## Değerler nereden gelir

Hocanın formülü ideal bobini hesaplar. Kabindeki yedi bobinin \|B\| ve \|E\| değeri, bobin başına AI Pro'nun ölçüm kazancıyla çarpılır (sahip
kararı Y816); canlı seansta, elle ayarda ve hazır örneklerde aynı kural geçerlidir. Kazancın amper ölçeği AI Pro'nun akım eğrisininkidir, akım
algılayıcısının okuması değildir. Kabinde ölçülmemiş bobinler (SP-FT-180, CW-FT-50, Elmer bölümünde tarif edilen tek bobin) ve bulmaca ideal
hesap olarak kalır; ekran bunu yazar. Kalibrasyon değişirse iki tablo da yenilenir: testler ürünün kalibrasyonundan yeniden hesaplar ve
ayrılığı KIRMIZI gösterir. Örnek kartlarındaki mT sayıları `src/i18n/upstream.json`'dadır, `tests/examples.test.ts` denetler.

## Kendi kedinizin ölçüsü

Sahnenin kedisi standart kedidir; ölçü yazılınca o kedi biçimlendirilir (Y848). Baş ve ön bacaklar boyla, gövde kilo ve sırt yüksekliğiyle büyür, karın
aynı düzlemde kalır; standart ölçü (30 cm, 4 kg, 14,6 cm) standart kedinin kendisidir. \|B\| yeni noktalarda sayfada hesaplanır. \|E\| standart dosyadan
oranlanmaz: `POST /api/simulation/own-cat-runs` paketteki ağı biçimlendirip yeniden çözer (birkaç saniye; Elmer istemez), sonuç aynı dosya biçimiyle gelir.
Doğrulanan aralığın dışındaki ölçüde ve bobine ya da kafese değen kedide sahne ve sayı gösterilmez, nedeni yazar. Kayıt dosyası ölçüyü `cat` alanında
taşır (`{"length": 28, "weight": 3.4}`); bu alanı olmayan eski dosyalar standart kediyle açılır.

## Üründe nerede

- **Derleme:** kurulum paketi hazırlanırken [`tools/build/build_installer.ps1`](../../tools/build/build_installer.ps1) "Adım 4.6"
  bu dizinde `npm ci` → `npm run lint` (tip denetimi) → `npm run build` koşar; çıktı `dist/` (depoda TAKİPSİZ, `.gitignore`).
- **Paketleme:** [`tools/build/PEMF_Backend_onedir.spec`](../../tools/build/PEMF_Backend_onedir.spec) `dist/`i gömmeden önce
  [`tools/build/dema_claim_check.py`](../../tools/build/dema_claim_check.py) ile denetler; dayanaksız iddia taşıyan ya da zorunlu cümlesi
  eksik bayat bir `dist` derlemeyi DURDURUR (yeniden `npm run build`).
- **Sunum:** backend `dist/`i `/simulator` yolundan sunar (`backend/server/src/pemf_backend/api/api_server.py`, "DEMA Simülatörü host etme").
  Yanıt kendi içerik güvenlik politikasını taşır: sayfa yalıtılmış çerçevede (opak köken) koşar, uygulamanın depolarına, kimlik anahtarına ve
  `/api`, `/ws` uçlarına erişemez. Arayüzün Simülasyon ekranı (`frontend/ui/src/screens/DemaSimulatorScreen.tsx`) onu
  `/simulator/index.html?dil=…` ile açar.

## Uygulamayla konuşma

Ekran sayfaya bir kez bir kanal portu verir (`pemf.ikiz.kanal`); bütün iletiler o porttan geçer. Sayfa → uygulama iletileri adı belli birkaç
iştir (Elmer durumu / indirme / hesap, ölçülü kedinin elektrik alanı, dosya kaydetme, bilimsel kaynağı açma, son çalışmaları saklama, sayfa boyu, gösterilecek bölüm ve geri tuşu); uygulama her
birini kendi tarafında denetler (`frontend/ui/src/services/studioBridge.ts`). Uygulama → sayfa: bobinlerin o anki ayarı (`pemf.ikiz.durum`)
ve sensör okuması (`pemf.ikiz.sensor`), isteklerin yanıtı (`pemf.studio.yanit`), geri tuşu (`pemf.studio.geri`). Cihaza komut taşıyan ileti YOKTUR.

## Dil

Sayfa dili `?dil=tr|en`, yoksa tarayıcı dili; İngilizce bayrağı (`src/i18n/flag.ts`) kapalıyken her durumda Türkçe. Kendi metinlerimiz
`src/i18n/tr.json` ve `en.json`'da, hocanın metinleri `src/i18n/upstream.json`'da (i18next YOK). Sözlükte olmayan metin derlemeyi durdurur.

## Geliştirme

Önkoşul: Node.js 22 ya da üstü.

```bash
npm ci
npm run lint     # tsc --noEmit
npm test         # uyarlama testleri + hocanın testleri; tek dosya: npm test -- live
npm run build    # dist/ — ürüne giren çıktı
npm run preview  # dist/i yerelde açar (uygulama kanalı olmadan: canlı seans, Elmer ve ölçülü kedinin |E|'si çalışmaz)
```

## Kapılar

- [`frontend/ui/tests/test_D191_dema_simulator_A37_promo_label_no_claim.py`](../../frontend/ui/tests/test_D191_dema_simulator_A37_promo_label_no_claim.py) — zorunlu cümle ve iddiasız kaynak; bayat `dist` derlemeyi durdurur.
- [`frontend/ui/tests/test_studio_adapter_suite.py`](../../frontend/ui/tests/test_studio_adapter_suite.py) — bu dizinin `npm test` koşusu.
- [`tools/i18n/tests/test_i18n_dema_infra.py`](../../tools/i18n/tests/test_i18n_dema_infra.py), [`frontend/ui/tests/test_dema_messages_P1.py`](../../frontend/ui/tests/test_dema_messages_P1.py) — dil altyapısı ve metinler.
- [`frontend/ui/tests/test_dema_README_tells_truth_L1_7_7.py`](../../frontend/ui/tests/test_dema_README_tells_truth_L1_7_7.py) — bu belge.
