# common/ — Kesişen Yardımcılar (cross-cutting)

Backend'in her yerinden kullanılan bağımsız yardımcılar: yollar, ayar birleştirme, konsolsuz alt süreç, çeviri, Türkçe metin. STM32 seri/protokol `device/`te, sırlar `security/`de, PDF `reports/`tadır.

## Dosyalar
| Dosya | Görev |
|---|---|
| `loop_safety.py` | **Sonsuz-döngü hata-bildirimi güvenliği** — `except: logging.exception(...)` fırlatırsa `while`dan ÇIKILIR; backend'in altı daemon döngüsünün **altısı da** bu şekildeydi (2026-09-19'da ölçüldü). Döngü ölürse ör. session-watchdog susar ve seans süreyi AŞAR |
| `simple_signal.py` | **`SimpleSignal`** — minimal Qt-siz signal/slot (STM-bağlandı bildirimleri için) |
| `path_utils.py` | App-data dizini, benzersiz cihaz-id, pairing-code, PyInstaller resource-path çözümü, `initialize_database()` (açılışta yarım göç toparlaması; şablon kopyalamaz — D2.34), `get_app_version()` |
| `production_config_manager.py` | **`ProductionConfigManager`** singleton — bundled+kullanıcı JSON config birleştir (şifreli değerler, noktalı-anahtar get/set) |
| `hidden_process.py` | **Konsol penceresi AÇMADAN alt-süreç başlatma** TEK KAYNAK (`calistir` / `baslat`) — konsolsuz backend'ten spawn'da siyah pencere sızmasını önler; `creationflags` EZER (ek bayrak `bayraklar()`a EKLENİR, ayrıca verilmez) |
| `turkish_text.py` | **Türkçe metin yardımcıları** — `arama_katla()` aksan-KORUYAN arama katlaması (yalnız `İ→i` / `I→ı` + NFC; `Şirin`≠`Sirin`, yanlış-hasta riskini önler — mobil ile bit-aynı) + `sayiya_cevir()` Türkçe ondalık-virgül toleranslı sayı ayrıştırma (`"3,5"`→`3.5`; float() ValueError→sessiz varsayılan-kilo→yanlış-doz kategorisini önler). Yaprak modül (stdlib + unicodedata) |
| `user_errors.py` | Kullanıcının çözebileceği hataları tanır (model kurulu değil, dosya bozuk, çok büyük ya da hiç gelmedi, disk dolu, klasöre yazılamıyor, aynı adda birden çok hasta, seansı olmayan hasta) ve nedenini söyler |
| `temp_files.py` | Geçici dosya / klasör ve yer değiştirme. `tempfile` yerine: yazılamayan klasörde Windows'ta hiç bitmiyordu; dosya o an okunuyorsa kısa süre bekler |
| `row_id.py` | Kayıt numarasının ve sayfa boyunun sınırı: veri tabanının tutamayacağı sayı 422 alır |
| `removed_value.py` · `session_reaction.py` | Raporda ve CSV'de: silinmiş ad / not okunur sözle, hasta tepkisi okuyanın dilinde (kayıt değişmez) |
| `runtime_guards.py` | **Çalışma-anı davranış kilitleri** — `pip_kurulumunu_yasakla()` sevk edilen EXE'nin kendine `pip install` denemesini engeller (ultralytics her AI modelinde `onnxruntime`'ı EKSİK sanıp `PEMF_Backend.exe -m pip install …` çalıştırıyordu). Üç zararı keser: yanıltıcı kırmızı log, model başına ~2,9 sn israf (3,975 s→1,069 s), istenmeyen internet erişimi. `kurulum_yasagi_etkin_mi()` durum sorgusu (DENETİM 2026-08-28 #10) |
| `subprocesses.py` | Yardımcı süreç başlatıcısı; canlı alan ve modüller ortak kullanır |
| `translate.py` | Sunucu iletilerinin Türkçe / İngilizce karşılığı |
| `off_loop_write.py` | Kayıt yazarken ana döngüyü dondurmaz |
| `export_format.py` | Dışa aktarılan dosyanın biçimi: CSV ayracı / ondalığı rapor diline göre, dosya adında hayvan ve tarih |
| `package_paths.py` | Kurulu paketin içindeki yolların tek tablosu |

## ⚠️ Dikkat
- `stm32_protocol_limits.py` = **güvenlik-limitlerinin kaynağı**. Değerleri zayıflatma; testleri `backend/server/tests/test_stm32_protocol_limits.py`.
- `model_downloader.py` **offline-only** — internetten model çekmez (gömülü/kopyalı olmalı).
- `secrets_manager.py` tek sır-noktasıdır; yeni sırları buradan ekle (dağınık keyring/env değil).
- `version_compat.py` = **firmware-uyum kapısı**; "bağlı" ≠ "uyumlu", uyumsuzda seans 409 döner. Kapıyı zayıflatma/atlama.
- `loop_safety.py` = **döngü-ölümü koruması**; daemon döngülerinin hata dallarını buradan geçir, çıplak `logging.exception` ile değiştirme.

---
İlgili: [proje geneli](../../../../../.github/README.md) · [controllers/](../device/README.md) · [database/](../database/README.md) · [firmware/](../../../../../firmware/README.md)
