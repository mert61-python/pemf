# tools/testkit/ — testler ve ortak aygıtları (`pemf_testkit`)

Pytest dosyaları **ölçtükleri kodun yanında** durur; hepsinin paylaştığı kod burada, tek pakettedir. Ürün paketine GİRMEZ (yalnız test).

## Yeni test nereye

Dosya ve klasör adları İngilizcedir (C12); yeni test de İngilizce adla açılır, bulgu kimliği (Y128, D224 …)
adda kalır. Kapı: `tools/ci/english_names_gate.py`.

| Test neyi ölçüyor | Klasör |
|---|---|
| Sunucu (`backend/server/`: API, veritabanı, cihaz, seans, güvenlik, kurtarma) | `backend/server/tests/` |
| AI modelleri, ODAK, XAI, altın değerler (`backend/ai/`) | `backend/ai/tests/` |
| Kart yazılımı (`firmware/`; koşum takımı kaynakları `host/`) | `firmware/tests/` |
| Uygulama arayüzü ve DEMA simülatörü (kaynak tarayan kapılar) | `frontend/ui/tests/` |
| Tanıtım sitesi | `frontend/web/tests/` |
| Başlatıcı ve kurucu (Rust / NSIS kaynağını tarayan kapılar) | `launcher/tests/` |
| Paketleme, sürüm ve yayın betikleri (`tools/build/`, `tools/release/`) | `tools/build/tests/` |
| CI, iş akışları, depo düzeni, test altyapısının kendisi | `tools/ci/tests/` |
| Geliştirici araçları (`tools/dev/`) | `tools/dev/tests/` |
| İki dillilik (`tools/i18n/`; `test_i18n_*`) | `tools/i18n/tests/` |

- **Ölçüt:** test hangi uygulamanın kodunu / kaynağını ölçüyorsa oraya; birden çoğunu ölçüyorsa birincil sahibine (kırılınca kodu
  düzeltilecek olan). Test girdisi, onu kullanan testin yanında durur (`backend/ai/tests/golden/`, `backend/server/tests/data/` …).
- Kök listesi TEK yerde: `pyproject.toml` `testpaths`. Kök dışına konan test dosyasını pytest toplamaz → kapı
  [`test_C10_test_layout.py`](../ci/tests/test_C10_test_layout.py) kırmızı olur. Eski tek kök klasör (C10 öncesi) geri gelmez.
- Arayüz birim testleri (jest / vitest) kaynağın yanında, `__tests__/` içinde kalır; cargo testleri `launcher/{core,app}` içindedir.
- CI defterleri (`ci_skipped_ledger.json`, `cov_baseline.json`, `mutation_base.json`, `ci_part_times.json` …) `tools/ci/`'dedir.

## Çalıştırma
```bash
..\python.exe -m pytest -q -rfEs                      # süitin tamamı (guii kökünden, gömülü build Python'ıyla; çıplak `pytest` PATH'te YOK)
..\python.exe -m pytest backend/server/tests -q       # tek alan  (ya da .\tools\dev\test.ps1 -Alan backend)
# CI: parçalara bölünmüş (tools/ci/ci_part.py) — her parçada: pytest @ci_parca.txt -n auto --dist loadgroup -v -rfEs --no-header --cov ...
```
Dal push'larında (main / master / production-hardening / feature/** / fix/** / duzeltme/**) ve her PR'da CI çalıştırır
([`.github/`](../../.github/workflows/README.md) `tests.yml`).

## Yazma kuralları (kapı: [`test_C7_testkit_root_isolation.py`](../ci/tests/test_C7_testkit_root_isolation.py))
- Depo kökü `from pemf_testkit import kok` → `kok()` (dosya derinliğinden DEĞİL: dosya taşınınca kök kayar, kapı boş kümeyle yeşil kalır).
- Test dosyası başka test dosyasını içe AKTARMAZ (ortak parça → `pemf_testkit/shared/`). İki test dosyası aynı adı taşımaz.
- `sys.path.insert` yok: yollar `pyproject.toml` `pythonpath`; kip `--import-mode=importlib`.
- **Ürünü tarayan kapı test kodunu ayırır:** test kökleri ürün klasörlerinin içindedir → `suit_yolu_mu(yol)` ile dışarıda bırakın; yoksa
  testteki anış ürün kodu sayılır (sahte kırmızı ya da "hâlâ kullanılıyor" diyen sahte yeşil). Test ağacını tarayan kapı `suit_agaci()` kullanır.
