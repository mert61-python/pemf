//! Gerçek artefakt üzerinde uçtan uca doğrulama.
//!
//! Depoda `base-mac.zip` + `base-mac.sha256.txt` varsa (build_mac.sh çıktısı) çekirdeği
//! ONUN üzerinde koşar: manifest'ten gelen digest ile doğrulama, zip-slip korumalı açma
//! ve backend'in çalıştırma bitiyle çıkması. Artefakt yoksa test ATLANIR (CI'da opsiyonel).

use std::path::{Path, PathBuf};

use pemf_launcher_core::{backend, extract, install, platform, verify};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap()
}

#[test]
fn gercek_base_paketi_dogrulanir_ve_acilir() {
    // ⚠️ DENETİM 2026-08-04 (#100): bu test bir macOS PAKETİNİ açar; `base-mac.zip` içinde
    // GERÇEK sembolik linkler var (`_internal/*.dylib`, `_internal/Python`). Windows'ta symlink
    // ayrıcalık ister ve `extract` bunu bilerek reddeder → test, artefakt çalışma ağacında
    // durduğu SÜRECE bu makinede DAİMA kırmızıydı ("acma basarisiz: bu platformda sembolik link
    // desteklenmiyor"). Kalıcı kırmızı test, gerçek regresyonların da yok sayılmasına yol açar.
    // Testin kendi son satırı zaten `assert_eq!(platform::current(), MAC_ARM64)` diyor — yani
    // TASARIMI gereği yalnız macOS testi. Kapıyı en başa alıyoruz: başka platformda ATLANIR.
    if platform::current() != platform::MAC_ARM64 {
        eprintln!(
            "ATLANDI: base-mac.zip yalniz macOS'ta acilabilir (symlink); host={}",
            platform::current()
        );
        return;
    }
    let root = repo_root();
    let zip_path = root.join("base-mac.zip");
    let sha_path = root.join("base-mac.sha256.txt");
    if !zip_path.exists() || !sha_path.exists() {
        eprintln!("ATLANDI: base-mac.zip yok (once ./build_mac.sh)");
        return;
    }

    // build_mac.sh çıktısı: "<digest>  base-mac.zip"
    let sha_line = std::fs::read_to_string(&sha_path).unwrap();
    let expected = sha_line.split_whitespace().next().unwrap();

    // 1) Manifest'ten gelmiş gibi doğrula.
    verify::verify_file(&zip_path, expected).expect("gercek paketin SHA256'si uyusmadi");

    // 2) Bozuk digest REDDEDİLMELİ (doğrulamanın gerçekten çalıştığının kanıtı).
    let bad = "0".repeat(64);
    assert!(verify::verify_file(&zip_path, &bad).is_err(), "bozuk digest kabul edildi!");

    // 3) Zip-slip korumalı açma.
    let tmp = tempfile::tempdir().unwrap();
    let install_root = tmp.path();
    let runtime = install::runtime_dir(install_root);
    let n = extract::extract_zip(&zip_path, &runtime).expect("acma basarisiz");
    assert!(n > 3000, "beklenenden az dosya acildi: {n}");

    // 4) Backend ikilisi doğru yerde ve ÇALIŞTIRILABİLİR olmalı.
    let backend = install::backend_path(install_root);
    assert!(backend.exists(), "backend bulunamadi: {}", backend.display());
    assert!(extract::is_within(install_root, &backend), "backend kurulum kokunun disinda!");

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&backend).unwrap().permissions().mode();
        assert_eq!(mode & 0o111, 0o111, "calistirma biti yok — backend baslatilamazdi");
    }

    // 5) Bu platformun paketi olduğu teyidi.
    assert_eq!(platform::current(), platform::MAC_ARM64);
}

