# Kaynak: PEMF / DEMA Studio

- **Depo:** <https://github.com/cellular1973-ai/pemf-dema-studio>
- **Sürüm:** `92e35766c5e225441c8f6dcfff5113229ef33ec6` (`main`, 2026-12-28)
- **Yazar ve lisans:** Adnan Kaya, MIT. Lisans metni [`upstream/LICENSE`](upstream/LICENSE), pakette `/simulator/LICENSE`.
- **Hazır voksel örneği:** SPARC CatSpine3, Liang ve ark. (2025), CC BY 4.0. Tam künye
  [`upstream/model/sparc/README.md`](upstream/model/sparc/README.md) ve [`docs/licenses/THIRD_PARTY_LICENSES.md`](../../docs/licenses/THIRD_PARTY_LICENSES.md).

`upstream/` altındaki dosyalar kaynak depodaki hâlleridir ve ELLE DEĞİŞTİRİLMEZ. Derleme her dosyayı `upstream/SHA256SUMS` ile karşılaştırır,
fark bulursa durur.

## Neler alındı

| Kaynak depo | Burada | Pakette |
|---|---|---|
| `web/` (tümü) | `upstream/web/` | `dist/` kökü |
| `model/{cabinet,cat-sphinx,geometry,reference}.json` | `upstream/model/` | `dist/data/` |
| `model/sparc/` | `upstream/model/sparc/` | `dist/model/CatSpine3_predicted.nii.gz` |
| `tests/{coil-field,field-puzzle,nifti}.test.mjs` | `upstream/tests/` | — (`npm test` koşar) |
| `LICENSE`, `README.md` | `upstream/` | `dist/LICENSE` |

Kaynak deponun Python sunucusu, Elmer betikleri ve masaüstü başlatıcısı alınmadı: sayfayı bizim sunucu sunar, Elmer hesabını
`/api/simulation/…` uçları yapar.

## Nerede ne değişir

- `tools/patches.ts`: hocanın dosyasında değişen HER yer. Yama aradığı metni tam bir kez bulamazsa derleme durur.
- `src/i18n/upstream.json`: hocanın ekran metinleri iki dilde. Sözlükte olmayan metin derlemeyi durdurur.
- `tools/theme.ts`: hocanın renklerinin programdaki karşılığı. Karşılığı olmayan renk derlemeyi durdurur.
- `src/links.json`: sayfada kalan dış adresler. Uygulama yalnız bu adresleri açar; sayfayla uyuşmazsa derleme durur.
- `src/`: bizim eklerimiz (uygulama kanalı, canlı seans, Elmer, alan kaynağı, kendi kedinizin ölçüsü) ve sayfa düzeni. Başlangıç sayfası (`src/home.ts`) hocanın tanıtım
  bölümünün yerine geçer; öteki sayfalarda öğeler hocanındır, yalnız yerleri değişir (`src/layout.ts`). Kullanılan kimlikler `EXPECTED_IDS`'tedir.

## Yeni sürüm nasıl alınır

1. Kaynak depoyu boş bir dizine indirin ve almak istediğiniz sürümün tam kimliğini (SHA) not edin. Depoya bir şey gönderilmez.
2. Yukarıdaki tablodaki dosyaları `upstream/` altına kopyalayın. Satır sonlarına dokunmayın.
3. `upstream/` içinde özet listesini yeniden yazın:
   `find . -type f ! -name SHA256SUMS | sort | sed 's|^\./||' | xargs sha256sum -b > SHA256SUMS`
4. Bu dosyadaki sürümü değiştirin.
5. `npm run build` koşun ve durduğu yere göre ilerleyin:
   - «Yama tutmadı»: `tools/patches.ts` içindeki yamayı yeni metne göre yazın ya da artık gerekmiyorsa silin.
   - «Çevirisi olmayan metin»: `src/i18n/upstream.json` → `texts` altına İngilizcesini ekleyin. Ekrana yazılmayan teknik adsa `neutral`
     listesine koyun.
   - «Programda karşılığı olmayan renk»: `tools/theme.ts` → `COLOURS` altına karşılığını, resim ya da veri rengiyse `KEPT` altına kendisini yazın.
   - «Uyarlama katmanının beklediği satır yok: index.html — id=…»: öğenin yeni kimliğini `src/`'de ve `EXPECTED_IDS`'te değiştirin.
   - «Dış bağlantı listesi uyuşmuyor»: bilimsel kaynak ya da lisans bağlantısıysa `src/links.json`'a ve uygulamadaki eşine ekleyin; ileti,
     paylaşım ya da depo bağlantısıysa yamayla kaldırın.
6. `npm run lint` ve `npm test` koşun (`tests/layout.test.ts` hocanın sayfasına eklenen yeni düğme hiçbir sayfaya konmadıysa durur), sonra sayfaya bilgisayarda ve telefonda bakın.