- **Asıl izolasyon MODÜL düzeyindedir** (toplama ÖNCESİ, hiçbir fixture çalışmadan): oturum için `PEMF_DATA_DIR` + `APPDATA` geçici
  dizine ezilir (`plugin.py` "TOPLAMA-ZAMANI KORUMASI"); üstüne autouse bekçiler (simülatör / E-stop mandalı / operatör / ortam sızıntısı)
  ve ağ kafesi. **`temp_app_data`** test başına ayrı geçici kök verir — autouse DEĞİL, isteyen test alır.
- Kayıtlı marker'lar `pyproject.toml` `[tool.pytest.ini_options]`'ta: `gercek_saat` / `dosya_sirasi` (aşağıda «Başka koşullarda koşturma»), `entegrasyon` (gerçek model ağırlıkları; yoksa
  `tools/testkit/src/pemf_testkit/cross.py` ile ATLANIR — `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` atlamayı hataya çevirir) ve
  `operator_sizintisi_beklenir`. `pytest.ini` yok.

## `pemf_testkit` parçaları

| Parça | Ne |
|---|---|
| `src/pemf_testkit/__init__.py` | `kok()` (depo kökü — işaret dosyalarından; bulamazsa DÜŞER) · `suit_yollari()` / `suit_kokleri()` / `suit_testleri()` (test kökleri ve dosyaları) · `suit_yolu_mu()` (yol bir test kökünde mi) · `suit_agaci()` (bütün test kökleri + bu paket) · `suit_dosyasi()` (adıyla test dosyası) · `cocuk_yollari()` (ayrı süreç için `sys.path` başı) · `TESTKIT_YOLU`, `PLUGIN_YOLU` |
| `src/pemf_testkit/plugin.py` | pytest eklentisi: veri kökü / ağ / kasa / donanım yalıtımı + ortak fikstürler. Kök [`conftest.py`](../../conftest.py) yükler |
| `src/pemf_testkit/<yardımcı>.py` | aparatlar, soyucular, sahte sunucular (`capraz`, `i18n_helper`, `recorder_hardware`, `firmware_host_rig` …) |
| `src/pemf_testkit/temp_repo.py` | gerçek depodan KOPUK geçici kök kurar (eksik eser / tek dosya / sahte test kökü kapıları) |
| `src/pemf_testkit/shared/<konu>.py` | iki ya da daha çok test dosyasının paylaştığı fikstür / yardımcı / sabit |

