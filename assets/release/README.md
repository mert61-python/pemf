# assets/release/ — Güncelleme-Sunucusu Hazırlık Alanı (manifest + katmanlı paketler)

Launcher / güncelleme-sunucusunun tükettiği **manifest + runtime paketi**. Buradaki dosyalar GitHub
`mert61-python/pemf-update` release'lerine yüklenir.

## İçerik
| Dosya | İçerik |
|---|---|
| `base-app.zip` | **Katmanlı paket — app katmanı** (boyut: `manifest.json` `layers.win-x64.app.size`; ~80 MiB): istemci kodu; her sürümde iner (client ≥1.9.13). [`../../tools/build/make_base_zip.py`](../../tools/build/README.md) çıktısı |
| `base-deps.zip` | **Katmanlı paket — deps katmanı** (boyut: `layers.win-x64.deps.size`; ~1,4 GiB): torch/AI bağımlılıkları + çekirdek `cat_organ` modeli; yalnız bağımlılıklar değişince yenilenir |
| `base.zip` | **TARİHSEL tek-parça runtime** — 1.9.48'den (2026-09-11, sahip kararı) beri **YAYINLANMAZ** (manifest `runtimes` boş, v1 `base` yok; client ≤1.9.12 kuramaz). [`../../tools/build/make_base_zip.py`](../../tools/build/README.md) varsayılan olarak üretmez ve bayat kopyayı siler; yalnız `--monolith` ile üretilir — **yüklemeyin** |
| `home.zip` | `home` profil model paketi (~318 MB) — [`../../tools/build/make_model_zip.py`](../../tools/build/README.md) çıktısı (`vet.zip`/`research.zip` yalnız yayında tutulur) |
| `manifest.json` | Şema v2 (+ v1 geriye-uyum). Anahtarlar: `launcher` (version/`installer_url`/sha256/size — self-update), `layers.win-x64.{app,deps,rollout}` (client ≥1.9.13 **birincil**), `runtimes` (**BOŞ** — Windows tek-parçası 1.9.48'den beri yok, `make_manifest.py` koymaz), `models`/`profiles` `{home,vet,research}`, `mobile.android` (APK oto-güncelleme). Tüm URL'ler sürüm-başına `mert61-python/pemf-update` etiketine |
| `firmware_uyum.json` | Canlı `firmware-uyum/firmware_uyum.json` kart uyum varlığının KAYNAĞI (Y17 / Y322 / Y843): zorunlu kural (istemci ↔ en düşük kart sürümü), önerilen kart yazılımı (`onerilen` + `firmware.stm32`: sürüm / pinli adres / sha256 / boyut), geri dönüş imajı (`previousStable`) ve `revizyon` (yalnız artar; pakettekiyle yayındakinden büyük olan geçerli). Ürün kart hedefini YALNIZ buradan okur (`manifest.json` değil). 2.4.5'ten beri `firmware-images/` ile birlikte uygulama paketine de girer (`_internal/board_firmware`). Yayın betiğinin kart tutarlılık kapısı `tools/release/board_consistency_gate.py` denetler. |
| `firmware-images/<ad>.bin` | Kuralın önerdiği kart yazılımı (v2.7) ve geri dönüş imajı (v2.6): yayındaki dosyaların bayt bayt aynısı; git'te İZLENİR. `firmware_uyum.json` başka ikiliye geçerse bu dosyalar da AYNI commit'te değişir (kapı `tools/build/tests/test_board_firmware_in_app_layer_Y809.py`) |
| `fw_rollback_v2.6.json` | YAYINLANMADI, hazır bekler: v2.7 sahada sorun çıkarırsa `firmware_uyum.json` adıyla `firmware-uyum` sürümüne yüklenir → herkesin kartı v2.6'ya döner (`revizyon`u yayındakinden büyük olmalı). |
| `PEMF_Vet_Mobil.apk` · `PEMFVetClient-Setup*.exe` | Yayın makinesinde üretilen APK / kurucu (sürümsüz + sürümlü ad) — git'te YOK |
| `stlink/` · `stm32prog/` | Kart yazılımı yakıcısının derleme girdisi (`tools/build/stlink_pack.py` / `stm32prog_pack.py hazirla`) — git'e GİRMEZ |

## Yayın (özet — tam akış [`../../docs/BUILD.md`](../../docs/BUILD.md) §6)
```powershell
# PAKETLER surum-basina etikete (⚠️ v1.8.0 DEGIL — 2. tur denetimi [3.4]: 1.9.16'dan beri
# manifest URL'leri surum-basina etikete yazilir; v1.8.0'a yuklenen paket 404 uretir).
gh release upload client-app-v<sürüm> -R mert61-python/pemf-update base-app.zip
# YALNIZ manifest.json SABIT adrese (launcher hep buradan okur):
gh release upload client-app-v1.8.0 -R mert61-python/pemf-update --clobber manifest.json
```

## ⚠️ Dikkat
- **çift-base gotcha (TARİHSEL, ≤1.9.47):** tek-parça sha256/size'ı manifest'te İKİ yere yazılırdı (`runtimes.win-x64` + `base`); 1.9.48'den beri ikisi de YOK. Manifesti elle değil `tools/release/make_manifest.py` ile üretin.
- **`--clobber` kesme tuzağı:** önce eski asset'i siler; 1.3 GB yüklemesini yarıda kesme → taze kurulumlar bozulur. Kesildiyse `gh release view --json assets` ile doğrula.
- `manifest.json`'ı paketlerden (`base-app.zip` / `base-deps.zip` / profil zip'leri) **sonra** yükle (sha eşleşsin).

---
İlgili: [docs/BUILD.md §6 (yayın)](../../docs/BUILD.md) · [make_base_zip](../../tools/build/README.md) · [tools/release/make_manifest](../../tools/README.md) · [launcher/](../../launcher/README.md)