/// `tools/release/make_manifest.py` çıktısı launcher tarafından okunabiliyor mu?
///
/// Üreticiyle tüketici ayrı dillerde (Python / Rust) — şema sapması ancak gerçek
/// çıktı ayrıştırılarak yakalanır. `PEMF_MANIFEST_FILE` ile dosya verilir.
#[test]
fn uretilen_manifest_launcher_tarafindan_okunur() {
    // ⚠️ DENETİM 2026-08-04 (P2): `PEMF_MANIFEST_FILE` deponun HİÇBİR yerinde (workflow, script,
    // Makefile) set edilmiyor → bu test her koşuda ilk satırda dönüyor ve "ok" raporlanıyordu.
    // Yani üretici (make_manifest.py) / tüketici (Rust Manifest::parse) sapmasını yakalamak için
    // yazılmış test HİÇ ÇALIŞMAMIŞTI. Env verilmezse artık depodaki İZLENEN manifest'e düşüyoruz —
    // o dosya zaten make_manifest.py çıktısıdır, dolayısıyla sözleşmeyi gerçekten sınar.
    let path = std::env::var("PEMF_MANIFEST_FILE").unwrap_or_else(|_| {
        repo_root()
            .join("assets")
            .join("release")
            .join("manifest.json")
            .to_string_lossy()
            .into_owned()
    });
    let raw = std::fs::read_to_string(&path).expect("manifest okunamadi");
    let m = pemf_launcher_core::Manifest::parse(&raw).expect("uretilen manifest AYRISTIRILAMADI");

    assert_eq!(m.schema, 2, "make_manifest.py sema v2 yazmali");
    // ⚠️ SAHİP KARARI 2026-08-09 (Tier 1): eskiden ÜÇ platform da şart koşuluyordu. `mac-arm64`
    // ve `linux-x64` manifest'ten ÇIKARILDI — o platformlarda `layers` yoktu (rollout freni
    // çalışmıyordu) ve client self-update'i Windows'a özel, yani kurulan cihaz eski sürümde
    // KALICI olarak kilitleniyor ve bozuk bir yayın geri çekilemiyordu. Site zaten "Yakında"
    // diyordu. Geri getirilecekse: CI ile paketleri üret + `layers`/`rollout` ekle, sonra bu
    // iddiaları güncelle (bkz. manifest.rs::depodaki_gercek_manifest_ayristirilir).
    // ⚠️ 2026-09-11 DUZELTME — AYNI KOR NOKTA **YEDINCI** YERDE.
    // Burada `m.runtimes.contains_key(WIN_X64)` vardi: tek-parca kopyayi kurulabilirligin
    // TEK olcutu saniyordu. Monolit (`base.zip`) 1.9.48'de sahip karariyla KALICI olarak
    // yayindan cikarildi (yayin 1,55 GB -> ~210 MB); manifest artik yalniz `layers` tasiyor
    // -> DOGRU bir yayin bu iddiayi kiriyordu.
    // Ayni kok daha once ALTI yerde bulundu: launcher `platform_supported` (1.9.51),
    // `make_manifest`in "hicbir base paketi yok" kapisi, `test_manifest_consistency` sayaci,
    // `make_manifest`in TAZELIK kapisi, `flow.rs` uretim-manifesti testi, `manifest.rs`
    // depo-manifesti testi. Hepsi "tek-parca = kurulabilirligin TEK olcutu" saniyordu.
    // DOGRU OLCUT: bu platformda KURULABILIR bir sey olmali — `runtimes` YA DA `layers`.
    assert!(
        m.runtimes.contains_key(platform::WIN_X64) || m.layers.contains_key(platform::WIN_X64),
        "win-x64 icin NE `runtimes` NE `layers` var — Windows'ta hicbir kurulum yapilamaz"
    );
    for key in [platform::LINUX_X64, platform::MAC_ARM64] {
        assert!(!m.runtimes.contains_key(key),
            "{key} manifest'e geri girdi — o platformda rollout freni ve self-update YOK");
        // D5.60 (B-10.242): `layers` kanalı da kilitli (yalnız `runtimes` kilitliyken `layers.linux-x64` yeşil geçiyordu).
        assert!(!m.layers.contains_key(key),
            "{key} manifest'e `layers` kanalindan geri girdi — o platformda self-update YOK");
    }
    for p in ["home", "vet", "research"] {
        assert!(m.models.contains_key(p), "{p} profili eksik");
    }
    // Bu platformun paketi çözülebilmeli — tek-parça YA DA katman üzerinden.
    // ⚠️ `runtime_for_current_platform()` YALNIZ tek-parçayı çözer; monolit kalktığı için
    // tek başına kullanmak yukarıdakiyle aynı kör noktadır.
    match m.runtime_for_current_platform() {
        Ok(pkg) => assert!(pkg.url.starts_with("https://"), "beklenmeyen url: {}", pkg.url),
        Err(_) => {
            let l = m
                .layers_for_current_platform()
                .expect("ne tek-parca ne katman cozulebildi — bu platformda kurulum YAPILAMAZ");
            assert!(l.app.url.starts_with("https://"), "beklenmeyen app url: {}", l.app.url);
            assert!(l.deps.url.starts_with("https://"), "beklenmeyen deps url: {}", l.deps.url);
        }
    }

    // #100: digest karşılaştırması, diskteki dosyayla AYNI platformun paketi üzerinden yapılmalı.
    // Önceden MEVCUT platformun paketi alınıp `base-mac.zip`e karşı doğrulanıyordu — mac dışında
    // her zaman uyumsuz çıkardı (test yalnız PEMF_MANIFEST_FILE verilmediği için sessiz kalıyordu).
    // ⚠️ 2026-08-09: mac-arm64 manifest'ten çıkarıldığı için bu karşılaştırma ancak runtime
    // manifest'te DE varsa anlamlıdır. Diskte bayat bir `base-mac.zip` durabilir (eski yayından);
    // onun varlığı tek başına manifest'te mac girdisi olmasını GEREKTİRMEZ.
    let local = repo_root().join("base-mac.zip");
    if let (true, Some(mac)) = (local.exists(), m.runtimes.get(platform::MAC_ARM64)) {
        assert!(mac.url.ends_with("base-mac.zip"), "beklenmeyen mac url: {}", mac.url);
        verify::verify_file(&local, &mac.sha256)
            .expect("manifest digest'i gercek base-mac.zip ile UYUSMUYOR");
    }
}

