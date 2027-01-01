// Author: mertaygn, cglrgrkn
//! Backend sürecini başlatma + hazır olmasını bekleme + tarayıcıyı açma.
//!
//! Sessiz başarısızlık YASAK: eski akışta backend açılmazsa kullanıcı boş bir
//! tarayıcı sekmesiyle kalıyordu. Burada `/api/health` 200 dönene kadar beklenir;
//! zaman aşımında süreç öldürülür ve stderr çağırana verilir.

use std::collections::BTreeMap;
use std::io;
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use crate::install;

#[derive(Debug, thiserror::Error)]
pub enum BackendError {
    #[error("{}", crate::lang::t_ile("rust.backend.bulunamadi", &[("yol", &(.0).to_string())]))]
    NotFound(String),
    #[error("{}", crate::lang::t_ile("rust.backend.baslatilamadi", &[("hata", &(.0).to_string())]))]
    Spawn(#[source] io::Error),
    #[error("{}", crate::lang::t_ile("rust.backend.hazirOlmadi", &[("timeout_s", &(.timeout_s).to_string()), ("port", &(.port).to_string()), ("tail", &(.tail).to_string())]))]
    Timeout { port: u16, timeout_s: u64, tail: String },
    #[error("{}", crate::lang::t_ile("rust.backend.sonlandi", &[("code", &format!("{:?}", .code)), ("tail", &(.tail).to_string())]))]
    Exited { code: Option<i32>, tail: String },
    #[error("{}", crate::lang::t_ile("rust.backend.portYok", &[("start", &(.start).to_string()), ("end", &(.end).to_string())]))]
    NoFreePort { start: u16, end: u16 },
}

/// Port GERÇEKTEN boş mu? — backend'in bağlanacağı adresle UYUMLU kontrol.
///
/// ⚠️ DENETİM 2026-08-04: eskiden yalnız `TcpListener::bind(127.0.0.1:port)` deneniyordu; oysa
/// backend `0.0.0.0`'a bağlanır (`backend_service.py --host` varsayılanı — mobil istemciler LAN'dan
/// erişsin diye). Windows'ta bu ikisi ÇAKIŞMAZ ve bu ampirik olarak doğrulandı:
///   biri `0.0.0.0:8000`'i DİNLERKEN → `bind(127.0.0.1:8000)` BAŞARILI, `bind(0.0.0.0:8000)` RED.
/// Yani orada yetim bir backend (ya da başka bir web servisi) varken launcher portu "boş" sanıp
/// 8000'i seçiyor, uvicorn `0.0.0.0:8000`'de WinError 10048 alıp ÖLÜYOR, `wait_for_health` ~180 sn
/// boşuna bekleyip genel bir hata gösteriyordu. Klinikte: cihaz açılmıyor, mesaj da yol göstermiyor.
/// (`kill_stray_backends` her zaman başaramaz — başka oturumun yükseltilmiş süreci kalabilir.)
///
/// Düzeltme neden `bind(0.0.0.0)` DEĞİL: launcher bugün hiçbir sokete bağlanmıyor; loopback dışı
/// bir `listen` Windows Güvenlik Duvarı'nda YENİ bir izin istemi doğurur (klinik kurulumunda
/// istenmeyen bir sürpriz). Bunun yerine ÖNCE bağlanma-yoklaması: `0.0.0.0`'a bağlı bir dinleyici
/// loopback üzerinden de bağlantı kabul eder → connect başarılıysa port MEŞGULDÜR.
///
/// Kalan boşluk (bilinçli): YALNIZCA belirli bir LAN IP'sine (ör. 192.168.1.5:8000) bağlı bir
/// dinleyici loopback'ten görünmez; o durumda uvicorn yine 10048 alır. Bu senaryo bu üründe
/// pratikte görülmedi ve yakalamak için loopback-dışı `listen` gerekirdi (güvenlik duvarı istemi).
fn port_is_free(port: u16) -> bool {
    let addr = SocketAddrV4::new(Ipv4Addr::LOCALHOST, port);
    // 1) Dinleyen biri var mı? (0.0.0.0'a bağlı dinleyiciyi de yakalar)
    if TcpStream::connect_timeout(&addr.into(), Duration::from_millis(150)).is_ok() {
        return false;
    }
    // 2) Bizim de bağlanabildiğimizi teyit et (TIME_WAIT vb. durumları eler).
    TcpListener::bind(addr).is_ok()
}

/// `start`'tan itibaren bağlanabilen ilk portu bulur.
/// Klinik makinesinde 8000 sıkça meşguldür (başka servis) → sabit port varsaymayız.
pub fn find_free_port(start: u16, tries: u16) -> Result<u16, BackendError> {
    for port in start..start.saturating_add(tries) {
        if port_is_free(port) {
            return Ok(port);
        }
    }
    Err(BackendError::NoFreePort {
        start,
        end: start.saturating_add(tries),
    })
}

/// Tek-seferlik sağlık nonce'u üret (DENETİM 2026-08-04, P2 #13).
///
/// Yeni bağımlılık eklemeden OS entropisi: `RandomState` her örneklemede işletim sisteminden
/// tohumlanır; buna süreç kimliği ve nanosaniye çözünürlüklü zaman karıştırılıp SHA-256'dan
/// geçirilir. Nonce'un tek gereksinimi, portu kapmaya çalışan YEREL bir sürecin onu ~180 sn'lik
/// başlatma penceresinde TAHMİN EDEMEMESİDİR (değer çocuk sürecin ortamındadır; aynı kullanıcı
/// zaten her şeyi yapabilir — korunan şey FARKLI kullanıcı/düşük-yetkili süreçtir).
pub fn generate_health_nonce() -> String {
    use sha2::{Digest, Sha256};
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};

    let mut h = Sha256::new();
    for i in 0..4u64 {
        let mut hh = RandomState::new().build_hasher();
        hh.write_u64(i.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        h.update(hh.finish().to_le_bytes());
    }
    h.update(std::process::id().to_le_bytes());
    if let Ok(d) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        h.update(d.as_nanos().to_le_bytes());
    }
    h.finalize().iter().fold(String::with_capacity(64), |mut s, b| {
        use std::fmt::Write;
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// `/api/health` hazır olana kadar bekler.
///
/// `expected_nonce = Some(n)`: yanıt 200 OLMASI YETMEZ — gövdedeki `launcherNonce` alanı `n` ile
/// EŞLEŞMELİDİR. Bu, portu bizden önce kapmış bir sürecin "hazır" sanılmasını engeller
/// (bkz. `install::ENV_HEALTH_NONCE`). `None`: eski davranış (yalnız HTTP 200) — nonce'u
/// yansıtmayan ESKİ base.zip'ler için geriye uyum.
pub fn wait_for_health(port: u16, timeout: Duration, expected_nonce: Option<&str>) -> bool {
    wait_for_health_while(port, timeout, expected_nonce, &mut || true)
}

/// `wait_for_health` + sürdürme koşulu (2.4.5 #41): her yoklamadan önce sorulur, `false` → beklemeden vazgeçilir.
pub fn wait_for_health_while(port: u16, timeout: Duration, expected_nonce: Option<&str>, surdur: &mut dyn FnMut() -> bool) -> bool {
    let url = health_url(port);
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline && surdur() {
        let ok = ureq::get(&url)
            .timeout(Duration::from_secs(2))
            .call()
            .ok()
            .filter(|r| r.status() == 200)
            .map(|r| match expected_nonce {
                None => true, // eski backend: yalnız 200
                Some(want) => r
                    .into_string()
                    .ok()
                    .and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok())
                    .and_then(|v| {
                        v.get("launcherNonce")
                            .and_then(|n| n.as_str().map(str::to_owned))
                    })
                    .is_some_and(|got| got == want),
            })
            .unwrap_or(false);
        if ok {
            return true;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    false
}

pub fn health_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/api/health")
}

/// `/api/health` gövdesinden "tıbbi kayıt DB'si hazır mı" — `None` = BİLİNMİYOR.
///
/// ⚠️ DENETİM 2026-08-23 (C5). `wait_for_health` yalnız HTTP 200 + nonce ölçer; backend AYNI
/// yanıtta `dbReady` alanını da yayınlar ve `/api/session/start` tam ona bakıp 503 döner
/// (`api_server::_kayit_db_hazir`). DB tarafını bozan bir yayında cihaz "sağlıklı" görünür,
/// güncelleme ONAYLANIR ve `runtime.old` SİLİNİR → klinik hiçbir seans açamaz ve otomatik geri
/// dönüş yolu kalmaz.
///
/// ⚠️ BU ALAN `wait_for_health`E KAPI OLARAK EKLENMEZ. Backend'in kendi gerekçesi bunu açıkça
/// reddediyor: "Sağlığın kendisini DÜŞÜRMEZ: backend ayakta ve acil durdurma yolu çalışıyor."
/// DB bozukken bile E-stop çalışmalıdır. Bu yüzden ölçüm ayrı bir fonksiyondadır ve YALNIZ
/// güncellemeyi onaylama kararında kullanılır.
///
/// `None` (alan yok / gövde bozuk / beklenmedik tip) → çağıran güncellemeyi normal onaylar:
/// eski backend'ler bu alanı yansıtmaz ve bilinmeyeni "bozuk" saymak onları güncellenemez yapardı
/// (nonce'taki geriye-uyum kuralının aynısı).
pub fn db_hazir_govdeden(govde: &str) -> Option<bool> {
    serde_json::from_str::<serde_json::Value>(govde)
        .ok()?
        .get("dbReady")?
        .as_bool()
}

/// Onaydan önce `dbReady` yanıtı için en çok bekleme: yeni açılan backend model yüklerken tek isteğe 3 sn'de dönmeyebilir.
const DB_KARAR_BUTCESI: Duration = Duration::from_secs(30);

/// Çalışan backend'in `dbReady` durumu. Yanıt gelmezse bütçe dolana dek yeniden sorulur (2.4.5 #Z6): tek yanıtsız istek "bilinmiyor"
/// sayılıyor, veritabanı açılmayan güncelleme onaylanıp eski sürüm siliniyordu. Yanıtta alan yoksa (eski backend) ya da port kapandıysa `None`.
pub fn db_hazir_mi(port: u16) -> Option<bool> {
    db_hazir_mi_ile(port, DB_KARAR_BUTCESI)
}

fn db_hazir_mi_ile(port: u16, azami: Duration) -> Option<bool> {
    let son = Instant::now() + azami;
    loop {
        if let Some(govde) = saglik_govdesi(port) {
            return db_hazir_govdeden(&govde);
        }
        if Instant::now() >= son || backend_is_definitely_gone(port) {
            return None;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

/// Eski sürümlerin kurulum klasörüne koyduğu kedi organ modellerini (~209 MB) çalışan bir backend kullanıyor OLABİLİR mi. 2.4.5'ten beri
/// backend o modelleri yalnız program paketinden yükler ve bunu sağlık yanıtında söyler (`cekirdekModelPakette: true`). Alan yoksa (2.4.4 ve
/// öncesi: yolu ilk ölçümde belleğe alır), `false` ise ya da yanıt gelmezse EVET: klasöre dokunulmaz, sonraki açılışta silinir.
pub fn eski_kedi_modelini_tutabilir(port: u16) -> bool {
    let govde = saglik_govdesi(port).and_then(|g| serde_json::from_str::<serde_json::Value>(&g).ok());
    govde.and_then(|v| v.get("cekirdekModelPakette")?.as_bool()) != Some(true)
}

/// Bu kurulumun çalışan backend'i (yazılı portta dinleyen ya da sırrını kanıtlayan) için aynı soru; çalışan yoksa HAYIR.
pub fn eski_kedi_modeli_kullanimda(install_root: &Path, varsayilan_port: u16) -> bool {
    read_backend_port(install_root)
        .filter(|p| !backend_is_definitely_gone(*p))
        .or_else(|| detect_running_backend_with(install_root, varsayilan_port))
        .is_some_and(eski_kedi_modelini_tutabilir)
}

/// `/api/health` gövdesi (200 dışı / ulaşılamaz → `None`). Tek istek, 3 sn.
fn saglik_govdesi(port: u16) -> Option<String> {
    ureq::get(&health_url(port))
        .timeout(Duration::from_secs(3))
        .call()
        .ok()
        .filter(|r| r.status() == 200)
        .and_then(|r| r.into_string().ok())
}

/// Y16 + Y81 (D1.119, `docs/LAUNCHER_SPEC.md`): backend'in firmware ↔ client uyum kararı (`/api/health` → `firmwareGuncelleme`).
///
/// "Client güncellenip STM güncellenmezse client geri döner" kararını LAUNCHER uygular — yalnız backend AÇIKÇA
/// `istemciGeriAlinmali: true` dediğinde. `uyum: null` (kural yok / sürüm okunamadı), "hedef sürümü bildirmedi", alanın hiç
/// olmaması (eski backend) ve `null` (tünel / uzak istemci) geri alma sebebi DEĞİLDİR: bilinmeyene dayanarak geri alınmaz.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FirmwareKarari {
    /// `istemciGeriAlinmali` JSON `true` — kesin uyumsuz + STM bağlı + ileri gidilemiyor: client geri alınmalı.
    GeriAl,
    /// Açılış kararı verildi (`kontrol_edildi: true`), geri alma gerekmiyor.
    Devam,
    /// Alan var ama açılış kararı henüz verilmedi (STM el sıkışması / uyum varlığı bekleniyor — backend D1.121) ya da yalnız
    /// STM bağlanmadan yapılan YEDEK ÖLÇÜM var (`yedekOlcum: true`, S-YLI.4 — gerçek karar ilk el sıkışmada).
    Bekliyor,
    /// Alan yok / `null` / nesne değil / gövde bozuk → geri alma sebebi DEĞİL.
    Bilinmiyor,
}

/// `/api/health` gövdesinden firmware kararı (saf → birim-testlenebilir).
pub fn firmware_karari_govdeden(govde: &str) -> FirmwareKarari {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(govde) else {
        return FirmwareKarari::Bilinmiyor;
    };
    let Some(fw) = v.get("firmwareGuncelleme").and_then(|x| x.as_object()) else {
        return FirmwareKarari::Bilinmiyor;
    };
    // ⚠️ YALNIZ JSON `true`: "true" dizgesi, 1, null ya da alanın yokluğu geri ALDIRMAZ.
    if fw.get("istemciGeriAlinmali") == Some(&serde_json::Value::Bool(true)) {
        return FirmwareKarari::GeriAl;
    }
    // YH B2 · S-YLI.4: STM 20 sn'de bağlanmadığı için yapılan YEDEK ÖLÇÜM (`yedekOlcum` JSON `true`) son karar DEĞİL — gerçek karar
    // ilk el sıkışmada gelir (geç takılan kart `istemciGeriAlinmali: true` getirebilir) → bütçe içinde beklenir. Alan yok (eski
    // backend) / `false` / dizge → eskisi gibi `Devam`.
    if fw.get("kontrol_edildi") == Some(&serde_json::Value::Bool(true))
        && fw.get("yedekOlcum") != Some(&serde_json::Value::Bool(true))
    {
        FirmwareKarari::Devam
    } else {
        FirmwareKarari::Bekliyor
    }
}

/// Güncelleme sağlık kapısında firmware kararını BEKLE (bütçeli). Backend açılış kararını STM el sıkışmasından SONRA verir
/// (D1.121; STM 20 sn'de bağlanmazsa yalnız ölçüm — S-YLI.4'ten beri `yedekOlcum: true` ile, son karar SAYILMAZ). SHP-3'ten beri
/// (INC-C-12 / INC-C-3, `docs/LAUNCHER_SPEC.md`): ilk yoklamada karar yoksa kart sorulur; kart KESİN takılı değilse (`KartVarligi::Yok`)
/// beklenmez → `Bilinmiyor` → onay — bütçe içinde GEÇ takılan kart artık BEKLENMEZ (bilinçli sınır; oturum `stmUyumlu` kapısıyla
/// korunur). Kart takılıysa / bilinemediyse karar bütçe içinde beklenir, gelmezse bütçe sonunda `Bilinmiyor` → onay) → sağlık 200 olduğu anda karar
/// çoğu zaman henüz yoktur. `Bekliyor` sürdükçe (ya da yoklama yanıtsızken) `aralik` ile yeniden yoklanır; alan yoksa / `null` ise HEMEN, bütçe dolarsa `Bilinmiyor` (geri alma YOK —
/// fail-safe yön: bilinmeyene dayanarak çalışan bir güncelleme geri alınmaz; eski backend'ler alanı hiç yayınlamaz).
pub fn firmware_kararini_bekle(port: u16, azami: Duration, aralik: Duration) -> FirmwareKarari {
    firmware_kararini_bekle_ile(port, azami, aralik, &|| KART_ALGILAYICI.get().map_or(KartVarligi::Bilinmiyor, |f| f()))
}

/// `firmware_kararini_bekle`in gövdesi; kart algılayıcısı parametre (testler sahte algılayıcıyla ölçer). SHP-3 (sahip 21-12): ilk yoklamada
/// karar yoksa kart BİR KEZ sorulur — yalnız KESİN "takılı değil"de (`KartVarligi::Yok`) beklenmez → `Bilinmiyor` (bütçe sonundaki sonuçla
/// AYNI: kart yoksa el sıkışma kararı hiç gelmez). `Var` / `Bilinmiyor` → döngü ve 45 sn'lik bütçe AYNEN (Y16 / Y81 kart takılıyken değişmez).
pub fn firmware_kararini_bekle_ile(
    port: u16,
    azami: Duration,
    aralik: Duration,
    kart: &dyn Fn() -> KartVarligi,
) -> FirmwareKarari {
    let son = Instant::now() + azami;
    let mut kart_soruldu = false;
    loop {
        match saglik_govdesi(port).map(|b| firmware_karari_govdeden(&b)) {
            // Karar henüz yok ya da bu yoklama yanıtsız (yük altındaki backend) → bütçe içinde yeniden yokla.
            Some(FirmwareKarari::Bekliyor) | None => {}
            Some(k) => return k,
        }
        if !kart_soruldu {
            kart_soruldu = true;
            if kart() == KartVarligi::Yok {
                return FirmwareKarari::Bilinmiyor;
            }
            // INC-C-7: kart sorusu (en çok `KART_YOKLAMA_AZAMI`) bütçeyi TÜKETTİYSE, `Bilinmiyor` dönmeden ÖNCE son bir yoklama — o arada
            // yayınlanan `istemciGeriAlinmali` (Y16 / Y81) kaçmasın. Bütçe kaldıysa döngü AYNEN sürer (yoklama sayısı değişmez — MT2 kapısı).
            if Instant::now() + aralik > son {
                return match saglik_govdesi(port).map(|b| firmware_karari_govdeden(&b)) {
                    Some(FirmwareKarari::Bekliyor) | None => FirmwareKarari::Bilinmiyor,
                    Some(k) => k,
                };
            }
        }
        if Instant::now() + aralik > son {
            return FirmwareKarari::Bilinmiyor;
        }
        std::thread::sleep(aralik);
    }
}

/// SHP-3 (sahip 21-12; 2.4.1 → 2.4.2 geçişinde backend açıldıktan sonra pencereye oturum devri 51 sn, normal açılış 10 sn): kart TAKILI
/// DEĞİLSE firmware kararı hiç gelmez ve 45 sn'lik bütçenin tamamı bekleniyordu. Kartın varlığı BAŞLATICI tarafında sorulur (backend'e
/// alan EKLENMEDEN — SHP-3 "(a) yolu"); karar backend'in port seçiminin AYNASIDIR (`backend/server/src/pemf_backend/device/stm32_transport.py`
/// `_select_candidate` / `_autodetect_stlink`). Şüphede `Var` / `Bilinmiyor` → eskisi gibi beklenir.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KartVarligi {
    /// Backend'in deneyeceği port sistemde VAR (kart takılı olabilir) → karar bütçe içinde beklenir.
    Var,
    /// Backend'in deneyebileceği hiçbir port YOK (kesin) → karar gelmeyecek, beklenmez.
    Yok,
    /// Bilinemedi (yoklama başarısız, `socket://` / `SIM` gibi seri olmayan hedef, algılayıcı kurulmamış) → beklenir.
    Bilinmiyor,
}

/// Sistemdeki bir seri port (Windows "Ports" sınıfı aygıt): `ad` "COM5", `kimlik` PnP aygıt kimliği (`USB\VID_0483&PID_374B&MI_02\…`),
/// `aciklama` aygıt adı ("STMicroelectronics STLink Virtual COM Port (COM5)").
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeriPort {
    pub ad: String,
    pub kimlik: String,
    pub aciklama: String,
}

/// ST-Link VCP USB kimliği — `stm32_transport.py` `ST_LINK_USB_VID` / `ST_LINK_USB_PIDS` AYNASI (V1 / V2 / V2-1 / V3).
pub const ST_LINK_VID: u16 = 0x0483;
pub const ST_LINK_PIDLERI: [u16; 8] = [0x3744, 0x3748, 0x374B, 0x374D, 0x374E, 0x374F, 0x3752, 0x3753];
/// Backend'in varsayılan / geri düşüş portu (`FIXED_STM32_PORT`).
pub const STM_VARSAYILAN_PORT: &str = "COM10";

/// PnP kimliğindeki `VID_xxxx` / `PID_xxxx` (onaltılık) değerleri.
fn usb_kimligi(kimlik: &str) -> (Option<u16>, Option<u16>) {
    let k = kimlik.to_ascii_uppercase();
    let al = |on: &str| {
        let i = k.find(on)? + on.len();
        u16::from_str_radix(k.get(i..i + 4)?, 16).ok()
    };
    (al("VID_"), al("PID_"))
}

/// `_autodetect_stlink` AYNASI: VID 0x0483 + ST-Link PID'i ya da açıklamada (tire atılmış, büyük harf) "STLINK".
pub fn stlink_mi(p: &SeriPort) -> bool {
    let (vid, pid) = usb_kimligi(&p.kimlik);
    let st_pid = vid == Some(ST_LINK_VID) && pid.is_some_and(|x| ST_LINK_PIDLERI.contains(&x));
    st_pid || p.aciklama.to_ascii_uppercase().replace('-', "").contains("STLINK")
}

/// Saf karar (`_select_candidate` AYNASI). `stm_port` = backend'e geçen `PEMF_STM_PORT` (başlatıcı boşsa `auto` geçirir —
/// `install::ENV_STM_PORT`); `portlar` = sistemdeki seri portlar (`None` = yoklanamadı).
/// - `auto` / `otomatik` / boş: ST-Link VCP ya da geri düşüş `COM10` varsa `Var`, ikisi de yoksa `Yok`.
/// - `COMn`: o port varsa `Var`, yoksa `Yok`.
/// - başka her şey (`socket://`, `SIM`, …) ya da yoklanamadı: `Bilinmiyor` (beklenir).
pub fn kart_varligi(stm_port: Option<&str>, portlar: Option<&[SeriPort]>) -> KartVarligi {
    let Some(portlar) = portlar else {
        return KartVarligi::Bilinmiyor;
    };
    let hedef = stm_port.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("auto");
    let var = |ad: &str| portlar.iter().any(|p| p.ad.eq_ignore_ascii_case(ad));
    let sonuc = |b: bool| if b { KartVarligi::Var } else { KartVarligi::Yok };
    if hedef.eq_ignore_ascii_case("auto") || hedef.eq_ignore_ascii_case("otomatik") {
        return sonuc(portlar.iter().any(stlink_mi) || var(STM_VARSAYILAN_PORT));
    }
    let com = hedef.get(..3).is_some_and(|x| x.eq_ignore_ascii_case("COM"))
        && hedef.get(3..).is_some_and(|x| !x.is_empty() && x.bytes().all(|c| c.is_ascii_digit()));
    if com {
        return sonuc(var(hedef));
    }
    KartVarligi::Bilinmiyor
}

/// Seri port yoklama betiğinin çıktısı (`PORT|<kimlik>|<ad>` satırları + sonda `TAMAM`) → portlar. Betik başarısız bittiyse ya da
/// `TAMAM` yoksa (yarım çıktı) `None` (→ `Bilinmiyor`, beklenir). Adında `(COMn)` olmayan aygıt (ör. paralel port) atlanır.
pub fn seri_portlari_yorumla(basarili: bool, stdout: &[u8]) -> Option<Vec<SeriPort>> {
    let s = String::from_utf8_lossy(stdout);
    if !basarili || !s.lines().any(|l| l.trim() == "TAMAM") {
        return None;
    }
    let mut portlar = Vec::new();
    for satir in s.lines() {
        let Some(govde) = satir.trim().strip_prefix("PORT|") else { continue };
        let (kimlik, aciklama) = govde.split_once('|').unwrap_or((govde, ""));
        let Some(bas) = aciklama.rfind("(COM") else { continue };
        let Some(son) = aciklama[bas..].find(')') else { continue };
        portlar.push(SeriPort {
            ad: aciklama[bas + 1..bas + son].to_string(),
            kimlik: kimlik.to_string(),
            aciklama: aciklama.to_string(),
        });
    }
    Some(portlar)
}

/// Windows "Ports" sınıfı (GUID `4d36e978-…`) aygıtlarını listeleyen PowerShell betiği (yalnız OKUR; hata → çıkış 3, `TAMAM` yok).
pub const SERI_PORT_BETIGI: &str = "try { Get-CimInstance Win32_PnPEntity -ErrorAction Stop -Filter \"ClassGuid='{4d36e978-e325-11ce-bfc1-08002be10318}'\" | \
     ForEach-Object { 'PORT|' + $_.PNPDeviceID + '|' + $_.Name }; 'TAMAM' } catch { exit 3 }";

/// INC-C-7 (R243 erken inceleme C-G3-6 / GY-1): kart yoklamasının süre sınırı. Yoklama 45 sn'lik firmware karar bütçesinin İÇİNDE
/// senkron koşar; WMI / CIM asılırsa (bozuk depo, takılan PnP sürücüsü) eskiden sınırsız bekleniyordu — ekran "en çok 45 sn" derken
/// güncelleme takılı kalıyordu. Aşımda süreç öldürülür, sonuç `None` → `Bilinmiyor` (fail-safe: karar bütçe içinde eskisi gibi beklenir).
/// Ölçüm (G3, bu geliştirme makinesi): yoklama 957–1070 ms.
pub const KART_YOKLAMA_AZAMI: Duration = Duration::from_secs(3);

/// Komutu en çok `azami` süreyle koş: (başarılı mı, stdout). Başlatılamadı ya da süre doldu (süreç ÖLDÜRÜLÜR) → `None`. stdout ayrı iş
/// parçacığında okunur (çıktı boru tamponunu doldurursa çocuk yazmada asılı kalıp sahte zaman aşımı vermesin).
pub fn komutu_sureli_kos(mut komut: std::process::Command, azami: Duration) -> Option<(bool, Vec<u8>)> {
    let mut cocuk = komut
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .ok()?;
    let mut cikis = cocuk.stdout.take()?;
    let okuyucu = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = std::io::Read::read_to_end(&mut cikis, &mut b);
        b
    });
    let son = Instant::now() + azami;
    let durum = loop {
        match cocuk.try_wait() {
            Ok(Some(d)) => break Some(d),
            Ok(None) if Instant::now() < son => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = cocuk.kill();
                let _ = cocuk.wait();
                break None;
            }
        }
    };
    let cikti = okuyucu.join().unwrap_or_default();
    durum.map(|d| (d.success(), cikti))
}

/// Seri portları yokla (konsol penceresi AÇMADAN — `platform::gizli_komut`; en çok `KART_YOKLAMA_AZAMI`, INC-C-7). PowerShell programı
/// parametre: testler başlatılamayan bir adla başarısız kolu ölçer. Başlatılamadı / başarısız / süre doldu → `None`.
pub fn seri_portlari_kos(program: &str) -> Option<Vec<SeriPort>> {
    seri_portlari_kos_sureli(program, KART_YOKLAMA_AZAMI)
}

/// `seri_portlari_kos`un süre parametreli gövdesi (INC-C-18 — erken inceleme C-G5L T2 / T6): GERÇEK PowerShell testi yükte 3 sn sınırına
/// takılmasın diye geniş süreyle, süre sınırı da 1 ms ile DAVRANIŞTAN ölçülür. Üretim yalnız `KART_YOKLAMA_AZAMI` ile çağırır.
pub fn seri_portlari_kos_sureli(program: &str, azami: Duration) -> Option<Vec<SeriPort>> {
    let mut k = crate::platform::gizli_komut(program);
    k.args(["-NoProfile", "-NonInteractive", "-Command", SERI_PORT_BETIGI]);
    let (basarili, cikti) = komutu_sureli_kos(k, azami)?;
    seri_portlari_yorumla(basarili, &cikti)
}

/// Üretim algılayıcısı: başlatıcının ortamındaki `PEMF_STM_PORT` (backend onu devralır; yoksa `auto` geçer) + sistemdeki seri portlar.
pub fn kart_varligi_sistemden() -> KartVarligi {
    let hedef = std::env::var(install::ENV_STM_PORT).ok();
    kart_varligi(hedef.as_deref(), seri_portlari_kos("powershell").as_deref())
}

/// Üretimde uygulama açılışında BİR KEZ kurulur (`shell.rs` `.setup`). Kurulmamışsa (testler, eski yollar) `Bilinmiyor` → eskisi gibi beklenir.
pub static KART_ALGILAYICI: std::sync::OnceLock<fn() -> KartVarligi> = std::sync::OnceLock::new();

/// Firmware kararı bekleme bütçesi: backend yedek ölçümü 20 sn (`DONANIM_KARAR_YEDEK_S`) + uyum varlığı çekimi (≤15 sn) + pay.
/// S-YLI.4: yedek ölçümden sonra kalan pay, TAKILI kartın geç gelen el sıkışma kararını bekleme penceresidir (bütçe DEĞİŞMEDİ). SHP-3'ten
/// beri kart KESİN takılı değilse bu pencere beklenmez (INC-C-12; bütçe içinde geç takılan kart beklenmez — `firmware_kararini_bekle`).
pub const FIRMWARE_KARAR_BUTCESI: Duration = Duration::from_secs(45);

/// `<install_root>/backend.port` içeriğini GÜVENLE oku. Rakam-dışı / aralık-dışı → `None`.
pub fn read_backend_port(install_root: &Path) -> Option<u16> {
    let txt = std::fs::read_to_string(install_root.join("backend.port")).ok()?;
    txt.trim().parse::<u16>().ok().filter(|p| *p > 0)
}

/// GI3 GB-A3: sahiplik sırrının dosyası — KULLANICIYA ÖZEL kurulum kökünde (`%LOCALAPPDATA%\PEMF Vet Client\backend.sahiplik`).
pub const SAHIPLIK_DOSYASI: &str = "backend.sahiplik";

/// HMAC-SHA256 (RFC 2104), onaltılık küçük harf — yeni bağımlılık YOK (`sha2`). Backend aynı değeri Python `hmac` ile üretir.
pub fn hmac_sha256_hex(anahtar: &[u8], ileti: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    const BLOK: usize = 64;
    let mut k = [0u8; BLOK];
    if anahtar.len() > BLOK {
        k[..32].copy_from_slice(&Sha256::digest(anahtar));
    } else {
        k[..anahtar.len()].copy_from_slice(anahtar);
    }
    let mut ic = Sha256::new();
    ic.update(k.map(|b| b ^ 0x36));
    ic.update(ileti);
    let mut dis = Sha256::new();
    dis.update(k.map(|b| b ^ 0x5c));
    dis.update(ic.finalize());
    dis.finalize().iter().fold(String::with_capacity(64), |mut s, b| {
        use std::fmt::Write;
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// Sahiplik sırrını kullanıcıya özel kökten oku (dosya yok / boş → `None`: hiçbir çalışan backend sahiplenilmez).
pub fn sahiplik_sirrini_oku(install_root: &Path) -> Option<String> {
    let s = std::fs::read_to_string(install_root.join(SAHIPLIK_DOSYASI)).ok()?;
    let s = s.trim().to_string();
    (!s.is_empty()).then_some(s)
}

/// GI3 GB-A3: başlatılacak backend için TAZE sahiplik sırrı üretir, kullanıcıya özel köke yazar ve çocuk ortamına koyar. Dosya
/// yazılamasa da ortam verilir: süreç bu oturumda zaten izlenir (`tracked` — health-nonce ile kanıtlı); yalnız SONRAKİ açılışta
/// sahiplenilemez → launcher kendi backend'ini başlatır (sırsız sahiplenme / jeton devri YOK).
pub fn sahiplik_sirrini_hazirla(install_root: &Path, mut cocuk_env: BTreeMap<String, String>) -> BTreeMap<String, String> {
    let sir = generate_health_nonce();
    let _ = std::fs::write(install_root.join(SAHIPLIK_DOSYASI), &sir);
    cocuk_env.insert(install::ENV_SAHIPLIK_SIRRI.to_string(), sir);
    cocuk_env
}

/// GI3 GB-A3: bu porttaki backend sahiplik SIRRINI biliyor mu? Taze meydan okuma (`launcherChallenge`) gönderilir; backend
/// `HMAC-SHA256(sır, "<meydan>:<dinlediği port>")` döner (`launcherProof`, yalnız loopback). Sır hiçbir yanıtta görünmez (ham
/// `launcherNonce` gibi toplanıp tekrar oynatılamaz); port bağı, başka porttaki dinleyicinin meydan okumayı gerçek backend'e
/// AKTARMASINI boşa çıkarır. Ulaşılamaz / 200 dışı / alan yok / tutmuyor → `false`.
pub fn sahipligi_kanitlar(port: u16, sir: &str) -> bool {
    let meydan = generate_health_nonce();
    let beklenen = hmac_sha256_hex(sir.as_bytes(), format!("{meydan}:{port}").as_bytes());
    ureq::get(&format!("{}?launcherChallenge={meydan}", health_url(port)))
        .timeout(Duration::from_secs(2))
        .call()
        .ok()
        .filter(|r| r.status() == 200)
        .and_then(|r| r.into_string().ok())
        .and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok())
        .and_then(|v| v.get("launcherProof").and_then(|k| k.as_str().map(str::to_owned)))
        .is_some_and(|k| k == beklenen)
}

/// Bu portta GERÇEKTEN bir PEMF backend'i mi var? (`/api/health` gövdesinde `"service":"PEMF-Vet"`)
///
/// `wait_for_health` yalnız HTTP 200'e bakar; KENDİ başlattığımız süreci beklerken bu yeterlidir.
/// Ama BAŞKASININ başlattığı bir backend'i sahiplenmeden önce kimliğini doğrulamak gerekir —
/// aynı porta bağlanmış ilgisiz bir yerel servis de 200 dönebilir.
pub fn probe_pemf_backend(port: u16) -> bool {
    pemf_kimligi(port) == Some(true)
}

/// Kimlik yoklamasının ÜÇ durumu (18K · S-YLI.3): `Some(true)` = PEMF backend'i (`/api/health` 200 + `"service":"PEMF-Vet"`) ·
/// `Some(false)` = YANIT VEREN başka bir servis (2xx–4xx, PEMF kimliği yok) · `None` = BİLİNMİYOR (2 sn'de yanıt yok, bağlantı koptu,
/// gövde okunamadı, 5xx — sunucu hatası kimlik söylemez). `probe_pemf_backend` yalnız `Some(true)`'yu "var" sayar.
fn pemf_kimligi(port: u16) -> Option<bool> {
    match ureq::get(&health_url(port)).timeout(Duration::from_secs(2)).call() {
        Ok(r) if r.status() == 200 => {
            let v = serde_json::from_str::<serde_json::Value>(&r.into_string().ok()?).ok();
            Some(v.and_then(|v| v.get("service").and_then(|s| s.as_str().map(str::to_owned))).is_some_and(|s| s == "PEMF-Vet"))
        }
        Ok(_) => Some(false),
        Err(ureq::Error::Status(kod, _)) if kod < 500 => Some(false),
        Err(_) => None,
    }
}

/// Bu portta AKTİF BİR TEDAVİ SEANSI sürüyor mu? (`/api/health` → `sessionActive`)
///
/// ⚠️ DENETİM 2026-08-04: launcher açılışta manifest'e bakıp yeni sürümü SESSİZCE indirip `/S`
/// ile kurar. NSIS yükseltme kancası `taskkill /F /IM PEMF_Backend.exe` çalıştırır → HASTA
/// ÜZERİNDE SÜREN seans yarıda kesilir. (E-stop kancası bobinleri güvene alır, yani hasta
/// güvenliği korunur; ama tedavi yarım kalır ve veteriner sebebini göremez.) Launcher artık
/// güncellemeden ÖNCE burayı okur.
///
/// GERİYE UYUM — bu ayrım kritiktir: alan YOKSA (`sessionActive` döndürmeyen ESKİ base.zip)
/// `false` döneriz. "Bilinmiyor = aktif" deseydik eski backend'i olan HER kurulum kendini
/// bir daha ASLA güncelleyemezdi (kilitlenme). Yalnız AÇIKÇA `true` güncellemeyi erteler;
/// backend tarafı okuma hatasında zaten fail-safe olarak `true` yayınlıyor.
pub fn session_active(port: u16) -> Option<bool> {
    // ⚠️ P1 (denetim 2026-08-04): eskiden `bool` dönüyordu ve ULAŞILAMAYAN/ZAMAN AŞIMINA UĞRAYAN
    // sağlık yanıtı da `false` ("seans yok") sayılıyordu. Ölçüldü: yük altındaki (yanıt yazmayan)
    // bir backend'de `session_active = false (2003 ms)`. Çağıran o an backend'in CANLI olduğunu
    // zaten kanıtlamış oluyor → "bilinmiyor"u "seans yok" saymak, süren tedaviyi kesen sessiz
    // güncellemeye izin verirdi. Backend tarafı bilinçli olarak TERS yönde fail-safe
    // (system_router.py: `except Exception: _session_active = True`); istemci de öyle olmalı.
    //
    // `None` = BİLİNMİYOR (ulaşılamadı / bozuk yanıt). Alan YOKSA `Some(false)` döner —
    // bu, `sessionActive` yayınlamayan ESKİ base.zip'lerin kendini bir daha asla
    // güncelleyememesini önleyen bilinçli geriye-uyum kararıdır (bkz. test).
    //
    // Zaman aşımı 2 sn değil: bu çağrı YIKICI bir işlemi (sessiz `/S` kurulum) kapıyor ve
    // klinik makinesinde backend AI çıkarımı yaparken /api/health saniyeler sürebilir.
    let r = ureq::get(&health_url(port))
        .timeout(Duration::from_secs(SESSION_PROBE_TIMEOUT_S))
        .call()
        .ok()?;
    if r.status() != 200 {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(&r.into_string().ok()?).ok()?;
    match v.get("sessionActive") {
        // Alan var ve bool → net cevap.
        Some(x) if x.is_boolean() => x.as_bool(),
        // Alan YOK / null → eski backend. Geriye uyum: engelleme.
        Some(x) if x.is_null() => Some(false),
        None => Some(false),
        // Beklenmedik tip → güvenilmez, BİLİNMİYOR say.
        Some(_) => None,
    }
}

/// Seans yoklaması için zaman aşımı — yıkıcı bir işlemi kapıdığı için cömert.
const SESSION_PROBE_TIMEOUT_S: u64 = 10;

/// Backend KESİN olarak yok mu? (TCP bağlantısı reddedildi ⇒ o portta dinleyen YOK)
///
/// ⚠️ DENETİM 2026-08-04 (P1 — BU DÜZELTMENİN KENDİ AÇIĞI): `clear_port_if_stopped`
/// `probe_pemf_backend`'in `false`'ına bakıyordu; oysa o `false` İKİ AYRI ŞEYİ birleştiriyor:
///   • "orada kimse yok"            (kesin ölü)
///   • "dinleyici var ama 2 sn'de cevap vermedi" (BİLİNMİYOR — yük altındaki backend)
/// Ölçüldü: TCP kabul eden ama yanıt yazmayan bir dinleyicide `probe_pemf_backend = false
/// (2002 ms)`. Yani `taskkill` başarısız olmuş, backend HÂLÂ AYAKTA ve bobinler enerjiliyken
/// launcher `backend.port`'u siliyordu → NSIS uninstaller / onarım yolu E-stop adresini
/// bulamıyor → E-stop'suz `taskkill /F` → link-watchdog'u OLMAYAN ESP bobinleri 6-8 HASTANIN
/// ÜZERİNDE ENERJİLİ kalıyor. Düzeltmenin önlemeyi vaat ettiği sonucun ta kendisi.
///
/// Artık silme kararı YALNIZ "kesin ölü"ye dayanır. Yanılma maliyeti asimetriktir: ölü bir
/// adres dosyasının kalması ZARARSIZ (bir sonraki başlatma üzerine yazar), canlı bir adresin
/// silinmesi HASTA GÜVENLİĞİ sorunudur.
pub fn backend_is_definitely_gone(port: u16) -> bool {
    let addr = SocketAddrV4::new(Ipv4Addr::LOCALHOST, port);
    TcpStream::connect_timeout(&addr.into(), Duration::from_millis(400)).is_err_and(|e| kapali_port_hatasi(&e))
}

/// Kapalı portun verdiği hata mı: ret ya da süre aşımı (Windows reti ~2 sn yineler → 400 ms'de süre dolar). Bilgisayarın geçici portu ya da
/// ağ belleği bittiğinde CANLI dinleyiciye bağlanma da hata verir (2.4.5 #Z6, ölçüldü: 307 denemenin 131'i) — o hata "ölü" demek DEĞİL.
fn kapali_port_hatasi(e: &io::Error) -> bool {
    matches!(e.kind(), io::ErrorKind::ConnectionRefused | io::ErrorKind::TimedOut)
}

/// Bu portta bir backend CANLI SAYILIR mı (INC-C-34 (1))? Kesin ölü (TCP reddi) ya da YANIT VEREN yabancı servis değilse evet: yük altında
/// 2 sn'de yanıt veremeyen backend bobini sürüyor olabilir. `orphan_durdurma_hedefleri` ile AYNI kural.
pub fn backend_canli_sayilir(port: u16) -> bool {
    matches!(port_durumu(port), PortDurumu::Yanitliyor | PortDurumu::Yanitsiz)
}

/// Porttaki dinleyicinin durumu (DC-06): `Olu` = TCP reddi · `Yabanci` = yanıt veren başka servis · `Yanitliyor` = PEMF kimliği ·
/// `Yanitsiz` = bağlantıyı kabul ediyor ama kimlik yoklamasına yanıt vermiyor (yük altındaki ya da asılı backend).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PortDurumu {
    Olu,
    Yabanci,
    Yanitliyor,
    Yanitsiz,
}

pub fn port_durumu(port: u16) -> PortDurumu {
    if backend_is_definitely_gone(port) {
        return PortDurumu::Olu;
    }
    match pemf_kimligi(port) {
        Some(true) => PortDurumu::Yanitliyor,
        Some(false) => PortDurumu::Yabanci,
        None => PortDurumu::Yanitsiz,
    }
}

/// DC-06 (INC-C-36): uygulama penceresi KAPALIYKEN bu kurulumun yanıt vermeyen backend'i — varsa Başlat ikinci süreç AÇMAZ (iki süreç aynı
/// hasta DB'sine ve karta talip olur, ikincisi kartı süremez ama "boşta" görünür). Kayıtlı port, sonra varsayılan port. Yanıtsız dinleyici
/// TEK BAŞINA yetmez: bu kökün backend SÜRECİ de çalışıyor olmalı (`surec_var`) — porta bağlanmış, HTTP konuşmayan yabancı bir program
/// Başlat'ı kalıcı olarak kapatamaz. `varsayilan_port` ve `surec_var` testte enjekte edilir (8000'e istek YOK).
pub fn yanitsiz_backend_portu(install_root: &Path, varsayilan_port: u16, surec_var: impl FnOnce() -> bool) -> Option<u16> {
    let port = read_backend_port(install_root)
        .into_iter()
        .chain([varsayilan_port])
        .find(|p| port_durumu(*p) == PortDurumu::Yanitsiz)?;
    surec_var().then_some(port)
}

/// Bu kurulum kökünün backend süreci şu an çalışıyor mu (ikili yolu kökün altında). Windows dışında bilinmez → `false`.
pub fn backend_sureci_var_mi(install_root: &Path) -> bool {
    #[cfg(windows)]
    return !kok_altindaki_pidler(&surec_yollari(crate::platform::backend_exe_name()), install_root).is_empty();
    #[cfg(not(windows))]
    {
        let _ = install_root;
        false
    }
}

/// Kurulu backend ZATEN çalışıyor mu? Çalışıyorsa portunu döndürür.
///
/// DENETİM 2026-08-04: launcher yalnız KENDİ `state.proc`'una bakıyordu. Sistemde çalışan bir
/// backend varken "Başlat" İKİNCİ bir süreç açıyordu (`find_free_port` meşgul 8000'i atlayıp 8001
/// veriyor; backend tarafında da tek-instance kilidi YOK). İki süreç aynı hasta DB'sine ve aynı
/// COM/MQTT kaynağına talip oluyor; seri port Windows'ta exclusive olduğundan ikincisi donanımı
/// SÜREMEZ ama UI'yı "boşta/temiz" gösterir → veteriner donanımı KONTROL ETMEYEN bir ekrana bakar.
/// Üstelik `backend.port` üzerine yazılıp ilk sürecin E-stop adresi kayboluyordu.
/// Artık: çalışan varsa İKİNCİSİNİ BAŞLATMA, mevcut olanı SAHİPLEN.
///
/// ⚠️ GI3 GB-A3: "çalışıyor" = sahiplik SIRRINI kanıtlayan backend (`sahipligi_kanitlar`). Sabit `"service":"PEMF-Vet"` gövdesi
/// SIR DEĞİLDİ: aynı PC'deki ikinci Windows hesabı loopback portunu (bayat `backend.port` / varsayılan) önce bağlayıp onu dönünce
/// launcher onu sahipleniyor, pencereyi ona açıyor ve Supabase access + refresh jetonunu ONA devrediyordu. Kanıtlayamayan
/// (başka hesabın / sırrı olmayan eski sürümün) backend'i sahiplenilmez; launcher kendi backend'ini boş portta başlatır.
pub fn detect_running_backend(install_root: &Path) -> Option<u16> {
    detect_running_backend_with(install_root, install::DEFAULT_PORT)
}

/// `detect_running_backend`in varsayılan portu ENJEKTE edilebilir hâli (DEV-C1 · ORTAK §10, LN L6 deseni: `guncelleme_kapisi_backendi`,
/// `orphan_durdurma_hedefleri`). Testler GERÇEK 8000'e `GET /api/health` ATMAZ — geliştiricinin / kliniğin çalışan backend'ine
/// istek gitmesin ve sonucu ortamın o anki durumuna bağlı olmasın.
pub fn detect_running_backend_with(install_root: &Path, varsayilan_port: u16) -> Option<u16> {
    // GI3 GB-A3: sır yoksa (bu kullanıcı bu kökte hiç backend başlatmadı) hiçbir dinleyici sahiplenilmez.
    let sir = sahiplik_sirrini_oku(install_root)?;
    // 1) Kayıtlı port — kim başlattıysa yazmıştır.
    if let Some(port) = read_backend_port(install_root) {
        if sahipligi_kanitlar(port, &sir) {
            return Some(port);
        }
    }
    // 2) Port dosyası silinmiş/bayat olabilir → varsayılan portu da yokla.
    if sahipligi_kanitlar(varsayilan_port, &sir) {
        return Some(varsayilan_port);
    }
    None
}

/// Otomatik güncelleme kapısı için çalışan backend (LN L6 · İG-8.21). `detect_running_backend` "backend yok"u 2 sn'lik kimlik
/// yoklamasının düşmesinden çıkarıyordu. ÖLÇÜLDÜ (ayrı süreçte GERÇEK HEAD backend, süreç içi Python yükü — `DUZELTME-LN.md` L6):
/// sağlık 2 sn'yi aşıyor → yoklama düşüyor → kapı "backend yok" deyip seans SORMADAN geçiyor, sessiz güncelleme süren tedaviyi
/// keserdi. Artık `backend.port`'taki dinleyici TCP kabul ediyorsa (kesin ölü değil) yanıtsız olsa da "var" sayılır → kapı seansı
/// cömert bütçeyle (`session_active`, 10 sn) sorar, bilinmiyorsa ERTELER. Varsayılan port KATI kalır (yalnız kimliği doğrulanırsa):
/// orada yanıtsız bir YABANCI servis güncellemeyi sonsuza dek kilitlemesin. `varsayilan_port` testte enjekte edilir (8000'e istek YOK).
pub fn guncelleme_kapisi_backendi(install_root: &Path, varsayilan_port: u16) -> Option<u16> {
    if let Some(port) = read_backend_port(install_root) {
        if probe_pemf_backend(port) || !backend_is_definitely_gone(port) {
            return Some(port);
        }
    }
    probe_pemf_backend(varsayilan_port).then_some(varsayilan_port)
}

/// Tracked backend YOKKEN (orphan söküm) ACİL DURDUR hedefleri (LN L6 · İG-8.27). Eskiden yalnız `backend.port` okunuyordu;
/// dosya YOK / bayatken varsayılan portta çalışan backend `kill_stray_backends` ile ADLA öldürülüyor ama STOP almıyordu. Artık
/// `backend.port` (bugünkü gibi, yoklamasız) + varsayılan porttaki KİMLİĞİ DOĞRULANMIŞ PEMF backend'i. Gönderim yalnız ARTAR
/// (Ö.4-Y8). Varsayılan portta dinleyen yoksa kimlik yoklaması yapılmaz (kesin-ölü denetimi ≤ 400 ms — söküm gecikmez).
/// 18K · S-YLI.3: yük altındaki backend kimlik yoklamasına 2 sn'de yanıt veremez → eskiden "PEMF değil" sayılıp STOP'suz ADLA
/// öldürülüyordu. Artık yalnız kimliği AÇIKÇA başka olan (yanıt veren yabancı servis) hedef dışı; yanıtsız / bilinmiyor hedeftir
/// (NSIS `hooks.nsi` `pemf_estop_varsayilan` ile AYNI kural). `varsayilan_port` testte enjekte edilir (8000'e istek YOK).
pub fn orphan_durdurma_hedefleri(install_root: &Path, varsayilan_port: u16) -> Vec<u16> {
    let mut v: Vec<u16> = read_backend_port(install_root).into_iter().collect();
    if !v.contains(&varsayilan_port) && backend_canli_sayilir(varsayilan_port) {
        v.push(varsayilan_port);
    }
    v
}

pub fn app_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/")
}

// ── Masaüstü oturum devri (E-ÖZELLİĞİ ORTAK SÖZLEŞMESİ) ─────────────────────────────────────
//
// Client Supabase ile giriş yapar, oturumu backend'e DEVREDER, uygulama onu alıp kendi login
// ekranını ATLAR. Çift giriş YOK.
//   POST   /api/auth/desktop-session   {access_token, refresh_token, email, expires_at}
//   POST   …                           {cevrimdisi: true, email}  → internetsizken yerelde doğrulanan hesap (#40; jeton YOK)
//   DELETE /api/auth/desktop-session   → oturumu temizle (çıkış)
//   GET yanıtında {cevrimdisi_sil, cevrimdisi_sil_an}: çıkış / şifre değişikliği / hesap silme → o hesabın çevrimdışı kaydı silinir
// Oturum backend'de YALNIZ BELLEKTE tutulur; kalıcılık client tarafındadır (secret_store).

/// Oturum devri ucu (yalnız loopback).
pub fn desktop_session_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/api/auth/desktop-session")
}

/// Oturum devri için tek bütçe: backend yereldir, yavaşsa bile açılışı bekletmemeli.
const SESSION_PUSH_TIMEOUT_S: u64 = 5;

/// F5 (denetim 2026-08-24): kapanış-öncesi SON pull bütçesi. Teardown yolunda backend meşgulse
/// (örn. AI yükü) kapanışı 5 sn bekletmemeli — bu YALNIZ son-yakalamaya özgü KISA bütçe, 60 sn
/// rotasyon döngüsünün `SESSION_PUSH_TIMEOUT_S`=5'ini DEĞİŞTİRMEZ.
pub const PULL_TEARDOWN_TIMEOUT_S: u64 = 2;

/// Hedef GERÇEKTEN loopback mi? (saf → birim-testlenebilir)
///
/// ⚠️ SÖZLEŞME: oturum jetonları YALNIZ 127.0.0.1/::1'e gönderilir. Bu kontrol savunma
/// derinliğidir: bugün URL'yi port'tan biz üretiyoruz, ama bir gün "uzak backend" alanı
/// eklenirse jetonlar sessizce tünelden/LAN'dan çıkardı.
pub fn is_loopback_http_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        // https://127.0.0.1 de meşru sayılır (yerel TLS kurulumu) — başka şema ASLA.
        let Some(rest) = url.strip_prefix("https://") else { return false };
        return authority_is_loopback(rest);
    };
    authority_is_loopback(rest)
}

