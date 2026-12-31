# Üretim Doğrulama Checklist'i (Operasyonel)

Bu belge üretim-hazırlık denetiminin "Doğrulayamadıklarım" maddelerini (kaynak ~~`PRODUCTION_READINESS_REPORT.md` §5~~ —
dosya `b3462b5`'te silindi; maddeler artık YALNIZ bu belgede yaşar) **çalıştırılabilir
doğrulama adımlarına** çevirir. Bazıları bu ortamda zaten doğrulandı (✅); geri kalanlar çalışan
cihaz/dış-kaynak gerektirir — aşağıdaki komutları **cihazda/panelde** çalıştırın.

| # | Konu | Durum | Nasıl |
|---|------|-------|-------|
| 1 | Firmware güvenlik satürasyonu | ⏳ donanım | Bench testi (aşağıda) |
| 2 | SQLCipher sahada aktif | ✅ **DOĞRULANDI (2026-09-13)** | `C:\ProgramData\PEMF_System\PEMF_GUI` → `patients.db` + `pemf_treatment_history.db` **ŞİFRELİ**. ⚠️ Eskiden burada "anahtarın makine-dışı kopyası YOK" yazıyordu — **BAYAT**: Vault emaneti kurulu ve 2026-09-17'de tatbikatla doğrulandı (§2a) |
| 2a | ⚠️ **Anahtar emaneti** | ✅ **EMANET GÜNCEL + TATBİKAT GEÇTİ (2026-09-17)** · ⏳ makine-dışı kopya **sahipte** | ⚠️ Bu satır **"❌ AÇIK (P0)"** yazıyordu — **BAYATTI**: emanet 2026-09-13'te kuruldu. 2026-09-17'de ölçüldü: Vault kopyası güncel **ve** `--tatbikat` gerçek şifreli DB'yi AÇTI. Kalan gerçek açık: kurtarma setinin 3 parçasından 2'si hâlâ **bu makinede** (§2a) |
| 3 | Supabase RLS canlı | ✅ **DOĞRULANDI (yeniden: 2026-09-13)** | 6 tablonun altısı da anon'a **401/42501**; RPC kapısı çalışıyor |
| 4 | Cloudflare NAMED tünel | ⏳ **HÂLÂ ÖLÇÜLMEDİ** | ⚠️ 2026-09-13'te elle başlatılan backend'de `tunnelUrl` boştu ama o **launcher koşulu DEĞİL**. Doğru ölçüm: uygulamayı launcher'dan aç → `GET /api/health` → `tunnelUrl`. NAMED için Cloudflare token'ı gerekir (sahipte) |
| 5 | Bağımlılık CVE | ✅ **düşük-riskli 3'ü YAPILDI** / ⛔ onnx+torch YAPILMAYACAK (sahip kararı 2026-09-21 · Ö.4-Y3) | ölçüldü: cryptography 50.0.0 · multipart 0.0.31 · zeroconf 0.149.0 |
| 6 | AI model bütünlüğü | ✅ **DOĞRULANDI (2026-09-13)** · **otomatik kapı (D3.45, 2026-10-25)** | `tools/release/model_seal.py` — gömülü paket **56/56 bayt-birebir**. Manifest `assets/models/ai_models_sha256.json` artık SÜRÜMLÜ (Y33); git'te izlenen 10 ağırlık HER test koşusunda ürünün doğrulayıcısıyla denetlenir (`backend/ai/tests/test_D3_45_AI_weights_versioned_SHA_manifest_gate.py`); takipsiz 46'sı ortamda varsa aynı çağrıda |
| 6b | AI model **lisansı** | ⛔ YAPILMAYACAK | ⛔ **SAHİP KARARI 2026-09-21: YAPILMAYACAK.** Envanter işi kapatıldı; AGPL kalemi `docs/AGPL-DECISION.md`'de duruyor |
| 7 | Yük/soak | ⚠️ **kısa koşu: RSS/DB temiz · HTTP kaydı yok · WS ÖLÇÜLMEDİ** / ⏳ uzun koşu | 25 dk: RSS +%0,9 (sızıntı YOK), DB sabit. ⚠️ **O koşu WS AÇMIYORDU** (B-9.26; `/ws` istemcisi 2026-09-30'da eklendi): WS kararlılığı o koşuda ÖLÇÜLMEDİ — yeniden koşulmalı. ⚠️ eski betik **MQTT** üzerinden → ESP kapalıyken hiçbir canlı yolu zorlamıyor; yerine `tools/dev/soak_http_ws.py`. 72 saatlik klinik koşusu sahipte |
| 8 | KVKK anonimleştirme | ✅ **DOĞRULANDI** | `backend/server/tests/test_kvkk_anonymization.py` — 6/6 (ölçüm 2026-10-28; ilk yazımda 3/3) + `.plain.bak` ACL fix |
| 9 | firmware `[FIX-1c]` duty geçişi | ⏳ donanım | Bench testi (aşağıda) — **YAYIN ÖNCESİ ZORUNLU** |
| 16 | ~~STM reflash + doz kalibrasyonu~~ | ⛔ KALDIRILDI | doz kalibrasyonu silindi (sahip 2026-09-21); reflash → otomatik firmware güncellemesi |
| 17 | **Donmuş EXE ürün senaryoları** | ✅ **DOĞRULANDI (son: 2026-09-20)** | `tools/dev/product_cases.py` — **48/48**. Sevk edilen ikiliyi çalıştırır; suit'in göremediği açılış sırasını ölçer (§17) |

---

## ✅ 3 — Supabase RLS (bu ortamda DOĞRULANDI)

`scratchpad/verify_supabase_rls.py` (⚠️ betik depoda YOK, aşağıdaki nota bakın) gömülü anon (publishable, tasarımı gereği public) anahtarla
kullanıcının kendi projesini **salt-okunur** probladı. Sonuç **5/5 geçti**:

> ⚠️ **Tarih (D6.72):** bu gövde ilk koşunun kaydıdır (`git log -S"5/5 geçti"` → `cd0d8c8a`, 2026-07-06) ve aşağıda 4
> madde listeler; özet tablodaki "6 tablonun altısı 401/42501" 2026-09-13 yeniden ölçümüdür — iki koşu AYRIDIR ve ikisinin
> betiği de depoda yoktur.

- `devices` doğrudan SELECT → `200 []` (RLS satır sızdırmıyor)
- `patients` doğrudan SELECT → `401 permission denied for table patients`
- `resolve_device(p_device_id|p_code)` RPC → `200` (SECURITY DEFINER + anon GRANT deploy edilmiş)
- `devices` doğrudan INSERT → `401 "new row violates row-level security policy"` (anon yazamıyor)

**Sonuç:** eski anon-write policy'leri kaldırılmış, cross-tenant sızıntı kapalı, RPC tek erişim yolu.
⚠️ **Bu ölçümün betiği depoda YOK** — yeniden koşturmak için Supabase Dashboard → SQL Editor'den elle proba gerekir.

## ✅ 8 — KVKK anonimleştirme (bu ortamda DOĞRULANDI + gap kapatıldı)

`backend/server/tests/test_kvkk_anonymization.py` (bugün 6 test — 2026-10-28 ölçümü 6 passed; ilk yazımda 3): 5-yıl-inaktif hasta → PII `[ANONIM]` +
`anonymized=1` + arama-indeksi temizlenir (eski adla bulunamaz); aktif hasta korunur; idempotent.

**YENİ BULGU + FIX:** migration `.plain.bak` (tüm eski düz-metin DB) diskte **ACL'siz** kalıyordu →
SQLCipher'ı baypas eden PII kopyası. **Kapatıldı:** oluşturmada + startup'ta `lock_down_file` (SYSTEM+Admin)
ile kilitlenir (`sqlcipher_util.py` + `treatment_history_db.py` + `backend_service._harden_secret_file_acls`).
Kontrol (cihazda): `icacls "C:\ProgramData\PEMF_System\PEMF_GUI\*.plain.bak"` → yalnız `NT AUTHORITY\SYSTEM` + `BUILTIN\Administrators` görünmeli.

---

## ✅ 2 — SQLCipher sahada gerçekten aktif (DOĞRULANDI) — aşağısı CİHAZDA yeniden ölçüm yordamı

> **✅ 2026-09-17'de yeniden ölçüldü.** `C:\ProgramData\PEMF_System\PEMF_GUI` altındaki
> `patients.db` ve `pemf_treatment_history.db` düz-metin SQLite **değil**; emanetteki anahtarla
> açıldılar (`vault_escrow.py --tatbikat`), **yanlış anahtar `DatabaseError` ile reddedildi**.
> Yani şifreleme hem etkin hem de doğru anahtarla çözülüyor.
>
> Bu başlık `⏳` diyordu ama özet tablosu `✅ DOĞRULANDI (2026-09-13)` diyordu — belge kendi
> kendisiyle çelişiyordu. Aşağıdaki adımlar **iptal değil**: başka bir cihazda ya da şüphe
> hâlinde koşulacak yordam.

Çalışan cihazda health uç noktasını sorgula (auth açıksa `-H "X-API-Key: <token>"` ekle):

```powershell
curl http://127.0.0.1:8000/api/health | ConvertFrom-Json | Select-Object atRestEncrypted
# Beklenen: atRestEncrypted = True
```

- `True` → whole-DB SQLCipher aktif (PII at-rest şifreli). ✅
- `False` → `sqlcipher3` wheel eksik VEYA `PEMF_ENCRYPT_AT_REST` set değil. **Üretimde OLMAMALI.**
  - Kontrol — **launcher kipi (saha modeli):** `device.env` OKUNMAZ; launcher `PEMF_ENCRYPT_AT_REST=1`'i kendi sabitinden geçirir
    (`launcher/core/src/install.rs` `ENV_ENCRYPT_AT_REST`) → `False` görülürse sebep wheel / anahtar tarafındadır, `device.env` DEĞİL.
  - Kontrol — **NSSM servis kipi:** `<AppDir>\_internal\deploy\device.env` → `PEMF_ENCRYPT_AT_REST=1` var mı? (Dosya veri dizininde **DEĞİL**, kurulum ağacındadır; değeri NSSM servis ortamına yazılır — `nssm get PemfBackend AppEnvironmentExtra` ile servis tarafını da doğrulayın.)
  - Kontrol (cihazda): `/api/health` → `atRestEncrypted`. Wheel'in **pakete girip girmediği** iki yoldan ölçülür: build makinesinde depo kökünden (`guii/`) gömülü build Python'ıyla `..\python.exe -c "import sqlcipher3"` (kök `README.md`: "Build Python'ı = gömülü" — `myenv` ve sistem Python'ı kaldırıldı) ve **sevk ağacının kendisinde** `Get-ChildItem "<AppDir>\_internal" -Recurse -Filter "sqlcipher3*" | Select-Object -First 5 FullName` (build makinesinde `<AppDir>` = `PEMF_BUILD\dist\PEMF_Backend`) — boş çıktı = wheel pakete GİRMEMİŞ. Klinik cihazda Python KURULU DEĞİLDİR (donmuş EXE); orada yalnız ikinci komut ve `/api/health` geçerlidir.
  - Not: PatientDB + TreatmentDB **fail-closed** (bayrak=1 + wheel-yok → RuntimeError, düz-metin YAZMAZ).

## ⏳ 4 — Cloudflare NAMED tünel (CİHAZDA)

> ⚠️ **İki kip (D6.72):** **launcher kipinde** (saha modeli) `device.env` OKUNMAZ — tünel bayrağını launcher geçirir
> (`launcher/core/src/install.rs` `ENV_ENABLE_TUNNEL`, varsayılan `1`; launcher sürecinin ortamıyla geçersiz kılınır) ve log
> `PEMF_LOG_DIR` verilmezse veri kökündedir (`backend_service.py` `<app_data>/logs`). Aşağıdaki `device.env` / `PEMF_System\logs`
> satırları **NSSM servis kipi** içindir.

```powershell
# NSSM servis kipi — aktif tünel türü:
Get-Content "<AppDir>\_internal\deploy\device.env" | Select-String "PEMF_TUNNEL|CLOUDFLARE|TUNNEL_TOKEN"
# NSSM servis kipi — servis logunda tünel URL'i sabit mi (NAMED) yoksa her restart trycloudflare.com değişiyor mu (QUICK):
Get-Content "C:\ProgramData\PEMF_System\logs\backend_service.log" | Select-String "tunnel|trycloudflare|cloudflared" | Select-Object -Last 10
# Launcher kipi — log veri kökünde:
Get-Content "C:\ProgramData\PEMF_System\PEMF_GUI\logs\backend_service.log" | Select-String "tunnel|trycloudflare|cloudflared" | Select-Object -Last 10
```

- **QUICK** (`*.trycloudflare.com`, her restart değişir, SLA yok) = P1, üretime uygun değil.
- **NAMED** (sabit hostname + `TUNNEL_TOKEN`) = üretim hedefi. Cloudflare token'ı `device.env`'e girilince
  servis oto-NAMED'e geçer (bkz. memory: pemf-connection-audit "KALAN=NAMED tünel").

## ✅ 5 — CVE upgrade (düşük-riskli 3'ü YAPILDI · ⛔ onnx/torch YAPILMAYACAK)

`pip-audit` 6 CVE saptadı. **Bu ortamda izole-venv uyumluluk testi yapıldı** (aşağıdaki düşük-riskli
3'ü için — bkz. rapor B-9.3). ~~Kalan (AI-model uyumluluk testi gerektiren) `onnx`/`torch` maintainer'da:~~
⛔ Kalan `onnx`/`torch` yükseltmesi YAPILMAYACAK (sahip kararı 2026-09-21 · Ö.4-Y3) — aşağıdaki not tarihsel kayıttır:

```powershell
# Düşük-risk (test-doğrulandı): cryptography>=43.0.1, python-multipart>=0.0.31, zeroconf>=0.149.0
# starlette: FastAPI'ye bağlı → FastAPI ile birlikte yükselt.
# ⛔ onnx 1.15→1.16+ / torch 2.1.2→2.6+ YAPILMAYACAK (SAHİP KARARI 2026-09-21). Risk profili
#    zaten DÜŞÜK ölçülmüştü (model klasörü yerel, ağdan girdi almıyor). Bu satır tarihsel kayıttır,
#    iş listesi DEĞİLDİR — yeniden önermeyin.
..\python.exe -m pip install -U cryptography python-multipart zeroconf   # depo kökünden (guii/); gömülü build Python'ı
..\python.exe -m pytest -q   # yeşil olmalı (bu ortamda doğrulandı) — kök README "Build Python'ı = gömülü"
```

## ✅ 6 — AI model **bütünlüğü** (DOĞRULANDI) · ⛔ 6b **lisans** envanteri (YAPILMAYACAK)

> **Otomatik kapı (D3.45 · B-10.95, 2026-10-25):** eskiden bu "✅" yalnız elle yapılmış koşumların kaydıydı (manifest `assets/models/*`
> kuralıyla sürüm DIŞIYDI, hiçbir test / CI adımı doğrulayıcıyı koşmuyordu). Manifest izlenir (Y33); izlenen ağırlıklar her koşuda
> doğrulanır; doğrulayıcının tek baytlık (aynı boyut) bozulmayı yakaladığı da kapıda ölçülür. Manifest gerçek kaynakla 56/56 (2026-10-25).
>
> **Bütünlük ✅ — yeniden ölçüldü 2026-09-17:** `tools/release/model_seal.py --dogrula` hem
> kaynakta (`assets/models/ai_models`) hem **sevk edilen kopyada**
> (`PEMF_BUILD/dist/PEMF_Backend/_internal/ai_models`) **56/56 bayt-birebir**, çıkış kodu 0.
>
> ⛔ **Lisans yarısı (6b) KAPATILDI — **SAHİP KARARI 2026-09-21: YAPILMAYACAK.**** Başlık eskiden yalnız `⏳`
> taşıyordu ve bitmiş olan bütünlük doğrulamasını da yapılmamış gösteriyordu; iki yarı ayrı
> işaretli kaldı, ama lisans yarısı artık **açık iş değildir**.

```powershell
# Bütünlük: dağıtılan model SHA256'ları beklenenle eşleşiyor mu (bozulma/değişim yok):
# ⚠️ D6.71 (s): launcher kurulumunda model kökü KURULUM dizinindeki `ai_models`'tır (`launcher/core/src/install.rs`,
#    `PEMF_AI_MODELS_DIR`); `%PROGRAMDATA%\PEMF_GUI\ai_models` arama sırasındaki 2. köktür. Manifest `.json`/`.txt` da kapsar —
#    bu süzgeç bütünlüğün tamamını göstermez; tam doğrulama: `tools/release/model_seal.py --dogrula`.
Get-ChildItem "C:\ProgramData\PEMF_GUI\ai_models\*" -Recurse -Include *.onnx,*.pt |
  ForEach-Object { "{0}  {1}" -f (Get-FileHash $_ -Algorithm SHA256).Hash, $_.Name }
```

- ~~Her modelin **lisansı** (ONNX/YOLO/sklearn/librosa türevleri) ticari-kullanıma uygun mu — envanter çıkar.~~
  ⛔ YAPILMAYACAK (sahip kararı 2026-09-21 · Ö.4-Y4) — talimat tarihsel kayıttır; AGPL kalemi `docs/AGPL-DECISION.md`'de.
- Klinik-doğruluk: modellerin validasyon metrikleri (kod denetimi kapsamı DIŞI — klinik ekip).

## ⏳ 7 — Yük/soak davranışı (CİHAZDA / STAGING)

```powershell
# HTTP + WebSocket soak (canlı yolları zorlar) — uzun süre çalıştır:
# (--port ZORUNLU; RSS o portu DİNLEYEN süreçten okunur. /ws ön-uçuşu geçmezse koşu başlamaz (2);
#  /ws koparsa, RSS okunamazsa ya da tek örnek alınırsa sonuç TEMİZ DEĞİLDİR — SUPHELI /
#  OLCULMEDI — ve çıkış ≠0. Ön-denetim: python -c "import psutil, websockets")
python tools\dev\soak_http_ws.py --port 8000 --dakika 4320 --aralik 60
# ⛔ soak_publish_5hz_8coil.py ESP kapalıyken (varsayılan) hiçbir şey ölçmez — kullanmayın.
# Paralel izleme (her 30sn): süreç belleği + DB büyümesi
# ⚠️ D0Ö.15 ek: eski döngü "PEMF*" ile launcher'ı da eşliyordu (birden çok süreçte WorkingSet64
#    dizi olur, /1MB hata verir) ve birden çok .db varken Length boyut değil DOSYA SAYISI dönüyordu.
while ($true) {
  $ram = (Get-Process -Name PEMF_Backend -EA SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum
  $db  = (Get-ChildItem "C:\ProgramData\PEMF_System\PEMF_GUI\*.db" -EA SilentlyContinue |
          Measure-Object Length -Sum).Sum
  "{0}  RAM={1}MB  DB={2}KB" -f (Get-Date -Format HH:mm:ss), [int]($ram/1MB), [int]($db/1KB)
  Start-Sleep 30
}
```

- **Bellek sızıntısı:** RAM saatler içinde monoton artıyorsa sızıntı (WS/coil-run/sensör buffer).
- **WS kararlılığı:** istemci bağlı kalıyor mu, "Concurrent send" hatası logda var mı.
- **DB büyümesi:** dakika-ortalama sayesinde ~bobin başına ~20 satır/seans olmalı (ham veri değil).

## ⏳ 1 — Firmware güvenlik satürasyonu (DONANIM BENCH)

Backend'de tedavi **duty tavanı ve sıcaklık eşiği bilinçli yok** (B-1.5 · Y9 — geri EKLENMEZ); termal kesme hiçbir
katmanda YOK (A-47). ⚠️ **Frekans ve faz protokol-geçerlilik sınırı ise backend'de VAR ve TAŞIYICIDIR**
(`device/stm32_protocol_limits`: STM 1–25000 Hz, faz 0–360°, ESP ≤1000 Hz — `hardware_controller.py`
`normalize_frequency_hz` / `normalize_phase_deg`, `api_server.py` `normalize_esp_frequency_hz`): firmware aralık dışı
freq/fazı satüre ETMEZ, NACK'ler (`main.c` `RANGE coil=… field=freq|phase`) → sınır kaldırılırsa bobin sessizce sürülmez.
Duty üst sınırı FIRMWARE'dedir ve TAŞIYICIDIR: kip tavanının üstü NACK (`DUTY_MAX_BIPOLAR` 0,5 · `DUTY_MAX_UNIPOLAR` 1,0 —
D1.101 · Y20), ISR bipolar darbeyi `tpp/2 − DDS_BIPOLAR_GAP_TICKS` ile kıstırır (shoot-through). Bench:

- STM32'ye kip tavanının **üstünde** duty gönder (ör. bipolar bobine duty=%60) → kart NACK'lemeli, bobin sürülmemeli;
  tavana eşit duty (%50) → skopta iki faz ASLA aynı anda aktif olmamalı (shoot-through yok). Backend'i atlayan ham seri
  paketle aralık dışı freq (ör. 30000 Hz) → `RANGE … field=freq` NACK. ~~fiziksel olarak satüre mi ediyor, aşırı-ısınmada
  kesiyor mu? Osiloskop + termal kamera ile ölç.~~ (A-47: termal kesme YOK — ölçülecek bir kesme yoktur; sıcaklık yalnız
  ölçülür ve gösterilir.)
- **Tıbbi cihaz için:** bu, yazılı **güvenlik-dosyası (safety case)** ile kanıtlanmalı — kod okuması
  bu iddiayı test etmez. Bu, B-1.5 "yazılı risk-kabulü"nün donanım tarafı.

## ⏳ 9 — firmware `[FIX-1c]` duty geçişi (DONANIM BENCH) · **YAYIN ÖNCESİ ZORUNLU**

> ### ⚠️ DÜZELTME 2026-09-17 — buradaki "✅ SAHİP TEYİDİ 2026-08-20" YANLIŞTI
>
> Bu başlık **"✅ … SAHİP TEYİDİ 2026-08-20: reflash + tezgâh sorunsuz"** diyordu. Ölçüldü:
> o teyit **bu maddeyi kapsamıyor**. Kanıt zinciri:
>
> | Kanıt | Bulgu |
> |---|---|
> | ✅'i ekleyen commit | `bfbcf78` — §9 · §11 · §12 · §13 başlıklarına **aynı commit'te aynı cümle** |
> | O commit'in mesajı | *"FIRMWARE (**S3 + 8266** REFLASH gerekir)"* — saydığı üç madde de ESP; STM32 `[FIX-1c]` **listede yok** |
> | Aynı commit'in eklediği §14 | *"S3+8266 REFLASH — **STM DEĞİŞMEDİ**"* — yani o turda STM'e hiç dokunulmadı |
> | Bu bölümün gövdesi | *"⚠️ BU DÜZELTME TEZGÂHTA ÖLÇÜLMEDİ"* uyarısı `bfbcf78`'de **hiç düzenlenmedi** — çünkü gerçekten ölçülmemişti |
>
> **Neden bu yön daha tehlikeli:** bayat bir "yapılacak" etiketi işi gereksiz yere açık tutar;
> bayat bir **"yapıldı"** etiketi ise doz güvenliğiyle ilgili bir tezgâh doğrulamasını
> *yapılmış sayar*. Bu madde, frekans **artırıldığında** duty tick'inin bayat kalıp istenen
> dozun **4,78 katına** kadar on-time üretebilmesiyle ilgili.
>
> ⚠️ **Üstelik artık iki kat gerekli:** STM sürüş dalgası HG-2 (`356d576`) ile **asimetrik
> DC-bias'lıdan simetrik bipolara** çevrildi (bkz. `firmware/README.md` "DALGA SÖZLEŞMESİ DEĞİŞTİ"). Eski bir STM tezgâhı
> yapılmış olsaydı bile o ölçüm **geçersiz** olurdu — `[FIX-1c]` doğrulaması **yeni firmware üzerinde** yapılmalı.
> Pratikte: güncel firmware karta yakıldıktan sonra (Faz 2 `tools/dev/stm_flash_cli.py`) **aynı tezgâh oturumunda** ölçün.
> ~~§16 reflash'ı ile~~ — §16'daki elle reflash + doz kalibrasyonu KALDIRILDI (Ö.4-Y5; geri EKLENMEZ).
>
> Özet tablosundaki `⏳ … YAYIN ÖNCESİ ZORUNLU` satırı **doğruydu**; yanlış olan bu başlıktı.

**Neyi doğrulayacağız.** Denetim (2026-08-17) enerjili bir bobinin frekansı **ARTIRILDIĞINDA**
duty tick'inin bayat kaldığını buldu: `g_tpp` yeni (küçük) periyoda göre yazılıyor ama
`g_duty_ticks` eski (büyük) periyottan kalıyor → ~1 sn tek-polarite ve istenen dozun 4,78×'ine
kadar on-time. Düzeltme `firmware/stm32_pemf/Core/Src/main.c` içindeki `[FIX-1c]` bloğu: duty tick'i eski/yeni periyot
ORANIYLA yeniden ölçekliyor ve kip başına klempliyor (`max_d_now`): bipolar bobinde
`((int32_t)(g_tpp[i] / 2U) - DDS_BIPOLAR_GAP_TICKS)` (yarım periyot − yapısal boşluk, HG-2), tek-bacak (unipolar) bobinde
`((int32_t)g_tpp[i] - 1)`; ~~`g_tpp - 1 - DDS_DEAD_TIME_TICKS`~~ HG-2 öncesi formüldü (`DDS_DEAD_TIME_TICKS` KULLANIM DIŞI, 0).

⚠️ **BU DÜZELTME TEZGÂHTA ÖLÇÜLMEDİ.** Koşan şey C kodu değil, ISR'ın Python modelidir
(`firmware/tests/test_firmware_freq_raise_duty.py`) — deponun kendi `test_firmware_stop_latency.py`
yaklaşımıyla aynı sınır. C kaynağındaki düzeltmenin VARLIĞINI ayrı bir yapısal kapı denetliyor ve
mutasyonla doğrulandı, ama **hiçbiri tezgâh doğrulaması değildir**. Gerçek donanımda ölçülmeden
yayınlanmasını önermiyorum.

### Kurulum

- STM32 kartı + **tek** bobin (bobin 1 yeter), akım probu ya da bobine seri düşük-değerli şönt.
- Osiloskop: 2 kanal — CH1 = sürücü çıkışı (H-köprü faz A), CH2 = faz B. Zaman tabanı 200 ms/div
  (geçiş yakalama), sonra 5 ms/div (duty ölçümü). Tetik: **tek-atış (single)**, CH1 yükselen kenar.
- Backend'i simülatörsüz (`PEMF_SIMULATE` YOK) çalıştır; komutlar `POST /api/coil/1/control` ile.

### Ölçüm 1 — 1 Hz → 2 Hz (küçük artış)

1. `{"freq":1,"duty":50,"phase":0,"duration":5,"start":true}` gönder, dalga oturana kadar bekle.
2. Osiloskobu tek-atışa al, `{"freq":2,"duty":50,"phase":0,"duration":5,"start":true}` gönder.
3. **KABUL ÖLÇÜTÜ:** geçiş anında tek-polarite (yalnız CH1 ya da yalnız CH2 aktif) süresi
   **≤ 250 ms**. Model bu değeri bekliyor; ölçülen değeri yaz.
4. Geçişten sonra kararlı durumda duty oranını ölç: **%50 ± %2** olmalı (ölçeklenmiş, bayat değil).

### Ölçüm 2 — 1 Hz → 100 Hz (büyük artış, asıl vaka)

1. `{"freq":1,"duty":50,...}` → oturt.
2. Tek-atış tetikle, `{"freq":100,"duty":50,...}` gönder.
3. **KABUL ÖLÇÜTÜ (ikisi birlikte):**
   - tek-polarite süresi **≤ 250 ms**;
   - geçiş penceresindeki on-time oranı, **iki uç noktanın (eski %50, yeni hedef %50) HİÇBİRİNİ
     AŞMAMALI**. ⚠️ Bu ölçüt bilerek böyle: aşağı-slew (inrush/EMI) **KASITLIDIR** ve %50→%5 geçişi
     enerjiyi AZALTIR, yani "ilk 500 ms'de dozun 4,78×'i" yanlış bir değişmezdir. Doğru soru
     "oran iki uçtan birini aştı mı".
4. **Karşıt-kanıt (regresyon kapısı):** 100 Hz → 1 Hz (frekans AZALIŞI) ölç. Bu yönde düzeltme
   ÖNCESİNDE de sorun yoktu; ölçüm sonrası duty **%50 ± %2** kalmalı ve tek-polarite penceresi
   olmamalı. Düzeltme bu yönü BOZMAMALI.

### Ölçüm 3 — klemp sınırı

1. `{"freq":1,"duty":50,...}` → oturt, sonra `{"freq":25000,"duty":50,...}` (bipolar tavana EŞİT istek kabul edilir;
   ~~`"duty":95`~~ bugün kart tarafından NACK'lenir — `DUTY_MAX_BIPOLAR` 0,5, D1.101 · Y20).
2. **KABUL ÖLÇÜTÜ:** ölü-zaman ihlali YOK (iki faz aynı anda AKTİF OLMAMALI, tek örnek bile).
   Klemp bipolar bobinde `((int32_t)(g_tpp[i] / 2U) - DDS_BIPOLAR_GAP_TICKS)` yapısal boşluğuna + açılıştaki NOP
   dead-time'a dayanır; ~~`DDS_DEAD_TIME_TICKS` şu an 0 olduğu için klemp `g_tpp - 1`'e dayanıyor~~ (HG-2 öncesi).
   Donanımda ölü-zaman sürücü tarafından da sağlanıyorsa bunu da yaz.
3. **Karşıt-kanıt:** `{"freq":1,"duty":95,...}` → kart NACK'lemeli (`kip=` gerekçesi), bobin sürülmemeli.

### Kayıt

Her ölçüm için: ekran görüntüsü + ölçülen tek-polarite süresi (ms) + kararlı duty (%) +
firmware sürümü/commit'i. Sonuçları bu bölümün altına ekle. ⚠️ Tıbbi cihaz için bu, yazılı
**güvenlik-dosyasının** parçasıdır — kod okuması bu iddiayı test etmez.

## ⏳ 10 — `resolve_device` tazelik penceresi (CANLI SUPABASE · **SAHİBİN ELLE YAPACAĞI ADIM**)

**Bulgu (denetim 2026-08-17).** `resolve_device` RPC'si satırı **sunucuda**
`last_seen > now() - interval '5 minutes'` ile eliyordu; mobil uygulamanın `deviceRegistry.STALE_MS`i
de 5 dakika. İki pencere **eşit** olduğu için bayat satır istemciye hiç ulaşmıyordu:
`_cozumle`nin `durum:"bayat"` dalı ve `netDiag`nin `bayat → cihaz_kapali` teşhisi **ölü koddu**.
Sonuç: cihaz 5 dakikadan uzun süredir kapalıysa kullanıcı `{durum:"yok"}` alıyor ve ekranda
**"Kodu kontrol edin"** yazıyordu — oysa kod DOĞRU, cihaz KAPALI. (2026-08-12 saha bildiriminin
aynısı: kullanıcı defalarca kodu kontrol ediyor.)

**Depoda yapılanlar.** `backend/server/src/pemf_backend/database/supabase_devices.sql` penceresi 30 güne çıkarıldı (yalnız YENİ
kurulumları etkiler) ve `frontend/ui/src/services/pairing.ts`in `default` mesajı iki sebebi birlikte
söyleyecek şekilde dürüstleştirildi. Kapı: `backend/server/tests/test_stale_device_shown.py` (10 mutasyonla
doğrulandı) — değişmez "**sunucu penceresi istemci `STALE_MS`inden GENİŞ olmalı**".

**⚠️ ELLE YAPILACAK.** Yayında olan projede kurulum betiği **tekrar çalıştırılamaz**
(`backend/server/src/pemf_backend/database/README.md`: sırsız v1 aşırı-yükleri geri gelir). Bu yüzden dar kapsamlı bir dosya var:

1. Supabase Dashboard → **SQL Editor** → `infra/supabase/resolve_device_stale_visible.sql` içeriğini
   yapıştır → **Run**. (Tek transaction; yalnız `resolve_device`i değiştirir, `upsert_device`e
   dokunmaz.)
2. **KABUL ÖLÇÜTÜ:** cihazı kapat, **10 dakika** bekle, telefonda eşleştirme kodunu gir. Görülmesi
   gereken: *"Cihaz kayıtlı ama şu an çevrimdışı görünüyor…"*. Hâlâ *"…çevrimiçi cihaz
   bulunamadı…"* çıkıyorsa SQL uygulanmamıştır.
3. **Karşıt-kanıt:** cihaz AÇIKKEN aynı kodu gir → normal bağlanmalı (*"Cihaz eşleştirildi ✓"*);
   ve **rastgele/yanlış** bir kod gir → *"…çevrimiçi cihaz bulunamadı…"* gelmeli.

**APK/web yayını GEREKMEZ:** sahadaki uygulamada `bayat` dalı zaten yazılı; SQL uygulandığı an
doğru mesaj görünmeye başlar. (Yeni `default` metni bir sonraki yayında gelir.)

**Güvenlik notu — bu genişletme bağlanma kararını DEĞİŞTİRMEZ.** İstemci `STALE_MS`i 5 dakikada
kalıyor ve `pairing.cihazaBaglan` ile `getRemoteUrlForDevice` yalnız `durum === "bulundu"`e bakıyor
→ bayat/zehirlenmiş `tunnel_url` hiçbir zaman kullanılmaz. Genişletme yalnızca **sebebi** istemciye
taşır. Ayrıca RPC hâlâ tam `device_id` VEYA tam 6-haneli `pairing_code` istiyor (parça/joker yok) ve
tablo dökümü kapalı.

## ✅ 11 — S3/8266 süresiz-tavan RESUME kalıcılığı (DONANIM BENCH) — SAHİP TEYİDİ 2026-08-20: reflash + tezgâh sorunsuz

**Ne değişti (2. tur denetimi [1.3], 2026-08-20):** (a) S3 `loadState`, kümülatif süresiz-mod
birikimini `_beginOutput`a PARAMETRE geçirir — içerideki `forceSaveState` NVS'e artık ≈0 değil
DOĞRU değeri yazar; (b) her resume BİR KAYIT ARALIĞI (`NVS_KAYIT_ARALIGI_MS` = 30 sn) TABAN
sayılır ve HEMEN kalıcılaştırılır (S3: `_beginOutput` içindeki kayıt; 8266: `restorePWMState`
sonundaki `savePWMState`). Yön fail-safe: resume başına en fazla 30 sn ERKEN durma.

**Tezgâh prosedürü (skop/termal gerekmez; seri log yeter):**
1. Cihaza `duration=0` (süresiz) START gönder; ~2 dk çalıştır.
2. Gücü ANİDEN kes (soft reset DEĞİL), 5 sn içinde geri ver → log'da "NVS'den devam"/"EEPROM'dan
   yuklendi ve suresiz devam" görülmeli.
3. **20 sn içinde** gücü TEKRAR kes, geri ver. KABUL: ikinci resume'da devralınan birikim
   İLKİNDEN BÜYÜK olmalı (log'a `_suresizGecenMs` başlangıç değeri eklenerek ya da NVS/EEPROM
   dökümüyle doğrula) — eski S3 davranışında bu ikinci resume birikimi ≈0'a düşürüyordu.
4. Adım 2-3'ü betikle ~10 kez tekrarla: birikim her çevrimde ≥30 sn artmalı (taban).
5. **Karşıt-kanıt:** operatörden YENİ bir START gönder → birikim SIFIRLANMALI (pencere tazelenir);
   `duration>0` (süreli) seans + tek resume → kalan süre eski davranışla aynı (taban uygulanmaz;
   8266'da EEPROM artık resume'da da yazıldığı için kalan süre resume'lar arası KORUNUR).

**Kod-düzeyi kilit:** `firmware/tests/test_plan_a_deadman.py` (A-1 TAMAMLAMASI bölümü — yorum-soyulmuş
kaynakta sıra/taban kapıları + ayrıştırıcı model; mutasyonla doğrulandı). Koşan şey C kodu değil
Python modelidir — bu bölüm tezgâhta ölçülmeden REFLASH yayınlanmamalı.

## ✅ 12 — S3 faz-senkron latch'i boşta birikmez (DONANIM BENCH) — SAHİP TEYİDİ 2026-08-20: reflash + tezgâh sorunsuz

**Ne değişti (2. tur denetimi [4.3], 2026-08-20):** `syncPulseISR` PWM pasifken PB1 darbelerini
artık tamamen YOK SAYAR (ne sayar ne latch'ler). Eskiden seans bitince donan `s_tick` kilit
penceresindeyse boşta gelen 8 darbe sync'i kapatıyor, AYNI frekanslı sonraki seans (AI Pro hep
1 Hz → `freqChanged=false` → latch bilinçli korunur) faz senkronsuz koşuyordu.

**Tezgâh prosedürü (STM bobin-1 çalışır durumda, PB1→GPIO7 bağlı):**
1. S3'te AI Pro (1 Hz) seansı başlat → status'ta `sync_disabled:false` + `sync_ignored` yaklaşık
   sabit olmalı (kilitleniyor).
2. Seansı bitir; STM bobin-1'i ÇALIŞIR bırak; ≥10 sn bekle (boşta ≥10 PB1 darbesi).
3. AYNI frekansla (1 Hz) ikinci seansı başlat. KABUL: status'ta `sync_disabled:false` kalmalı ve
   `sync_locked` artmaya devam etmeli — eski davranışta bu ikinci seans `sync_disabled:true` ile
   (tek faz) koşuyordu. Boşta beklerken `sync_locked/ignored` sayaçları da ARTMAMALI (adım 2'de not al).
4. **Karşıt-kanıt (HG-3 asıl koruması bozulmadı):** STM bobin-1 100 Hz'deyken S3'ü 1 Hz MANUEL
   sürüşe al → seans İÇİNDE latch yine oluşmalı (`sync_disabled:true`, DC-yapışma önlenir).

**Kod-düzeyi kilit:** `firmware/tests/test_s3_sync_dc_stick.py` ([4.3] bölümü — aktiflik semantiği modele
eklendi + ayrıştırıcı + yorum-soyulmuş yapısal kapı; mutasyonla doğrulandı).

## ✅ 13 — Kardeş-birim sözleşme paritesi (DONANIM BENCH) — SAHİP TEYİDİ 2026-08-20: reflash + tezgâh sorunsuz

**Ne değişti (2. tur denetimi [5.1]+[5.2]+[5.3], 2026-08-20):** (a) 8266 `pwm_remaining_time` artık
S3 gibi SANİYE yayınlar (eski ham milisaniyeydi — 1000×); (b) 8266 `restorePWMState` süreli seansta
`_pwmDurationSec`i kalan süreden geri kurar (eski: status resume sonrası `pwm_duration=0` = SÜRESİZ
nöbetçisi raporluyordu); (c) S3 `UPDATE` fazı yalnız `phase` anahtarı VARSA değiştirir (SET_PARAMS dalı 15. partide kaldırıldı)
(PHASE_BELIRTILMEDI nöbetçisi — fazsız komut çok-bobinli faz desenini artık sıfırlayamaz).

**Tezgâh prosedürü:**
1. **[5.1]** Bobin 8'de 10 dk'lık süreli seans başlat; ~1 dk sonra `pemf/coil/8/status` payload'ını
   dinle. KABUL: `pwm_remaining_time` ≈ 540 (SANİYE) — eski firmware ≈ 540000 (ms) yayınlardı.
   S3 (bobin 6/7) aynı senaryoda aynı mertebeyi yayınlamalı (parite).
2. **[5.2]** Bobin 8'de 10 dk'lık seans; ~2 dk sonra ESP'yi güç-çevrimle. Resume sonrası status:
   `pwm_duration` > 0 (kalan süre mertebesinde, ~480±30 — EEPROM aralık tabanı dahil) VE
   `pwm_remaining_time` ile tutarlı. **Karşıt-kanıt:** süresiz (duration=0) seans + güç-çevrimi →
   `pwm_duration` 0 KALMALI (süresiz sözleşmesi).
3. **[5.3]** S3 bobin 6-7'ye AI Pro faz desenli seans (örn. 0°/180°) başlat; ardından `phase`
   ANAHTARSIZ bir `update` (yalnız freq/duty) yayınla. KABUL: skopta iki bobin arasındaki faz farkı
   KORUNUR (eski firmware ikisini de 0°'a çekerdi). **Karşıt-kanıt:** `phase` AÇIK gönderilen update
   fazı değiştirmeli; fazsız TAZE start 0°'dan başlamalı.

**Kod-düzeyi kilit:** `firmware/tests/test_esp_sibling_unit_parity.py` (yorum-soyulmuş yapısal kapılar +
karşıt-kanıtlar; 4/4 mutasyonla doğrulandı). Koşan şey C değil — tezgâhta ölçülmeden REFLASH yayınlanmamalı.

## ⏳ 14 — İKİNCİ REFLASH DELTASI: crash-loop ikizi + ölü-yüzey kaldırma + LWT + tek-atımlık olaylar (DONANIM BENCH · S3+8266 REFLASH — STM DEĞİŞMEDİ)

**Bağlam:** ~~§9-13 tezgâhı~~ §11-13 (ESP) tezgâhı 2026-08-20'de sahip tarafından koşuldu (sorunsuz) — ⚠️ §9 (STM
`[FIX-1c]`) o oturumda ÖLÇÜLMEDİ (bkz. §9 düzeltme bloğu, D6.48). AYNI GÜN sahip
onayıyla firmware'e dört değişiklik daha girdi (12/15/16. partiler) → S3+8266 için YENİ bir
reflash gerekir; STM32'ye dokunulmadı.

**Ne değişti:**
  (a) 12. parti — SÜRELİ resume tabanı: <30 sn crash-loop'ta süreli seans artık her çevrimde
      ≥30 sn kısalır ve biter (eski: hiç bitmezdi). Süresiz taban ([1.3]) aynen.
  (b) 15. parti — set_params/sync_all/start_at yüzeyleri ve broadcast abonelikleri KALDIRILDI;
      start artık her iki cihazda koşulsuz HEMEN başlar.
  (c) 16. parti — LWT willRetain=false (5 connect); S3 tek-atımlık olaylar kuyruk doluyken
      kaybolmaz (restore + ACK sınırlı bekleme).

**Tezgâh prosedürü:**
1. **(a)** Bobin 8'de (ve S3'te) 5 dk'lık SÜRELİ seans başlat; cihazı ~20 sn aralıklarla 15+ kez
   güç-çevrimle (brown-out benzetimi). KABUL: seans en geç ~5 dk + birkaç çevrim içinde BİTER ve
   yeniden başlamaz (eski firmware süresiz sürerdi). Karşıt: tek kesintili normal resume'da kalan
   süre en fazla ~30 sn kısalır.
2. **(b)** `pemf/coil/6/control`e `{"command":"set_params",...}` ve `sync_all` yayınla → 8266'da
   "Unknown command"; S3'te sessiz yok-sayma; `start_at`li start HEMEN başlar. Karşıt: normal
   start/stop/update/SELFTEST akışları aynen.
3. **(c)** Bobini başlat, ESP'nin fişini çek → backend ~keepalive'da "bağlantı kesildi" göstermeli
   (LWT canlı teslim — davranış DEĞİŞMEDİ). Ardından `mosquitto_sub -t pemf/coil/+/events
   --retained-only` → HİÇ retained offline KALMAMALI (eski: kalıyordu). E-stop ACK round-trip'i
   mdns penceresinde de teyit olmalı (backend "onay gelmedi" alarmı YOK).

**Kod-düzeyi kilitler:** firmware/tests/test_timed_crashloop_twin.py · test_dead_command_surfaces_removed.py ·
test_esp_lwt.py · test_s3_oneshot_loss.py (hepsi mutasyonla doğrulandı). C bu makinede
derlenmediğinden İLK DERLEME Arduino IDE'de yapılacak — derleme hatası çıkarsa kaldırma
turundaki artık-referans demektir (kapılar yakalamadıysa bildirin).

---

## ⏳ 15 — Araştırma AI Pro: fantom/petri 3B çerçevesi ve kapalı döngü (KABİN TEZGÂHI · SAHİBİN ELLE YAPACAĞI ADIM)

**Bağlam:** Araştırma modunda AI Pro artık kedi yerine iki modelle çalışıyor (Fantom Tümör, Petri
Kuyu — plan: `docs/research-ai-pro-phantom-petri-plan.md`).

> **GÜNCEL (30-12-2026 · Y805, 2.4.5):** petri sürüşü üründe **AÇIK** (fantom Y422'den beri açık); konum kabin kalibrasyonundan gelir,
> kalibrasyon + kuyu aralığı + kabin içi kapıları ve operatör onayı şart. `PEMF_PETRI_AIPRO_SURUS=0` yalnız KAPATIR. Aşağısı ArUco
> dönemindeki kapalı kararın TARİHÇESİDİR.

O dönemde sürüş kapalıydı. Sebep ölçülmüş bir belirsizlik, tahmin değil:

  · Karar #6'ya göre fantom/petri kabinde YATAY, tabanın hemen üstünde duracak. ~~Kamera lensi de
    taban hizasında (Y=−25 cm) olduğu için ışın hedef düzlemini SIĞ açıyla keser: gerçek bir
    fotoğrafta kuyu konumu kabin DIŞINA düştü (−97 · −24 · +1096 cm). Eski (Z=0) düzlemle aynı
    fotoğraf (−2,3 · +7,7 · 0,0) cm veriyor.~~ ⚠️ **L1-7.4 · D1.100:** bu "sığ açı / kabin dışı" ölçümü HATALI POZUN
    ürünüydü (dönüşüm kamera orijinini döndürmüyordu); düzeltilmiş dönüşüm yatay düzlemi fiziksel pozda < 5 mm çözer
    (`backend/ai/tests/test_coord_transform_physical_pose_accuracy_reject.py`). Bugünkü kabin T2B'de ölçüldü (aşağıda GÜNCEL).
  · Fantom doz modelinin eğitim aralığı x −5,7…−3,1 · y −6,0…+6,1 · z −3,6…+4,0 cm — yani model
    kabin ORTASINA yakın duran bir fantomla eğitilmiş. Taban yerleşimi (y ≈ −24 cm) bu aralığın
    tamamen dışında kalır (arayüz bunu "eğitim aralığı dışında" diye yazar ama doğru çerçeve
    olmadan sayı zaten anlamsızdır).

> ⚠️ **BU DEĞERLER GEÇİCİ — sahip notu (2026-09-09): "kamera ile fantom ve petri konumları için
> sahada tekrar düzeltme yapacağım".** Aşağıdaki işaret kenarı (15 cm), köşe yerleşimi (11/11 cm),
> hedef düzlemi (tabandan 5 cm) ve kamera konumu (`fixed_position_cm`) SAHADA ölçülüp
> güncellenecektir. Yazılım tarafında yapılacak tek iş yaml'daki sayıları değiştirmektir; kod
> değişikliği GEREKMEZ. Ölçüm bitene kadar `PEMF_ARASTIRMA_AIPRO` **0** kalır.

**2026-09-09 SAHİP ÖLÇÜSÜ yapılandırmaya yazıldı:** işaret kenarı **15 cm** (yeni basılı sayfa
`PEMF_ArUco_Marker_5X5_50_ID0_15cm_A4.pdf`; 10 cm sayfası SİLİNDİ), köşe yerleşimi 8/8 → **11/11 cm**
(15 cm işaretin sessiz bölgesi 8 cm'lik merkezde duvardan taşardı), hedef düzlemi **tabandan 5 cm**
(`hedef_duzlem_eksen: "Y"`, `hedef_duzlem_cm: -20.0`).

> ~~⚠️ **ÖLÇÜLDÜ: tabandan 5 cm de mevcut kamera konumuyla YETMİYOR.** Gerçek ArUco'lu fotoğrafta
> kuyu (−48,3 · −20,0 · **+445,4**) cm çıkıyor = kabin dışı; `Y = 0` (kabin ortası) ve eski dikey
> düzlem sağlam. Sebep aynı: kamera lensi taban hizasında (Y = −25), 5 cm'lik yükseklik ışını hâlâ
> sığ açıyla kesiyor. Bu yüzden bayrak 0 kalıyor ve aşağıdaki adım 4 bir SEÇİM gerektiriyor.~~ (TARİHÇE — hatalı poz, D1.100.)
>
> ⚠️ **GÜNCEL (T2B tezgâhı 2026-10-23 · üç kabin YAML'ı):** `cabin_extent_cm: [55.5, 35.0, 40.5]` · işaret 10 cm, TABAN camının
> üstünde (`normal_axis_in_cabin: "+Y"`) · lens tavan camının üstünde, `fixed_position_cm: [2.75, 19.5, -12.25]`,
> `to_marker_cm: 40.3` · petri `hedef_duzlem_cm: -17.2`. Petri deney yerinde **24/24 kuyu** (±1,3 cm) ölçüldü; fantom ölçülmedi.
> Yukarıdaki 15 cm / 11×11 cm / `-20.0` değerleri ve aşağıdaki adım 1'in arka-duvar formülü (65×50×50) TARİHÇEDİR — güncel
> yerleşim `backend/ai/src/pemf_ai/CABIN_SETUP_GUIDE.md` §0. Bayrak yine **0** (Y145 — açma kararı sahibin).

**Yapılacak ölçüm (seçenekler ve tablo: `backend/ai/src/pemf_ai/CABIN_SETUP_GUIDE.md` §0.5):**
1. Kabin işaretini (15 cm, A4 ArUco) arka duvara DÜZ ve duvara PARALEL yapıştır (merkez sol
   duvardan 11 cm, tavandan 11 cm). YAPIŞTIRDIKTAN SONRA CETVELLE ÖLÇ ve gerçek değeri yaz:
   `qr_to_origin_cm = [32.5 - a, -(25 - b), -25]` (a = sol duvardan, b = tavandan cm);
   `to_marker_cm`i de yeniden hesapla (kapı: backend/ai/tests/test_cabin_config_65x50x50.py).
2. Hedef tepsisinin yüksekliğini ölç ve `hedef_duzlem_eksen: "Y"` + `hedef_duzlem_cm: <ölçülen>`
   yaz (varsayılan hâlâ eski davranış: `"Z"` / 0,0 — AI Hub tek-foto analizi bozulmasın diye).
3. Kabinde bilinen bir noktaya (ör. tepsi merkezinden 10 cm sağa) hedef koy; Kontrol → AI Pro →
   Hazırlığı Başlat ile önizlemede okunan **Konum (mm)** değerini şeritten oku. KABUL: okunan
   koordinat elle ölçülen konumla ±2 cm içinde ve kabin sınırları içinde.
4. Fantom için: fantomu modelin eğitim aralığına (kabin ortasına) yükseltmek mi, kamerayı üst
   köşeye taşımak mı — karar ölçüme göre verilir. Kamera taşınırsa **kedi akışı yeniden
   doğrulanmalıdır** (aynı kamera onu da besliyor).
5. Y805'ten beri petri varsayılan açıktır; bir cihazda kapatmak için `PEMF_PETRI_AIPRO_SURUS=0` yazılır.
   **NSSM servis kipinde** kurulum bunu servis ortamına yazar; **launcher kipinde** `device.env`'e yazmak ETKİSİZDİR — launcher
   bayrağı yalnız kendi ortamında TANIMLIYSA aynen geçirir (`launcher/core/src/install.rs` `ENV_PETRI_AIPRO_SURUS`; varsayılan
   yazmaz). 2.4.4 ve öncesinin adı `PEMF_ARASTIRMA_AIPRO` artık okunmaz; backend `.env`i
   KENDİ okumaz. Doğrulama: `GET /api/ai/hazirlik?derin=1` yanıtında
   `arastirmaAiPro.acik == true`.

**Kabul kriterleri (bobinler BAĞLI):**
  · Hazırlık şeridi özneyi bulur ("fantom/petri plakası aranıyor" → "konumlandı").
  · 3B rozet "kabin işaretiyle doğrulandı ✓" der; işaret kadrajdan çıkarılınca öneri ÜRETİLMEZ
    (güven tavanı 0,25 < eşik 0,3) ve şerit sebebi söyler.
  · Onay ekranı: Hedef adı, Konum (mm), göreli alan (hedefte/çevrede), süre, 7/7 bobin.
  · Onayla → seans başlar; hedef kadrajdan çıkarılınca ~30 sn içinde bobinler DURUR ve şerit
    "hedef görülmüyor" der; hedef geri konunca sürüş kendiliğinden devam eder.
  · ACİL DURDUR her aşamada bobinleri durdurur (seans tipinden bağımsız).

**Kod-düzeyi kilitler (bunlar tezgâhın YERİNE GEÇMEZ):** backend/server/tests/test_ai_pro_research_flag.py ·
test_ai_pro_research_providers.py · test_ai_pro_research_real_pipeline.py ·
test_ai_pro_frame_research.py · test_coord_transform_characterize.py ·
test_ai_pro_ui_profile_table.py (hepsi mutasyonla doğrulandı).

---

## ⛔ 16 — DOZ KALİBRASYONU KALDIRILDI (sahip kararı 2026-09-21)

⛔ **DOZ KALİBRASYONU KALDIRILDI — sahip kararı 2026-09-21.** Prosedürün tamamı (duty→mT eğrisi, 7 bobin × 5 duty tepeden-tepeye tablosu,
prob mesafesi kaydı) **silindi**. Gerekçe: üründe bu eğriyi tüketen **hiçbir kod yok** —
cihaz duty gönderir, alanı sensörden okur; arayüz "Ayarlanan" ile "Ölçülen"i zaten ayrı
gösterir. Kalibrasyon bir yazılım özelliği değil, kâğıt kaydıydı.

> ⚠️ **Kararın bilinen bedeli, kayıt olsun diye:** arayüzdeki "Ölçülen (mT)" değeri
> işaretsiz `|B|` tabanlıdır ve sahada bobinler boştayken `0,589 mT` ölçüldü (dünya
> alanının ~12,5 katı) — yani yakındaki DC alan onu saptırıyor. Kalibrasyon tablosu
> kaldırıldığı için duty ile gerçek alan arasında başka bir bağ kalmadı.

**Reflash gerekliliği DURUYOR** ama artık elle iş değil: otomatik firmware güncellemesine
devredildi — bkz. [`docs/stm32-remote-update-plan.md`](stm32-remote-update-plan.md).

⚠️ Bu maddeyi açık-iş listelerine GERİ EKLEMEYİN.

---


## ✅ 17 — Donmuş EXE ürün senaryoları (BU ORTAMDA DOĞRULANDI · son: 2026-09-20)

> ⚠️ **Tarih ve kapsam (D6.72 · B-10.189):** son koşu 2026-09-20 (`4d7a1e7`: "48/48 bugün iki yeni artefaktta koşuldu");
> aşağıdaki ayrıntılı sonuç 2026-09-17 koşusudur. **Faz 3 açılış firmware denetimi / yakma yolu ÜRÜN DÜZEYİNDE ÖLÇÜLMEZ:**
> senaryolar EXE'yi `PEMF_SIMULATE=1`, `PEMF_FW_AUTO_UPDATE=0` ve `--no-headless-services` ile başlatır
> (`tools/dev/product_cases.py`) — bilinçli (Y2: klon / tezgâh backend'i karta yakmaz). Faz 3 commit'leri (2026-09-22)
> son koşudan SONRADIR.

**Betik:** `tools/dev/product_cases.py` · **Kapısı:** `tools/dev/tests/test_product_scenarios_gate.py`

### Neden test suiti yetmiyor

2026-09-13'te birim testler **yeşilken** ürün hasta geçmişini kaybediyordu: üçüncü bir yol
(şablon kopyalayıcı) açılışta önce davranıyordu ve hiçbir test o **sırayı** görmüyordu.
Suit "fonksiyon doğru mu" diye sorar; bu betik **"sevk edilen ikili, gerçek diskte, gerçek
açılış sırasıyla doğru mu"** diye sorar. İkisi ayrı sorulardır ve biri ötekinin yerine geçmez.

Aynı ders 2026-09-16/17 denetim turunda ikinci kez alındı: denetimin 13 iddiasından 10'u
**ölçüt yerine görünüşe** dayandığı için yanlış çıktı. Bu yüzden burada hiçbir madde kaynaktan
okunarak "doğrulanmış" sayılmaz.

### Nasıl çalıştırılır

```bash
# önce paketle (EXE bayatsa betik zaten DURUR)
pwsh -NoProfile -File tools/build/build_backend_exe.ps1

python tools/dev/product_cases.py HEPSI          # 48 senaryo
python tools/dev/product_cases.py A              # yalnız veri yolu
python tools/dev/product_cases.py C --exe <yol>  # başka bir paketi ölç
```

⚠️ Betik **bayat-ikili nöbetiyle** başlar: EXE izlenen kaynaklardan eskiyse ölçüm anlamsızdır
ve çalışma **durur**. Çalışma alanı depo ağacının dışındadır (senaryolar ACL-kilitli ve bozuk
dosyalar üretir). Makine anahtar deposu koşum öncesi/sonrası karşılaştırılır — ürün oraya
yazsaydı sahibin gerçek anahtarını ezme sınıfı doğardı; **yazmadı**.

### Gruplar ve korudukları

| Grup | Senaryo | Ne koruyor |
|---|---|---|
| **A** veri yolu | 16 | Düz→SQLCipher göçü (iki DB), **yarım göç kurtarması**, ACL-kilitli yedekten kurtarma, emanet politikası, idempotans, uçtan uca kalıcılık, bayat `.enc.tmp` artığı |
| **B** ürün yüzeyi | 15 | Ana React arayüzü + simülatör **gerçekten sunuluyor**, önbellek politikası, derin AI hazırlığı, kod koruması, çalışma-anı pip yasağı, araştırma AI Pro 409 kapısı, rota yüzeyinde ölü girdi yok |
| **C** güvenlik | 13 | Jeton zorlaması **E-stop/seans durdurmayı asla kapılamaz**, auth tünelde zorunlu–yerelde serbest, sağlık ucu launcher nonce'unu/cihaz kimliğini **tünele sızdırmaz** |
| **D** bozuk sır dosyası | 4 | `pemf_secrets.json` bozuksa **yeni anahtar ÜRETİLMEZ** (üretilse tüm şifreli tıbbi kayıt kalıcı okunamaz olurdu), karantina kanıtı kalıcıdır, operatörün çıkış yolu açıktır |

### Ölçülen sonuç (2026-09-17, EXE 15:16, 1.9.50)

**48/48 geçti.** Öne çıkanlar:

- **Yarım göç üründe toparlanıyor:** `db` YOK + `.plain.bak` VAR halinde backend ayağa kalkıyor,
  DB geri geliyor ve SQLCipher'a göçüyor. **Yedek ACL-KİLİTLİYKEN de** toparlanıyor — 2026-09-13
  saha arızasının tam sınıfı.
- **Tek bayrak artık iki DB'yi birden yönetiyor:** `PEMF_KEEP_PLAIN_BACKUP=1` hem hasta hem
  tedavi yedeğini emanete alıyor; eski ad `PEMF_KEEP_PLAIN_BAK` hâlâ onurlandırılıyor **ve iki
  DB için de ayrı ayrı uyarı veriyor**. (A1 öncesi bu bayrak yalnız bir tarafı etkiliyordu.)
- **Göç veriyi taşıyor:** "SQLCipher başlığı" yetmez — göç sonrası kayıt ürünün kendi API'sinden
  okundu.
- **Bozuk sır dosyası fail-closed:** yeni anahtar üretilmiyor, bozuk kopya karantinaya alınıyor,
  dosya silinse bile karantina kanıtı kararı sürdürüyor; kanıt kaldırılınca cihaz normal açılıyor.

### ⚠️ Bu koşumda ÜRÜN DEĞİL ÖLÇÜM ARACI yanlış çıktı (5 kez)

Kayda geçiyor çünkü aynı tuzak tekrar edecek:

| Belirti | Gerçek sebep |
|---|---|
| "Ana arayüz varlık sunmuyor" | Desen `/assets/` (Vite) aranıyordu; ürün **Expo** paketi, varlıklar `/_expo/static/...` |
| "XAI zinciri çözülmüyor" | `em_ref_stats_eksik: []` (boş liste = **iyi haber**) `all()` ile kırmızı yapıyordu |
| "Emanet log'u yok" | Backend `logs/backend_service.log`a yazıyor; yalnız stdout'a bakılmıştı |
| "buildId boş" | `get_build_id()` launcher'sız açılışta **bilerek** boş döner — uydurma değer üretmez |
| "Şema patladı" | `.plain.bak` elde uydurulmuş oyuncak şemayla kurulmuştu; şema **ürüne üretilir** |

**Kural:** bir senaryo kırmızı döndüğünde önce *"ölçüm doğru yerde mi bakıyor"* sorulur; ürün
suçlanmadan önce ölçüm aracı kanıtlanır.

### Takımın kendi kapısı

`tools/dev/tests/test_product_scenarios_gate.py` (bugün 14 test — 2026-10-28 ölçümü; ilk 8'i mutasyonla kırmızı görüldü) betiği
**koşturmaz** — CI'da EXE yoktur. Koruduğu şey takımın güvenilirliği: senaryo sayısının sessizce
küçülmemesi, **karşıt-kanıt** senaryolarının (A0 · B9b · C0 · C9) durması, bayat-ikili nöbetinin
`main`'den çağrılması ve bayatlıkta gerçekten **durması**, senaryo kodlarının benzersizliği,
sabit kullanıcı yolu bulunmaması, çalışma alanının depo ağacının dışında kalması.

> ⚠️ Karşıt-kanıt senaryoları neden zorunlu: C1–C4 "jeton zorlaması açıkken E-stop kapılanmıyor"
> der. Jeton kapısı **hiç çalışmasaydı** da aynı yeşili verirlerdi. C0 (kapı ücretli analizi
> gerçekten 402 ile reddediyor) olmadan o dördü hiçbir şey kanıtlamaz.

---

## ✅ 2a — Hasta anahtarı emaneti: ÖLÇÜLDÜ (2026-09-17) — etiket BAYATTI

**Bu satır uzun süre "❌ AÇIK (P0 sınıfı)" diye duruyordu. Yanlıştı.** Emanet 2026-09-13'te
kuruldu (`docs/VAULT-KEY-ESCROW.md`); tablo satırı güncellenmemişti. Denetim/doğrulama
belgelerinde **durum satırı kanıt değildir** — bu, aynı sınıfın bu depodaki 11. vakası.

Yanlış etiketin bedeli soyut değil: "❌ AÇIK" okuyan biri **zaten kurulu ve geçerli** bir
emaneti yeniden kurmaya girişir; `--yaz` ile yeni sürüm yazmak zararsızdır ama `--kur`/init
yolunda yanlış bir adım **mevcut emaneti kullanılamaz** hâle getirebilirdi. Bayat etiket,
gerçek açık maddeyi (makine-dışı kopya) de gizliyordu.

### Bugün ölçülen (komutlar ve çıktıları)

```bash
docker compose -f infra/docker/docker-compose.vault.yml up -d
python tools/dev/vault_escrow.py --ac        # Vault her restart'ta MÜHÜRLÜ başlar
python tools/dev/vault_escrow.py --durum
#   MUHURLU : False
#   KV mount: VAR
#   EMANET  : VAR (surum 1) alanlar=['_not','_veri_koku',
#             'auto.patient_fernet_key','auto.sqlcipher_key']

python tools/dev/vault_escrow.py --dogrula
#   ✓ auto.sqlcipher_key      : guncel
#   ✓ auto.patient_fernet_key : guncel
#   SONUC: EMANET GUNCEL.

python tools/dev/vault_escrow.py --tatbikat   # KURTARMA token'ı gizli istemle sorulur (ya da --token) — aşağıya bakın
#   [0] kurtarma token'i gecerli; kalan omur ~3650 gun
#   patients.db                ACILDI (2 tablo)   patients=1
#   pemf_treatment_history.db  ACILDI (15 tablo)  treatment_sessions=12
#   KARSIT KANIT: yanlis anahtar ✓ reddedildi (DatabaseError)
#   SONUC: TATBIKAT BASARILI — emanet gercekten kurtariyor.
```

### ⚠️ Neden `--dogrula` YETMİYOR — `--tatbikat` eklendi

`--dogrula` yalnız **iki değerin aynı olduğunu** söyler. Felaket anında iş görecek olan şey
**zincirin tamamıdır**: kurtarma token'ı → Vault → anahtar → SQLCipher → okunabilir tablo.
Aradaki halkalar (`sqlcipher3` binding sürümü, `PRAGMA key` tırnaklaması, dosya biçimi)
sessizce bozulabilir ve parmak izi karşılaştırması bunu **göremez**.

`--tatbikat` o zinciri koşturur. Sözleşmesi:

- ⚠️ **Zincirin ilk halkası KURTARMA token'ıdır** (D2.E05 · Y86): tatbikat onunla koşar — kök token
  KULLANILMAZ. Eskiden `--tatbikat` `--token`ı yok sayıp **kök token'la** koşuyordu; kurtarma token'ı
  iptal edilmiş olsa bile "TATBIKAT BASARILI" diyordu (ölçüldü, İG-9.86). Token `--token` ile ya da
  etkileşimli konsolda **gizli istemle** alınır; **verilmezse / kök token ise / kurtarma politikasını
  taşımıyorsa** tatbikat "kurtarma token'ı SINANMADI" der, **geçersizse** (iptal / süresi dolmuş)
  "TATBIKAT BASARISIZ" der — ikisinde de çıkış kodu 1.
- **Token yenileme adımı (A-84):** tatbikat kurtarma token'ının kalan ömrünü yazar; bir yıldan az
  kalınca `--token-uret` ile **yenisini üretip saklamayı** söyler (token `renewable=false`; eskisini
  yenisini sakladıktan sonra iptal edin). Vault'un varsayılan kira süresi 32 güne indirildi
  (`infra/docker/vault/config/vault.hcl`); kurtarma token'ı kendi açık 10 yıllık TTL'iyle üretilir.
- Anahtar **hiçbir biçimde yazdırılmaz** (ne tam ne kısmi).
- Gerçek DB'ye **dokunulmaz** — geçici bir kopya açılır, sonunda silinir.
- PII basılmaz; yalnız **satır sayısı**.
- ⚠️ **Karşıt kanıt zorunlu:** yanlış anahtarın reddedildiği de ölçülür. O olmadan "açıldı"
  hiçbir şey kanıtlamaz — binding anahtarı yok sayıyor olabilirdi.

Mutasyonla doğrulandı: emanetteki anahtara tek karakter eklendiğinde tatbikat **her iki
veritabanında da `ACILAMADI`** diyor ve **çıkış kodu 1** veriyor.

### ⏳ KALAN GERÇEK AÇIK — makine-dışı kopya (SAHİP)

Kurtarma **üç parçanın birlikte** olmasını gerektirir. Bugünkü ölçüm:

| # | Parça | Nerede | Durum |
|---|---|---|---|
| 1 | Kurtarma token'ı (10 yıl, yalnız-okuma) | parola yöneticisi | ⏳ **sahipte — ölçülemez** |
| 2 | `~/pemf-vault-kurtarma.json` (unseal + kök token) | **bu makinede** | ⚠️ tek kopya |
| 3 | `pemf-vault-veri` Docker birimi (emanetin kendisi) | **bu makinede** | ⚠️ tek kopya |

> ⚠️ **Üçü de aynı diskteyse emanet disk kaybına karşı KORUMAZ.** Bugün 2 ve 3 bu makinede.
> Bu, emanetin kurulu olmadığı anlamına gelmez — ama **korumanın henüz tamamlanmadığı**
> anlamına gelir. Yapılacak (sahip): 2 ve 3'ü başka bir fiziksel ortama kopyalayın.

### ⚠️ Emaneti SESSİZCE yok eden komutlar

Emanet bir Docker **adlandırılmış birimindedir** (`pemf-vault-veri`). Şunlar onu siler ve
hiçbir uyarı vermez — sildikten sonra `--durum` yalnızca "EMANET: YOK" der:

```bash
docker compose -f infra/docker/docker-compose.vault.yml down -v   # ⚠️ -v BİRİMİ SİLER
docker volume rm pemf-vault-veri
docker volume prune -a          # konteyner kaldırılmışsa birimi "kullanılmıyor" sayar
# Docker Desktop → Troubleshoot → "Clean / Purge data"
```

Konteyneri durdurmak için **`down` değil `stop`** kullanın:
`docker compose -f infra/docker/docker-compose.vault.yml stop`

> ⚠️ Vault'un **denetim kaydı fail-closed**tır: `vault-log` birimi silinirse Vault yazamaz
> ve **istekleri reddeder** — emanet yerinde olsa bile okunamaz hâle gelir.

### Ne sıklıkla

`--dogrula` ucuzdur (Vault + parmak izi). `--tatbikat` da ucuzdur ama gerçek DB kopyalar.
**İkisini de** sürüm öncesi ve anahtar/paket değişikliklerinden sonra koşturun. Backend
Vault'tan okumadığı için (sahip kararı) emanet **sessizce** eskiyebilir; onu yakalayacak
başka hiçbir mekanizma yoktur.