/// UÇTAN UCA: çekirdek, kurduğu paketten GERÇEK backend'i başlatabiliyor mu?
///
/// `PEMF_LAUNCHER_E2E=1` ile açılır — varsayılan olarak koşmaz çünkü (a) ~2 dk sürer,
/// (b) backend açılışta cihaz kaydını BULUT'a yazar. Veri dizini BİLEREK varsayılanda
/// bırakılır: geçici bir dizin verilseydi her koşuda YENİ device_id üretilip üretim
/// Supabase'ine çöp cihaz kaydı düşerdi.
#[test]
fn gercek_backend_baslatilir_ve_health_doner() {
    if std::env::var("PEMF_LAUNCHER_E2E").as_deref() != Ok("1") {
        eprintln!("ATLANDI: PEMF_LAUNCHER_E2E=1 ile calistirin");
        return;
    }
    // #100: mac paketi + mac ikilisi — başka platformda açılamaz, çalıştırılamaz.
    if platform::current() != platform::MAC_ARM64 {
        eprintln!("ATLANDI: base-mac.zip E2E'si yalniz macOS'ta kosar");
        return;
    }
    let root = repo_root();
    let zip_path = root.join("base-mac.zip");
    if !zip_path.exists() {
        eprintln!("ATLANDI: base-mac.zip yok");
        return;
    }

    let tmp = tempfile::tempdir().unwrap();
    let install_root = tmp.path();
    extract::extract_zip(&zip_path, &install::runtime_dir(install_root)).unwrap();

    let port = backend::find_free_port(48100, 50).unwrap();
    let mut child = backend::start_and_wait(install_root, port, std::time::Duration::from_secs(120))
        .expect("backend hazir olmadi");

    // Hazırsa web arayüzü de servis edilmeli (frontend/dist paketlenmiş olmalı).
    let body = ureq::get(&backend::app_url(port)).call().unwrap();
    assert_eq!(body.status(), 200);

    let raw = ureq::get(&backend::health_url(port)).call().unwrap().into_string().unwrap();
    let health: serde_json::Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(health["status"], "online");
    // Medikal veri kapısı: at-rest şifreleme AÇIK olmadan kurulum geçerli sayılmaz.
    assert_eq!(health["atRestEncrypted"], true, "at-rest sifreleme KAPALI");

    let _ = child.kill();
    let _ = child.wait();
}