```python
from pemf_testkit import kok, cross as capraz
from pemf_testkit.recorder_hardware import gercek_hc
KOK = kok()
```
- Ayrı süreç (`python -c …`, geçici betik) pytest ayarını görmez → kodun başına `sys.path[:0] = {cocuk_yollari()!r}` konur
  (gömülü Python `PYTHONPATH`'i yok sayar).
- `shared/` modülünden içe aktarılan fikstür adı testte kullanılmıyor görünebilir (F401) — pytest onu addan bulur; SİLME.

## Kapsam (sayı bu belgede TUTULMAZ — elle yazılan sayı bayatlıyordu)

> Güncel sayım KOMUTLA: dosya `git ls-files '*/tests/test_*.py' | wc -l` · toplanan test
> `..\python.exe -m pytest --collect-only -q | tail -1`. Aşağıdaki tablo TAM LİSTE değil, alan başına **seçkidir**.

| Alan | Örnek dosyalar |
|---|---|
| Firmware/protokol güvenliği | `test_stm32_protocol_limits.py` (NaN/inf clamp, `FREQ_MAX`, `AI_PRO_DUTY_MAX`), `test_hardware_controller_safety.py` (deadline auto-stop, watchdog, reconnect re-fire), `test_coil_transport.py`, `test_session_watchdog.py` |
| Donanım-uyum turu (2026-08-19, `docs/HARDWARE-COMPAT-2026-08-19.md`) | `test_stm_wave_contract.py` (HG-2 simetrik bipolar: net DC=0, asla-ikisi-HIGH, NTC-kapılı kapısı), `test_s3_sync_dc_stick.py` (HG-3 ISR modeli), `test_esp_ack_roundtrip.py` (HG-4 E-stop onayı), `test_plan_a_deadman.py` (süresiz-tavan/bulut-ayna/reconcile), `test_esp_control_topic.py` (D-1), `test_esp_freq_clamp.py` (D-3), `test_esp_lwt.py` (D-4), `test_stm_main_health.py` (tek-kaynak kapısı) |
| Sensör, dışa aktarım, ağ (2026-09-11) | `test_stm_printf_float_gate.py` (newlib-nano float printf — silinirse TÜM sensör telemetrisi ölür), `test_desktop_leak.py` (süit sahibin gerçek masaüstüne dosya bırakamaz), `test_export_save_to_disk.py` ("Excel/CSV İndir" + "Tümünü PDF İndir"; WebView2'de `<a download>` ölü), `test_offline_and_esp_off.py` (internet≠cihaz ağı · ESP `PEMF_ESP_ENABLED` ile kapalı, kod SİLİNMEZ), `test_stm_drive_mode_end.py` (bipolar/unipolar kipi — yetenek tavanı delinemez) |
| Auth / rate-limit | token, 429 throttle |
| KVKK / PII | şifreleme + anonimleştirme |
| Seans yaşam-döngüsü | başlat/bitir, kalıcılık |
| API sözleşme/tasarım/güvenlik, gözlemlenebilirlik, OTA rollback | ilgili `test_*` dosyaları |

## Simülasyon modu
- `PEMF_SIMULATE=1` (sanal STM+ESP+8-bobin sensör)
  [`api_server.py`](../../backend/server/src/pemf_backend/api/README.md) + `infra/deploy/*.env`'te kablolu — **ama pytest varsayılanı
  değil**: [`plugin.py`](src/pemf_testkit/plugin.py) süreç başında TEK normalizasyonla siler (dış kabuk/CI `PEMF_SIMULATE:""` ya da `1`
  verse de), test modülleri yazmaz, bir test env'de bırakırsa KIRMIZI olur (D0Ö.11 — kapı:
  [`test_pemf_simulate_one_source.py`](../../backend/server/tests/test_pemf_simulate_one_source.py)). Sim davranışı gereken test döngüyü
  doğrudan ve sınırlı turla koşturur.
- STM sanal test: `tools/dev/stm32_simulator.py` (socket 5100).

## Sağlam test nasıl yazılır
Ürün doğruyken kırılan ya da bozukken yeşil kalan test, hiç olmamasından kötüdür (Y847). Kapı:
[`robust_tests_gate.py`](../ci/robust_tests_gate.py); bugünkü artıklar tabanda durur, taban yalnız küçülür (`--yaz`).

| Yapma | Yap |
|---|---|
| `time.sleep(1)` ile bekleme | olayı bekle: `time_limit.bekle(kosul)`, arayüzde `waitFor` ya da sahte saat |
| «3 saniyede döndü» | sırayı ölç: yanıt, takılan iş bırakılmadan geldi mi. Söz gerçekten süreyse `time_limit.en_kisa` ve nedeni; ölçülen işi ayrı süreç yapıyorsa ölçüm `time_limit.onde_kos(pid)` bloğunda (dolu makinenin öteki işleri ölçüme girmez, sınır büyümez). ACİL DURDUR süresinde `time_limit.sinir_asanlar`: üç denemenin en çok biri aşabilir |
| bugünün tarihi | günü sabitle: `pinDay`, `jest.setSystemTime`; Python'da günü bir kez oku |
| `os.environ[...] =`, `sys.modules[...] =` | `monkeypatch`; modülde kalan hâli her testten önce sıfırla |
| tohumsuz rastgele, sabit port, kullanıcı klasörü | tohum, port 0, `tmp_path` |
| Türkçe harfli klasörü açamayan dış aracı atlamak | yol `short_path.arac_yolu(...)` ile verilir; NSIS betiği `nsis_rig.BETIK_KODLAMASI` ile yazılır. Kanıt: `TESTKIT_TEMP=1` koşusu |
| `text=True` | `encoding="utf-8"` |
| ürün kodunu metin olarak okumak | davranışı ölç; kaynağa bakmak şartsa nedenini yaz ve biçimden bağımsız ara: `source_strip.bicimsiz` / `bicimsiz_desen`, Rust'ta `rs_strip.bicimsiz_rust` / `ifade_deseni` (biçimlendirici satırı bölünce test kırılmaz) |
| `for x in bulunan: assert …` | önce `assert bulunan`; tek `assert` koşmadan biten test kırmızıdır |

- Kalıp gerçekten gerekliyse o satıra (ya da bir üstüne) nedeni yazılır: `sağlam: sure-siniri — ACİL DURDUR sözü 0,2 sn`.
- Düzeltmeden sonra testi bir kez bilerek boz: yakaladığı kusuru hâlâ yakalamalı.
- Testin ürettiği klasör ve süreç yalnız **oluştururken saklanan** yolla / numarayla temizlenir; hedef sonradan hesaplanmaz, hata yutulmaz.
- Testleri sırayla değil, karışık düşün: `npx jest --randomize`, `TESTKIT_SEED=7`.

## Başka koşullarda koşturma
Süit başka bir günde, karışık sırada, başka saat diliminde ya da dolu işlemcide de yeşil kalmalı (Y846, Y847). Koşul ortam değişkeniyle
verilir, varsayılan kapalıdır; kırmızı koşu yineleyen satırla biter. Gece: [`nightly-conditions.yml`](../../.github/workflows/nightly-conditions.yml)
(uç bu koşullarda zaten yeşilse atlanır).
```bash
TESTKIT_CLOCK=+366d ..\python.exe -m pytest <dosya>                    # bir yıl sonrası · "2028-02-29T10:00:00" · "-2h"
TESTKIT_CLOCK=2027-12-31T23:59:59.7@test ..\python.exe -m pytest …    # testler gece yarısına 0,3 sn kala başlar (biri 10,3 sn)
TESTKIT_SEED=7 …   # dosya, sınıf ve test sırası bu tohumla karışır     TESTKIT_LOAD=8 …   # sekiz çekirdek dolu (yalnız GitHub'da)
TESTKIT_TEMP=1 …   # geçici klasör uzun, boşluklu ve Türkçe harfli (klasör %TEMP%'te kalır, silinmez)
TZ=NYC5EDT …       # Windows yazımı (KIR-14, UTC0); arayüzde America/New_York
```
Arayüz (`npx jest`) ve site (`npx vitest run`) aynı `TESTKIT_CLOCK`u okur; sıra jest'te `--randomize --seed=7`, sitede `TESTKIT_SEED=7`.
İki istisna işareti: `gercek_saat` (alt süreç gerçek saati okur, test onunla karşılaştırır) ve `dosya_sirasi` (test, öncekinin iz bırakmadığını ölçer).
Parçalar: `run_conditions.py`, `clock_shift.py`, `js/clockShift.cjs` · kapı [`test_run_conditions.py`](../ci/tests/test_run_conditions.py).

---
İlgili: [firmware/](../../firmware/README.md) · [backend/server/src/pemf_backend/](../../backend/server/src/pemf_backend/device/README.md) · [tools/ (simülatörler)](../README.md) · [.github/ (CI)](../../.github/workflows/README.md)