fn authority_is_loopback(rest: &str) -> bool {
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    // userinfo ("127.0.0.1@evil.example") ayrıştırıcılar arasında farklı yorumlanır → REDDET.
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    // IPv6 köşeli-parantez biçimi: [::1]:8000
    let host = if let Some(k) = authority.strip_prefix('[') {
        match k.split_once(']') {
            Some((h, _)) => h.to_string(),
            None => return false,
        }
    } else {
        authority.split(':').next().unwrap_or("").to_string()
    };
    let h = host.to_ascii_lowercase();
    // "localhost" BİLEREK YOK: hosts dosyasıyla başka bir adrese yönlendirilebilir; jeton
    // gönderdiğimiz adres ad çözümlemesine bağlı OLMAMALI.
    h == "127.0.0.1" || h == "::1"
}

/// Oturumu verilen URL'ye devret. Loopback DIŞI hedefte istek HİÇ gönderilmez.
///
/// GERİYE UYUM: backend 404/405/501 dönerse (ucu henüz taşımayan base.zip) SESSİZCE başarı
/// sayılır — aksi halde iki hat aynı anda yayınlanmadığında client açılmaz hale gelirdi.
/// Uygulama o durumda kendi giriş ekranını gösterir; kimse kilitlenmez.
pub fn push_desktop_session_to(url: &str, session: &crate::auth::Session) -> Result<(), String> {
    if !is_loopback_http_url(url) {
        return Err(crate::lang::t("rust.backend.oturumYalnizYerel"));
    }
    let body = if session.cevrimdisi_mi() {
        serde_json::json!({ "cevrimdisi": true, "email": session.email }).to_string() // eski arka uç 422 döner: program giriş ekranını gösterir
    } else {
        serde_json::to_string(session).map_err(|_| crate::lang::t("rust.backend.oturumSerilestirilemedi"))?
    };
    match ureq::post(url)
        .timeout(Duration::from_secs(SESSION_PUSH_TIMEOUT_S))
        .set("Content-Type", "application/json")
        .send_string(&body)
    {
        Ok(_) => Ok(()),
        Err(ureq::Error::Status(404 | 405 | 501, _)) => Ok(()),
        // ⚠️ Hata metnine ASLA gövde koyma: gövde jetonların ta kendisiydi.
        Err(ureq::Error::Status(s, _)) => Err(crate::lang::t_ile("rust.backend.oturumKabulEdilmedi", &[("s", &(s).to_string())])),
        Err(_) => Err(crate::lang::t("rust.backend.oturumDevredilemedi")),
    }
}

/// Backend'in BELLEĞİNDEKİ devir oturumunu OKU (uygulama penceresi jetonu döndürmüş olabilir).
///
/// 🔴 Rotasyon senkronu (saha arızası 2026-08-24): pencere `autoRefreshToken` ile jetonu yeniler,
/// Supabase onu DÖNDÜRÜR ve pencere yeni oturumu buraya geri yazar. Launcher bunu okuyup diske
/// işlemezse kendi kopyası bayatlar ve "Beni hatırla" bir sonraki açılışta SİLİNİR.
///
/// Boş gövde / eksik alan / ulaşılamama → `None` (sessiz; senkron bir kolaylıktır).
pub fn pull_desktop_session(port: u16) -> Option<crate::auth::Session> {
    pull_desktop_session_kisa(port, SESSION_PUSH_TIMEOUT_S)
}

/// [F5] `pull_desktop_session`'ın timeout-parametrized varyantı. Teardown son-yakalaması KISA
/// bütçeyle (`PULL_TEARDOWN_TIMEOUT_S`) çağırır; 60 sn döngüsü 5 sn ile çağırmaya devam eder.
/// Loopback sözleşmesi + boş-oturum (`{}`) → `None` semantiği DEĞİŞMEZ (aynı gövde).
pub fn pull_desktop_session_kisa(port: u16, timeout_s: u64) -> Option<crate::auth::Session> {
    match devir_govdesi(port, timeout_s).map(|g| devir_govdesini_coz(&g)) {
        Some(DevirCekme::Oturum(s)) => Some(s),
        _ => None,
    }
}

/// Devir çekmenin sonucu. ⚠️ 2026-10-18 (auth_session.bin kaybı, sahip kararı): pencerede "Çıkış Yap" artık AYRI bir
/// durumdur — backend çıkıştan sonra `{"cikis": true}` döner; launcher kendi "Beni hatırla" kaydını HEMEN siler.
/// Eskiden çıkış da `{}` (oturum yok) görünüyor, launcher sunucuda silinmiş oturumun jetonunu diskte tutuyordu.
#[derive(Debug, Clone)]
pub enum DevirCekme {
    /// Backend'te devredilmiş (ya da pencerenin geri yazdığı) oturum var.
    Oturum(crate::auth::Session),
    /// Pencerede çıkış yapıldı (yeni devir gelene kadar).
    Cikis,
    /// Oturum yok / ulaşılamadı / gövde bozuk (backend yeniden başladıysa da bu — çıkış SAYILMAZ).
    Yok,
}

/// `pull_desktop_session_kisa`nın üç durumlu hâli (loopback sözleşmesi aynı). Yanıttaki `cevrimdisi_sil` de burada uygulanır (2.4.5 #40):
/// pencerede çıkış yapılan / şifresi değişen / silinen hesap bu bilgisayarda internetsiz açılmaz. Oturumu çeken HER yol buradan geçer.
pub fn devir_cek_kisa(port: u16, timeout_s: u64, install_root: &Path) -> DevirCekme {
    crate::offline_account::isaretleri_uygula(install_root); // 2.4.5 #2: sunucu çöktüyse yanıt gelmez, diskteki işaret yine uygulanır
    let Some(govde) = devir_govdesi(port, timeout_s) else { return DevirCekme::Yok };
    if let Some((email, an)) = cevrimdisi_silinecek(&govde) {
        crate::offline_account::bildirimi_uygula(install_root, &email, an);
    }
    devir_govdesini_coz(&govde)
}

/// `devir_cek_kisa` + 60 sn döngüsünün bütçesi.
pub fn devir_cek(port: u16, install_root: &Path) -> DevirCekme {
    devir_cek_kisa(port, SESSION_PUSH_TIMEOUT_S, install_root)
}

fn devir_govdesi(port: u16, timeout_s: u64) -> Option<String> {
    let url = Some(desktop_session_url(port)).filter(|u| is_loopback_http_url(u))?;
    let yanit = ureq::get(&url).timeout(Duration::from_secs(timeout_s)).call().ok().filter(|r| r.status() == 200)?;
    yanit.into_string().ok()
}

/// Çevrimdışı kaydı silinecek hesap ve bildirimin anı (saf). Alan yoksa (eski arka uç) ya da an okunamıyorsa `None`.
fn cevrimdisi_silinecek(govde: &str) -> Option<(String, i64)> {
    let v = serde_json::from_str::<serde_json::Value>(govde).ok()?;
    let email = v.get("cevrimdisi_sil")?.as_str().filter(|e| !e.trim().is_empty())?.to_string();
    Some((email, v.get("cevrimdisi_sil_an")?.as_i64()?))
}

/// Devir ucunun gövdesini çöz (saf → birim-testlenebilir). Jeton varsa `Oturum` (çıkış işareti yok sayılır),
/// yalnız `{"cikis": true}` ise `Cikis`, aksi hâlde `Yok`.
pub fn devir_govdesini_coz(govde: &str) -> DevirCekme {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(govde) else {
        return DevirCekme::Yok;
    };
    let al = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let refresh = al("refresh_token");
    let access = al("access_token");
    if refresh.is_empty() || access.is_empty() {
        // oturum yok ({}) → senkronlanacak bir şey de yok; çıkış işareti varsa launcher kaydını temizler
        return if v.get("cikis").and_then(|x| x.as_bool()) == Some(true) { DevirCekme::Cikis } else { DevirCekme::Yok };
    }
    DevirCekme::Oturum(crate::auth::Session {
        access_token: access,
        refresh_token: refresh,
        email: al("email"),
        // Backend `expires_at`i sayı ya da metin tutabilir (auth_router elle zorluyor).
        expires_at: v
            .get("expires_at")
            .and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|t| t.parse().ok())))
            .unwrap_or(0),
    })
}

/// Oturumu çalışan backend'e devret (best-effort — çağıran hatayı yutabilir).
pub fn push_desktop_session(port: u16, session: &crate::auth::Session) -> Result<(), String> {
    push_desktop_session_to(&desktop_session_url(port), session)
}

/// Oturum devri için GÜVENİLİR hedef portu seç.
///
/// ⚠️ DENETİM 2026-08-06 (JETON SIZINTISI): `auth_login`/`auth_logout` hedefi `backend.port`
/// dosyasından HAM okuyordu. O dosya bilinçli olarak "kesin ölü" teyidi olmadan SİLİNMEZ
/// (bobinlerin E-stop adresidir — bkz. `clear_port_if_stopped`), yani backend çöktükten ya da
/// makine kapandıktan sonra diskte KALIR. Bu aralıkta 127.0.0.1:<port>'u BAŞKA bir yerel süreç
/// dinliyorsa launcher, Supabase access+refresh jetonlarını ONA POST ederdi (Windows'ta loopback
/// portunu her kullanıcı süreci bağlayabilir). "Başlat" yolu (`start_installed`) mevcut bir
/// backend'i sahiplenmeden ÖNCE `/api/health` imzasını ZATEN doğruluyordu; jeton yolu ondan
/// zayıf olamaz.
///
/// `tracked` = BU launcher'ın başlattığı süreç; kimliği başlatırken health-nonce ile
/// kanıtlanmıştır → yeniden yoklanmaz (yük altındaki backend'de yanlış-negatif üretip
/// "çift giriş"e düşmeyelim).
///
/// ⚠️ GI3 GB-A3: izlenen yoksa hedef YALNIZ sahiplik sırrını kanıtlayan backend'dir (`detect_running_backend_with`); imza
/// (`"service":"PEMF-Vet"`) sırsızdı — başka hesabın dinleyicisi jetonları alıyordu. Kanıt yoksa devir YAPILMAZ.
pub fn session_target_port(tracked: Option<u16>, install_root: &Path) -> Option<u16> {
    session_target_port_with(tracked, install_root, install::DEFAULT_PORT)
}

/// `session_target_port`un varsayılan portu ENJEKTE edilebilir hâli (DEV-C1): testler gerçek 8000'e istek atmaz.
pub fn session_target_port_with(tracked: Option<u16>, install_root: &Path, varsayilan_port: u16) -> Option<u16> {
    if tracked.is_some() {
        return tracked;
    }
    detect_running_backend_with(install_root, varsayilan_port)
}

/// Backend'deki oturumu temizle ("Çıkış yap"). Best-effort ve sessiz.
pub fn clear_desktop_session(port: u16) {
    let url = desktop_session_url(port);
    if !is_loopback_http_url(&url) {
        return;
    }
    let _ = ureq::delete(&url)
        .timeout(Duration::from_secs(SESSION_PUSH_TIMEOUT_S))
        .call();
}

/// Backend'i başlatır ve hazır olana kadar bekler. Hazır olmazsa süreci ÖLDÜRÜR.
pub fn start_and_wait(
    install_root: &Path,
    port: u16,
    timeout: Duration,
) -> Result<Child, BackendError> {
    start_and_wait_kimlikli(install_root, port, timeout, None)
}

/// `start_and_wait` + paket kimliği (`ENV_BASE_SHA`) üzerine yazımı: güncelleme sağlık kapısı onaylanacak
/// kimliği verir (bkz. `install::paket_kimligini_uygula`); `None` = kayıttaki kimlik.
pub fn start_and_wait_kimlikli(
    install_root: &Path,
    port: u16,
    timeout: Duration,
    paket_kimligi: Option<&str>,
) -> Result<Child, BackendError> {
    start_and_wait_iptalli(install_root, port, timeout, paket_kimligi, None)
}

/// `start_and_wait_kimlikli` + iptal (2.4.5 #41, arka uç bekçisi): `iptal` verilirse beklenirken sorulur; `true` dönerse ya da süreç açılışta
/// ölürse süre dolması BEKLENMEZ. Yarım açılmış süreç, porta bağlandıysa bobin STOP'undan SONRA öldürülür. `None` = eski davranış.
pub fn start_and_wait_iptalli(
    install_root: &Path,
    port: u16,
    timeout: Duration,
    paket_kimligi: Option<&str>,
    iptal: Option<&dyn Fn() -> bool>,
) -> Result<Child, BackendError> {
    let exe = install::backend_path(install_root);
    if !exe.exists() {
        return Err(BackendError::NotFound(exe.display().to_string()));
    }

    // Konsol penceresi AÇMADAN (bkz. platform::gizli_komut) — backend KONSOL-altsistem bir
    // exe'dir; pencereli launcher'dan başlatılınca Windows ona yeni konsol açardı.
    let mut cmd = crate::platform::gizli_komut(&exe);
    cmd.arg("--port").arg(port.to_string());
    // Çalışma dizini paketin kendi kökü olmalı: PyInstaller onedir yanındaki
    // _internal/ kaynaklarını göreli çözer.
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    // DENETİM 2026-08-04 (P2 #13): tek-seferlik nonce → yalnız GERÇEK backend onu yansıtabilir.
    // Kurulu backend nonce'u desteklemiyorsa (eski base.zip, `_internal/VERSION` yok) doğrulama
    // hoşgörülü moda düşer ve mevcut kurulumlar KIRILMAZ; yeni base.zip yayınlanınca
    // KENDİLİĞİNDEN katılaşır (bkz. install::backend_supports_health_nonce).
    let nonce = generate_health_nonce();
    let verify_nonce = install::backend_supports_health_nonce(install_root);
    // Aynı harita hem çocuğa verilir HEM DE `read_tail`e — günlük yolu çocuğun gördüğü
    // `PEMF_DATA_DIR`/`PEMF_LOG_DIR` ile çözülsün (bkz. read_tail'deki arıza notu).
    let cocuk_env = install::backend_env(install_root, port, &nonce);
    let cocuk_env = install::paket_kimligini_uygula(cocuk_env, paket_kimligi);
    // GI3 GB-A3: sahiplik sırrı (kullanıcıya özel kökte kopya) — sonraki açılışta sahiplenme / jeton devri YALNIZ ona.
    let cocuk_env = sahiplik_sirrini_hazirla(install_root, cocuk_env);
    for (k, v) in &cocuk_env {
        cmd.env(k, v);
    }
    // LN L7 · D2.76: çocuğun GERÇEK veri kökü kurulum köküne yazılır — kaldırma diyaloğu ve NSIS KVKK iletisi onu gösterir.
    // Yazılamazsa (salt-okur kök) başlatma sürer: okuyucular yan etkisiz tahmine düşer.
    let _ = install::veri_kokunu_kaydet(install_root, &cocugun_veri_koku(&cocuk_env));
    // ⚠️ DEADLOCK FIX: backend'in stdout/stderr'ini pipe'layıp DRENAJLAMAMAK (eski hal) tüm servisi
    // kilitliyordu. Backend logging'i HER satırı `sys.stdout`'a da yazar (StreamHandler); pipe okunmadığı
    // için ~saatlerce log sonrası buffer dolunca `stdout.flush()` SÜRESİZ BLOKE olur, Python logging
    // kilidini tutarak asılır → o kilidi bekleyen TÜM AI model yüklemeleri (`_get_or_load_model`) +
    // STM logları + telemetri DEADLOCK (py-spy: CloudSyncWorker `flush`'ta, asyncio_* `logger.info`'da).
    // Backend zaten her şeyi backend_service.log'a yazıyor → stdout/stderr'e İHTİYAÇ YOK. NUL'e yönlendir:
    // flush asla bloke olmaz. (Hazırlık HTTP `/api/health` ile algılanır; başlangıç-hatası teşhisi
    // read_tail → backend_service.log'a bakar.)
    cmd.stdout(Stdio::null()).stderr(Stdio::null());

    // (Konsol gizleme yukarıda `platform::gizli_komut` ile uygulanır — bayrak burada TEKRAR
    // verilmez; `creation_flags` değeri EZER, yani ikinci bir çağrı ilkini sessizce iptal ederdi.)

    let mut child = cmd.spawn().map_err(BackendError::Spawn)?;

    let mut surdur = || iptal.is_none_or(|iptal| !iptal() && matches!(child.try_wait(), Ok(None)));
    if wait_for_health_while(port, timeout, verify_nonce.then_some(nonce.as_str()), &mut surdur) {
        return Ok(child);
    }

    // Hazır olmadı: süreç kendi kendine mi öldü, yoksa asılı mı kaldı?
    let exited = child.try_wait().ok().flatten();
    if iptal.is_some() {
        vazgecilen_sureci_durdur(&mut child, port);
    }
    let tail = read_tail(&mut child, &cocuk_env);
    let _ = child.kill();
    let _ = child.wait();

    Err(match exited {
        Some(status) => BackendError::Exited {
            code: status.code(),
            tail,
        },
        None => BackendError::Timeout {
            port,
            timeout_s: timeout.as_secs(),
            tail,
        },
    })
}

/// Açılmış ama kullanılmayacak süreci bırak (2.4.5 #41: kurtarma kesildi): porta bağlandıysa ÖNCE bobin STOP'u, sonra kill.
pub fn vazgecilen_sureci_durdur(child: &mut Child, port: u16) {
    if matches!(child.try_wait(), Ok(None)) && !backend_is_definitely_gone(port) {
        safe_stop_coils(port);
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Başlangıç-hatası teşhisi.
///
/// ⚠️ DENETİM 2026-08-04: bu fonksiyon `child.stderr`'i okuyordu — ama stderr `Stdio::null()`'a
/// yönlendirilmiş durumda (drenajsız pipe TÜM servisi deadlock'luyordu; bkz. üstteki not), yani
/// `child.stderr` HER ZAMAN `None` olur. Kod hiç çalışmayan bir dal taşıyordu ve kullanıcı backend
/// her başlatılamadığında SADECE "günlüğe bak" cümlesini görüyordu — hatanın kendisini değil.
/// Klinikte bu, cihazın neden açılmadığını kimsenin söyleyemediği bir durum demek. Artık
/// backend'in GERÇEK günlüğünün son satırları hataya konur (port çakışması, eksik model, bozuk
/// yapılandırma doğrudan görünür).
fn read_tail(_child: &mut Child, backend_env: &BTreeMap<String, String>) -> String {
    let home = ev_dizini();
    // ⚠️ ARIZA (2026-08-11): günlük yolu launcher'ın KENDİ ortamından çözülüyordu. Ama
    // `PEMF_DATA_DIR` yalnız ÇOCUK sürece verilir (backend_env) — launcher'ın kendi ortamında
    // YOKTUR. Sonuç: backend `C:\ProgramData\PEMF_System\...\logs`a yazarken launcher
    // `%APPDATA%\PEMF_GUI\logs`u okuyordu ve kullanıcıya GÜNLER ÖNCESİNE ait bayat bir günlük
    // gösteriliyordu. Sahada bir kurulum bu yüzden teşhis edilemedi: gerçek sebep (at-rest
    // anahtarı DB'yi açmıyor) doğru dosyaya YAZILMIŞTI ama kimse o dosyaya bakmıyordu.
    // Çözüm: çocuğa verilen ortamı ÖNCE sor, sonra sürecin kendi ortamına düş.
    let getenv = |k: &str| backend_env.get(k).cloned().or_else(|| std::env::var(k).ok());
    let log = install::backend_log_path_with(getenv, &home);
    // LN L8 · Y99 (sahip): veri kökü yazılamazsa (ikinci hesap / bozuk ACL) backend günlüğü geçici dizine düşer; launcher yalnız
    // veri kökünü okuduğu için operatör nedeni GÖRMÜYORDU. Hangisi daha yeni yazıldıysa o gösterilir.
    read_log_tail(&gunluk_sec(&log, &yedek_gunluk_yolu(getenv)), 20)
}

/// Y99: backend günlük dizinini açamazsa `tempfile.gettempdir()/PEMF_GUI/logs/backend_service.log`'a düşer (`backend_service.py`
/// D2.45). Python `gettempdir` sırası: `TMPDIR` · `TEMP` · `TMP` (çocuk ortamı önce); hiçbiri yoksa sistem geçici dizini.
fn yedek_gunluk_yolu<F>(getenv: F) -> std::path::PathBuf
where
    F: Fn(&str) -> Option<String>,
{
    ["TMPDIR", "TEMP", "TMP"]
        .iter()
        .find_map(|k| getenv(k).filter(|v| !v.trim().is_empty()))
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("PEMF_GUI")
        .join("logs")
        .join("backend_service.log")
}

/// Y99: birincil (veri kökü) ile yedek (geçici dizin) günlükten hangisi DAHA YENİ yazıldıysa; yalnız biri varsa o; ikisi de yoksa
/// birincil (ipucu beklenen yolu söylesin).
fn gunluk_sec(birincil: &Path, yedek: &Path) -> std::path::PathBuf {
    let zaman = |p: &Path| std::fs::metadata(p).and_then(|m| m.modified()).ok();
    match (zaman(birincil), zaman(yedek)) {
        (_, None) => birincil.to_path_buf(),
        (None, Some(_)) => yedek.to_path_buf(),
        (Some(a), Some(b)) => {
            if b > a {
                yedek.to_path_buf()
            } else {
                birincil.to_path_buf()
            }
        }
    }
}

/// Kullanıcının ev dizini (Windows'ta `USERPROFILE` önce — `HOME` Git-Bash vb. araçların değişkenidir).
fn ev_dizini() -> std::path::PathBuf {
    std::env::var_os(if cfg!(target_os = "windows") { "USERPROFILE" } else { "HOME" })
        .or_else(|| std::env::var_os(if cfg!(target_os = "windows") { "HOME" } else { "USERPROFILE" }))
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
}

/// Çocuğa verilen ortamla backend'in GERÇEK veri kökü (`PEMF_DATA_DIR` → `<…>\PEMF_GUI`, yoksa `%APPDATA%\PEMF_GUI`) — günlük
/// yolu (`read_tail`) ile aynı kural: önce çocuğun ortamı, sonra sürecin kendi ortamı (çocuk onu da miras alır).
fn cocugun_veri_koku(cocuk_env: &BTreeMap<String, String>) -> std::path::PathBuf {
    install::app_data_dir_with(|k| cocuk_env.get(k).cloned().or_else(|| std::env::var(k).ok()), &ev_dizini())
}

/// Günlük dosyasının SON `n` satırı + yol ipucu. Dosya yoksa/boşsa yalnız ipucu döner.
/// Tamamını okumaz: sondan en fazla 64 KB alır (günlük 10 MB'a kadar büyüyebiliyor).
fn read_log_tail(path: &Path, n: usize) -> String {
    use std::io::{Read, Seek, SeekFrom};
    const WINDOW: u64 = 64 * 1024;
    let mut buf = String::new();
    if let Ok(mut f) = std::fs::File::open(path) {
        let len = f.metadata().map(|m| m.len()).unwrap_or(0);
        let start = len.saturating_sub(WINDOW);
        if f.seek(SeekFrom::Start(start)).is_ok() {
            let mut raw = Vec::new();
            let _ = f.take(WINDOW).read_to_end(&mut raw);
            buf = String::from_utf8_lossy(&raw).into_owned();
            // Pencerenin ortasından başladıysak ilk (yarım) satırı at.
            if start > 0 {
                if let Some(i) = buf.find('\n') {
                    buf = buf[i + 1..].to_string();
                }
            }
        }
    }
    let tail: String = {
        let lines: Vec<&str> = buf.lines().rev().take(n).collect();
        lines.into_iter().rev().collect::<Vec<_>>().join("
")
    };
    // ⚠️ DENETİM 2026-08-04 (P3): günlüğün TAZE olup olmadığı hiç kontrol edilmiyordu. Dosya
    // append-mode'dur; backend loglama YAPILANDIRILMADAN ÖNCE çökerse (ör. AV bir .dll'i
    // karantinaya aldı → PyInstaller önyükleyicisi Python'u hiç çalıştıramadı) tek satır bile
    // yazılmaz ve kullanıcıya ÖNCEKİ BAŞARILI koşunun satırları "Son çıktı" diye gösterilirdi —
    // teşhisi iyileştirmek yerine aktif olarak YANILTIR ("startup complete" yazıyor ama açılmıyor).
    let yas = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| std::time::SystemTime::now().duration_since(t).ok());
    let bayat = yas.map(|d| d > Duration::from_secs(120)).unwrap_or(false);
    let hint = match yas {
        Some(d) if bayat => crate::lang::t_ile("rust.backend.gunlukBayat", &[("dk", &(d.as_secs() / 60).to_string()), ("yol", &(path.display()).to_string())]),
        _ => crate::lang::t_ile("rust.backend.gunlukIpucu", &[("yol", &(path.display()).to_string())]),
    };
    if tail.trim().is_empty() { hint } else { format!("{tail}
{hint}") }
}


/// Kapanmadan ÖNCE bobinleri güvene al (TIBBİ GÜVENLİK). Hard-kill (child.kill = TerminateProcess)
/// sinyal GÖNDERMEZ → backend'in graceful shutdown'ı (bobin STOP + kuyruk-flush) ÇALIŞMAZ ve
/// bobinler firmware süre-watchdog'u dolana kadar HASTANIN ÜZERİNDE açık kalabilir. Bu çağrı
/// E-stop endpoint'iyle TÜM transport'lardan (STM 1-5 + ESP 6-8) DONANIM STOP tetikler; STM STOP
/// async seri-kuyruğa konduğu için porta yazılsın diye kısa bekler. Best-effort: backend cevap
/// vermese/erişilemese bile çağıran süreci YİNE öldürür (bu adım güvenliği artırır, engellemez).
/// E-stop HTTP bütçesi. DENETİM 2026-08-04: eskiden 3 sn idi; backend AYNI ucu kendi kaynağında
/// "senkron MQTT publish yapar (~7sn worst-case)" diye belgeliyor (`backend/server/src/pemf_backend/api/api_server.py`
/// `emergency_stop` yorumu) ve `_estop_one` bobin-başına iki senkron publish yapıyor. 3 sn dolunca
/// ureq isteği bırakıyordu, çağıran hemen `child.kill()` (TerminateProcess) çağırıyordu ve E-stop'u
/// yürüten `asyncio.to_thread` thread'i ORTASINDA ölüyordu. STM bobinleri 1-5 firmware'in 1500 ms
/// ölü-adam devresiyle kurtulur; **ESP bobinleri 6-8'in link-watchdog'u YOKTUR** → yalnızca broker'a
/// ulaşan STOP publish'iyle dururlar. Bu yüzden bütçe backend'in worst-case'inin üstüne çekildi.
const ESTOP_TIMEOUT_S: u64 = 10;
/// Yanıt döndükten SONRA STM STOP'un sender-thread'ce seri porta YAZILMASI için beklenen süre.
/// Backend'in kendi kuyruk-boşaltma deadline'ı 1.5 sn (`backend_service.py`), eski 1200 ms bunun
/// ALTINDAYDI → kuyruk boşalmadan süreç öldürülebiliyordu.
const ESTOP_FLUSH_MS: u64 = 1600;

/// Launcher'ın kapanış durdurma ucu (backend `kapanis_durdur`). SAHİP BİLDİRİMİ 2026-10-18 ("uygulama ilk açılışta niye bu
/// uyarıyı veriyor daha yeni açtık … sürekli çıkmasın"): her pencere kapanışı operatörün ACİL DURDUR ucunu çağırıyordu → mandal
/// DİSKE yazılıyor, her açılışta "önceki oturumda ACİL DURDUR — sıfırlanmadı" bandı çıkıyordu. Bu uç STOP'ları AYNEN gönderir;
/// mandalı diske yalnız kapanış anında bobin çalışıyor / seans sürüyorsa yazar.
const KAPANIS_DURDUR_YOLU: &str = "/api/hardware/kapanis_durdur";
const ESTOP_YOLU: &str = "/api/hardware/emergency_stop";
/// Yanıtsız kapanış denemesi bundan KISA sürdüyse (bağlantı reddi) ACİL DURDUR ucu yine denenir; uzun sürdüyse (asılı backend,
/// zaman aşımı) denenmez — pencere kapanışındaki donma katlanmaz (aşağıdaki DENETİM 2026-08-04 notu).
const HIZLI_HATA_ESIGI: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DurdurDenemesi {
    /// Sözleşme yanıtı (PEMF imzası — `durdur_yanitini_yorumla`), `confirmed: true` + `status: success`.
    Dogrulandi,
    /// Sözleşme yanıtı ama teyitsiz: `confirmed: false` ("STM durdu ama MQTT yayınlanamadı"), çelişkili ya da eski imza
    /// (`confirmed` yok) — bir kez daha denenir.
    Dogrulanmadi,
    /// HTTP hata durumu (eski backend: 404 / 405; reddedilen istek: 403 / 415 / 400) ya da 200 ama PEMF imzası yok
    /// (ör. statik sayfa, yabancı servis) — uç bu backend'de YOK sayılır.
    UcYok,
    /// Yanıt gelmedi (bağlantı reddi / zaman aşımı).
    Yanitsiz,
}

fn durdur_iste(url: &str, onay_govdesi: bool) -> DurdurDenemesi {
    let istek = ureq::post(url).timeout(Duration::from_secs(ESTOP_TIMEOUT_S));
    let sonuc = if onay_govdesi {
        istek.set("Content-Type", "application/json").send_string(r#"{"onay":true}"#)
    } else {
        istek.call()
    };
    match sonuc {
        Ok(r) => r.into_string().map(|b| durdur_yanitini_yorumla(&b)).unwrap_or(DurdurDenemesi::UcYok),
        Err(ureq::Error::Status(..)) => DurdurDenemesi::UcYok,
        Err(_) => DurdurDenemesi::Yanitsiz,
    }
}

/// LN L4 · O-13.1 ikizi (DALGA-1-KAPANIS §5 #3): durdurma yanıtının PEMF imzası — `backend/server/scripts/pemf_teardown.ps1` ile AYNI: `status` ∈
/// {success, partial, error} + `stmStopped` + `mqttResults` (`_emergency_stop_all` her yanıtta basar; kapanış ucu da aynı sözlüğü döner).
/// Eskiden yalnız `confirmed` okunuyordu → aynı porttaki yabancı bir servis `{"confirmed":true}` dönerse "doğrulandı" sayılır, ACİL DURDUR
/// yedeği ATLANIRDI. İmza tutmazsa `UcYok` → çağıran ACİL DURDUR ucuna düşer (gönderim yalnız ARTAR — Ö.4-Y8).
/// Doğrulandı YALNIZ `confirmed == true` VE `status == "success"`; çelişki (ör. `confirmed:true` + `partial`) doğrulanmadı → bir kez daha.
/// ESKİ İMZA (geriye uyum — 2026-06-27 öncesi backend): `confirmed` alanı YOK, `status` koşulsuz "success" idi → imza tutar (PEMF yanıtı)
/// ama teyit SAYILMAZ (`Dogrulanmadi` — bir kez daha denenir; eskiden `UcYok` sayılıp ACİL DURDUR'da ikinci deneme yapılmıyordu).
fn durdur_yanitini_yorumla(govde: &str) -> DurdurDenemesi {
    let Ok(serde_json::Value::Object(v)) = serde_json::from_str::<serde_json::Value>(govde) else {
        return DurdurDenemesi::UcYok;
    };
    let status = v.get("status").and_then(|s| s.as_str());
    let imza = matches!(status, Some("success" | "partial" | "error"))
        && matches!(v.get("stmStopped"), Some(serde_json::Value::Bool(_)))
        && matches!(v.get("mqttResults"), Some(serde_json::Value::Array(_)));
    if !imza {
        return DurdurDenemesi::UcYok;
    }
    if v.get("confirmed") == Some(&serde_json::Value::Bool(true)) && status == Some("success") {
        DurdurDenemesi::Dogrulandi
    } else {
        DurdurDenemesi::Dogrulanmadi
    }
}

/// Bobinleri durdur (backend öldürülmeden ÖNCE). Önce kapanış ucu; bu backend'de yoksa ya da reddederse (eski runtime / beklenmeyen
/// yanıt) ya da bağlantı HIZLA reddedildiyse operatörün ACİL DURDUR ucu — bobin durdurma hiçbir yolda AZALMAZ (Ö.4-Y8).
pub fn safe_stop_coils(port: u16) {
    let kapanis = format!("http://127.0.0.1:{port}{KAPANIS_DURDUR_YOLU}");
    let t0 = Instant::now();
    let estop_gerekli = match durdur_iste(&kapanis, true) {
        DurdurDenemesi::Dogrulandi => false,
        DurdurDenemesi::Dogrulanmadi => {
            std::thread::sleep(Duration::from_millis(300));
            let _ = durdur_iste(&kapanis, true);
            false
        }
        DurdurDenemesi::UcYok => true,
        DurdurDenemesi::Yanitsiz => t0.elapsed() < HIZLI_HATA_ESIGI,
    };
    if estop_gerekli {
        estop_ucuyla_durdur(port);
    }
    // Best-effort: doğrulanmasa bile çağıran süreci YİNE öldürür (bu adım güvenliği artırır,
    // engellemez). Doğrulanmadıysa kuyruğun yazılması için tam bütçeyi tanı.
    std::thread::sleep(Duration::from_millis(ESTOP_FLUSH_MS));
}

/// Eski yol (ve kapanış ucu yoksa yedek): operatörün ACİL DURDUR ucu — mandalı diske yazar.
fn estop_ucuyla_durdur(port: u16) {
    let url = format!("http://127.0.0.1:{port}{ESTOP_YOLU}");
    // Backend `{"status":"success|partial|error","confirmed":bool,...}` döner ve "bir transport
    // doğrulanamadı" durumunu BİLEREK bildirir. Eski kod yanıtı `let _ =` ile tamamen atıyordu →
    // "STM durdu ama MQTT yayınlanamadı" sinyali görülmüyordu. Doğrulanmazsa BİR KEZ daha dene:
    // ESP publish'i geçici broker/ağ hatasında sıklıkla ikinci denemede geçer.
    // ⚠️ DENETİM 2026-08-04 (P2 — BU DÜZELTMENİN YAN ETKİSİ): bütçeyi 3 sn'den 10 sn'ye çıkarıp
    // ikinci denemeyi eklediğimde EN KÖTÜ blokaj 4,2 sn'den ~21,9 sn'ye çıktı (ölçüldü). Bu çağrı
    // pencere kapanışında Tauri OLAY DÖNGÜSÜ thread'inden yapılıyor → istemci o süre boyunca
    // DONUYOR, Windows "Yanıt vermiyor" diyor ve kullanıcı Görev Yöneticisi'nden launcher'ı
    // sonlandırırsa `child.kill()` + `kill_stray_backends()` HİÇ çalışmıyor → yetim backend seri
    // portu ve `runtime/` dosyalarını tutmaya devam ediyor (sonraki kurulumda "os error 32").
    //
    // Çözüm bütçeyi kısmak DEĞİL (backend `emergency_stop`'u ~7 sn worst-case MQTT publish diye
    // belgeliyor; kısaltmak ESP bobinlerini yayınlanmadan bırakır). Çözüm: İKİNCİ denemeyi
    // yalnızca backend GERÇEKTEN YANIT VERDİĞİNDE ama `confirmed:false` dediğinde yap. O durumda
    // ikinci istek hızlı döner ve anlamlıdır ("STM durdu, MQTT yayınlanamadı" → tekrar dene).
    // Yanıt HİÇ gelmediyse (timeout) ikinci 10 sn beklemek hiçbir şey kazandırmaz, yalnız donmayı
    // ikiye katlar. Yeni en kötü durum: ~11,6 sn (10 + flush), yanıtlı-doğrulanmamışta ~12 sn.
    // Yanıt YOKSA (ulaşılamadı/timeout) ya da sözleşme yanıtı değilse tekrar denemenin faydası yok — donmayı katlamaz.
    for attempt in 0..2u8 {
        match durdur_iste(&url, false) {
            DurdurDenemesi::Dogrulanmadi if attempt == 0 => std::thread::sleep(Duration::from_millis(300)),
            _ => break,
        }
    }
}

/// Kapanışta / yeniden kurulumda zorla kapatılan bundled süreçler: (imaj, süreç AĞACIYLA mı). LN L3 · Y82: backend AĞAÇSIZ —
/// çocuğu olan yakıcı (`STM32_Programmer_CLI`) ölmesin; NSIS kancası (`hooks.nsi` PREUNINSTALL) AYNI listeyi kullanır.
pub const ARTAKALAN_SURECLER: [(&str, bool); 3] =
    [("PEMF_Backend.exe", false), ("mosquitto.exe", true), ("cloudflared.exe", true)];

/// `taskkill` argümanları (saf → test edilebilir). `agac` yalnız çocuğu olmayan yardımcılar için.
pub fn taskkill_argumanlari(image: &str, agac: bool) -> Vec<&str> {
    let mut a = vec!["/F", "/IM", image];
    if agac {
        a.push("/T"); // süreç + çocuk-ağacı
    }
    a
}

/// LN L5 · Y71 (sahip): bu imajlar ADLA DEĞİL yalnız ikilisi KURULUM KÖKÜMÜZÜN altındaysa öldürülür. `mosquitto.exe` sahada ESKİ
/// kurulumun Windows SERVİSİ olarak da kayıtlı (`C:\Program Files\mosquitto`, Y36) ya da başka bir uygulamanın broker'ı olabilir —
/// adla öldürmek ona da dokunurdu. Bizim broker'ımız `<kök>\runtime\…\mosquitto.exe`; öldürmenin sebebi olan dosya kilidi (yeniden
/// kurulumda "os error 32") de YALNIZ o ikiliden doğar. Backend'in kendi kuralıyla aynı (`headless_services._kimlik_parcasini_onar`).
pub const YALNIZ_KOKTEN_OLDURULEN: [&str; 1] = ["mosquitto.exe"];

/// Süreç ikilisinin yolu `kok` altında mı (saf). NTFS gibi büyük / küçük harf duyarsız, `/` ≡ `\`, `\\?\` öneki yok sayılır; sınır
/// ayırıcıyla (`…\PEMF Vet Client2\x.exe`, `…\PEMF Vet Client` altında DEĞİL). Okunamayan (boş) yol hiçbir kökün altında değildir.
pub fn kok_altinda_mi(yol: &str, kok: &Path) -> bool {
    fn duz(s: &str) -> String {
        let s = s.replace('/', "\\");
        let s = s.strip_prefix("\\\\?\\").unwrap_or(&s);
        s.trim_end_matches('\\').to_lowercase()
    }
    let (y, k) = (duz(yol), duz(&kok.to_string_lossy()));
    !k.is_empty() && y.len() > k.len() + 1 && y.starts_with(&k) && y[k.len()..].starts_with('\\')
}

/// `(pid, ikili yolu)` listesinden yalnız `kok` altındakilerin PID'leri (saf karar — testli).
pub fn kok_altindaki_pidler(surecler: &[(u32, String)], kok: &Path) -> Vec<u32> {
    surecler.iter().filter(|(_, yol)| kok_altinda_mi(yol, kok)).map(|(pid, _)| *pid).collect()
}

/// Windows'ta adı `ad` olan süreçlerin `(pid, TAM ikili yolu)` listesi (Toolhelp32 + `QueryFullProcessImageNameW`; yeni crate yok —
/// `windows-sys` özelliği). Yolu okunamayan süreç `""` yolla döner (hiçbir kökün altında sayılmaz → öldürülmez).
#[cfg(windows)]
pub fn surec_yollari(ad: &str) -> Vec<(u32, String)> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    let mut v = Vec::new();
    // SAFETY: anlık görüntü / süreç tutamaçları yalnız bu blokta kullanılır ve kapatılır; tamponlar boyutlarıyla verilir.
    unsafe {
        let anlik = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if anlik == INVALID_HANDLE_VALUE || anlik.is_null() {
            return v;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut var = Process32FirstW(anlik, &mut e) != 0;
        while var {
            let n = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
            if String::from_utf16_lossy(&e.szExeFile[..n]).eq_ignore_ascii_case(ad) {
                let mut yol = String::new();
                let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, e.th32ProcessID);
                if !h.is_null() {
                    let mut tampon = [0u16; 1024];
                    let mut boy = tampon.len() as u32;
                    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, tampon.as_mut_ptr(), &mut boy) != 0 {
                        yol = String::from_utf16_lossy(&tampon[..boy as usize]);
                    }
                    CloseHandle(h);
                }
                v.push((e.th32ProcessID, yol));
            }
            var = Process32NextW(anlik, &mut e) != 0;
        }
        CloseHandle(anlik);
    }
    v
}

/// LN L3 · Y82 (sahip): `/api/health` → `firmwareGuncelleme.yakiliyor` (yalnız-ek alan; backend yakma penceresinden türetir).
/// `Some(true)` yalnız JSON `true`; alan / nesne YOKSA `Some(false)` (o backend oto-firmware yakamaz); `firmwareGuncelleme: null`
/// (tünel / uzak) ya da bozuk gövde → `None` (bilinmiyor).
pub fn yakiliyor_govdeden(govde: &str) -> Option<bool> {
    let v = serde_json::from_str::<serde_json::Value>(govde).ok()?;
    match v.get("firmwareGuncelleme") {
        None => Some(false),
        Some(serde_json::Value::Object(fw)) => Some(fw.get("yakiliyor") == Some(&serde_json::Value::Bool(true))),
        Some(_) => None,
    }
}

/// Bu backend şu an STM32 firmware'i YAKIYOR mu? Tek istek (`zaman_asimi`); ulaşılamazsa `None`.
pub fn yakma_suruyor_mu(port: u16, zaman_asimi: Duration) -> Option<bool> {
    ureq::get(&health_url(port))
        .timeout(zaman_asimi)
        .call()
        .ok()
        .filter(|r| r.status() == 200)
        .and_then(|r| r.into_string().ok())
        .and_then(|b| yakiliyor_govdeden(&b))
}

/// Yakma beklemesinin sonucu (günlük / test için).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum YakmaBeklemesi {
    /// Yakma yoktu — beklenmedi.
    Yoktu,
    /// Yakma sürüyordu ve BİTTİ.
    Bitti,
    /// Azami süre doldu, yakma hâlâ sürüyor (çağıran yine öldürür — ama yakıcı AĞAÇTA değil, ölmez).
    ZamanAsimi,
    /// Backend ulaşılamadı / alan okunamadı — beklemenin anlamı yok.
    Bilinmiyor,
}

/// KI G1 (22 A3a G1): kapanışın yakma beklemesi için TEK bütçe. Ana pencere kapanışında iki bekleme ardışıktı (`CloseRequested`
/// bekleyicisi, sonra `Destroyed` işinin STOP sonrası beklemesi) ve her biri kendi `YAKMA_BEKLEME_AZAMI`sını sayıyordu → yakma takılırsa
/// toplam ~2 × azami. Bütçe son anı İLK beklemede sabitler; aynı bütçeyi paylaşan (klonlanan — `Arc`) sonraki beklemeler kalan süreyle
/// sınırlıdır. ACİL DURDUR / STOP bu bütçeye BAĞLI DEĞİLDİR (beklemeden ÖNCE gider — Ö.4-Y8).
#[derive(Debug, Clone, Default)]
pub struct YakmaBeklemeSiniri(std::sync::Arc<std::sync::Mutex<Option<Instant>>>);

impl YakmaBeklemeSiniri {
    /// Bütçenin son anı: ilk çağrıda `simdi + azami` olarak SABİTLENİR; sonrakiler aynı anı döner (bütçe yenilenmez, uzamaz).
    pub fn son_an(&self, simdi: Instant, azami: Duration) -> Instant {
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        *g.get_or_insert(simdi + azami)
    }
}

/// Kapanışta yakmanın bitmesini bekle (bobin STOP'tan SONRA, süreç öldürmeden ÖNCE çağrılır). Y82: "launcher kapanışta yakılıyor
/// görürse uyarır ve yakmanın bitmesini bekler". ACİL DURDUR / STOP bu beklemeye BAĞLI DEĞİLDİR — STOP önce gider (Ö.4-Y8).
pub fn yakmanin_bitmesini_bekle(port: u16, azami: Duration, aralik: Duration) -> YakmaBeklemesi {
    yakmanin_bitmesini_bekle_sinirla(port, &YakmaBeklemeSiniri::default(), azami, aralik)
}

/// KI G1: `yakmanin_bitmesini_bekle` + paylaşılan bütçe — son an `sinir`de ilk beklemede sabitlenir (paylaşanların toplamı ≤ `azami`).
pub fn yakmanin_bitmesini_bekle_sinirla(port: u16, sinir: &YakmaBeklemeSiniri, azami: Duration, aralik: Duration) -> YakmaBeklemesi {
    let son = sinir.son_an(Instant::now(), azami);
    yakmanin_bitmesini_bekle_saatle(|| yakma_suruyor_mu(port, Duration::from_secs(2)), son, aralik, Instant::now, std::thread::sleep)
}

/// Bekleme döngüsünün gövdesi; yoklama, saat ve uyku dışarıdan (testler sahte saatle sürer). Yakma sürdükçe `aralik` uyur; bir sonraki
/// uyku `son`u aşacaksa `ZamanAsimi` — son an geçmişse HİÇ uyumaz (tek yoklama).
fn yakmanin_bitmesini_bekle_saatle(
    mut yokla: impl FnMut() -> Option<bool>,
    son: Instant,
    aralik: Duration,
    mut simdi: impl FnMut() -> Instant,
    mut uyu: impl FnMut(Duration),
) -> YakmaBeklemesi {
    let mut bekledi = false;
    loop {
        match yokla() {
            Some(false) => return if bekledi { YakmaBeklemesi::Bitti } else { YakmaBeklemesi::Yoktu },
            None => return YakmaBeklemesi::Bilinmiyor,
            Some(true) => {
                if simdi() + aralik > son {
                    return YakmaBeklemesi::ZamanAsimi;
                }
                bekledi = true;
                uyu(aralik);
            }
        }
    }
}

/// Kapanışta yakma için azami bekleme: 2 MB yedek okuma + yazma + bağımsız geri okuma + yeniden başlatma (SWD) bol payla.
pub const YAKMA_BEKLEME_AZAMI: Duration = Duration::from_secs(600);

/// ARTAKALAN (orphan) backend süreçlerini sistem-genelinde durdur.
///
/// SORUN: backend `child.kill()` (Windows TerminateProcess) SİNYALSİZDİR ve ÇOCUK-AĞACINI
/// öldürmez → backend'in spawn ettiği `mosquitto.exe`/`cloudflared.exe` YETİM kalır ve
/// `runtime/.../mosquitto.exe`'yi KİLİTLER. Sonraki kurulum base'i re-extract ederken bu kilitli
/// dosyaya çarpar → "os error 32" (sharing violation). Bu yüzden yeniden-kurulumdan/onarımdan
/// ÖNCE bu üç bundled süreci (+ çocuk-ağaçları) zorla kapatırız. Klinik makinesinde bu isimli
/// süreçler bize aittir. TIBBİ GÜVENLİK: çağırandan ÖNCE safe_stop_coils POST edilmeli.
///
/// ⚠️ LN L3 · Y82 (sahip): `STM32_Programmer_CLI` (oto-firmware yakıcısı) backend'in ÇOCUK sürecidir. `PEMF_Backend.exe`
/// eskiden `/T` (süreç AĞACI) ile öldürülüyordu → yakma sürerken kapanış yakıcıyı da öldürür, kart yarım yazılmış uygulama alanıyla
/// kalırdı. Artık backend AĞACIYLA öldürülmez; bilinen çocukları (mosquitto / cloudflared) kendi adlarıyla ayrıca kapatılır, yakıcı
/// HİÇBİR listede yoktur (`ARTAKALAN_SURECLER`). Çağıranlar ayrıca yakma bitene kadar bekler (`yakmanin_bitmesini_bekle`).
///
/// ⚠️ LN L5 · Y71 (sahip): `mosquitto.exe` ADLA değil yalnız `kok` (kurulum kökü) altındaki ikiliyse öldürülür
/// (`YALNIZ_KOKTEN_OLDURULEN`) — sahadaki eski mosquitto SERVİSİNE ve yabancı broker'lara dokunulmaz.
pub fn kill_stray_backends(kok: &Path) {
    // KP-5 B1: test yapısında (özellik `test-kancasi`) GERÇEK `taskkill` YOK — çağrı kaydedilir, dönülür (bkz. `test_kancasi`).
    #[cfg(feature = "test-kancasi")]
    if test_kancasi::kaydet(kok) {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        for (image, agac) in ARTAKALAN_SURECLER {
            if YALNIZ_KOKTEN_OLDURULEN.contains(&image) {
                for pid in kok_altindaki_pidler(&surec_yollari(image), kok) {
                    let pid = pid.to_string();
                    let mut c = Command::new("taskkill");
                    c.args(["/F", "/PID", pid.as_str()]);
                    if agac {
                        c.arg("/T");
                    }
                    c.creation_flags(CREATE_NO_WINDOW);
                    let _ = c.stdout(Stdio::null()).stderr(Stdio::null()).status();
                }
                continue;
            }
            let mut c = Command::new("taskkill");
            c.args(taskkill_argumanlari(image, agac));
            c.creation_flags(CREATE_NO_WINDOW); // siyah konsol açma
            let _ = c.stdout(Stdio::null()).stderr(Stdio::null()).status();
        }
    }
    #[cfg(not(windows))]
    {
        // LN L5: Unix kolu kökü henüz süzmez (mac / Linux backend'i SİSTEM mosquitto'sunu da kullanabilir) — Linux dalı SONRAKİ (Y71).
        let _ = kok;
        // DENETİM 2026-08-04: burada `pkill -f <ad>` vardı. `-f` TÜM KOMUT SATIRINDA arar →
        // `tail -f /var/log/mosquitto.log`, `less cloudflared.log`, hatta argümanında bu kelime
        // geçen editör/grep gibi TAMAMEN İLGİSİZ süreçler de öldürülüyordu. Windows kolu zaten
        // `/IM` ile YALNIZ imaj adına bakıyor; Unix kolu bundan çok daha genişti.
        // `-x` = süreç ADI TAM eşleşmeli (komut satırı değil) → Windows `/IM` ile aynı davranış.
        for name in ["PEMF_Backend", "mosquitto", "cloudflared"] {
            let _ = Command::new("pkill")
                .args(["-x", name])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }
}

/// KP-5 B1 (sahip kararı 1, 11-11 — güvenlik yolu metin çapaları ÖNCE davranış testine): `kill_stray_backends` sistem genelinde
/// `taskkill /IM PEMF_Backend.exe` çalıştırır; kapanış sırasını GERÇEK işlevle ölçen test sahibin kurulu backend'ini öldürürdü. Bu
/// modül YALNIZ `test-kancasi` özelliğiyle derlenir (uygulamanın dev-dependency'si açar; üretim ikilisinde YOK): çağrı öldürmez,
/// (kök, an) kaydedilir ve varsa test gözlemcisi o AN çağrılır (ör. "çocuk süreç bu anda ölmüş mü").
#[cfg(feature = "test-kancasi")]
pub mod test_kancasi {
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;
    use std::time::Instant;

    type Gozlemci = Box<dyn Fn(&Path) + Send>;
    static CAGRILAR: Mutex<Vec<(PathBuf, Instant)>> = Mutex::new(Vec::new());
    static GOZLEMCI: Mutex<Option<Gozlemci>> = Mutex::new(None);

    /// Çağrıyı kaydeder; her zaman `true` (= çağıran öldürmeden döner).
    pub(super) fn kaydet(kok: &Path) -> bool {
        if let Some(g) = GOZLEMCI.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            g(kok);
        }
        CAGRILAR.lock().unwrap_or_else(|e| e.into_inner()).push((kok.to_path_buf(), Instant::now()));
        true
    }

    /// `kok` için kaydedilen `kill_stray_backends` çağrılarının anları (sırayla).
    pub fn cagrilar(kok: &Path) -> Vec<Instant> {
        CAGRILAR.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|(k, _)| k == kok).map(|(_, t)| *t).collect()
    }

    /// Çağrı ANINDA koşacak gözlemci (None = kaldır).
    pub fn gozlemci_kur(g: Option<Gozlemci>) {
        *GOZLEMCI.lock().unwrap_or_else(|e| e.into_inner()) = g;
    }

    /// CY1 a2 (istem 70 · KP7_A1 kararsızlığı, GitHub CT3 2. tur): testlerin "sahte süreç CANLI mı" gözlemi `(pid, ad)` anlık
    /// görüntüsüyleydi. Süreç öldürülüp son tutamacı kapanınca PID SERBEST kalır; aynı test ikilisinden paralel başlayan bir kısa
    /// çocuk (KP6 `kp6_kisa_cocuk`, aynı ad) o PID'i alırsa ölü süreç "canlı" görünür. Bu iz süreci başlar başlamaz AÇILAN bir
    /// tutamaca bağlar: tutamaç açıkken PID yeniden kullanılamaz ve yanıt sürecin SONLANMA sinyalinden gelir (Toolhelp listesinden değil).
    /// ⚠️ Ölçüldü (30-11): `Child::wait` döndükten hemen sonra AYRI bir tutamaçla `GetExitCodeProcess` yükte kısa süre `STILL_ACTIVE`
    /// (259) okuyabiliyor (ileti anında 1) — bu yüzden çıkış kodu DEĞİL, `wait`in kendisinin beklediği sinyal (`WaitForSingleObject`) okunur.
    #[cfg(windows)]
    pub struct SurecIzi(windows_sys::Win32::Foundation::HANDLE);

    // SAFETY: tutamaç süreç-geneli bir çekirdek nesnesi kimliğidir; iş parçacıkları arasında taşınması / paylaşılması güvenli
    // (yalnız salt-okur `WaitForSingleObject(…, 0)` ve tek `CloseHandle`).
    #[cfg(windows)]
    unsafe impl Send for SurecIzi {}
    #[cfg(windows)]
    unsafe impl Sync for SurecIzi {}

    #[cfg(windows)]
    impl SurecIzi {
        /// `pid` için bekleme tutamacı (`SYNCHRONIZE`); açılamazsa `None`.
        pub fn ac(pid: u32) -> Option<Self> {
            use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE};
            // SAFETY: yalnız tutamaç açılır; kapatma `Drop`ta.
            let h = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
            (!h.is_null()).then_some(SurecIzi(h))
        }

        /// Süreç hâlâ çalışıyor mu — sonlanma sinyali henüz YOK (`WaitForSingleObject(…, 0)` = `WAIT_TIMEOUT`)?
        pub fn calisiyor_mu(&self) -> bool {
            use windows_sys::Win32::Foundation::WAIT_TIMEOUT;
            use windows_sys::Win32::System::Threading::WaitForSingleObject;
            // SAFETY: tutamaç bu nesnenin ömrü boyunca açık; sıfır süreli sorgu bekletmez.
            unsafe { WaitForSingleObject(self.0, 0) == WAIT_TIMEOUT }
        }
    }

    #[cfg(windows)]
    impl Drop for SurecIzi {
        fn drop(&mut self) {
            // SAFETY: `ac`ta açılan tutamaç burada bir kez kapatılır.
            unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0) };
        }
    }
}

/// Varsayılan tarayıcıda aç. Başarısızlık ÖLÜMCÜL DEĞİL — çağıran URL'yi gösterebilir.
pub fn open_browser(url: &str) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        // GÜVENLİK: `cmd /C start "" <url>` URL'yi KABUK'a verir → manifest-türevi (zehirli/MITM)
        // bir URL'deki cmd metakarakterleri (&, |, ^) ikinci komut zincirleyip RCE olur.
        // rundll32 FileProtocolHandler URL'yi TEK argüman olarak alır; hiçbir kabuk ayrıştırmaz.
        let mut c = crate::platform::gizli_komut("rundll32.exe");
        c.args(["url.dll,FileProtocolHandler", url]);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(url);
        c
    };
    cmd.stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(|_| ())
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::net::TcpStream;

    use super::*;

    /// CY2 (istem 70): pencereden BÜYÜK günlüğün son pencerede hiç satır sonu yoksa ilk (yarım) satır atılamaz — pencere olduğu gibi
    /// okunur (else'siz `if let`in örtük kolu); son satırlar yine gelir, panik yok.
    #[test]
    fn cy2_gunluk_kuyrugu_satir_sonsuz_buyuk_dosyada_pencereyi_AYNEN_okur() {
        let d = tempfile::tempdir().unwrap();
        let yol = d.path().join("backend.log");
        std::fs::write(&yol, vec![b'y'; 70 * 1024]).unwrap();
        let metin = read_log_tail(&yol, 3);
        assert!(metin.contains("yyyy"), "pencere okunmadı: {}", &metin[..metin.len().min(200)]);
    }

    #[test]
    fn bos_port_bulunur() {
        let port = find_free_port(48000, 50).unwrap();
        assert!((48000..48050).contains(&port));
    }

    /// ⚠️ DENETİM 2026-08-04 — ASIL SENARYO: backend `0.0.0.0`'a bağlanır, launcher ise
    /// yalnız `127.0.0.1`'i yokluyordu. Windows'ta biri `0.0.0.0:P`'yi DİNLERKEN
    /// `bind(127.0.0.1:P)` BAŞARILI olur (ampirik olarak doğrulandı) → port "boş" sanılır,
    /// uvicorn `0.0.0.0:P`'de WinError 10048 alıp ölür, kullanıcı ~180 sn sonra genel hata görür.
    /// Yetim backend / başka bir web servisi tam olarak bu durumu yaratır.
    #[test]
    fn tum_arayuzlere_bagli_dinleyici_bos_sayilmaz() {
        let ln = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
        let port = ln.local_addr().unwrap().port();

        // Eski kod bu portu "boş" bulup dönerdi; artık MEŞGUL sayılmalı.
        assert!(!port_is_free(port), "0.0.0.0'a bagli dinleyici varken port BOS sayildi");
        assert_ne!(
            find_free_port(port, 1).ok(),
            Some(port),
            "find_free_port mesgul portu dondurdu — backend baslangicta 10048 alir"
        );
        drop(ln);
    }

    /// `/api/health` gövdesini taklit eden tek-atışlık sunucu (testler için).
    fn saglik_sunucusu(body: &'static str) -> u16 {
        use std::io::Read;
        let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = ln.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in ln.incoming() {
                let Ok(mut s) = stream else { continue };
                let mut buf = [0u8; 1024];
                if s.read(&mut buf).unwrap_or(0) == 0 {
                    continue; // boş yoklama bağlantısı (bkz. port_is_free)
                }
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                break;
            }
        });
        port
    }

    /// Tedavi sürerken launcher SESSİZ oto-güncelleme yapmamalı (NSIS yükseltmesi backend'i
    /// `taskkill` ile öldürür → hasta üzerindeki seans yarıda kesilir).
    #[test]
    fn aktif_seans_bildirildiginde_true_doner() {
        let p = saglik_sunucusu(r#"{"service":"PEMF-Vet","sessionActive":true}"#);
        assert_eq!(session_active(p), Some(true), "aktif seans goz ardi edildi — guncelleme tedaviyi keser");
    }

    /// ⚠️ GERİYE UYUM KİLİDİ: `sessionActive` ALANI OLMAYAN eski backend'de `false` dönmeli.
    /// "Bilinmiyor = aktif" deseydik eski base.zip'i olan her kurulum kendini bir daha ASLA
    /// güncelleyemezdi (kalıcı kilitlenme).
    #[test]
    fn alan_yoksa_guncelleme_engellenmez() {
        let p = saglik_sunucusu(r#"{"service":"PEMF-Vet","status":"online"}"#);
        assert!(
            session_active(p) == Some(false),
            "eski backend guncellemeyi KALICI engelliyor — self-update bir daha calismaz"
        );
    }

    #[test]
    fn seans_yokken_false_doner() {
        let p = saglik_sunucusu(r#"{"service":"PEMF-Vet","sessionActive":false}"#);
        assert_eq!(session_active(p), Some(false));
    }

    /// SAHA ARIZASI 2026-08-11 — TEŞHİS EDİLEMEZ BAŞLATMA HATASI.
    ///
    /// Backend `PEMF_DATA_DIR` ile makine-geneli köke (`C:\ProgramData\PEMF_System`) yazar; bu
    /// değişkeni ÇOCUĞA yalnız launcher verir, launcher'ın KENDİ ortamında yoktur. `read_tail`
    /// yolu kendi ortamından çözdüğü için `%APPDATA%\PEMF_GUI\logs`a bakıyordu → kullanıcıya
    /// GÜNLER ÖNCESİNE ait bayat günlük gösterildi; gerçek sebep doğru dosyaya yazılmıştı ama
    /// kimse oraya bakmıyordu. Günlük yolu, çocuğun GÖRDÜĞÜ ortamla çözülmeli.
    #[test]
    fn KRITIK_gunluk_yolu_COCUGUN_ortamiyla_cozulur() {
        let cocuk = tempfile::tempdir().unwrap();
        let launcher_ev = tempfile::tempdir().unwrap();

        // Çocuğa verilen kök: backend GERÇEKTEN buraya yazar.
        let mut env = BTreeMap::new();
        env.insert(
            install::ENV_DATA_DIR.to_string(),
            cocuk.path().to_string_lossy().into_owned(),
        );

        let dogru = install::backend_log_path_with(
            |k| env.get(k).cloned().or_else(|| std::env::var(k).ok()),
            launcher_ev.path(),
        );
        // Launcher'ın kendi ortamı (PEMF_DATA_DIR YOK) ile çözülen — eski, YANLIŞ yol.
        let yanlis = install::backend_log_path_with(|_| None, launcher_ev.path());

        assert!(
            dogru.starts_with(cocuk.path()),
            "gunluk yolu cocugun PEMF_DATA_DIR'ini ONURLANDIRMIYOR: {dogru:?}"
        );
        assert_ne!(
            dogru, yanlis,
            "cocuk-ortami ile launcher-ortami AYNI yolu verdi → arıza yeniden uretilemiyor, \
             test gercegi olcmuyor"
        );
    }

    /// DENETİM 2026-08-04: `read_tail` `child.stderr`'i okuyordu ama stderr `Stdio::null()`
    /// olduğu için o dal HİÇ çalışmıyordu → backend açılmadığında kullanıcı yalnız "günlüğe bak"
    /// görüyor, hatanın kendisini göremiyordu. Artık gerçek günlüğün sonu hataya konuyor.
    #[test]
    fn gunluk_sonu_hataya_ekleniyor() {
        let d = tempfile::tempdir().unwrap();
        let log = d.path().join("backend_service.log");

        // Dosya yoksa: yalnız yol ipucu (çökmemeli).
        let yok = read_log_tail(&log, 20);
        assert!(yok.contains("backend_service.log"), "yol ipucu yok: {yok}");

        // Gerçek bir başlatma hatası senaryosu.
        let mut icerik = String::new();
        for i in 0..500 {
            icerik.push_str(&format!("2026-08-04 10:00:{i:02} INFO [x] dolgu satiri {i}
"));
        }
        icerik.push_str("2026-08-04 10:01:00 ERROR [uvicorn] [Errno 10048] port 8000 kullanimda
");
        std::fs::write(&log, &icerik).unwrap();

        let t = read_log_tail(&log, 20);
        assert!(
            t.contains("10048") && t.contains("port 8000 kullanimda"),
            "GERCEK hata satiri teshise girmedi: {t}"
        );
        assert!(t.contains("backend_service.log"), "yol ipucu kayboldu");
        // Yalnız son n satır — tüm dosya değil.
        assert!(!t.contains("dolgu satiri 0
"), "tum dosya kopyalanmis");
        assert!(t.lines().count() <= 22, "beklenenden fazla satir: {}", t.lines().count());
    }

    /// Günlük 10 MB'a kadar büyüyebiliyor; teşhis için tamamı OKUNMAMALI (sondan 64 KB pencere).
    #[test]
    fn cok_buyuk_gunluk_tamamen_okunmaz() {
        let d = tempfile::tempdir().unwrap();
        let log = d.path().join("backend_service.log");
        let mut big = String::with_capacity(3 * 1024 * 1024);
        big.push_str("ILK-SATIR-BULUNMAMALI
");
        while big.len() < 3 * 1024 * 1024 {
            big.push_str("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
");
        }
        big.push_str("SON-SATIR-GORUNMELI
");
        std::fs::write(&log, &big).unwrap();

        let t = read_log_tail(&log, 5);
        assert!(t.contains("SON-SATIR-GORUNMELI"), "son satir alinmadi");
        assert!(!t.contains("ILK-SATIR-BULUNMAMALI"), "3 MB'lik gunlugun tamami okunmus");
    }

    /// ⚠️ P1 (denetim 2026-08-04) — "BİLİNMİYOR"u "ÖLÜ" saymak HASTA GÜVENLİĞİ sorunuydu.
    ///
    /// Yük altındaki backend (TCP kabul ediyor ama yanıt yazmıyor) `probe_pemf_backend`'de
    /// `false (2002 ms)` dönüyordu → `clear_port_if_stopped` E-stop adresini siliyordu →
    /// kaldırıcı bobinleri E-stop'suz öldürüyordu. Artık silme kararı YALNIZ "TCP reddedildi".
    #[test]
    fn asili_backend_kesin_olu_sayilmaz() {
        let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = ln.local_addr().unwrap().port();
        // Kabul et ama hiç yanıt yazma (GIL/AI yükü altındaki backend).
        std::thread::spawn(move || {
            let _tut: Vec<_> = ln.incoming().take(4).filter_map(|c| c.ok()).collect();
            std::thread::sleep(Duration::from_secs(20));
        });

        assert!(
            !backend_is_definitely_gone(port),
            "ASILI backend 'kesin olu' sayildi — E-stop adresi silinir, bobinler enerjili oldurulur"
        );
        assert_eq!(
            session_active(port),
            None,
            "ULASILAMAYAN backend 'seans yok' sayildi — sessiz guncelleme tedaviyi keser"
        );
    }

    /// Gerçekten kapalı bir port KESİN ölü sayılmalı (aksi halde ölü adresler birikir).
    #[test]
    fn dinleyici_yoksa_kesin_olu() {
        let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = ln.local_addr().unwrap().port();
        drop(ln);
        // Portun gerçekten boşaldığını teyit et (efemer port yarışına karşı).
        for _ in 0..20 {
            if TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, port)).is_ok() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(backend_is_definitely_gone(port), "kapali port kesin-olu sayilmadi");
    }

    /// 2.4.5 #Z6: "kesin ölü" yalnız kapalı portun hatasıdır. Geçici port bittiğinde (10048 / 10049) ya da ağ belleği dolduğunda (10055)
    /// bağlanma CANLI backend'e de hata verir; "ölü" denince ACİL DURDUR adresi siliniyor, güncelleme kapısı seansı sormuyordu.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_Z6_baglanma_kaynagi_bitince_backend_OLU_sayilmaz() {
        for kod in [10048, 10049, 10055] {
            assert!(!kapali_port_hatasi(&io::Error::from_raw_os_error(kod)), "{kod}: canlı backend 'kesin ölü' sayılır");
        }
        for kod in [10061, 10060] {
            assert!(kapali_port_hatasi(&io::Error::from_raw_os_error(kod)), "{kod}: kapalı port ölü sayılmadı");
        }
        // Windows port 0'a bağlanmayı 10049 ile hemen reddeder: gerçek işletim sistemi hatasıyla aynı karar.
        assert!(!backend_is_definitely_gone(0), "bağlanmayı hiç deneyemeyen yoklama 'ölü' dedi");
    }

    /// 2.4.5 #Z6: güncellemeden sonra yoğun backend `dbReady` sorusunu yanıtsız bırakınca yeniden sorulur; "veritabanı hazır değil" diyen
    /// sürüm onaylanmaz. Alanı yansıtmayan eski backend'e ikinci kez sorulmaz, bütçe dolunca ve port kapanınca beklenmez.
    #[test]
    fn KRITIK_245_Z6_dbReady_sorusu_YANITSIZ_kalinca_yeniden_sorulur() {
        let hazir_degil = r#"{"dbReady":false}"#;
        let (yogun, sorular) = sahte_backend(vec![None, Some((503, "{}")), Some((200, hazir_degil))]);
        assert_eq!(db_hazir_mi(yogun), Some(false), "yanıtsız kalan soru yinelenmedi: veritabanı bozuk sürüm onaylanır");
        assert_eq!(sorular.try_iter().count(), 3);
        let (eski, sorular) = sahte_backend(vec![Some((200, "{}")), Some((200, hazir_degil))]);
        assert_eq!(db_hazir_mi(eski), None);
        assert_eq!(sorular.try_iter().count(), 1, "alanı olmayan eski backend'e yeniden soruldu");
        let (asili, sorular) = sahte_backend(vec![None; 400]);
        let bas = Instant::now();
        assert_eq!(db_hazir_mi_ile(asili, Duration::from_millis(900)), None);
        assert!(bas.elapsed() >= Duration::from_millis(900) && sorular.try_iter().count() >= 2, "bütçe dolmadan vazgeçildi");
        assert!(bas.elapsed() < Duration::from_secs(20), "bütçe dolduğu hâlde beklendi");
        let kapali = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
        let bas = Instant::now();
        assert_eq!(db_hazir_mi(kapali), None);
        assert!(bas.elapsed() < Duration::from_secs(20), "kapanmış backend için bütçe sonuna dek beklendi");
    }

    /// ⚠️ P2 (denetim 2026-08-04): E-stop bütçesini 10 sn'ye çıkarıp ikinci deneme eklemek,
    /// YANIT VERMEYEN backend'de blokajı ~21,9 sn'ye çıkarmıştı. Bu çağrı pencere kapanışında
    /// olay-döngüsü thread'inden yapılıyor → istemci donuyor, kullanıcı Görev Yöneticisi'yle
    /// öldürürse yetim backend seri portu tutuyor. Yanıt gelmiyorsa TEKRAR DENENMEMELİ.
    #[test]
    fn yanitsiz_estop_ikinci_kez_denenmez() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;
        let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = ln.local_addr().unwrap().port();
        let sayac = Arc::new(AtomicUsize::new(0));
        let s2 = sayac.clone();
        std::thread::spawn(move || {
            // Kabul et, isteği oku, ama ASLA yanıt yazma (asılı backend).
            let mut tut = Vec::new();
            for c in ln.incoming() {
                let Ok(mut c) = c else { continue };
                use std::io::Read;
                let mut buf = [0u8; 512];
                // CY2 (istem 70): tek satır — GitHub derleyicisi else'siz `if`in örtük kolunu kapanış satırına bağlar.
                if c.read(&mut buf).unwrap_or(0) > 0 { s2.fetch_add(1, Ordering::SeqCst); }
                tut.push(c);
            }
        });

        let t = Instant::now();
        safe_stop_coils(port);
        let sure = t.elapsed();

        assert_eq!(
            sayac.load(Ordering::SeqCst),
            1,
            "yanitsiz backend'e IKINCI istek gonderildi — UI donmasi ikiye katlanir"
        );
        assert!(
            sure < Duration::from_secs(ESTOP_TIMEOUT_S + 5),
            "safe_stop_coils cok uzun blokladi: {sure:?}"
        );
    }

    /// P3: gunluk BAYAT ise (backend loglama yapilandirilmadan cokmus) kullaniciya ONCEKI
    /// kosunun satirlari "Son cikti" diye gosteriliyordu — teshis yaniltiyordu.
    #[test]
    fn bayat_gunluk_acikca_isaretlenir() {
        let d = tempfile::tempdir().unwrap();
        let log = d.path().join("backend_service.log");
        std::fs::write(&log, b"2026-08-03 10:00:00 INFO [uvicorn] Application startup complete.
").unwrap();

        // Taze dosya → uyari YOK.
        let taze = read_log_tail(&log, 5);
        assert!(!taze.contains("OLMAYABILIR") && !taze.contains("OLMAYABİLİR"), "taze gunluge bayat uyarisi kondu");

        // mtime'i 1 saat geriye al → BAYAT.
        let eski = std::time::SystemTime::now() - Duration::from_secs(3600);
        let f = std::fs::File::options().write(true).open(&log).unwrap();
        f.set_modified(eski).unwrap();
        drop(f);

        let t = read_log_tail(&log, 5);
        assert!(
            t.contains("OLMAYABİLİR") || t.contains("ONCESINE") || t.contains("ÖNCESİNE"),
            "BAYAT gunluk isaretlenmedi — kullanici onceki kosunun 'startup complete' satirini              bu kosuya ait sanir: {t}"
        );
    }

    #[test]
    fn dolu_port_atlanir() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let busy = listener.local_addr().unwrap().port();
        let found = find_free_port(busy, 20).unwrap();
        assert_ne!(found, busy, "mesgul port bos sanildi");
    }

    /// 2026-10-18 (auth_session.bin kaybı): pencerede çıkış backend'te `{"cikis": true}` bırakır; launcher bunu `Yok`tan
    /// AYIRMALI (backend yeniden başladıysa `{}` = çıkış DEĞİL). Jeton varsa işaret yok sayılır.
    #[test]
    fn devir_govdesi_cikis_isaretini_oturum_yokundan_AYIRIR() {
        assert!(matches!(devir_govdesini_coz(r#"{"cikis": true}"#), DevirCekme::Cikis));
        assert!(matches!(devir_govdesini_coz("{}"), DevirCekme::Yok));
        assert!(matches!(devir_govdesini_coz(r#"{"cikis": false}"#), DevirCekme::Yok));
        assert!(matches!(devir_govdesini_coz(r#"{"cikis": "true"}"#), DevirCekme::Yok), "yalniz JSON true");
        assert!(matches!(devir_govdesini_coz("bozuk"), DevirCekme::Yok));
        match devir_govdesini_coz(r#"{"access_token":"A","refresh_token":"R","email":"e@k.tr","expires_at":"42","cikis":true}"#) {
            DevirCekme::Oturum(s) => assert_eq!((s.refresh_token.as_str(), s.expires_at), ("R", 42)),
            d => panic!("jetonlu govde oturum sayilmadi: {d:?}"),
        }
        assert!(matches!(devir_govdesini_coz(r#"{"access_token":"A","cikis":true}"#), DevirCekme::Cikis), "eksik jeton = oturum yok");
    }

    #[test]
    fn url_yardimcilari_dogru_bicimde() {
        assert_eq!(health_url(8123), "http://127.0.0.1:8123/api/health");
        assert_eq!(app_url(8123), "http://127.0.0.1:8123/");
        assert_eq!(
            desktop_session_url(8123),
            "http://127.0.0.1:8123/api/auth/desktop-session"
        );
    }

    /// ⚠️ SÖZLEŞME GÜVENLİĞİ: oturum jetonları YALNIZ loopback'e gider.
    #[test]
    fn oturum_hedefi_yalniz_loopback_kabul_eder() {
        for u in [
            "http://127.0.0.1:8000/api/auth/desktop-session",
            "http://127.0.0.1/api/auth/desktop-session",
            "http://[::1]:8000/api/auth/desktop-session",
            "https://127.0.0.1:8443/api/auth/desktop-session",
        ] {
            assert!(is_loopback_http_url(u), "mesru loopback hedefi reddedildi: {u}");
        }
        for u in [
            // LAN / tünel / uzak → jeton ASLA çıkmamalı
            "http://192.168.1.5:8000/api/auth/desktop-session",
            "https://klinik.example.com/api/auth/desktop-session",
            "http://127.0.0.1@evil.example/api/auth/desktop-session",
            "http://evil.example/127.0.0.1/api/auth/desktop-session",
            // hosts dosyasıyla yönlendirilebilir → ad çözümlemesine bağlı adres KABUL EDİLMEZ
            "http://localhost:8000/api/auth/desktop-session",
            "http://127.0.0.1.evil.example/x",
            "file:///c:/x",
            "",
        ] {
            assert!(!is_loopback_http_url(u), "LOOPBACK DISI hedef kabul edildi (jeton sizar): {u}");
        }
    }

    /// Loopback dışı hedefe istek GÖNDERİLMEMELİ — sahte sunucu hiçbir bağlantı görmemeli.
    #[test]
    fn loopback_disi_hedefe_oturum_gonderilmez() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;

        // Gerçekte loopback OLMAYAN bir adres taklidi: dinleyiciyi 127.0.0.1'de açıyoruz ama
        // URL'de "localhost" kullanıyoruz → politika onu REDDETMELİ (ad çözümlemesine bağlı).
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let sayac = Arc::new(AtomicUsize::new(0));
        let s2 = sayac.clone();
        std::thread::spawn(move || {
            for c in l.incoming() {
                if c.is_ok() {
                    s2.fetch_add(1, Ordering::SeqCst);
                }
            }
        });

        let s = crate::auth::Session {
            access_token: "GIZLI".into(),
            refresh_token: "GIZLI2".into(),
            email: "vet@klinik.com".into(),
            expires_at: 0,
        };
        let r = push_desktop_session_to(&format!("http://localhost:{port}/api/auth/desktop-session"), &s);
        assert!(r.is_err(), "loopback disi hedef kabul edildi");
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(
            sayac.load(Ordering::SeqCst),
            0,
            "JETON GONDERILDI — sozlesme ihlali (yalniz 127.0.0.1)"
        );
    }

    /// Oturum devri başarısızsa kullanıcı nedenini okur ve jeton iletiye SIZMAZ: sunucu reddederse (500) durum kodu yazılır, sunucu yoksa
    /// (kapalı port) "devredilemedi" denir. KARŞIT: 404 "eski sunucu" demektir ve hata SAYILMAZ (aynı sahte sunucuyla).
    #[test]
    fn failed_session_handover_says_why_and_never_leaks_the_token() {
        use std::io::Read;
        fn yanitla(durum: &'static str) -> u16 {
            let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = l.local_addr().unwrap().port();
            std::thread::spawn(move || {
                let (mut s, _) = l.accept().unwrap();
                // Gövde ayrı paketle gelebilir: JSON'un kapanışı okunmadan kapatılan soket istemcide "bağlantı koptu" olurdu.
                let (mut istek, mut parca) = (Vec::new(), [0u8; 1024]);
                while !istek.ends_with(b"}") {
                    let n = s.read(&mut parca).unwrap();
                    assert!(n > 0, "istek gövdesiz kapandı");
                    istek.extend_from_slice(&parca[..n]);
                }
                write!(s, "HTTP/1.1 {durum}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            });
            port
        }
        let kapali = {
            let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            l.local_addr().unwrap().port()
        };
        let s = crate::auth::Session {
            access_token: "GIZLI".into(),
            refresh_token: "GIZLI2".into(),
            email: "vet@klinik.com".into(),
            expires_at: 0,
        };
        let devret = |port: u16| push_desktop_session_to(&desktop_session_url(port), &s);

        let red = devret(yanitla("500 Internal Server Error")).unwrap_err();
        assert_eq!(red, crate::lang::t_ile("rust.backend.oturumKabulEdilmedi", &[("s", "500")]));
        let yok = devret(kapali).unwrap_err();
        assert_eq!(yok, crate::lang::t("rust.backend.oturumDevredilemedi"));
        assert!(!red.contains("GIZLI") && !yok.contains("GIZLI"), "jeton hata iletisinde: {red} | {yok}");
        assert_eq!(devret(yanitla("404 Not Found")), Ok(()));
    }

    /// ⚠️ JETON SIZINTISI (denetim 2026-08-06): BAYAT `backend.port`, kimliği doğrulanmamış bir
    /// yerel dinleyiciyi oturum hedefi YAPAMAZ. Dosya "kesin ölü" teyidi olmadan silinmediği için
    /// backend çöktükten sonra diskte kalır; o portu kapan başka bir süreç Supabase jetonlarını
    /// alırdı. Kendi başlattığımız süreç ise yoklanMAdan kabul edilir (yük altındaki backend'de
    /// yanlış-negatif → gereksiz "çift giriş" olmasın).
    #[test]
    fn bayat_port_dosyasi_jeton_hedefi_olamaz() {
        use std::io::Read;
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let yabanci = l.local_addr().unwrap().port();
        // PEMF OLMAYAN ama HTTP 200 dönen bir yerel servis taklidi.
        std::thread::spawn(move || {
            for stream in l.incoming() {
                let Ok(mut s) = stream else { continue };
                let mut buf = [0u8; 1024];
                let _ = s.read(&mut buf);
                let govde = br#"{"status":"online","service":"BaskaServis"}"#;
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    govde.len()
                );
                let _ = s.write_all(govde);
            }
        });

        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("backend.port"), yabanci.to_string()).unwrap();
        std::fs::write(d.path().join(SAHIPLIK_DOSYASI), KANIT_SIRRI).unwrap(); // GI3 GB-A3: sır varken de yabancıya devir YOK
        // DEV-C1 (ORTAK §10): varsayılan port ENJEKTE — gerçek 8000'e istek YOK. Enjekte port da yanıt veren (sayan) bir yabancı:
        // varsayılan-port kolunun GERÇEKTEN o porta gittiği (8000'e değil) ölçülür.
        let (varsayilan, sayac) = sayan_yabanci_servis();
        assert_ne!(
            session_target_port_with(None, d.path(), varsayilan),
            Some(yabanci),
            "PEMF OLMAYAN yerel servise jeton devredilirdi"
        );
        assert!(
            sayac.load(std::sync::atomic::Ordering::SeqCst) >= 1,
            "varsayılan-port yoklaması enjekte porta GİTMEDİ (gerçek 8000'e mi gitti?)"
        );
        // Kendi sürecimiz: ağ yoklaması YAPILMADAN kabul (aynı yabancı port bile olsa — burada
        // kimliği health-nonce ile zaten kanıtlanmıştır).
        assert_eq!(session_target_port_with(Some(yabanci), d.path(), varsayilan), Some(yabanci));
    }

    /// DEV-C1: yanıt veren (PEMF OLMAYAN) ve gelen bağlantıları SAYAN yerel servis — enjekte edilen "varsayılan port" olarak kullanılır.
    fn sayan_yabanci_servis() -> (u16, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use std::io::Read;
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let sayac = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let s2 = sayac.clone();
        std::thread::spawn(move || {
            for stream in l.incoming() {
                let Ok(mut s) = stream else { continue };
                s2.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let mut buf = [0u8; 1024];
                let _ = s.read(&mut buf);
                let govde = br#"{"status":"online","service":"VarsayilanPortYabanci"}"#;
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    govde.len()
                );
                let _ = s.write_all(govde);
            }
        });
        (port, sayac)
    }

    /// Oturum devri sözleşmedeki gövdeyi POST etmeli; backend ucu YOKSA (404/405) SESSİZCE
    /// başarı sayılmalı — eski base.zip'li kurulumlar açılmaz hale gelmesin.
    #[test]
    fn oturum_devri_sozlesme_govdesini_gonderir() {
        use std::io::Read;
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut ilk = true;
            for stream in l.incoming() {
                let Ok(mut s) = stream else { continue };
                // ⚠️ ureq başlıkları ve gövdeyi AYRI yazabiliyor → tek `read` yalnız başlıkları
                // görür ve test yanlışlıkla "gövde yok" der. Kısa okuma-zaman aşımıyla, gövdenin
                // sonunu ('}') görene kadar biriktir.
                let _ = s.set_read_timeout(Some(Duration::from_millis(500)));
                let mut ham = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    match s.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            ham.extend_from_slice(&buf[..n]);
                            if ham.ends_with(b"}") || ham.len() > 8192 {
                                break;
                            }
                        }
                    }
                }
                if ham.is_empty() {
                    continue;
                }
                let _ = tx.send(String::from_utf8_lossy(&ham).into_owned());
                // 1. istek: 200 (yeni backend), 2. istek: 404 (ucu taşımayan eski base.zip).
                let kod = if ilk { "200 OK" } else { "404 Not Found" };
                ilk = false;
                let _ = write!(s, "HTTP/1.1 {kod}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            }
        });

        let s = crate::auth::Session {
            access_token: "AAA".into(),
            refresh_token: "RRR".into(),
            email: "vet@klinik.com".into(),
            expires_at: 1_900_000_000,
        };
        assert!(push_desktop_session(port, &s).is_ok());
        let req = rx.recv_timeout(Duration::from_secs(5)).expect("oturum POST edilmedi");
        assert!(req.starts_with("POST /api/auth/desktop-session"), "yanlis istek: {req}");
        for alan in ["access_token", "refresh_token", "email", "expires_at", "AAA", "RRR"] {
            assert!(req.contains(alan), "sozlesme alani govdede yok: {alan}");
        }

        // GERİYE UYUM: 404 → sessizce başarı.
        assert!(
            push_desktop_session(port, &s).is_ok(),
            "ucu tasimayan backend'de client HATA verdi — eski kurulumlar acilmaz olur"
        );
    }

    /// 2.4.5 #40: jetonsuz (internetsizken yerelde doğrulanan) oturum arka uca `{"cevrimdisi": true, "email"}` olarak gider; jeton alanı gitmez.
    /// Yanıttaki silme bildirimi hesabın kaydını siler, oturum bilgisi yine döner; bildirimden SONRA yazılan kayıt kalır.
    #[cfg(windows)]
    #[test]
    #[allow(non_snake_case)]
    fn KRITIK_245_40_cevrimdisi_oturum_DEVREDILIR_ve_silme_bildirimi_UYGULANIR() {
        use std::io::Write;
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let (tx, rx) = std::sync::mpsc::channel::<String>();
        std::thread::spawn(move || {
            for mut s in l.incoming().flatten() {
                let _ = tx.send(String::from_utf8_lossy(&tam_istegi_oku(&mut s)).into_owned());
                let g = r#"{"cikis":true,"cevrimdisi_sil":"vet@klinik.com","cevrimdisi_sil_an":100}"#;
                let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{g}", g.len());
            }
        });
        push_desktop_session(port, &crate::auth::Session::cevrimdisi(" vet@klinik.com ")).unwrap();
        let istek = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let govde: serde_json::Value = serde_json::from_str(istek.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        assert_eq!(govde, serde_json::json!({ "cevrimdisi": true, "email": "vet@klinik.com" }));

        let d = tempfile::tempdir().unwrap();
        for (an, kalir) in [(101, true), (100, false)] {
            assert!(crate::offline_account::kaydet(d.path(), "vet@klinik.com", "Gizli-1", an));
            assert!(matches!(devir_cek(port, d.path()), DevirCekme::Cikis));
            assert_eq!(crate::offline_account::dogrula(d.path(), "vet@klinik.com", "Gizli-1"), kalir, "an={an}");
        }
    }

    /// 2.4.5 #2 ÖNCE-KIRMIZI: sunucu bildirimi yazdıktan sonra çöktü (portta kimse yok) → döngünün ilk turu diskteki işareti uygular ve kaldırır.
    #[cfg(windows)]
    #[test]
    #[allow(non_snake_case)]
    fn KRITIK_245_2_sunucu_COKMUSKEN_de_diskteki_isaret_UYGULANIR() {
        let port = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
        let d = tempfile::tempdir().unwrap();
        let env = crate::install::backend_env(d.path(), port, "");
        let isaret = Path::new(&env[crate::install::ENV_CEVRIMDISI_SIL]);
        assert_eq!(isaret, d.path().join(crate::offline_account::SILME_ISARETI_DOSYASI), "sunucu işareti başka yere yazar");
        std::fs::write(isaret, "{}").unwrap();
        assert!(matches!(devir_cek_kisa(port, 1, d.path()), DevirCekme::Yok));
        assert!(!isaret.exists(), "sunucu yanıt vermeyince işaret okunmadı");
    }

    #[test]
    fn silme_bildirimi_eksikse_hicbir_kayit_silinmez() {
        for g in ["{}", "bozuk", r#"{"cevrimdisi_sil":"a@k.tr"}"#, r#"{"cevrimdisi_sil":" ","cevrimdisi_sil_an":1}"#, r#"{"cevrimdisi_sil":5,"cevrimdisi_sil_an":1}"#] {
            assert_eq!(cevrimdisi_silinecek(g), None, "{g}");
        }
        assert_eq!(cevrimdisi_silinecek(r#"{"cevrimdisi_sil":"a@k.tr","cevrimdisi_sil_an":7}"#), Some(("a@k.tr".to_string(), 7)));
    }

    /// [F5] `pull_desktop_session_kisa` geçerli oturumu döndürür VE yanıt YAZMAYAN backend'de
    /// verilen KISA bütçe kadar (≈1 sn) bekler — 5 sn DEĞİL → kapanış son-yakalaması teardown'ı
    /// bloklamaz. (`timeout_s` parametresi hardcode `SESSION_PUSH_TIMEOUT_S`e sabitlenirse stall
    /// dalı ~5 sn'ye çıkar → assert kırmızı: mutasyon kapısı.)
    #[test]
    fn pull_teardown_kisa_timeout_gecerli_oturum_ve_STALL_da_hizli_None() {
        use std::io::{Read, Write};
        // (1) Geçerli oturum sunan backend → Some(doğru jeton)
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in l.incoming() {
                let Ok(mut s) = stream else { continue };
                let _ = s.set_read_timeout(Some(Duration::from_millis(300)));
                let mut buf = [0u8; 2048];
                let _ = s.read(&mut buf);
                let body = r#"{"access_token":"AT","refresh_token":"RRR","email":"vet@klinik.tr","expires_at":5000}"#;
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
            }
        });
        let sess =
            pull_desktop_session_kisa(port, PULL_TEARDOWN_TIMEOUT_S).expect("gecerli oturum None dondu");
        assert_eq!(sess.refresh_token, "RRR");
        assert_eq!(sess.expires_at, 5000);

        // (2) STALL: accept eder ama HİÇ yanıt yazmaz → kısa bütçeyle None + HIZLI dön (5 sn değil).
        let stall = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let sport = stall.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in stall.incoming() {
                let Ok(s) = stream else { continue };
                std::thread::sleep(Duration::from_secs(30)); // tut, hiç yazma
                drop(s);
            }
        });
        let t0 = std::time::Instant::now();
        let r = pull_desktop_session_kisa(sport, 1);
        let dt = t0.elapsed();
        assert!(r.is_none(), "yanit yazmayan backend Some dondu");
        assert!(
            dt < Duration::from_secs(3),
            "kisa timeout'a uyulmadi ({dt:?} >= 3s) — teardown son-yakalamasi 5 sn bloklanir"
        );
    }

    /// 2.4.5 ÖNCE-KIRMIZI: güncelleme sonunda yeni backend açıkken eski kedi organ modelleri (~209 MB) sonraki açılışa kalıyordu. Backend onları
    /// paketten yüklediğini AÇIKÇA söylerse klasör serbesttir; alan yok (2.4.4), `false`, bozuk, hata ya da yanıtsızsa dokunulmaz.
    #[test]
    fn KRITIK_245_eski_kedi_modeli_YALNIZ_backend_paketten_yukluyorsa_SERBEST() {
        for (yanit, tutabilir) in [
            (Some((200, r#"{"cekirdekModelPakette":true}"#)), false),
            (Some((200, r#"{"cekirdekModelPakette":false}"#)), true),
            (Some((200, r#"{"cekirdekModelPakette":"true"}"#)), true),
            (Some((200, r#"{"dbReady":true}"#)), true),
            (Some((200, "bozuk")), true),
            (Some((500, r#"{"cekirdekModelPakette":true}"#)), true),
            (None, true),
        ] {
            let (port, _rx) = sahte_backend(vec![yanit]);
            assert_eq!(eski_kedi_modelini_tutabilir(port), tutabilir, "{yanit:?}");
        }
    }

    /// Kurulumun backend'i yazılı porttan bulunur: çalışan yoksa klasör serbest, çalışan 2.4.4 ise dolu, yeni sürümse serbest.
    #[test]
    fn KRITIK_245_eski_kedi_modeli_kurulumun_CALISAN_backendine_sorulur() {
        let d = tempfile::tempdir().unwrap();
        let bos = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port(); // hemen kapandı
        assert!(!eski_kedi_modeli_kullanimda(d.path(), bos), "çalışan backend yokken klasör dolu sayıldı");
        let yaz = |port: u16| std::fs::write(d.path().join("backend.port"), port.to_string()).unwrap();
        yaz(bos);
        assert!(!eski_kedi_modeli_kullanimda(d.path(), bos), "kapanmış backend'in port kaydı klasörü dolu gösterdi");
        for (govde, beklenen) in [(r#"{"dbReady":true}"#, true), (r#"{"cekirdekModelPakette":true}"#, false)] {
            let (port, _rx) = sahte_backend(vec![Some((200, govde)), Some((200, govde))]);
            yaz(port);
            assert_eq!(eski_kedi_modeli_kullanimda(d.path(), bos), beklenen, "{govde}");
        }
        // Port kaydı kaybolmuş, sırrını kanıtlayan (2.4.4) backend varsayılan portta çalışıyor.
        std::fs::remove_file(d.path().join("backend.port")).unwrap();
        std::fs::write(d.path().join(SAHIPLIK_DOSYASI), KANIT_SIRRI).unwrap();
        assert!(eski_kedi_modeli_kullanimda(d.path(), kanitli_dinleyici(KANIT_SIRRI, None)), "port kaydı yokken çalışan backend görülmedi");
    }

    /// Sahte backend: her GERÇEK bağlantıya sıradaki yanıt (`None` = isteği okuyup YANITSIZ kapat → hızlı bağlantı hatası).
    /// Gelen istek metinleri kanala yazılır.
    fn sahte_backend(yanitlar: Vec<Option<(u16, &'static str)>>) -> (u16, std::sync::mpsc::Receiver<String>) {
        use std::io::Read;
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut sira = yanitlar.into_iter();
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { continue };
                // Başlık + `Content-Length` kadar gövde (ureq ikisini ayrı yazabilir).
                let mut al: Vec<u8> = Vec::new();
                let mut buf = [0u8; 2048];
                loop {
                    let n = s.read(&mut buf).unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    al.extend_from_slice(&buf[..n]);
                    let metin = String::from_utf8_lossy(&al).to_string();
                    if let Some(son) = metin.find("\r\n\r\n") {
                        let uzunluk = metin[..son]
                            .lines()
                            .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().to_string()))
                            .and_then(|v| v.parse::<usize>().ok())
                            .unwrap_or(0);
                        if al.len() >= son + 4 + uzunluk {
                            break;
                        }
                    }
                }
                if al.is_empty() {
                    continue; // boş yoklama bağlantısı
                }
                let _ = tx.send(String::from_utf8_lossy(&al).into_owned());
                match sira.next() {
                    Some(Some((kod, govde))) => {
                        let _ = write!(
                            s,
                            "HTTP/1.1 {kod} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}",
                            govde.len()
                        );
                    }
                    Some(None) => drop(s),
                    None => break,
                }
            }
        });
        (port, rx)
    }

    /// LN L2 · Y16 + Y81 (D1.119): geri alma YALNIZ `istemciGeriAlinmali` JSON `true` iken; `uyum: null`, "hedef sürümü bildirmedi",
    /// alanın yokluğu (eski backend), `null` (tünel / uzak istemci), dizge / sayı değerler ve bozuk gövde geri ALDIRMAZ.
    #[test]
    fn KRITIK_L2_firmware_karari_yalniz_istemciGeriAlinmali_TRUE_ise_GERI_AL() {
        use FirmwareKarari::*;
        let k = |g: &str| firmware_karari_govdeden(g);
        assert_eq!(k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true}}"#), GeriAl);
        assert_eq!(k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":false}}"#), Devam);
        // uyum null (kural yok / sürüm okunamadı) → karar verildi ama geri alma YOK.
        assert_eq!(k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":null,"istemciGeriAlinmali":false}}"#), Devam);
        // "yakıldı ama kart hedef sürümü bildirmedi" (uygulandi false + hata) geri alma sebebi DEĞİL.
        assert_eq!(
            k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"uygulandi":false,"hata":"yakıldı ama kart hedef sürümü bildirmedi","istemciGeriAlinmali":false}}"#),
            Devam
        );
        assert_eq!(k(r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false}}"#), Bekliyor);
        for (ad, g) in [
            ("alan yok (eski backend)", r#"{"service":"PEMF-Vet","status":"online"}"#),
            ("null (tünel / uzak)", r#"{"firmwareGuncelleme":null}"#),
            ("dizge true", r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"istemciGeriAlinmali":"true"}}"#),
            ("sayı 1", r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"istemciGeriAlinmali":1}}"#),
            ("nesne değil", r#"{"firmwareGuncelleme":true}"#),
            ("bozuk gövde", "bu json degil"),
        ] {
            assert_ne!(k(g), GeriAl, "{ad}: geri alma sebebi sayıldı — bilinmeyene dayanarak çalışan güncelleme geri alınır");
        }
        assert_eq!(k(r#"{"service":"PEMF-Vet"}"#), Bilinmiyor);
        assert_eq!(k(r#"{"firmwareGuncelleme":null}"#), Bilinmiyor);
        assert_eq!(k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"istemciGeriAlinmali":"true"}}"#), Devam);
    }

    /// LN L2: backend açılış kararını STM el sıkışmasından SONRA verir (D1.121) → sağlık 200 olduğu anda karar YOKTUR. Bekleyici
    /// `Bekliyor` sürdükçe yoklar ve kararı alır; eski backend'de (alan yok) HEMEN döner; bütçe dolarsa `Bilinmiyor` (geri alma yok).
    #[test]
    fn KRITIK_L2_firmware_kararini_bekle_karar_GELENE_kadar_yoklar() {
        let bek = r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false}}"#;
        let geri = r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true}}"#;
        let (port, rx) = sahte_backend(vec![Some((200, bek)), Some((200, bek)), Some((200, geri))]);
        let k = firmware_kararini_bekle(port, Duration::from_secs(10), Duration::from_millis(50));
        assert_eq!(k, FirmwareKarari::GeriAl, "karar gelmeden bekleme bitti — geri alma sinyali kaçırılır");
        assert_eq!(istekler(&rx).len(), 3);

        let (eski, rx2) = sahte_backend(vec![Some((200, r#"{"service":"PEMF-Vet"}"#))]);
        let t0 = Instant::now();
        assert_eq!(firmware_kararini_bekle(eski, Duration::from_secs(10), Duration::from_millis(50)), FirmwareKarari::Bilinmiyor);
        assert!(t0.elapsed() < Duration::from_secs(3), "alanı yayınlamayan ESKİ backend'de bütçe boyunca beklendi: {:?}", t0.elapsed());
        assert_eq!(istekler(&rx2).len(), 1);

        let (asili, _rx3) = sahte_backend(vec![Some((200, bek)); 50]);
        let t1 = Instant::now();
        assert_eq!(
            firmware_kararini_bekle(asili, Duration::from_millis(400), Duration::from_millis(50)),
            FirmwareKarari::Bilinmiyor,
            "karar hiç gelmezse geri alma YOK (bilinmiyor)"
        );
        assert!(t1.elapsed() < Duration::from_secs(4), "bütçe aşıldı: {:?}", t1.elapsed());
    }

    /// SHP-3 (sahip 21-12, ölçüm 51 sn): kart KESİN takılı değilse firmware kararı beklenmez (bütçe sonundaki sonuçla aynı: `Bilinmiyor`,
    /// geri alma YOK). Kart sorusu YALNIZ ilk yoklamada karar yoksa ve BİR kez; `Var` / `Bilinmiyor` → döngü + bütçe AYNEN (Y16 / Y81).
    #[test]
    fn KRITIK_SHP3_kart_YOKSA_firmware_karari_BEKLENMEZ_varsa_AYNEN_beklenir() {
        use std::cell::Cell;
        let bek = r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false}}"#;
        let geri = r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true}}"#;
        let sor = Cell::new(0u32);
        let algila = |v: KartVarligi| {
            let s = &sor;
            move || {
                s.set(s.get() + 1);
                v
            }
        };
        // Kart yok → ilk yoklamadan sonra HEMEN Bilinmiyor (45 sn beklenmez), tek yoklama, tek soru.
        let (yok, rx) = sahte_backend(vec![Some((200, bek)); 50]);
        let t0 = Instant::now();
        let k = firmware_kararini_bekle_ile(yok, Duration::from_secs(10), Duration::from_millis(50), &algila(KartVarligi::Yok));
        assert_eq!(k, FirmwareKarari::Bilinmiyor);
        assert!(t0.elapsed() < Duration::from_secs(3), "kart takılı değilken bütçe boyunca beklendi: {:?}", t0.elapsed());
        assert_eq!((istekler(&rx).len(), sor.get()), (1, 1));
        // Kart var → karar GELENE dek yoklanır (Y16: geç gelen geri alma kararı KAÇIRILMAZ); kart bir kez sorulur.
        sor.set(0);
        let (var, rx2) = sahte_backend(vec![Some((200, bek)), Some((200, bek)), Some((200, geri))]);
        let k = firmware_kararini_bekle_ile(var, Duration::from_secs(10), Duration::from_millis(50), &algila(KartVarligi::Var));
        assert_eq!(k, FirmwareKarari::GeriAl, "kart takılıyken geri alma kararı kaçırıldı (Y16 / Y81)");
        assert_eq!((istekler(&rx2).len(), sor.get()), (3, 1));
        // Bilinemedi → eskisi gibi bütçe sonuna dek beklenir.
        sor.set(0);
        let (bilinmez, _rx3) = sahte_backend(vec![Some((200, bek)); 50]);
        let t1 = Instant::now();
        let k = firmware_kararini_bekle_ile(bilinmez, Duration::from_millis(400), Duration::from_millis(50), &algila(KartVarligi::Bilinmiyor));
        assert_eq!(k, FirmwareKarari::Bilinmiyor);
        assert!(t1.elapsed() >= Duration::from_millis(300), "bilinmeyen kart durumunda bütçe kısaldı: {:?}", t1.elapsed());
        // Karar ilk yoklamada VARSA kart hiç sorulmaz (kart yok dense de açık geri alma sinyali önce gelir).
        sor.set(0);
        let (hemen, _rx4) = sahte_backend(vec![Some((200, geri))]);
        let k = firmware_kararini_bekle_ile(hemen, Duration::from_secs(10), Duration::from_millis(50), &algila(KartVarligi::Yok));
        assert_eq!((k, sor.get()), (FirmwareKarari::GeriAl, 0));
    }

    /// SHP-3: üretim yolu (`firmware_kararini_bekle`) kurulu algılayıcıyı kullanır; kurulmamışsa `Bilinmiyor` (eskisi gibi bekler).
    /// Algılayıcı `Var` kurulur: diğer testlerin davranışı DEĞİŞMEZ (Var = eski davranış).
    #[test]
    fn SHP3_uretim_yolu_KURULU_algilayiciyi_kullanir() {
        let _ = KART_ALGILAYICI.set(|| KartVarligi::Var);
        let geri = r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true}}"#;
        let bek = r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false}}"#;
        let (port, rx) = sahte_backend(vec![Some((200, bek)), Some((200, geri))]);
        assert_eq!(firmware_kararini_bekle(port, Duration::from_secs(10), Duration::from_millis(50)), FirmwareKarari::GeriAl);
        assert_eq!(istekler(&rx).len(), 2);
    }

    /// SHP-3: kart varlığı kararı backend'in port seçiminin AYNASI (`stm32_transport._select_candidate` / `_autodetect_stlink`).
    #[test]
    fn KRITIK_SHP3_kart_varligi_backend_port_secimi_AYNASI() {
        use KartVarligi::*;
        let p = |ad: &str, kimlik: &str, aciklama: &str| SeriPort { ad: ad.into(), kimlik: kimlik.into(), aciklama: aciklama.into() };
        let stlink = p("COM5", r"USB\VID_0483&PID_374B&MI_02\6&1A2B&0&0002", "STMicroelectronics STLink Virtual COM Port (COM5)");
        let stlink_ad = p("COM6", r"USB\VID_1234&PID_0001\X", "ST-Link VCP (COM6)");
        // LattePanda: onboard STM CDC (VID 0483, ST-Link OLMAYAN PID) + Arduino — backend bunları ELER.
        let onboard = p("COM3", r"USB\VID_0483&PID_5740\8", "USB Serial Device (COM3)");
        let arduino = p("COM4", r"USB\VID_2341&PID_8036&MI_00\7", "Arduino Leonardo (COM4)");
        let com10 = p("COM10", r"FTDIBUS\VID_0403+PID_6001+A\0000", "USB Serial Port (COM10)");
        let k = |hedef: Option<&str>, v: &[SeriPort]| kart_varligi(hedef, Some(v));
        assert_eq!(k(Some("auto"), &[onboard.clone(), arduino.clone()]), Yok, "LattePanda'da kart yokken beklenmeli DEĞİL");
        assert_eq!(k(None, &[onboard.clone()]), Yok, "boş PEMF_STM_PORT = auto");
        assert_eq!(k(Some("  "), &[]), Yok);
        assert_eq!(k(Some("auto"), &[onboard.clone(), stlink.clone()]), Var, "ST-Link PID'i");
        assert_eq!(k(Some("OTOMATIK"), &[stlink_ad.clone()]), Var, "açıklamada ST-Link");
        assert_eq!(k(Some("auto"), &[com10.clone()]), Var, "auto → bulunamazsa COM10'a düşer");
        assert_eq!(k(Some("COM4"), &[arduino.clone()]), Var, "sabit port var");
        assert_eq!(k(Some("com7"), &[stlink.clone(), com10.clone()]), Yok, "sabit port YOK (başka port olsa da)");
        assert_eq!(k(Some("socket://127.0.0.1:9"), &[]), Bilinmiyor, "seri olmayan hedef");
        assert_eq!(k(Some("SIM"), &[]), Bilinmiyor);
        assert_eq!(k(Some("COM"), &[]), Bilinmiyor, "numarasız COM sabit port DEĞİL");
        assert_eq!(k(Some("ÇOM5"), &[]), Bilinmiyor, "çok baytlı önek paniklemez");
        assert_eq!(kart_varligi(Some("auto"), None), Bilinmiyor, "yoklanamadı → beklenir");
        assert!(!stlink_mi(&p("COM9", r"USB\VID_0483", "x (COM9)")), "kısa kimlik paniklemez / eşleşmez");
    }

    /// SHP-3: yoklama betiği çıktısının yorumu — `TAMAM` yoksa / betik başarısızsa `None` (yarım çıktıyla "kart yok" DENMEZ).
    #[test]
    fn SHP3_seri_portlari_yorumla() {
        let cikti = "PORT|USB\\VID_0483&PID_374B&MI_02\\6|STMicroelectronics STLink Virtual COM Port (COM5)\r\n\
                     PORT|ACPI\\PNP0401\\0|ECP Printer Port (LPT1)\r\nPORT|X\r\nPORT|Y|ad (COM8\r\nTAMAM\r\n";
        let v = seri_portlari_yorumla(true, cikti.as_bytes()).expect("TAMAM var");
        assert_eq!(v.len(), 1);
        assert_eq!((v[0].ad.as_str(), stlink_mi(&v[0])), ("COM5", true));
        assert_eq!(seri_portlari_yorumla(true, b"TAMAM\n"), Some(vec![]), "port yok (kesin)");
        assert_eq!(seri_portlari_yorumla(true, b"PORT|a|b (COM1)\n"), None, "yarım çıktı");
        assert_eq!(seri_portlari_yorumla(false, b"TAMAM\n"), None, "betik başarısız");
    }

    /// SHP-3: GERÇEK yoklama (yalnız OKUR: PnP "Ports" listesi) — Windows'ta PowerShell + CIM çalışır; başlatılamayan program → `None`.
    #[test]
    fn SHP3_seri_portlari_kos_gercek_ve_baslatilamayan() {
        assert_eq!(seri_portlari_kos("pemf-shp3-olmayan-powershell"), None);
        // INC-C-18 (C-G5L T2): betik / tırnaklama sınaması üretimin 3 sn sınırına bağlı DEĞİL (yükte PowerShell açılışı aşabilir → sahte kırmızı).
        #[cfg(windows)]
        assert!(
            seri_portlari_kos_sureli("powershell", Duration::from_secs(30)).is_some(),
            "PowerShell CIM yoklaması çalışmadı (betik / tırnaklama)"
        );
        let _ = kart_varligi_sistemden(); // panik yok; sonucu makinenin donanımına bağlı
    }

    /// INC-C-18 (C-G5L T6): yoklamanın süre sınırı DAVRANIŞLA kilitli — gövde sınırsız `.output()`a dönerse 1 ms'lik sınırda da sonuç gelir
    /// (KIRMIZI); üretim sarmalayıcısı `KART_YOKLAMA_AZAMI` ile çağırır.
    #[cfg(windows)]
    #[test]
    fn INC_C18_seri_port_yoklamasi_SURE_SINIRINI_uygular() {
        let t0 = Instant::now();
        assert_eq!(seri_portlari_kos_sureli("powershell", Duration::from_millis(1)), None, "1 ms sınırda yoklama sonuç verdi (sınır yok)");
        assert!(t0.elapsed() < Duration::from_secs(10), "süre sınırında kesilmedi: {:?}", t0.elapsed());
        let src = include_str!("backend.rs");
        let g = &src[src.find("pub fn seri_portlari_kos(program").expect("sarmalayıcı yok")..];
        let g = &g[..g.find('}').expect("gövde")];
        assert!(g.contains("seri_portlari_kos_sureli(program, KART_YOKLAMA_AZAMI)"), "üretim yoklaması KART_YOKLAMA_AZAMI kullanmıyor: {g}");
    }

    /// INC-C-7 (R243 erken inceleme C-G3-6 / GY-1, ORTA): kart yoklaması SÜRE SINIRLI — asılan süreç `azami` dolunca ÖLDÜRÜLÜR ve `None`
    /// (→ `Bilinmiyor`, karar bütçe içinde beklenir); eskiden `Command::output()` sınırsız bekliyordu (WMI asılırsa güncelleme takılı).
    #[cfg(windows)]
    #[test]
    fn KRITIK_INC_C7_kart_yoklamasi_SURE_SINIRLI_asilan_surec_OLDURULUR() {
        let mut asili = crate::platform::gizli_komut("ping");
        asili.args(["-n", "30", "127.0.0.1"]);
        let t0 = Instant::now();
        assert_eq!(komutu_sureli_kos(asili, Duration::from_millis(400)), None, "asılan yoklama sonuç verdi");
        assert!(t0.elapsed() < Duration::from_secs(5), "INC-C-7: asılan yoklama süre sınırında kesilmedi: {:?}", t0.elapsed());
        let mut tamam = crate::platform::gizli_komut("cmd");
        tamam.args(["/c", "echo TAMAM"]);
        let (basarili, cikti) = komutu_sureli_kos(tamam, Duration::from_secs(20)).expect("hızlı komut sonuç vermedi");
        assert!(basarili && String::from_utf8_lossy(&cikti).contains("TAMAM"), "{:?}", String::from_utf8_lossy(&cikti));
        let mut dusen = crate::platform::gizli_komut("cmd");
        dusen.args(["/c", "exit 3"]);
        assert_eq!(komutu_sureli_kos(dusen, Duration::from_secs(20)).map(|x| x.0), Some(false), "başarısız çıkış ayırt edilmedi");
        assert_eq!(komutu_sureli_kos(std::process::Command::new("pemf-inc-c7-olmayan"), Duration::from_secs(1)), None);
        assert!(KART_YOKLAMA_AZAMI <= Duration::from_secs(3) && KART_YOKLAMA_AZAMI >= Duration::from_secs(1), "{KART_YOKLAMA_AZAMI:?}");
    }

    /// INC-C-7: kart sorusu uzun sürüp bütçeyi tüketse de karar bir kez DAHA yoklanır — o arada yayınlanan geri alma (Y16 / Y81) KAÇMAZ.
    /// Eskiden kart sorusundan hemen sonra bütçe denetimi `Bilinmiyor` döndürüyordu (son yoklama yapılmadan).
    #[test]
    fn KRITIK_INC_C7_kart_sorusu_butceyi_TUKETSE_de_GERI_AL_kacmaz() {
        let bek = r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false}}"#;
        let geri = r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true}}"#;
        let (port, rx) = sahte_backend(vec![Some((200, bek)), Some((200, geri))]);
        let yavas_kart = || {
            std::thread::sleep(Duration::from_millis(600));
            KartVarligi::Var
        };
        let k = firmware_kararini_bekle_ile(port, Duration::from_millis(300), Duration::from_millis(50), &yavas_kart);
        assert_eq!(k, FirmwareKarari::GeriAl, "INC-C-7: kart sorusu sürerken gelen geri alma kararı okunmadan Bilinmiyor dönüldü");
        assert_eq!(istekler(&rx).len(), 2);
        // Son yoklamada da karar yoksa: Bilinmiyor (geri alma YOK — fail-safe), yoklama sayısı yine 2 (bütçe aşılmaz).
        let (port, rx) = sahte_backend(vec![Some((200, bek)), Some((200, bek)), Some((200, geri))]);
        let k = firmware_kararini_bekle_ile(port, Duration::from_millis(300), Duration::from_millis(50), &yavas_kart);
        assert_eq!((k, istekler(&rx).len()), (FirmwareKarari::Bilinmiyor, 2), "kart sorusu bütçeyi tükettikten sonra yoklama sürdü");
    }

    /// YH B2 · S-YLI.4 (Tezgâh-2 13 Kasım #5): STM 20 sn'de bağlanmazsa backend YEDEK ÖLÇÜM yazar (`kontrol_edildi: true`,
    /// `yedekOlcum: true` — gerçek karar ilk el sıkışmada GELECEK). Bekleyici bunu SON karar saymaz (`Bekliyor`); alan yok (eski
    /// backend) / `false` / JSON `true` dışı değer → eskisi gibi `Devam`. Açık geri alma sinyali her zaman önce gelir.
    #[test]
    fn KRITIK_SYLI4_yedek_olcum_SON_KARAR_sayilmaz() {
        use FirmwareKarari::*;
        let k = |g: &str| firmware_karari_govdeden(g);
        assert_eq!(
            k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":null,"istemciGeriAlinmali":false,"yedekOlcum":true}}"#),
            Bekliyor,
            "yedek ölçüm (STM bağlı değil) son karar sayıldı — geç el sıkışmadaki geri alma kararı kaçırılır"
        );
        assert_eq!(
            k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":true,"istemciGeriAlinmali":false,"yedekOlcum":false}}"#),
            Devam
        );
        for (ad, g) in [
            ("alan yok (eski backend)", r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":null,"istemciGeriAlinmali":false}}"#),
            ("dizge true", r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"istemciGeriAlinmali":false,"yedekOlcum":"true"}}"#),
            ("null", r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"istemciGeriAlinmali":false,"yedekOlcum":null}}"#),
        ] {
            assert_eq!(k(g), Devam, "{ad}: eski sözleşme bozuldu");
        }
        assert_eq!(
            k(r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true,"yedekOlcum":true}}"#),
            GeriAl,
            "açık geri alma sinyali yedek işaretiyle gölgelendi"
        );
    }

    /// YH B2 · S-YLI.4: yedek ölçümden SONRA kart takılır → backend gerçek kararı yazar; bekleyici yedeği geçip o kararı ALIR.
    /// Kart bütçe içinde hiç bağlanmazsa `Bilinmiyor` (geri alma YOK — eski "onayla" sonucu; yalnız bütçe sonunda).
    #[test]
    fn KRITIK_SYLI4_bekleyici_yedekten_SONRA_gec_el_sikisma_kararini_ALIR() {
        let bek = r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false,"yedekOlcum":false}}"#;
        let yedek = r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":null,"istemciGeriAlinmali":false,"yedekOlcum":true}}"#;
        let geri = r#"{"firmwareGuncelleme":{"kontrol_edildi":true,"uyum":false,"istemciGeriAlinmali":true,"yedekOlcum":false}}"#;
        let (port, rx) =
            sahte_backend(vec![Some((200, bek)), Some((200, yedek)), Some((200, yedek)), Some((200, geri))]);
        let k = firmware_kararini_bekle(port, Duration::from_secs(10), Duration::from_millis(50));
        assert_eq!(k, FirmwareKarari::GeriAl, "yedek ölçümde bekleme bitti — geç el sıkışmadaki geri alma kaçırıldı");
        assert_eq!(istekler(&rx).len(), 4);

        let (hep_yedek, _rx2) = sahte_backend(vec![Some((200, yedek)); 50]);
        let t0 = Instant::now();
        assert_eq!(
            firmware_kararini_bekle(hep_yedek, Duration::from_millis(400), Duration::from_millis(50)),
            FirmwareKarari::Bilinmiyor,
            "kart hiç bağlanmazsa geri alma YOK (bilinmiyor → onay)"
        );
        assert!(t0.elapsed() < Duration::from_secs(4), "bütçe aşıldı: {:?}", t0.elapsed());
    }

    /// LN L3 · Y82: yakıcı (`STM32_Programmer_CLI`, backend'in çocuğu) kapanışta ÖLDÜRÜLMEZ — backend AĞAÇSIZ (`/T` yok), yakıcı
    /// hiçbir listede yok; yalnız çocuğu olmayan yardımcılar ağaçla.
    #[test]
    fn KRITIK_L3_backend_AGACSIZ_yakici_listede_YOK() {
        let backend_ = ARTAKALAN_SURECLER.iter().find(|(i, _)| *i == "PEMF_Backend.exe").expect("backend listede yok");
        assert!(!backend_.1, "PEMF_Backend.exe AĞAÇLA öldürülüyor — yakma sürerken yakıcı çocuk süreç de ölür");
        assert!(
            !ARTAKALAN_SURECLER.iter().any(|(i, _)| i.to_ascii_lowercase().contains("stm32_programmer")),
            "yakıcı öldürme listesinde"
        );
        assert_eq!(taskkill_argumanlari("PEMF_Backend.exe", false), ["/F", "/IM", "PEMF_Backend.exe"]);
        assert_eq!(taskkill_argumanlari("cloudflared.exe", true), ["/F", "/IM", "cloudflared.exe", "/T"]);
    }

    /// LN L8 · Y99 (sahip): veri kökü yazılamayınca backend günlüğü `<geçici>\PEMF_GUI\logs`'a düşer (Python `gettempdir` sırası
    /// TMPDIR · TEMP · TMP); günlük kuyruğu hangisi DAHA YENİ yazıldıysa onu gösterir — eski birincil yeni yedeği GÖLGELEMEZ.
    #[test]
    fn KRITIK_L8_Y99_gunluk_kuyrugu_GECICI_dizindeki_yedegi_de_okur() {
        use std::time::SystemTime;
        let d = tempfile::tempdir().unwrap();
        let birincil = d.path().join("veri").join("logs").join("backend_service.log");
        let gecici = d.path().join("tmp");
        let gs = gecici.to_string_lossy().into_owned();
        let yedek = yedek_gunluk_yolu(|k| (k == "TEMP").then(|| gs.clone()));
        assert_eq!(yedek, gecici.join("PEMF_GUI").join("logs").join("backend_service.log"));
        let sira = |k: &str| match k {
            "TMPDIR" => Some("X".to_string()),
            "TEMP" => Some("Y".to_string()),
            "TMP" => Some("Z".to_string()),
            _ => None,
        };
        assert!(yedek_gunluk_yolu(sira).starts_with("X"), "Python gettempdir sırası (TMPDIR önce) değil");
        assert_eq!(gunluk_sec(&birincil, &yedek), birincil, "ikisi de yokken beklenen yol söylenmeli");
        std::fs::create_dir_all(yedek.parent().unwrap()).unwrap();
        std::fs::write(&yedek, "ERROR veri koku yazilamadi\n").unwrap();
        assert_eq!(gunluk_sec(&birincil, &yedek), yedek, "yalnız yedek varken okunmadı");
        std::fs::create_dir_all(birincil.parent().unwrap()).unwrap();
        std::fs::write(&birincil, "eski\n").unwrap();
        let f = std::fs::File::options().write(true).open(&birincil).unwrap();
        f.set_modified(SystemTime::now() - Duration::from_secs(3600)).unwrap();
        assert_eq!(gunluk_sec(&birincil, &yedek), yedek, "eski birincil yeni yedeği gölgeledi");
        f.set_modified(SystemTime::now() + Duration::from_secs(3600)).unwrap();
        assert_eq!(gunluk_sec(&birincil, &yedek), birincil);
        assert!(read_log_tail(&yedek, 5).contains("veri koku yazilamadi"));
        let src = include_str!("backend.rs").replace("\r\n", "\n");
        let g = &src[src.find("fn read_tail(").unwrap()..];
        assert!(
            g[..g.find("\n/// Y99: backend").unwrap()].contains("read_log_tail(&gunluk_sec(&log, &yedek_gunluk_yolu(getenv)), 20)"),
            "read_tail yedek yolu okumuyor"
        );
    }

    /// LN L7 · D2.76: çocuğun GERÇEK veri kökü — `PEMF_DATA_DIR` verildiyse `<…>\PEMF_GUI` (backend `path_utils` kuralı), yoksa
    /// kullanıcı kökü; ve `spawn` onu çocuk ortamı kurulduktan SONRA, süreç başlatılmadan ÖNCE kurulum köküne yazar.
    #[test]
    fn KRITIK_L7_cocugun_veri_koku_cozulur_ve_spawn_KAYDEDER() {
        let mut env = BTreeMap::new();
        env.insert(install::ENV_DATA_DIR.to_string(), r"C:\ProgramData\PEMF_System".to_string());
        assert_eq!(cocugun_veri_koku(&env), Path::new(r"C:\ProgramData\PEMF_System").join("PEMF_GUI"));
        let bos = BTreeMap::new();
        assert!(cocugun_veri_koku(&bos).ends_with("PEMF_GUI"));
        let src = include_str!("backend.rs").replace("\r\n", "\n");
        let g = &src[src.find("pub fn start_and_wait(").expect("start_and_wait yok")..];
        let (e, k, s) = (
            g.find("let cocuk_env = install::backend_env(").expect("çocuk ortamı yok"),
            g.find("install::veri_kokunu_kaydet(install_root, &cocugun_veri_koku(&cocuk_env));").expect("veri kökü KAYDEDİLMİYOR"),
            g.find("cmd.spawn()").expect("spawn çağrısı yok"),
        );
        assert!(e < k && k < s, "kayıt çocuk ortamından önce ya da süreç başladıktan sonra");
    }

    /// YAYIN 2026-11-03 (`buildId` bulgusu): kimlikli başlatma, paket kimliğini çocuk ortamı KURULDUKTAN SONRA ve çocuğa
    /// VERİLMEDEN ÖNCE uygular; kimliksiz `start_and_wait` aynı gövdeye `None` ile düşer (davranışı değişmez).
    #[test]
    fn KRITIK_kimlikli_baslatma_paket_kimligini_cocuga_vermeden_ONCE_uygular() {
        let src = include_str!("backend.rs").replace("\r\n", "\n");
        let sade = &src[src.find("pub fn start_and_wait(").expect("start_and_wait yok")..];
        let sade = &sade[..sade.find("pub fn start_and_wait_kimlikli(").expect("kimlikli başlatma yok")];
        assert!(sade.contains("start_and_wait_kimlikli(install_root, port, timeout, None)"), "kimliksiz başlatma None ile düşmüyor");
        let g = &src[src.find("pub fn start_and_wait_kimlikli(").expect("kimlikli başlatma yok")..];
        let (e, u, d) = (
            g.find("let cocuk_env = install::backend_env(").expect("çocuk ortamı yok"),
            g.find("let cocuk_env = install::paket_kimligini_uygula(cocuk_env, paket_kimligi);").expect("kimlik UYGULANMIYOR"),
            g.find("for (k, v) in &cocuk_env").expect("ortam çocuğa verilmiyor"),
        );
        assert!(e < u && u < d, "kimlik çocuk ortamından önce ya da çocuğa verildikten sonra uygulanıyor");
    }

    /// LN L6 · İG-8.21: `backend.port`'taki dinleyici TCP kabul ediyor ama yoklamaya HİÇ yanıt vermiyorsa (yük altındaki backend)
    /// kapı için "var"; aynı sessiz dinleyici yalnız VARSAYILAN porttaysa (port dosyası yok) yabancı servis olabilir → "yok" (katı);
    /// port dosyası kesin ölü porta işaret ediyorsa → "yok".
    #[test]
    fn KRITIK_L6_guncelleme_kapisi_TCP_kabul_eden_yanitsizi_YOK_saymaz() {
        let sessiz = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap(); // accept YOK: el sıkışma işletim sisteminde
        let sp = sessiz.local_addr().unwrap().port();
        let kapali = {
            let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            l.local_addr().unwrap().port()
        };
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("backend.port"), sp.to_string()).unwrap();
        assert_eq!(guncelleme_kapisi_backendi(tmp.path(), kapali), Some(sp), "yanıtsız ama canlı backend 'yok' sayıldı");
        let bos = tempfile::tempdir().unwrap();
        assert_eq!(guncelleme_kapisi_backendi(bos.path(), sp), None, "varsayılan portta yanıtsız yabancı servis güncellemeyi kilitler");
        std::fs::write(tmp.path().join("backend.port"), kapali.to_string()).unwrap();
        assert_eq!(guncelleme_kapisi_backendi(tmp.path(), kapali), None, "kesin ölü backend 'var' sayıldı");
        drop(sessiz);
    }

    /// LN L6 · İG-8.27: tracked backend yokken port dosyası YOK / bayatsa varsayılan portta çalışan PEMF backend'i de STOP hedefidir
    /// (`kill_stray_backends` onu ADLA öldürür); varsayılanda PEMF olmayan servis ya da dinleyen yoksa hedef değil (dinleyen yokken
    /// söküm gecikmez); port dosyası bugünkü gibi yoklamasız hedeftir; aynı port iki kez sayılmaz.
    #[test]
    fn KRITIK_L6_IG827_orphan_STOP_hedefi_port_dosyasi_YOKKEN_varsayilan_backend() {
        let pemf_govde = r#"{"service":"PEMF-Vet","status":"ok"}"#;
        let kapali = {
            let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            l.local_addr().unwrap().port()
        };
        let bos = tempfile::tempdir().unwrap();
        let (pemf, _r1) = sahte_backend(vec![Some((200, pemf_govde))]);
        assert_eq!(orphan_durdurma_hedefleri(bos.path(), pemf), vec![pemf], "port dosyası yokken varsayılan backend STOP almıyor");
        let bayat = tempfile::tempdir().unwrap();
        std::fs::write(bayat.path().join("backend.port"), kapali.to_string()).unwrap();
        let (pemf2, _r2) = sahte_backend(vec![Some((200, pemf_govde))]);
        assert_eq!(orphan_durdurma_hedefleri(bayat.path(), pemf2), vec![kapali, pemf2], "bayat port dosyasında varsayılan atlandı");
        let (yabanci, _r3) = sahte_backend(vec![Some((200, r#"{"status":"ok"}"#))]);
        assert!(orphan_durdurma_hedefleri(bos.path(), yabanci).is_empty(), "PEMF olmayan servise STOP hedefi");
        let t0 = Instant::now();
        assert!(orphan_durdurma_hedefleri(bos.path(), kapali).is_empty());
        assert!(t0.elapsed() < Duration::from_millis(1500), "dinleyen yokken söküm gecikti: {:?}", t0.elapsed());
        let ayni = tempfile::tempdir().unwrap();
        std::fs::write(ayni.path().join("backend.port"), kapali.to_string()).unwrap();
        assert_eq!(orphan_durdurma_hedefleri(ayni.path(), kapali), vec![kapali]);
    }

    /// 18K · S-YLI.3: varsayılan portta YANITSIZ dinleyici (yük altındaki backend kimliğe 2 sn'de yanıt veremez), bağlantıyı yanıtsız
    /// kapatan ya da 5xx dönen backend STOP hedefidir (eskiden "PEMF değil" sayılıp STOP'suz adla öldürülüyordu); YANIT VEREN yabancı
    /// servis (404 / 200 PEMF dışı — L6 testi) hedef dışı kalır.
    #[test]
    fn KRITIK_18K_SYLI3_orphan_STOP_hedefi_YANITSIZ_varsayilan_backend() {
        let bos = tempfile::tempdir().unwrap();
        let sessiz = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap(); // accept YOK: el sıkışma işletim sisteminde
        let sp = sessiz.local_addr().unwrap().port();
        assert_eq!(orphan_durdurma_hedefleri(bos.path(), sp), vec![sp], "yanıtsız varsayılan backend STOP almadan öldürülür");
        let (kopan, _r1) = sahte_backend(vec![None]);
        assert_eq!(orphan_durdurma_hedefleri(bos.path(), kopan), vec![kopan], "yanıtsız kapanan bağlantı 'yabancı' sayıldı");
        let (hata, _r2) = sahte_backend(vec![Some((500, r#"{"detail":"x"}"#))]);
        assert_eq!(orphan_durdurma_hedefleri(bos.path(), hata), vec![hata], "5xx kimlik söylemez — hedef olmalı");
        let (yok, _r3) = sahte_backend(vec![Some((404, r#"{"detail":"Not Found"}"#))]);
        assert!(orphan_durdurma_hedefleri(bos.path(), yok).is_empty(), "yanıt veren yabancı servise STOP hedefi");
        drop(sessiz);
    }

    /// LN L5 · Y71: kapanışta yalnız KENDİ kökümüzdeki mosquitto seçilir — sahadaki eski kurulumun servisi (`C:\Program Files\mosquitto`),
    /// kardeş dizin (`…\PEMF Vet Client2`) ve yolu okunamayan süreç SEÇİLMEZ; büyük / küçük harf, `/` ve `\\?\` öneki fark etmez.
    #[test]
    fn KRITIK_L5_yalniz_KOK_ALTINDAKI_mosquitto_secilir() {
        let kok = Path::new(r"C:\Users\vet\AppData\Local\PEMF Vet Client");
        let surecler: Vec<(u32, String)> = [
            (10, r"C:\Program Files\mosquitto\mosquitto.exe"),
            (11, r"C:\Users\vet\AppData\Local\PEMF Vet Client\runtime\PEMF_Backend\_internal\bin\mosquitto\mosquitto.exe"),
            (12, r"\\?\C:\Users\vet\AppData\Local\PEMF Vet Client\runtime\mosquitto.exe"),
            (13, r"c:/users/VET/appdata/local/pemf vet client/runtime/mosquitto.exe"),
            (14, r"C:\Users\vet\AppData\Local\PEMF Vet Client2\runtime\mosquitto.exe"),
            (15, ""),
            (16, r"C:\Users\vet\AppData\Local\PEMF Vet Client"),
            (17, r"D:\baska\mosquitto.exe"),
        ]
        .iter()
        .map(|(p, y)| (*p, y.to_string()))
        .collect();
        assert_eq!(kok_altindaki_pidler(&surecler, kok), vec![11, 12, 13]);
        assert!(YALNIZ_KOKTEN_OLDURULEN.contains(&"mosquitto.exe"));
        assert!(ARTAKALAN_SURECLER.iter().any(|(i, _)| *i == "mosquitto.exe"), "mosquitto kapanış listesinden düştü (dosya kilidi)");
        assert!(!kok_altinda_mi(r"C:\x\y.exe", Path::new("")), "boş kök her şeyi kapsamaz");
    }

    /// DC-06 (INC-C-36): pencere kapalıyken yük altındaki (yanıtsız) backend görülür → Başlat ikinci süreç açmaz; aynı porta bağlanmış,
    /// HTTP konuşmayan YABANCI program ise (bu kökün süreci yok) Başlat'ı kilitleyemez.
    #[cfg(windows)]
    #[test]
    fn KRITIK_DC06_yanitsiz_backend_YALNIZ_bu_kokun_sureci_varken_sayilir() {
        let d = tempfile::tempdir().unwrap();
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); // bağlantıyı kabul eder, HTTP yanıtı YAZMAZ
        let yanitsiz = ln.local_addr().unwrap().port();
        let kapali = {
            let g = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            g.local_addr().unwrap().port()
        };
        assert_eq!((port_durumu(yanitsiz), port_durumu(kapali)), (PortDurumu::Yanitsiz, PortDurumu::Olu));
        assert_eq!(yanitsiz_backend_portu(d.path(), kapali, || panic!("yanıtsız port yokken süreç listesi tarandı")), None);
        assert_eq!(yanitsiz_backend_portu(d.path(), yanitsiz, || false), None, "yabancı programın portu Başlat'ı kilitler");
        assert_eq!(yanitsiz_backend_portu(d.path(), yanitsiz, || true), Some(yanitsiz));
        std::fs::write(d.path().join("backend.port"), yanitsiz.to_string()).unwrap();
        assert_eq!(yanitsiz_backend_portu(d.path(), kapali, || true), Some(yanitsiz), "kayıtlı port sorulmadı");
        assert!(!backend_sureci_var_mi(d.path()), "bu kökte süreç yokken var dendi");
    }

    /// LN L5 · Y71: süreç listesi + ikili yolu GERÇEK Windows API'siyle okunur (sonda: geçici kökteki kopya `cmd.exe` adlı süreç). Yalnız
    /// kendi başlattığı sondayı sonlandırır — `kill_stray_backends` ÇAĞRILMAZ (gerçek backend / broker ölürdü).
    #[cfg(windows)]
    #[test]
    fn KRITIK_L5_surec_yollari_GERCEK_ikili_yolunu_okur() {
        let tmp = tempfile::tempdir().unwrap();
        let kok = tmp.path().join("PEMF Vet Client");
        std::fs::create_dir_all(kok.join("runtime").join("bin")).unwrap();
        // Uzun yol (8.3 kısa adlı TEMP'te de karşılaştırma tutsun) — `\\?\` önekini `kok_altinda_mi` yok sayar.
        let kok = std::fs::canonicalize(&kok).unwrap();
        let dizin = kok.join("runtime").join("bin");
        let sistem = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        let ad = format!("pemf_l5_sonda_{}.exe", std::process::id());
        let exe = dizin.join(&ad);
        std::fs::copy(Path::new(&sistem).join("System32").join("cmd.exe"), &exe).unwrap();
        let mut cocuk = Command::new(&exe)
            .args(["/d", "/c", "pause"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let bulunan = surec_yollari(&ad);
        let _ = cocuk.kill();
        let _ = cocuk.wait();
        let kendi: Vec<_> = bulunan.iter().filter(|(p, _)| *p == cocuk.id()).collect();
        assert_eq!(kendi.len(), 1, "sonda süreci bulunamadı: {bulunan:?}");
        assert!(kok_altinda_mi(&kendi[0].1, &kok), "okunan yol kökün altında değil: {:?} / {:?}", kendi[0].1, kok);
        assert_eq!(kok_altindaki_pidler(&bulunan, &kok), vec![cocuk.id()]);
        assert!(kok_altindaki_pidler(&bulunan, &tmp.path().join("PEMF Vet Client2")).is_empty());
    }

    /// LN L3 · Y82: `yakiliyor` yalnız JSON `true`; alan / nesne yoksa (oto-firmware'siz eski backend) `false`; `null` / bozuk → bilinmiyor.
    #[test]
    fn KRITIK_L3_yakiliyor_alani_ayristirilir() {
        assert_eq!(yakiliyor_govdeden(r#"{"firmwareGuncelleme":{"yakiliyor":true}}"#), Some(true));
        assert_eq!(yakiliyor_govdeden(r#"{"firmwareGuncelleme":{"yakiliyor":false}}"#), Some(false));
        assert_eq!(yakiliyor_govdeden(r#"{"firmwareGuncelleme":{"eylem":"yok"}}"#), Some(false));
        assert_eq!(yakiliyor_govdeden(r#"{"firmwareGuncelleme":{"yakiliyor":"true"}}"#), Some(false));
        assert_eq!(yakiliyor_govdeden(r#"{"service":"PEMF-Vet"}"#), Some(false), "eski backend (alan yok) yakamaz");
        assert_eq!(yakiliyor_govdeden(r#"{"firmwareGuncelleme":null}"#), None);
        assert_eq!(yakiliyor_govdeden("bozuk"), None);
    }

    /// LN L3 · Y82: kapanış yakma sürdükçe BEKLER, bitince döner; yakma yoksa HİÇ beklemez; azami süre dolarsa `ZamanAsimi`;
    /// backend ulaşılamazsa beklemenin anlamı yok (`Bilinmiyor`).
    #[test]
    fn KRITIK_L3_kapanis_yakma_BITENE_kadar_bekler() {
        let suruyor = r#"{"firmwareGuncelleme":{"yakiliyor":true}}"#;
        let bitti = r#"{"firmwareGuncelleme":{"yakiliyor":false}}"#;
        let (port, rx) = sahte_backend(vec![Some((200, suruyor)), Some((200, suruyor)), Some((200, bitti))]);
        let s = yakmanin_bitmesini_bekle(port, Duration::from_secs(10), Duration::from_millis(50));
        assert_eq!(s, YakmaBeklemesi::Bitti, "yakma bitmeden bekleme bitti — kill yakıcıyı yarıda keser");
        assert_eq!(istekler(&rx).len(), 3);

        let (yok, rx2) = sahte_backend(vec![Some((200, bitti))]);
        let t0 = Instant::now();
        assert_eq!(yakmanin_bitmesini_bekle(yok, Duration::from_secs(10), Duration::from_millis(50)), YakmaBeklemesi::Yoktu);
        assert!(t0.elapsed() < Duration::from_secs(3), "yakma yokken kapanış bekletildi: {:?}", t0.elapsed());
        assert_eq!(istekler(&rx2).len(), 1);

        let (asili, _r3) = sahte_backend(vec![Some((200, suruyor)); 50]);
        assert_eq!(
            yakmanin_bitmesini_bekle(asili, Duration::from_millis(300), Duration::from_millis(50)),
            YakmaBeklemesi::ZamanAsimi
        );

        let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let kapali = ln.local_addr().unwrap().port();
        drop(ln);
        assert_eq!(
            yakmanin_bitmesini_bekle(kapali, Duration::from_secs(5), Duration::from_millis(50)),
            YakmaBeklemesi::Bilinmiyor
        );
    }

    /// KI G1 · sahte saat + sahte yoklama (yakma hiç bitmiyor): AYNI bütçeyi paylaşan iki ardışık bekleme (kapanış bekleyicisi + `Destroyed`
    /// işi) toplam en çok `azami` uyur; ikincisi HİÇ uyumadan `ZamanAsimi` döner. KARŞIT: ayrı bütçeyle (eski iki bekleme) toplam azamiyi aşar
    /// — ölçüt sahte saatte gerçekten koşuyor.
    #[test]
    fn KRITIK_KI_G1_paylasilan_butce_TOPLAM_bekleme_tek_sinir_sahte_saat() {
        use std::cell::Cell;
        let t0 = Instant::now();
        let (saat, uyku, yoklama) = (Cell::new(t0), Cell::new(Duration::ZERO), Cell::new(0u32));
        let (azami, aralik) = (YAKMA_BEKLEME_AZAMI, Duration::from_secs(1));
        let bekle = |sinir: &YakmaBeklemeSiniri| {
            let son = sinir.son_an(saat.get(), azami);
            yakmanin_bitmesini_bekle_saatle(
                || {
                    yoklama.set(yoklama.get() + 1);
                    Some(true)
                },
                son,
                aralik,
                || saat.get(),
                |d| {
                    saat.set(saat.get() + d);
                    uyku.set(uyku.get() + d);
                },
            )
        };
        let sinir = YakmaBeklemeSiniri::default();
        assert_eq!(bekle(&sinir), YakmaBeklemesi::ZamanAsimi);
        let ilk = uyku.get();
        assert!(ilk <= azami && ilk + aralik >= azami, "ilk bekleme azamiye kadar sürmedi: {ilk:?}");
        let y = yoklama.get();
        assert_eq!(bekle(&sinir.clone()), YakmaBeklemesi::ZamanAsimi, "paylaşılan bütçede ikinci bekleme");
        assert_eq!(uyku.get(), ilk, "ikinci bekleme YENİDEN uyudu — toplam {:?} > azami {azami:?}", uyku.get());
        assert_eq!(yoklama.get(), y + 1, "son an geçmişken tek yoklamadan fazlası");
        assert!(saat.get() - t0 <= azami, "toplam {:?} > azami", saat.get() - t0);
        assert_eq!(bekle(&YakmaBeklemeSiniri::default()), YakmaBeklemesi::ZamanAsimi);
        assert!(uyku.get() > azami, "KARŞIT: ayrı bütçe de azamide kaldı — sahte saat ölçmüyor ({:?})", uyku.get());
    }

    /// KI G1 · bütçe ilk beklemede sabitlenir: sonraki çağrı ne yeniler ne uzatır (daha büyük azamiyle bile); klon AYNI son anı görür.
    /// Yakma biterse (`Bitti`) paylaşan sonraki bekleme hiç beklemez (`Yoktu`).
    #[test]
    fn KRITIK_KI_G1_butce_ILK_beklemede_sabitlenir_uzamaz_klon_paylasir() {
        use std::cell::Cell;
        let t0 = Instant::now();
        let s = YakmaBeklemeSiniri::default();
        assert_eq!(s.son_an(t0, Duration::from_secs(600)), t0 + Duration::from_secs(600));
        assert_eq!(s.clone().son_an(t0 + Duration::from_secs(700), Duration::from_secs(900)), t0 + Duration::from_secs(600));
        assert_eq!(YakmaBeklemeSiniri::default().son_an(t0 + Duration::from_secs(5), Duration::from_secs(600)), t0 + Duration::from_secs(605));
        let saat = Cell::new(t0);
        let kalan = Cell::new(3u32);
        let sinir = YakmaBeklemeSiniri::default();
        let bekle = |yakiyor: &dyn Fn() -> Option<bool>| {
            yakmanin_bitmesini_bekle_saatle(yakiyor, sinir.son_an(saat.get(), YAKMA_BEKLEME_AZAMI), Duration::from_secs(1), || saat.get(), |d| saat.set(saat.get() + d))
        };
        let surer = || {
            let k = kalan.get();
            kalan.set(k.saturating_sub(1));
            Some(k > 0)
        };
        assert_eq!(bekle(&surer), YakmaBeklemesi::Bitti);
        assert_eq!(saat.get() - t0, Duration::from_secs(3));
        assert_eq!(bekle(&surer), YakmaBeklemesi::Yoktu, "yakma bitmişken ikinci bekleme");
        assert_eq!(saat.get() - t0, Duration::from_secs(3));
    }

    /// KI G1 · sahte süreç (yakma hiç bitmeyen sahte backend, GERÇEK saat, küçük azami): paylaşılan bütçede ikinci bekleme tek yoklamayla
    /// HEMEN döner; iki beklemenin toplamı azami (+ yoklama payı) içinde kalır.
    #[test]
    fn KRITIK_KI_G1_sahte_backend_paylasilan_butce_ikinci_bekleme_BEKLEMEZ() {
        let suruyor = r#"{"firmwareGuncelleme":{"yakiliyor":true}}"#;
        let (port, rx) = sahte_backend(vec![Some((200, suruyor)); 60]);
        let (azami, aralik) = (Duration::from_millis(600), Duration::from_millis(50));
        let sinir = YakmaBeklemeSiniri::default();
        let t0 = Instant::now();
        assert_eq!(yakmanin_bitmesini_bekle_sinirla(port, &sinir, azami, aralik), YakmaBeklemesi::ZamanAsimi);
        let ilk = istekler(&rx).len();
        let t1 = Instant::now();
        assert_eq!(yakmanin_bitmesini_bekle_sinirla(port, &sinir.clone(), azami, aralik), YakmaBeklemesi::ZamanAsimi);
        assert!(t1.elapsed() < Duration::from_millis(400), "ikinci bekleme yeniden bekledi: {:?}", t1.elapsed());
        assert_eq!(istekler(&rx).len(), 1, "ikinci beklemede tek yoklama bekleniyordu (ilk: {ilk})");
        assert!(t0.elapsed() < azami + Duration::from_millis(900), "toplam {:?}", t0.elapsed());
    }

    fn istekler(rx: &std::sync::mpsc::Receiver<String>) -> Vec<String> {
        let mut v = Vec::new();
        while let Ok(r) = rx.recv_timeout(Duration::from_millis(300)) {
            v.push(r);
        }
        v
    }

    /// GERÇEK teyitli durdurma yanıtının şekli (`backend/server/src/pemf_backend/api/api_server.py::_emergency_stop_all`; kapanış ucu aynı sözlüğü döner).
    const GERCEK_TEYITLI: &str =
        r#"{"status":"success","confirmed":true,"stmStopped":true,"mqttResults":[{"coilId":6,"mqtt":"success"}],"reason":"manual"}"#;

    /// LN L4 · O-13.1 ikizi: durdurma yanıtı PEMF imzasıyla (status ∈ success/partial/error + stmStopped + mqttResults) tanınır — yeni
    /// imza (`confirmed` var) ve eski imza (2026-06-27 öncesi: `confirmed` yok, status koşulsuz success) DOĞRU yorumlanır.
    #[test]
    fn KRITIK_L4_durdurma_yaniti_PEMF_IMZASI_yeni_ve_eski() {
        use DurdurDenemesi::*;
        for (govde, beklenen) in [
            (GERCEK_TEYITLI, Dogrulandi),
            (r#"{"status":"partial","confirmed":false,"stmStopped":true,"mqttResults":[{"mqtt":"error"}]}"#, Dogrulanmadi),
            (r#"{"status":"error","confirmed":false,"stmStopped":false,"mqttResults":[]}"#, Dogrulanmadi),
            // Çelişki: teyit var ama durum başarı değil → teyit SAYILMAZ (bir kez daha denenir).
            (r#"{"status":"partial","confirmed":true,"stmStopped":true,"mqttResults":[]}"#, Dogrulanmadi),
            // ESKİ İMZA: `confirmed` yok → PEMF yanıtı ama teyitsiz.
            (r#"{"status":"success","stmStopped":true,"mqttResults":[{"mqtt":"success"}],"reason":"manual"}"#, Dogrulanmadi),
            // Yabancı servis / taklit: imza tutmaz → uç YOK (ACİL DURDUR yedeğine düşülür).
            (r#"{"confirmed":true}"#, UcYok),
            (r#"{"status":"success","confirmed":true}"#, UcYok),
            (r#"{"status":"ok","confirmed":true,"stmStopped":true,"mqttResults":[]}"#, UcYok),
            (r#"{"status":"success","confirmed":true,"stmStopped":"evet","mqttResults":[]}"#, UcYok),
            (r#"{"status":"success","confirmed":true,"stmStopped":true,"mqttResults":{}}"#, UcYok),
            (r#"[{"status":"success"}]"#, UcYok),
            ("<!doctype html>", UcYok),
        ] {
            assert_eq!(durdur_yanitini_yorumla(govde), beklenen, "{govde}");
        }
    }

    /// LN L4 · TIBBİ GÜVENLİK: aynı portta yabancı bir servis kapanış ucuna `{"confirmed":true}` dönerse ACİL DURDUR yedeği ATLANMAZ.
    #[test]
    fn KRITIK_L4_yabanci_confirmed_true_yaniti_ACIL_DURDUR_yedegini_ATLATMAZ() {
        let (port, rx) = sahte_backend(vec![Some((200, r#"{"confirmed":true}"#)), Some((200, GERCEK_TEYITLI))]);
        safe_stop_coils(port);
        let v = istekler(&rx);
        assert_eq!(v.len(), 2, "istekler {v:?}");
        assert!(v[1].starts_with("POST /api/hardware/emergency_stop "), "ACİL DURDUR'a DÜŞMEDİ: {}", v[1]);
    }

    /// LN L4 · geriye uyum: eski imzalı backend (kapanış ucu yok → 405; ACİL DURDUR yanıtında `confirmed` yok) — ACİL DURDUR teyitsiz
    /// sayılır ve BİR KEZ daha denenir (ESP STOP'u ikinci denemede geçebilir); fazlası yok (donma katlanmaz).
    #[test]
    fn KRITIK_L4_eski_imzali_backend_ACIL_DURDUR_bir_kez_daha_denenir() {
        let eski = r#"{"status":"success","stmStopped":true,"mqttResults":[{"coilId":6,"mqtt":"success"}],"reason":"manual"}"#;
        let (port, rx) = sahte_backend(vec![Some((405, r#"{"detail":"Method Not Allowed"}"#)), Some((200, eski)), Some((200, eski))]);
        safe_stop_coils(port);
        let v = istekler(&rx);
        assert_eq!(v.len(), 3, "istekler {v:?}");
        assert!(v[1].starts_with("POST /api/hardware/emergency_stop ") && v[2].starts_with("POST /api/hardware/emergency_stop "), "{v:?}");
    }

    /// 2026-10-18 (sahip: "uygulama ilk açılışta niye bu uyarıyı veriyor … sürekli çıkmasın"): kapanış durdurması operatörün
    /// ACİL DURDUR ucunu DEĞİL kapanış ucunu, bilinçli JSON onayıyla çağırır; uç doğruladıysa ACİL DURDUR ucu ÇAĞRILMAZ (mandal
    /// diske yazılmaz → sonraki açılışta "önceki oturumda ACİL DURDUR" bandı çıkmaz).
    #[test]
    fn KRITIK_kapanis_durdurmasi_KAPANIS_ucunu_onayla_cagirir_ACIL_DURDUR_ucunu_cagirmaz() {
        let (port, rx) = sahte_backend(vec![Some((200, r#"{"status":"success","confirmed":true,"stmStopped":true,"mqttResults":[],"mandalKalici":false}"#))]);
        safe_stop_coils(port);
        let v = istekler(&rx);
        assert_eq!(v.len(), 1, "fazladan istek: {v:?}");
        assert!(v[0].starts_with("POST /api/hardware/kapanis_durdur "), "yanlış uç: {}", v[0]);
        let kucuk = v[0].to_ascii_lowercase();
        assert!(kucuk.contains("content-type: application/json"), "JSON içerik türü yok: {}", v[0]);
        assert!(v[0].contains(r#"{"onay":true}"#), "onay gövdesi yok: {}", v[0]);
    }

    /// TIBBİ GÜVENLİK: kapanış ucu bu backend'de YOKSA (eski runtime: StaticFiles bilinmeyen POST'a 405) ya da sözleşme dışı 200
    /// dönerse bobin durdurma ATLANMAZ — operatörün ACİL DURDUR ucuna düşülür.
    #[test]
    fn KRITIK_eski_backend_ya_da_sozlesme_disi_yanitta_ACIL_DURDUR_ucuna_duser() {
        for ilk in [(405u16, r#"{"detail":"Method Not Allowed"}"#), (200u16, "<!doctype html><html></html>")] {
            let (port, rx) = sahte_backend(vec![Some(ilk), Some((200, GERCEK_TEYITLI))]);
            safe_stop_coils(port);
            let v = istekler(&rx);
            assert_eq!(v.len(), 2, "{ilk:?}: istekler {v:?}");
            assert!(v[0].starts_with("POST /api/hardware/kapanis_durdur "), "{}", v[0]);
            assert!(v[1].starts_with("POST /api/hardware/emergency_stop "), "{ilk:?}: ACİL DURDUR'a DÜŞMEDİ: {}", v[1]);
        }
    }

    /// TIBBİ GÜVENLİK: bağlantı HIZLA koparsa (yanıtsız) ACİL DURDUR ucu yine denenir.
    #[test]
    fn KRITIK_kapanis_ucunda_hizli_baglanti_hatasi_ACIL_DURDUR_ucuna_duser() {
        let (port, rx) = sahte_backend(vec![None, Some((200, GERCEK_TEYITLI))]);
        safe_stop_coils(port);
        let v = istekler(&rx);
        assert_eq!(v.len(), 2, "istekler {v:?}");
        assert!(v[1].starts_with("POST /api/hardware/emergency_stop "), "ACİL DURDUR'a DÜŞMEDİ: {}", v[1]);
    }

    /// TIBBİ GÜVENLİK: safe_stop_coils, süreç öldürülmeden önce bir durdurma ucunu POST etmeli (kapanış ucu yoksa ACİL DURDUR).
    /// (Bu çağrı kalkarsa seans sürerken pencere kapanışında bobinler açık kalır.)
    #[test]
    fn safe_stop_coils_estop_endpointini_post_eder() {
        use std::io::Read;
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            // Boş yoklama bağlantılarını (bkz. `port_is_free`) atlayıp GERÇEK isteği bekle.
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { continue };
                let mut buf = [0u8; 1024];
                let n = s.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    continue;
                }
                // GERÇEK yanıt şekli (backend/server/src/pemf_backend/api/api_server.py `emergency_stop`): `confirmed` alanı
                // "her iki transport da doğrulandı" demektir. safe_stop_coils bunu OKUR ve
                // doğrulanmadıysa bir kez daha dener → burada true dönerek tek denemede biter.
                let body = GERCEK_TEYITLI.as_bytes();
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = s.write_all(body);
                let _ = tx.send(String::from_utf8_lossy(&buf[..n]).into_owned());
                break;
            }
        });
        safe_stop_coils(port);
        let req = rx
            .recv_timeout(Duration::from_secs(5))
            .expect("safe_stop_coils durdurma ucunu ÇAĞIRMADI");
        // 2026-10-18: ilk istek kapanış ucudur (bu sahte backend her isteğe `confirmed:true` döner → tek istek).
        assert!(
            req.starts_with("POST /api/hardware/kapanis_durdur"),
            "yanlış istek gönderildi: {req}"
        );
    }

    /// TIBBİ GÜVENLİK: backend `confirmed:false` (ör. "STM durdu ama MQTT yayınlanamadı") derse
    /// E-stop TEK denemeyle bırakılmamalı — ESP bobinleri 6-8'in link-watchdog'u YOKTUR, tek
    /// durdurma yolu broker'a ulaşan STOP publish'idir.
    #[test]
    fn dogrulanmayan_estop_yeniden_denenir() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;

        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits2 = hits.clone();
        let istekler = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let istekler2 = istekler.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { continue };
                // YC1c (R1-E15 kararsızlığı): `tam_istegi_oku` başlık + `Content-Length` kadar gövdeyi okur — ureq ikisini AYRI yazabilir; tek `read`
                // gövdeyi okumadan yanıtlayıp kapatınca istemci bağlantı sıfırlaması görür → `Yanitsiz` → ACİL DURDUR yedeği ikinci
                // isteği atar ve sayaç, ikinci KAPANIŞ denemesi silinse de 2 olurdu (mutant zamanlamaya bağlı hayatta kalıyordu).
                let al = tam_istegi_oku(&mut s);
                // ⚠️ Yalnız GERÇEK istekleri say. `find_free_port`'un boşluk yoklaması (ve paralel
                // koşan komşu testler) bağlanıp hiçbir şey göndermeden kapatabilir; ham `accept`
                // sayılırsa bu test port-uzayı yarışına bağlı hale gelir (flaky).
                if al.is_empty() {
                    continue;
                }
                istekler2.lock().unwrap().push(String::from_utf8_lossy(&al).lines().next().unwrap_or("").to_string());
                let n = hits2.fetch_add(1, Ordering::SeqCst);
                // 1. istek: partial/confirmed=false → yeniden denenmeli. 2. istek: confirmed=true.
                let body: &[u8] = if n == 0 {
                    br#"{"status":"partial","confirmed":false,"stmStopped":true,"mqttResults":[{"coilId":6,"mqtt":"error"}]}"#
                } else {
                    GERCEK_TEYITLI.as_bytes()
                };
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = s.write_all(body);
            }
        });

        safe_stop_coils(port);
        assert_eq!(
            hits.load(Ordering::SeqCst),
            2,
            "confirmed=false yaniti YENIDEN DENENMEDI — ESP bobinleri durdurulmadan kalabilir"
        );
        let goruldu = istekler.lock().unwrap().clone();
        assert!(
            goruldu.iter().all(|l| l.starts_with(&format!("POST {KAPANIS_DURDUR_YOLU} "))),
            "ikinci deneme KAPANIŞ ucuna değil (bağlantı hatası → ACİL DURDUR yedeği ölçüldü): {goruldu:?}"
        );
    }

    /// Sahte sunucu: başlık + `Content-Length` kadar gövdeyi okur. ureq başlığı ve gövdeyi AYRI yazabilir — tek `read` gövdeyi kaçırır,
    /// sunucu gövdeyi okumadan yanıtlayıp kapatınca istemci bağlantı sıfırlaması görür (YC1c R1-E15 kararsızlığı). Boş bağlantı → boş.
    fn tam_istegi_oku(s: &mut TcpStream) -> Vec<u8> {
        use std::io::Read;
        let mut al: Vec<u8> = Vec::new();
        let mut buf = [0u8; 2048];
        loop {
            let n = s.read(&mut buf).unwrap_or(0);
            if n == 0 {
                break;
            }
            al.extend_from_slice(&buf[..n]);
            let metin = String::from_utf8_lossy(&al).to_string();
            if let Some(son) = metin.find("\r\n\r\n") {
                let uzunluk = metin[..son]
                    .lines()
                    .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().to_string()))
                    .and_then(|v| v.parse::<usize>().ok())
                    .unwrap_or(0);
                if al.len() >= son + 4 + uzunluk {
                    break;
                }
            }
        }
        al
    }

    /// YC1c: `tam_istegi_oku` — başlık ile gövde AYRI yazılsa da gövdeyi bekler; gövdesiz istek başlık sonunda biter; veri göndermeden
    /// kapanan (yoklama) bağlantı boş döner. Başlık da parçalı gelebilir.
    #[test]
    fn tam_istegi_oku_AYRI_yazilan_govdeyi_BEKLER_govdesiz_ve_bos_baglanti() {
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let istemci = std::thread::spawn(move || {
            let mut a = TcpStream::connect(("127.0.0.1", port)).unwrap();
            a.write_all(b"POST /x HTTP/1.1\r\nContent-Le").unwrap(); // başlık da parçalı gelebilir
            a.flush().unwrap();
            std::thread::sleep(Duration::from_millis(200));
            a.write_all(b"ngth: 5\r\n\r\n").unwrap();
            a.flush().unwrap();
            std::thread::sleep(Duration::from_millis(200));
            a.write_all(b"govde").unwrap();
            let mut b = TcpStream::connect(("127.0.0.1", port)).unwrap();
            b.write_all(b"GET /y HTTP/1.1\r\nHost: z\r\n\r\n").unwrap();
            drop(TcpStream::connect(("127.0.0.1", port)).unwrap());
            (a, b)
        });
        let oku = || {
            let (mut s, _) = l.accept().unwrap();
            String::from_utf8(tam_istegi_oku(&mut s)).unwrap()
        };
        assert_eq!(oku(), "POST /x HTTP/1.1\r\nContent-Length: 5\r\n\r\ngovde", "ayrı yazılan gövde beklenmedi");
        assert_eq!(oku(), "GET /y HTTP/1.1\r\nHost: z\r\n\r\n", "gövdesiz istek başlık sonunda bitmedi");
        assert_eq!(oku(), "", "veri göndermeden kapanan bağlantı boş dönmeli");
        let _ = istemci.join().unwrap();
    }

    /// `backend.port` KULLANICI-YAZILABİLİR bir dizindedir → içeriği asla ham güvenilmez.
    #[test]
    fn backend_port_dosyasi_guvenle_okunur() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path();
        assert_eq!(read_backend_port(p), None, "dosya yokken None olmali");

        std::fs::write(p.join("backend.port"), "8123\r\n").unwrap();
        assert_eq!(read_backend_port(p), Some(8123), "CR/LF kirpilmali");

        for bad in ["", "   ", "0", "abc", "8123; calc", "-1", "99999"] {
            std::fs::write(p.join("backend.port"), bad).unwrap();
            assert_eq!(read_backend_port(p), None, "gecersiz deger kabul edildi: {bad:?}");
        }
    }

    /// DENETİM 2026-08-04: çalışan bir backend'i SAHİPLENMEDEN (ikinci süreç başlatmayı
    /// engellemeden) önce KİMLİĞİ doğrulanmalı — aynı porta bağlanmış İLGİSİZ bir yerel servis
    /// de HTTP 200 döner. Yanlış sahiplenme, veterinere donanımı kontrol etmeyen bir UI gösterir.
    #[test]
    fn calisan_backend_yalniz_pemf_imzasiyla_sahiplenilir() {
        use std::io::Read;

        fn serve(body: &'static [u8]) -> u16 {
            let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = l.local_addr().unwrap().port();
            std::thread::spawn(move || {
                for stream in l.incoming() {
                    let Ok(mut s) = stream else { continue };
                    let mut buf = [0u8; 1024];
                    let _ = s.read(&mut buf);
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = s.write_all(body);
                }
            });
            port
        }

        // GI3 GB-A3: gerçek backend = sahiplik sırrını KANITLAYAN dinleyici (sabit imza artık yetmez — KRITIK_GI3_GBA3_*).
        let pemf = kanitli_dinleyici(KANIT_SIRRI, None);
        let other = serve(br#"{"status":"online","service":"BaskaServis"}"#);

        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join(SAHIPLIK_DOSYASI), KANIT_SIRRI).unwrap();
        // DEV-C1 (ORTAK §10): varsayılan port ENJEKTE (sayan yabancı) — gerçek 8000'e `GET /api/health` YOK.
        let (varsayilan, sayac) = sayan_yabanci_servis();
        // backend.port GERÇEK backend'i gösteriyor → tespit edilmeli (ikinci süreç açılmaz).
        std::fs::write(tmp.path().join("backend.port"), pemf.to_string()).unwrap();
        assert_eq!(detect_running_backend_with(tmp.path(), varsayilan), Some(pemf));

        // backend.port İLGİSİZ bir servisi gösteriyor → SAHİPLENİLMEMELİ.
        std::fs::write(tmp.path().join("backend.port"), other.to_string()).unwrap();
        assert_ne!(
            detect_running_backend_with(tmp.path(), varsayilan),
            Some(other),
            "PEMF olmayan bir servis backend sanildi"
        );
        assert!(
            sayac.load(std::sync::atomic::Ordering::SeqCst) >= 1,
            "varsayılan-port yoklaması enjekte porta GİTMEDİ (gerçek 8000'e mi gitti?)"
        );
        // Varsayılan portta da PEMF OLMAYAN servis var → o da sahiplenilmez.
        assert_eq!(detect_running_backend_with(tmp.path(), varsayilan), None);
    }

    /// DENETİM 2026-08-04 (P2 #13): portu bizden önce kapan bir süreç HTTP 200 dönse bile
    /// "hazır" SAYILMAMALI — aksi halde kapanışta E-stop POST'u ONA gider ve gerçek bobinler
    /// hastanın üzerinde çalışmaya devam eder.
    #[test]
    fn health_nonce_uyusmazsa_hazir_demez() {
        use std::io::Read;

        fn serve(body: &'static str) -> u16 {
            let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = l.local_addr().unwrap().port();
            std::thread::spawn(move || {
                for stream in l.incoming() {
                    let Ok(mut s) = stream else { continue };
                    let mut buf = [0u8; 1024];
                    let _ = s.read(&mut buf);
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                }
            });
            port
        }

        // 1) GERÇEK backend: nonce'u yansıtıyor → hazır.
        let ok_port = serve(r#"{"status":"online","service":"PEMF-Vet","launcherNonce":"DOGRU"}"#);
        assert!(wait_for_health(ok_port, Duration::from_secs(5), Some("DOGRU")));

        // 2) PORT KAPAN SÜREÇ: 200 döner, PEMF gibi görünür ama nonce'u BİLEMEZ → hazır DEĞİL.
        let squat = serve(r#"{"status":"online","service":"PEMF-Vet"}"#);
        assert!(
            !wait_for_health(squat, Duration::from_secs(2), Some("DOGRU")),
            "nonce YOKKEN hazir dendi — port kapan surece E-stop gonderilir"
        );

        // 3) YANLIŞ nonce (tahmin denemesi) → hazır DEĞİL.
        let wrong = serve(r#"{"status":"online","service":"PEMF-Vet","launcherNonce":"YANLIS"}"#);
        assert!(!wait_for_health(wrong, Duration::from_secs(2), Some("DOGRU")));

        // 4) ESKİ backend (nonce desteklemiyor) + doğrulama KAPALI → geriye uyum korunur.
        assert!(wait_for_health(squat, Duration::from_secs(5), None));
    }

    /// Nonce tahmin edilebilir OLMAMALI: her çağrı farklı ve 256-bit hex.
    #[test]
    fn health_nonce_benzersiz_ve_yeterli_uzunlukta() {
        let a = generate_health_nonce();
        let b = generate_health_nonce();
        assert_eq!(a.len(), 64, "SHA-256 hex = 64 karakter");
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b, "ardisik iki nonce AYNI cikti — entropi yok");
    }

    /// Sahte bir HTTP sunucusu 200 dönünce hazır kabul edilmeli.
    #[test]
    fn health_200_gorunce_hazir_der() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        // take(1) DEĞİL: ureq bağlantıyı erken kapatırsa/ilk deneme ıskalarsa sunucu ölür
        // ve test yük altında kırılgan olur. Sürekli dinle; thread testle birlikte biter.
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { continue };
                let body = b"{\"status\":\"online\"}";
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = s.write_all(body);
            }
        });
        assert!(wait_for_health(port, Duration::from_secs(5), None));
    }

    /// Kimse dinlemiyorsa zaman aşımına düşmeli (sessizce "hazır" DEMEMELİ).
    ///
    /// DENETİM 2026-08-04 (test kararlılığı): bu test EFEMERAL bir portu serbest bırakıp
    /// "artık kimse dinlemiyor" VARSAYIYORDU. Aynı süreçteki diğer testler port 0 ile sunucu
    /// açtığı için işletim sistemi tam o portu ONLARA verebiliyor ve test SAHTE-KIRMIZI oluyordu
    /// (gerçek regresyon değil). Flaky bir test, gerçek bir kırılmayı gürültüde saklar → portun
    /// gerçekten boş olduğunu DOĞRULA, kapılmışsa başka bir port dene.
    #[test]
    fn dinleyen_yoksa_hazir_demez() {
        for _ in 0..8 {
            let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = listener.local_addr().unwrap().port();
            drop(listener); // port serbest bırakıldı
            if TcpStream::connect(("127.0.0.1", port)).is_ok() {
                continue; // yarış: başka bir test bu portu kapmış → yeni port dene
            }
            assert!(!wait_for_health(port, Duration::from_secs(2), None));
            return;
        }
        panic!("gercekten bos bir port bulunamadi (8 deneme)");
    }

    /// 200 DIŞI yanıt hazır sayılmamalı (404 veren başka bir servis olabilir).
    #[test]
    fn baska_servis_404_verirse_hazir_demez() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut s = stream.unwrap();
                let _ = write!(s, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            }
        });
        assert!(!wait_for_health(port, Duration::from_secs(2), None));
    }

    #[test]
    fn eksik_backend_net_hata_verir() {
        let tmp = tempfile::tempdir().unwrap();
        let err = start_and_wait(tmp.path(), 48999, Duration::from_secs(1)).unwrap_err();
        assert!(matches!(err, BackendError::NotFound(_)));
    }

    #[test]
    fn tcp_baglanti_kurulabiliyor_mu_testi_saglikli() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(TcpStream::connect(("127.0.0.1", port)).is_ok());
    }

    // ═══ KP-4 A4 · backend küçük kolları — yalnız bu testin kendi geçici dinleyicisi (127.0.0.1:0; yasak portlar / gerçek backend YOK) ═══
    /// "Çıkış yap": backend'deki masaüstü oturumu SİLME isteği (DELETE) oturum ucuna gider; yanıt beklenmez / hata yutulur.
    #[test]
    fn KRITIK_KP4_A4_cikista_backend_oturumu_DELETE_ile_silinir_yanitsizlik_YUTULUR() {
        let (port, rx) = sahte_backend(vec![Some((204, "")), None]);
        clear_desktop_session(port);
        let istek = rx.recv_timeout(Duration::from_secs(5)).expect("silme isteği gelmedi");
        let yol = desktop_session_url(port);
        let yol = &yol[yol.find("/api/").expect("oturum ucu /api/ altında değil")..];
        assert!(istek.starts_with(&format!("DELETE {yol} HTTP/1.1")), "silme isteği yanlış: {}", istek.lines().next().unwrap_or(""));
        clear_desktop_session(port); // ikinci istek yanıtsız kapanır → panik / bekleme YOK
        assert!(rx.recv_timeout(Duration::from_secs(5)).is_ok());
    }

    /// Boş port arama: aralıktaki her port MEŞGULSE `NoFreePort` (başlangıç / bitiş iletide); meşgul olanı ATLAR.
    #[test]
    fn KRITIK_KP4_A4_bos_port_aramasi_MESGUL_portu_atlar_hepsi_doluysa_HATA() {
        let dolu = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let p = dolu.local_addr().unwrap().port();
        match find_free_port(p, 1) {
            Err(BackendError::NoFreePort { start, end }) => assert_eq!((start, end), (p, p + 1)),
            r => panic!("meşgul tek port boş sayıldı: {r:?}"),
        }
        if let Ok(bulunan) = find_free_port(p, 50) {
            assert_ne!(bulunan, p, "meşgul port döndürüldü");
        }
        drop(dolu);
    }

    // ═══ GI3 GB-A3 · sahiplenme / jeton devri SIRLA kanıtlanmış kimliğe bağlı ═══
    /// Tek bağlantıda okuyup sabit gövde döndüren yerel dinleyici (127.0.0.1:0 — yasak port / gerçek backend YOK).
    fn sabit_govdeli_dinleyici(govde: &'static str) -> u16 {
        use std::io::Read;
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in l.incoming() {
                let Ok(mut s) = stream else { continue };
                let mut buf = [0u8; 2048];
                let _ = s.read(&mut buf);
                let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}", govde.len());
            }
        });
        port
    }

    /// GI3 GB-A3 (ORTA): aynı PC'deki ikinci Windows hesabı launcher'ın portunu (bayat `backend.port` ya da varsayılan) önce bağlayıp
    /// SIRSIZ `"service":"PEMF-Vet"` gövdesini (hatta canlı backend'den topladığı `launcherNonce`u) dönerse launcher onu SAHİPLENMEMELİ
    /// ve Supabase access + refresh jetonunu ONA DEVRETMEMELİ. Kullanıcıya özel kökte sahiplik sırrı (`backend.sahiplik`) olsa da sırrı
    /// bilmeyen dinleyici kanıt üretemez.
    #[test]
    fn KRITIK_GI3_GBA3_sirsiz_PEMF_imzasi_SAHIPLENILMEZ_jeton_DEVREDILMEZ() {
        let sahte = sabit_govdeli_dinleyici(r#"{"status":"online","service":"PEMF-Vet","launcherNonce":"toplanmis-nonce"}"#);
        let kok = tempfile::tempdir().unwrap();
        std::fs::write(kok.path().join("backend.sahiplik"), "kullaniciya-ozel-sir").unwrap();
        std::fs::write(kok.path().join("backend.port"), sahte.to_string()).unwrap();
        let (varsayilan, _sayac) = sayan_yabanci_servis();
        assert_eq!(detect_running_backend_with(kok.path(), varsayilan), None, "sırsız PEMF imzası (bayat backend.port) SAHİPLENİLDİ");
        assert_eq!(session_target_port_with(None, kok.path(), varsayilan), None, "sırsız PEMF imzasına (bayat backend.port) JETON devredilirdi");
        // Port dosyası yok / ölü → varsayılan portu kapan sırsız dinleyici.
        let bos = tempfile::tempdir().unwrap();
        std::fs::write(bos.path().join("backend.sahiplik"), "kullaniciya-ozel-sir").unwrap();
        assert_eq!(detect_running_backend_with(bos.path(), sahte), None, "varsayılan portu kapan sırsız dinleyici SAHİPLENİLDİ");
        assert_eq!(session_target_port_with(None, bos.path(), sahte), None, "varsayılan portu kapan dinleyiciye JETON devredilirdi");
    }

    const KANIT_SIRRI: &str = "kullaniciya-ozel-sahiplik-sirri";

    /// GI3 GB-A3: `launcherChallenge` meydan okumasına `HMAC(sır, "<meydan>:<port>")` dönen dinleyici (gerçek backend'in sözleşmesi —
    /// system_router `_sahiplik_kaniti`). `yalan_port`: kanıtı BAŞKA portla üretir (aktarma — gerçek backend kendi portunu imzalar).
    fn kanitli_dinleyici(sir: &'static str, yalan_port: Option<u16>) -> u16 {
        use std::io::Read;
        let l = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in l.incoming() {
                let Ok(mut s) = stream else { continue };
                let mut buf = [0u8; 2048];
                let n = s.read(&mut buf).unwrap_or(0);
                let istek = String::from_utf8_lossy(&buf[..n]).to_string();
                let meydan = istek
                    .lines()
                    .next()
                    .and_then(|l| l.split("launcherChallenge=").nth(1))
                    .map(|m| m.split([' ', '&']).next().unwrap_or("").to_string());
                let kanit = match meydan {
                    Some(m) => format!("\"{}\"", hmac_sha256_hex(sir.as_bytes(), format!("{m}:{}", yalan_port.unwrap_or(port)).as_bytes())),
                    None => "null".to_string(),
                };
                let govde = format!(r#"{{"status":"online","service":"PEMF-Vet","launcherNonce":"ham-nonce","launcherProof":{kanit}}}"#);
                let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}", govde.len());
            }
        });
        port
    }

    /// GI3 GB-A3 (karşıt): SIRRI kanıtlayan backend — kayıtlı portta da varsayılan portta da — sahiplenilir ve jeton ONA devredilir
    /// (çalışan backend'in yanına ikinci süreç açılmaz; DENETİM 2026-08-04 kuralı AYNEN). İzlenen (kendi başlattığımız) süreç yoklanmaz.
    #[test]
    fn KRITIK_GI3_GBA3_SIRRI_kanitlayan_backend_SAHIPLENILIR_jeton_ONA() {
        let gercek = kanitli_dinleyici(KANIT_SIRRI, None);
        let kok = tempfile::tempdir().unwrap();
        std::fs::write(kok.path().join(SAHIPLIK_DOSYASI), format!("  {KANIT_SIRRI}\r\n")).unwrap(); // kırpılır
        std::fs::write(kok.path().join("backend.port"), gercek.to_string()).unwrap();
        let (varsayilan, _s) = sayan_yabanci_servis();
        assert_eq!(detect_running_backend_with(kok.path(), varsayilan), Some(gercek), "sırrı kanıtlayan backend sahiplenilmedi (ikinci süreç açılırdı)");
        assert_eq!(session_target_port_with(None, kok.path(), varsayilan), Some(gercek));
        let bos = tempfile::tempdir().unwrap(); // port dosyası yok → varsayılan port
        std::fs::write(bos.path().join(SAHIPLIK_DOSYASI), KANIT_SIRRI).unwrap();
        assert_eq!(detect_running_backend_with(bos.path(), gercek), Some(gercek), "varsayılan porttaki kanıtlı backend sahiplenilmedi");
        assert_eq!(session_target_port_with(Some(4321), bos.path(), gercek), Some(4321), "izlenen süreç yeniden yoklandı");
    }

    /// GI3 GB-A3: AKTARMA (başka porttaki dinleyici meydan okumayı gerçek backend'e iletip kanıtı döner — port tutmaz), YANLIŞ sır ve
    /// sırsız kök (bu kullanıcı bu kökte hiç backend başlatmadı) → sahiplenme / jeton devri YOK.
    #[test]
    fn KRITIK_GI3_GBA3_aktarma_yanlis_sir_ve_SIRSIZ_kok_SAHIPLENILMEZ() {
        let gercek = kanitli_dinleyici(KANIT_SIRRI, None);
        let aktaran = kanitli_dinleyici(KANIT_SIRRI, Some(gercek));
        let yanlis = kanitli_dinleyici("baska-hesabin-sirri", None);
        let kok = tempfile::tempdir().unwrap();
        std::fs::write(kok.path().join(SAHIPLIK_DOSYASI), KANIT_SIRRI).unwrap();
        for (ad, p) in [("aktarma", aktaran), ("yanlış sır", yanlis)] {
            std::fs::write(kok.path().join("backend.port"), p.to_string()).unwrap();
            assert_eq!(detect_running_backend_with(kok.path(), p), None, "{ad}: sahiplenildi");
            assert_eq!(session_target_port_with(None, kok.path(), p), None, "{ad}: jeton devredilirdi");
        }
        let sirsiz = tempfile::tempdir().unwrap();
        std::fs::write(sirsiz.path().join("backend.port"), gercek.to_string()).unwrap();
        assert_eq!(detect_running_backend_with(sirsiz.path(), gercek), None, "sırsız kökte sahiplenildi");
        // Sır yokken BOŞ anahtarla kanıt üreten dinleyici de sahiplenilmez (boş sır = herkesin bildiği sır).
        let bos_sirli = kanitli_dinleyici("", None);
        std::fs::write(sirsiz.path().join("backend.port"), bos_sirli.to_string()).unwrap();
        assert_eq!(detect_running_backend_with(sirsiz.path(), bos_sirli), None, "sırsız kökte boş-anahtar kanıtı kabul edildi");
        std::fs::write(sirsiz.path().join(SAHIPLIK_DOSYASI), " \r\n").unwrap();
        assert_eq!(sahiplik_sirrini_oku(sirsiz.path()), None, "boş sır dosyası sır sayıldı");
        assert_eq!(detect_running_backend_with(sirsiz.path(), gercek), None, "boş sırla sahiplenildi");
    }

    /// GI3 GB-A3: HMAC-SHA256 RFC 4231 sınama vektörleri (1: kısa anahtar · 2: "Jefe" · 6: bloktan UZUN anahtar önce özetlenir).
    #[test]
    fn KRITIK_GI3_GBA3_hmac_sha256_RFC4231() {
        assert_eq!(hmac_sha256_hex(&[0x0b; 20], b"Hi There"), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
        assert_eq!(
            hmac_sha256_hex(b"Jefe", b"what do ya want for nothing?"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        assert_eq!(
            hmac_sha256_hex(&[0xaa; 131], b"Test Using Larger Than Block-Size Key - Hash Key First"),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
        // Sınır: TAM blok boyu (64) anahtar özetlenmez, 65 özetlenir (Python `hmac` ile aynı — backend kanıtı onunla üretir).
        assert_eq!(hmac_sha256_hex(&[1; 64], "blok boyu anahtar".as_bytes()), "44ab5545aa476365da57f1e9ee76720ce4c68aa1e0fa95b69987ab9ab945df82");
        assert_eq!(hmac_sha256_hex(&[1; 65], "blok boyu anahtar".as_bytes()), "4e766f485d1cec3fb7a63f38830931a3bfeb7246568930feac5c1862596dc2c8");
    }

    /// GI3 GB-A3: başlatmada TAZE sır üretilir, kullanıcıya özel köke yazılır ve çocuk ortamına AYNI değer konur; başlatma bunu paket
    /// kimliğinden SONRA, ortam çocuğa verilmeden ÖNCE yapar. Kök yazılamasa da ortam verilir (süreç izlenir).
    #[test]
    fn KRITIK_GI3_GBA3_baslatma_sirri_KOKE_ve_COCUGA_ayni_verir() {
        let kok = tempfile::tempdir().unwrap();
        let mut env = BTreeMap::new();
        env.insert("PEMF_X".to_string(), "1".to_string());
        let e1 = sahiplik_sirrini_hazirla(kok.path(), env.clone());
        let s1 = e1.get(install::ENV_SAHIPLIK_SIRRI).cloned().expect("çocuğa sır verilmedi");
        assert_eq!(s1.len(), 64);
        assert_eq!(e1.get("PEMF_X").map(String::as_str), Some("1"), "mevcut ortam bozuldu");
        assert_eq!(sahiplik_sirrini_oku(kok.path()).as_deref(), Some(s1.as_str()), "köke yazılan sır çocuğunkiyle aynı değil");
        let e2 = sahiplik_sirrini_hazirla(kok.path(), env.clone());
        assert_ne!(e2.get(install::ENV_SAHIPLIK_SIRRI), Some(&s1), "sır her başlatmada tazelenmiyor");
        let yazilamaz = kok.path().join("yok").join("alt");
        let e3 = sahiplik_sirrini_hazirla(&yazilamaz, env);
        assert!(e3.contains_key(install::ENV_SAHIPLIK_SIRRI) && !yazilamaz.join(SAHIPLIK_DOSYASI).exists());

        let src = include_str!("backend.rs").replace("\r\n", "\n");
        let g = &src[src.find("pub fn start_and_wait_kimlikli(").expect("kimlikli başlatma yok")..];
        let (u, h, d) = (
            g.find("let cocuk_env = install::paket_kimligini_uygula(cocuk_env, paket_kimligi);").expect("kimlik yok"),
            g.find("let cocuk_env = sahiplik_sirrini_hazirla(install_root, cocuk_env);").expect("başlatmada sahiplik sırrı HAZIRLANMIYOR"),
            g.find("for (k, v) in &cocuk_env").expect("ortam çocuğa verilmiyor"),
        );
        assert!(u < h && h < d, "sır paket kimliğinden önce ya da çocuğa verildikten sonra hazırlanıyor");
    }

    /// YC1c (CI fark kapsamı — GI3 GB-A3'ün `start_and_wait_kimlikli` satırı): GERÇEK başlatma yolu sahiplik sırrını kullanıcıya özel
    /// köke YAZAR (sonraki açılış ancak onunla sahiplenir) ve veri kökünü kaydeder; hazır olmayan süreç hatayla döner (izlenmez).
    /// Sahte backend = bu test ikilisinin KOPYASI (KP5 / CY1 sahte süreç deseni): `--port` bilinmeyen seçenek → hemen çıkar; gizli
    /// pencere (`gizli_komut`), gerçek backend / yasak port YOK — port bırakılmış geçici port (kimse dinlemiyor).
    #[test]
    fn KRITIK_YC1c_GBA3_GERCEK_baslatma_yolu_SIRRI_koke_yazar_hazir_olmayani_reddeder() {
        let kok = tempfile::tempdir().unwrap();
        let exe = install::backend_path(kok.path());
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        let port = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
        assert_eq!(sahiplik_sirrini_oku(kok.path()), None, "senaryo: sır baştan var");
        assert_eq!(install::veri_kokunu_oku(kok.path()), None, "senaryo: veri kökü kaydı baştan var");
        let err = start_and_wait(kok.path(), port, Duration::from_secs(1)).expect_err("hazır olmayan süreç kabul edildi");
        assert!(matches!(err, BackendError::Exited { .. } | BackendError::Timeout { .. }), "beklenmeyen hata: {err:?}");
        let sir = sahiplik_sirrini_oku(kok.path()).expect("başlatma sahiplik sırrını köke YAZMADI (sonraki açılış sahiplenemez)");
        assert_eq!(sir.len(), 64, "sır taze nonce değil");
        assert!(install::veri_kokunu_oku(kok.path()).is_some(), "başlatma veri kökünü kaydetmedi");
    }

    /// 2.4.5 #41: bekçinin başlatması süre dolmasını BEKLEMEZ — açılışta ölen süreç (`--port` bilinmeyen seçenek → hemen çıkar) çıkış koduyla
    /// döner, iptal edilen başlatma ilk yoklamadan önce bırakılır. İptalsiz yol eskisi gibi süreyi sonuna kadar kullanır.
    #[test]
    fn KRITIK_245_41_iptalli_baslatma_OLEN_sureci_ve_IPTALI_beklemez() {
        let kok = tempfile::tempdir().unwrap();
        let exe = install::backend_path(kok.path());
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        let port = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
        let bas = Instant::now();
        let e = crate::flow::restart_backend(kok.path(), port, &|| false).unwrap_err();
        assert!(matches!(e, crate::flow::FlowError::Backend(BackendError::Exited { .. })), "açılışta ölen süreç bildirilmedi: {e:?}");
        let e = start_and_wait_iptalli(kok.path(), port, Duration::from_secs(180), None, Some(&|| true)).unwrap_err();
        assert!(matches!(e, BackendError::Exited { .. } | BackendError::Timeout { .. }), "{e:?}");
        assert!(bas.elapsed() < Duration::from_secs(90), "süre dolana dek beklendi");
        let mut soruldu = 0;
        assert!(!wait_for_health_while(port, Duration::from_secs(60), None, &mut || {
            soruldu += 1;
            soruldu < 2
        }));
        assert_eq!(soruldu, 2, "her yoklamadan önce sorulmuyor");
        // Sağlık yanıtı gelince AYNI portta açılmış sayılır (sahte sağlık ucu ilk soruda açılır; süreç o anda henüz çıkmamıştır → birkaç deneme).
        let acildi = (0..20).find_map(|_| {
            let port = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
            let bir_kez = std::sync::Once::new();
            let ac = || {
                bir_kez.call_once(|| {
                    let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, port)).unwrap();
                    std::thread::spawn(move || {
                        let (mut c, _) = ln.accept().unwrap();
                        let _ = std::io::Read::read(&mut c, &mut [0u8; 1024]);
                        let _ = std::io::Write::write_all(&mut c, b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
                    });
                });
                false
            };
            crate::flow::restart_backend(kok.path(), port, &ac).ok().map(|(mut c, p)| (c.wait().is_ok(), p == port))
        });
        assert_eq!(acildi, Some((true, true)), "sağlıklı açılan süreç eski portuyla dönmedi");
    }

    /// YC1c (CI fark kapsamı — kanıtlı sahte backend'in meydan okumasız kolu): meydan okumasız kimlik yoklaması (`probe_pemf_backend`)
    /// GB-A3'lü backend'i PEMF olarak TANIR (kimlik ≠ sahiplik); meydan yoksa kanıt alanı `null` → sır kanıtı yerine geçmez.
    #[test]
    fn YC1c_GBA3_meydan_okumasiz_yoklama_kimligi_TANIR_kanit_NULL() {
        let p = kanitli_dinleyici(KANIT_SIRRI, None);
        assert!(probe_pemf_backend(p), "GB-A3'lü backend kimlik yoklamasında tanınmadı");
        let govde = ureq::get(&health_url(p)).timeout(Duration::from_secs(2)).call().unwrap().into_string().unwrap();
        let v: serde_json::Value = serde_json::from_str(&govde).unwrap();
        assert!(v.get("launcherProof").is_some_and(serde_json::Value::is_null), "meydan okumasız istekte kanıt üretildi: {govde}");
    }
}
