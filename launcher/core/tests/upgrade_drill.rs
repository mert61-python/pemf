//! GERÇEK-PAKET YÜKSELTME + GERİ ALMA TATBİKATI (2026-08-09 denetimi, Tier 3).
//!
//! ARIZA: atomik kurulum ve sağlık-kapılı geri alma yolu YALNIZ 70/900 BAYTLIK sentetik zip'lerle
//! test edilmişti. O boyutta sınanan bir yol, gerçek paketin ürettiği durumları hiç görmez:
//!   • yüzlerce dosyalı iç içe ağaç (`PEMF_Backend/_internal/...`),
//!   • yeni sürümde KALDIRILAN dosyalar (eski `.pyd`, eski web bundle parçaları),
//!   • app katmanının sınır dosyası (`_app_roots.json`) ve ona dayanan geri alma,
//!   • deps yenilendiğinde tam ağaç takası (`runtime` → `runtime.old`).
//! Yani "geri alma çalışıyor" güvencesi ölçülmemişti.
//!
//! BU TATBİKAT: gerçekçi ŞEKİLDE (yüzlerce dosya, MB mertebesi, doğru ağaç düzeni) v1 kurar,
//! v2'ye yükseltir, sağlık kapısı DÜŞMÜŞ gibi geri alır ve **v1'in dosya dosya aynı** döndüğünü
//! doğrular. Ağ yok: paketler önbelleğe doğru adla+sha ile yerleştirilir (`ensure_package`
//! önbellekteki doğru-sha dosyayı indirmeden kullanır).
//!
//! ⚠️ Gerçek 1,19 GB'lık `base-deps.zip` bilinçli olarak kullanılmaz: CI'da dakikalar sürer ve
//! kırılganlaşır. Kritik olan BOYUT değil ŞEKİL'dir — ağaç düzeni, dosya sayısı, kaldırılan
//! dosyalar ve sınır dosyası. Boyuta bağlı yol (indirme/Range/yeniden deneme) `net` testlerinde.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use pemf_launcher_core::{flow, install, platform};

// ── yardımcılar ─────────────────────────────────────────────────────────────

fn sha_hex(bayt: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(bayt);
    format!("{:x}", h.finalize())
}

/// Girdi haritasından zip üret (deterministik sıra; sınır dosyası EN SONDA — `make_base_zip` de öyle yazar).
fn zip_uret(girdiler: &BTreeMap<String, Vec<u8>>) -> Vec<u8> {
    let mut tampon = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut tampon);
        let ayar: zip::write::SimpleFileOptions =
            zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let sinir = "PEMF_Backend/_app_roots.json";
        for (ad, veri) in girdiler.iter().filter(|(ad, _)| *ad != sinir).chain(girdiler.get_key_value(sinir)) {
            z.start_file(ad.clone(), ayar).unwrap();
            z.write_all(veri).unwrap();
        }
        z.finish().unwrap();
    }
    tampon.into_inner()
}

/// ⚠️ ÜRETİMDEKİ app-katmanı SINIRI — `tools/build/make_base_zip.py::APP_ROOTS` ile AYNI olmalı.
/// Tatbikat uydurma bir sınırla koşarsa gerçeği değil kendi kurgusunu doğrular (ilk yazımda tam
/// bu oldu: exe sınırın dışında bırakılmıştı ve testler yanlış sonuç verdi).
/// LN L10 · D4.29: liste üretimle BİREBİR (iki yönlü kapı `tatbikat_sinirlari_URETIMLE_ayni`) — eskiden yalnız 5 kök vardı ve kapı
/// tek yönlüydü: provizyon / deploy / i18n / frontend_version / betikler üretimde app'teyken tatbikat onları DEPS sanıyordu.
const APP_ROOTS: &[&str] = &[
    "PEMF_Backend/PEMF_Backend.exe",
    "PEMF_Backend/_internal/ai_hub",
    // C0 · Y1 uyum yayını ileri kökü (PLAN-C §b 5b) — bkz. `ileri_kok_Y2den_GERI_ALINAN_kurulumda_bayat_pemf_ai_TEMIZLENIR`.
    "PEMF_Backend/_internal/pemf_ai",
    "PEMF_Backend/_internal/frontend",
    // DI2 (istem 98): dijital ikiz '/ikiz' (APP katmanı; pakette yoksa başlatıcı atlar).
    "PEMF_Backend/_internal/ikiz",
    "PEMF_Backend/_internal/dema-simulator",
    "PEMF_Backend/_internal/VERSION",
    "PEMF_Backend/_internal/data/cloud_mqtt_provision.json",
    "PEMF_Backend/_internal/deploy",
    "PEMF_Backend/_internal/frontend_version.json",
    "PEMF_Backend/_internal/i18n",
    // Y809 (2.4.5): kart yazılımı uyum kuralı + imajı (APP katmanı).
    "PEMF_Backend/_internal/board_firmware",
    "PEMF_Backend/THIRD_PARTY_LICENSES.md",
    "PEMF_Backend/licenses",
    "PEMF_Backend/_app_roots.json",
    "PEMF_Backend/setup_services.ps1",
    "PEMF_Backend/start_hotspot.ps1",
    "PEMF_Backend/install_hotspot_task.ps1",
    "PEMF_Backend/pemf_footprint.ps1",
    "PEMF_Backend/pemf_teardown.ps1",
    "PEMF_Backend/pemf_uninstall_all.ps1",
];

fn app_roots_json() -> Vec<u8> {
    let liste: Vec<String> = APP_ROOTS
        .iter()
        .map(|r| {
            // exe adı platforma göre değişir; sınır dosyası diskteki gerçek adı taşımalı.
            if *r == "PEMF_Backend/PEMF_Backend.exe" {
                format!("PEMF_Backend/{}", platform::backend_exe_name())
            } else {
                r.to_string()
            }
        })
        .collect();
    format!(r#"{{"roots":{}}}"#, serde_json::to_string(&liste).unwrap()).into_bytes()
}

/// deps katmanı: ağır, seyrek değişen ağaç (yüzlerce dosya).
fn deps_agaci(surum: &str) -> BTreeMap<String, Vec<u8>> {
    let mut m = BTreeMap::new();
    for i in 0..300 {
        m.insert(
            format!("PEMF_Backend/_internal/paket{}/modul{}.pyd", i % 12, i),
            format!("deps {surum} modul {i} {}", "x".repeat(2048)).into_bytes(),
        );
    }
    m.insert(
        "PEMF_Backend/_internal/torch/lib/torch_cpu.dll".into(),
        format!("ağır ikili {surum} {}", "y".repeat(64 * 1024)).into_bytes(),
    );
    m
}

/// app katmanı: her sürümde değişen ince katman + SINIR dosyası.
///
/// `fazla` = yalnız bu sürümde bulunan dosyalar (bir sonraki sürümde KALDIRILMIŞ olacak) —
/// `_app_roots.json` sınırı olmadan bunlar diskte yaşamaya devam ederdi.
fn app_agaci(surum: &str, fazla: usize, exe_var: bool) -> BTreeMap<String, Vec<u8>> {
    let mut m = BTreeMap::new();
    if exe_var {
        m.insert(
            format!("PEMF_Backend/{}", platform::backend_exe_name()),
            format!("EXE {surum}").into_bytes(),
        );
    }
    m.insert("PEMF_Backend/_app_roots.json".into(), app_roots_json());
    m.insert(
        "PEMF_Backend/_internal/VERSION".into(),
        surum.as_bytes().to_vec(),
    );
    m.insert(
        "PEMF_Backend/_internal/frontend/dist/index.html".into(),
        format!("<html>{surum}</html>").into_bytes(),
    );
    for i in 0..60 {
        m.insert(
            format!("PEMF_Backend/_internal/ai_hub/model{}.onnx", i),
            format!("app {surum} model {i} {}", "z".repeat(1024)).into_bytes(),
        );
    }
    for i in 0..fazla {
        m.insert(
            format!("PEMF_Backend/_internal/frontend/dist/eski_parca_{}.js", i),
            format!("yalniz {surum} {}", "q".repeat(512)).into_bytes(),
        );
    }
    m
}

struct Paket {
    bayt: Vec<u8>,
    sha: String,
    url: String,
}

impl Paket {
    fn yeni(bayt: Vec<u8>, ad: &str) -> Self {
        let sha = sha_hex(&bayt);
        Self { sha, url: format!("https://github.com/o/r/releases/download/v/{ad}"), bayt }
    }
    fn json(&self) -> String {
        format!(
            r#"{{ "url": "{}", "sha256": "{}", "size": {} }}"#,
            self.url,
            self.sha,
            self.bayt.len()
        )
    }
    /// Paketi önbelleğe doğru adla koy → `ensure_package` ağa ÇIKMAZ.
    fn onbellege_koy(&self, install_root: &Path, etiket: &str) {
        let cache = install::cache_dir(install_root);
        fs::create_dir_all(&cache).unwrap();
        let pkg = pemf_launcher_core::Package {
            url: self.url.clone(),
            sha256: self.sha.clone(),
            size: self.bayt.len() as u64,
            kind: "zip".into(),
        };
        fs::write(flow::cache_path_for(&pkg, &cache, etiket), &self.bayt).unwrap();
    }
}

fn manifest(deps: &Paket, app: &Paket) -> String {
    format!(
        r#"{{ "schema": 2, "version": "9.9.9",
              "layers": {{ "{}": {{ "deps": {}, "app": {} }} }},
              "models": {{}} }}"#,
        platform::current(),
        deps.json(),
        app.json()
    )
}

/// Ağacın dosya→sha haritası (karşılaştırma için).
///
/// ⚠️ `_app_yedek` HARİÇ: geri alma yedeği `runtime/` İÇİNDE tutulur (bilinçli — aynı birimde
/// rename metadata işlemidir, 1,2 GB kopyalamaya gerek kalmaz). Yedeği saymak "yükseltme
/// yapıldı mı?" sorusunu yanıltır: taşınan eski dosyalar hâlâ ağaçta görünür. Bu, tatbikatın
/// ilk sürümünde yanlış bir "bayat dosya sızıntısı" alarmı üretti.
fn agac_parmak_izi(kok: &Path) -> BTreeMap<String, String> {
    fn gez(kok: &Path, p: &Path, out: &mut BTreeMap<String, String>) {
        for g in fs::read_dir(p).unwrap().flatten() {
            let yol = g.path();
            if yol.file_name().is_some_and(|n| n == "_app_yedek") {
                continue;
            }
            if yol.is_dir() {
                gez(kok, &yol, out);
            } else {
                let bagil = yol.strip_prefix(kok).unwrap().to_string_lossy().replace('\\', "/");
                out.insert(bagil, sha_hex(&fs::read(&yol).unwrap()));
            }
        }
    }
    let mut m = BTreeMap::new();
    if kok.is_dir() {
        gez(kok, kok, &mut m);
    }
    m
}

fn sessiz() -> impl FnMut(flow::Progress) {
    |_p| {}
}

fn devam() -> impl Fn() -> pemf_launcher_core::net::Control {
    || pemf_launcher_core::net::Control::Continue
}

/// v1'i kur (KURULUM akışı — `update_installed` yalnız KURULU cihazda çalışır: `pending_updates`
/// backend exe yoksa "güncelleme yok" der ve bu bilinçlidir; ilk kurulum ayrı yoldur).
fn v1_kur(kok: &Path) -> (Paket, Paket) {
    let deps1 = Paket::yeni(zip_uret(&deps_agaci("v1")), "base-deps.zip");
    let app1 = Paket::yeni(zip_uret(&app_agaci("v1", 8, true)), "base-app.zip");
    deps1.onbellege_koy(kok, "deps");
    app1.onbellege_koy(kok, "app");

    let m = manifest(&deps1, &app1);
    flow::install_profiles(&m, &[], kok, &mut sessiz(), &devam()).unwrap();
    assert!(
        install::backend_path(kok).exists(),
        "v1 kurulmadi (backend exe yok)"
    );
    (deps1, app1)
}

// ═══════════════════════════════════════════════════════════════════════════
// TATBİKAT 1 — app katmanı yükseltmesi, sağlık kapısı DÜŞTÜ → geri alma
// ═══════════════════════════════════════════════════════════════════════════

#[test]
fn KRITIK_app_yukseltmesi_geri_alininca_v1_BIREBIR_doner() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, _app1) = v1_kur(kok);

    let rt = install::runtime_dir(kok);
    let v1_izi = agac_parmak_izi(&rt);
    assert!(v1_izi.len() > 350, "gercekci agac kurulmadi: {} dosya", v1_izi.len());

    // v2: app değişti, deps AYNI. `fazla=0` → v1'in 8 ekstra dosyası KALDIRILMIŞ olacak.
    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 0, true)), "base-app.zip");
    app2.onbellege_koy(kok, "app");
    let m2 = manifest(&deps1, &app2);

    let geri = flow::update_installed(&m2, kok, &mut sessiz(), &devam()).unwrap();
    assert!(geri.app_yedegi && !geri.tam_takas, "app-yolu beklenirken: {geri:?}");

    // Yükseltme gerçekten oldu mu? (v1'in kaldırılan dosyaları gitmiş olmalı)
    let v2_izi = agac_parmak_izi(&rt);
    assert!(
        !v2_izi.keys().any(|k| k.contains("eski_parca_")),
        "yeni surumde KALDIRILAN dosyalar diskte kaldi — bayat dosya sizintisi"
    );
    assert_ne!(v1_izi, v2_izi, "yukseltme hicbir sey degistirmedi");

    // SAĞLIK KAPISI DÜŞTÜ → geri al.
    flow::guncellemeyi_geri_al(kok, &geri).unwrap();

    let geri_izi = agac_parmak_izi(&rt);
    assert_eq!(
        geri_izi, v1_izi,
        "geri alma v1'i BIREBIR getirmedi — fark: {:?}",
        geri_izi
            .iter()
            .filter(|(k, v)| v1_izi.get(*k) != Some(*v))
            .map(|(k, _)| k.clone())
            .collect::<Vec<_>>()
    );
    // Yedek diskte kalırsa app katmanı iki kez yer kaplar ve bir sonraki güncellemede
    // "eski sürüm" olarak yanlış sınır okunabilir.
    assert!(
        !install::app_backup_dir(kok).exists(),
        "geri almadan sonra `_app_yedek` diskte kaldi"
    );
}

/// R3-1 (2.4.4 → 2.4.5 provasında ölçüldü): yeni sürümle İLK KEZ gelen kök (`board_firmware`) geri almada yerinde kalıyordu. Karşıt aynı
/// kurulumda: bağımlılık katmanından uygulama katmanına geçen klasör de yeni listededir ve eskisinde yoktur, ama takastan önce diskteydi;
/// silinirse dönülen sürüm o dosyasız kalır.
/// İki yol da ölçülür: sağlık kapısı düştü · açma yarıda kesildi (canlı ağaçta yeni sınır dosyası henüz yokken).
#[test]
fn KRITIK_yeni_surumle_gelen_kok_geri_almada_KALMAZ_katman_degistiren_klasor_KALIR() {
    const YENI: &str = "PEMF_Backend/_internal/board_firmware";
    const TASINAN: &str = "PEMF_Backend/_internal/paket3";
    for yarida in [false, true] {
        let d = tempfile::tempdir().unwrap();
        let kok = d.path();
        let (deps1, _app1) = v1_kur(kok);
        let eski: Vec<&str> = APP_ROOTS.iter().copied().filter(|r| *r != YENI).collect();
        fs::write(install::app_roots_path(kok), format!(r#"{{"roots":{}}}"#, serde_json::to_string(&eski).unwrap())).unwrap();
        let rt = install::runtime_dir(kok);
        let v1_izi = agac_parmak_izi(&rt);
        assert!(v1_izi.keys().any(|k| k.starts_with(TASINAN)) && !v1_izi.keys().any(|k| k.starts_with(YENI)), "aparat");

        let mut agac = app_agaci("v2", 0, true);
        agac.insert(format!("{YENI}/imaj/kart.bin"), vec![7; 4096]);
        agac.insert(format!("{YENI}/uyum.json"), b"{}".to_vec());
        let yeni: Vec<&str> = APP_ROOTS.iter().copied().chain([TASINAN]).collect();
        agac.insert("PEMF_Backend/_app_roots.json".into(), format!(r#"{{"roots":{}}}"#, serde_json::to_string(&yeni).unwrap()).into_bytes());
        let app2 = Paket::yeni(zip_uret(&agac), "base-app.zip");
        app2.onbellege_koy(kok, "app");
        let gorulen = std::cell::Cell::new(false);
        let kes = || {
            gorulen.set(gorulen.get() || rt.join(YENI).join("imaj/kart.bin").is_file());
            if yarida && gorulen.get() { pemf_launcher_core::net::Control::Cancel } else { pemf_launcher_core::net::Control::Continue }
        };
        let sonuc = flow::update_installed(&manifest(&deps1, &app2), kok, &mut sessiz(), &kes);
        assert!(gorulen.get(), "aparat: yeni klasör hiç açılmadı");
        if yarida {
            sonuc.expect_err("iptal edilen güncelleme başarılı döndü");
        } else {
            let geri = sonuc.unwrap();
            assert!(geri.app_yedegi && rt.join(YENI).is_dir(), "v2 açılmadı: {geri:?}");
            flow::guncellemeyi_geri_al(kok, &geri).unwrap();
        }

        let geri_izi = agac_parmak_izi(&rt);
        let fazla: Vec<_> = geri_izi.keys().filter(|k| !v1_izi.contains_key(*k)).collect();
        assert_eq!(geri_izi, v1_izi, "yarida={yarida} fazla: {fazla:?}");
        assert!(!rt.join(YENI).exists(), "yarida={yarida}: boş klasör kaldı");
    }
}

#[test]
fn geri_alinan_guncelleme_KAYIT_birakmaz() {
    // Kayıt yazılırsa bir sonraki açılış bozuk sürümü "kurulu" sanar ve tekrar denemez.
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1) = v1_kur(kok);

    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 0, true)), "base-app.zip");
    app2.onbellege_koy(kok, "app");
    let geri = flow::update_installed(&manifest(&deps1, &app2), kok, &mut sessiz(), &devam()).unwrap();
    flow::guncellemeyi_geri_al(kok, &geri).unwrap();

    assert_eq!(
        install::read_installed_packages(kok).app,
        app1.sha,
        "geri alinmasina ragmen YENI app sha'si kayitli — sonraki acilis bozuk surumu 'guncel' sanar"
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// TATBİKAT 2 — deps yenilendi (TAM AĞAÇ TAKASI), sağlık düştü → geri alma
// ═══════════════════════════════════════════════════════════════════════════

#[test]
fn KRITIK_tam_takas_geri_alininca_v1_BIREBIR_doner() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    v1_kur(kok);

    let rt = install::runtime_dir(kok);
    let v1_izi = agac_parmak_izi(&rt);

    let deps2 = Paket::yeni(zip_uret(&deps_agaci("v2")), "base-deps.zip");
    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 0, true)), "base-app.zip");
    deps2.onbellege_koy(kok, "deps");
    app2.onbellege_koy(kok, "app");

    let geri = flow::update_installed(&manifest(&deps2, &app2), kok, &mut sessiz(), &devam()).unwrap();
    assert!(geri.tam_takas, "deps degistiginde TAM TAKAS beklenir: {geri:?}");
    assert!(install::runtime_old_dir(kok).is_dir(), "eski agac saklanmamis — geri donus yolu yok");
    assert_ne!(agac_parmak_izi(&rt), v1_izi);

    flow::guncellemeyi_geri_al(kok, &geri).unwrap();
    assert_eq!(agac_parmak_izi(&rt), v1_izi, "tam takas geri alinamadi");
}

#[test]
fn onaylanan_guncelleme_yedekleri_TEMIZLER() {
    // Yedekler kalırsa 1,2 GB'lık ağaç iki kez yer kaplar (LattePanda eMMC'de kurulum ölür).
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    v1_kur(kok);

    let deps2 = Paket::yeni(zip_uret(&deps_agaci("v2")), "base-deps.zip");
    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 0, true)), "base-app.zip");
    deps2.onbellege_koy(kok, "deps");
    app2.onbellege_koy(kok, "app");
    let geri = flow::update_installed(&manifest(&deps2, &app2), kok, &mut sessiz(), &devam()).unwrap();
    assert!(install::runtime_old_dir(kok).is_dir());

    flow::guncellemeyi_onayla(kok, &geri);
    assert!(!install::runtime_old_dir(kok).exists(), "onaydan sonra eski agac silinmedi");
    assert!(!install::app_backup_dir(kok).exists(), "onaydan sonra app yedegi silinmedi");
    assert_eq!(install::read_installed_packages(kok).deps, deps2.sha);
    assert_eq!(install::read_installed_packages(kok).app, app2.sha);
}

// ═══════════════════════════════════════════════════════════════════════════
// TATBİKAT 3 — KASTEN BOZUK katman: yapısal kapı tutuyor mu?
// ═══════════════════════════════════════════════════════════════════════════

#[test]
fn KRITIK_bozuk_app_katmani_kurulumu_BOZMAZ() {
    // Yeni app paketinde backend exe YOK (yayıncı hatası / yarım paket). Yapısal kapı bunu
    // yakalamalı ve eski sürüm ÇALIŞIR kalmalı — cihaz "exe'siz kurulum" ile ölmemeli.
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1) = v1_kur(kok);
    let rt = install::runtime_dir(kok);
    let v1_izi = agac_parmak_izi(&rt);

    let bozuk = Paket::yeni(zip_uret(&app_agaci("v2-BOZUK", 0, false)), "base-app.zip");
    bozuk.onbellege_koy(kok, "app");

    let sonuc = flow::update_installed(&manifest(&deps1, &bozuk), kok, &mut sessiz(), &devam());
    assert!(sonuc.is_err(), "exe'siz paket KABUL EDILDI — cihaz calismaz hale gelirdi");

    assert!(
        rt.join("PEMF_Backend").join(platform::backend_exe_name()).is_file(),
        "bozuk guncelleme sonrasi backend exe YOK — kurulum oldu"
    );
    assert_eq!(agac_parmak_izi(&rt), v1_izi, "bozuk guncelleme v1'i bozdu");
    assert_eq!(install::read_installed_packages(kok).app, app1.sha, "bozuk paketin sha'si kaydedildi");
}

#[test]
fn KRITIK_bozuk_deps_katmani_CALISAN_kuruluma_DOKUNMAZ() {
    // Tam takas yolunda yeni ağaç `runtime.new`de kurulur; bozuksa takas HİÇ yapılmamalı.
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (_deps1, _app1) = v1_kur(kok);
    let rt = install::runtime_dir(kok);
    let v1_izi = agac_parmak_izi(&rt);

    let deps2 = Paket::yeni(zip_uret(&deps_agaci("v2")), "base-deps.zip");
    let bozuk_app = Paket::yeni(zip_uret(&app_agaci("v2", 0, false)), "base-app.zip");
    deps2.onbellege_koy(kok, "deps");
    bozuk_app.onbellege_koy(kok, "app");

    let sonuc = flow::update_installed(&manifest(&deps2, &bozuk_app), kok, &mut sessiz(), &devam());
    assert!(sonuc.is_err(), "exe'siz yeni agac takas edildi");
    assert_eq!(agac_parmak_izi(&rt), v1_izi, "takas yapilmadi deniyor ama agac degismis");
    assert!(!install::runtime_new_dir(kok).exists(), "yarim `runtime.new` birakildi (disk sizintisi)");
}

// ═══════════════════════════════════════════════════════════════════════════
// TATBİKAT 4 — tatbikatın kendisi anlamlı mı?
// ═══════════════════════════════════════════════════════════════════════════

#[test]
fn tatbikat_GERCEKCI_olcekte_kosuyor() {
    // ⚠️ Bu testin var oluş sebebi: denetimin bulduğu arıza "yol yalnız 70/900 BAYTLIK zip'lerle
    // sınanmıştı" idi. Biri paketleri küçültürse tatbikat sessizce eski hâline döner.
    // Ölçüt SIKIŞTIRILMIŞ boyut DEĞİL (içerik tekrarlı olduğu için 60 KB'a iniyor); anlamlı olan
    // AÇILMIŞ hacim ve dosya sayısıdır — ağaç düzenini zorlayan şey odur.
    let deps = deps_agaci("v1");
    let app = app_agaci("v1", 8, true);
    let acik: usize = deps.values().chain(app.values()).map(|v| v.len()).sum();
    assert!(acik > 700_000, "acilmis hacim gercekci degil: {acik} bayt");
    assert!(deps.len() + app.len() > 350, "dosya sayisi az: {}", deps.len() + app.len());
    assert!(deps.keys().filter(|k| k.contains("/_internal/")).count() > 250, "agac duz kalmis");
}

/// Python satırından `#` yorumunu at (tırnak içi korunur).
fn py_yorumsuz(src: &str) -> String {
    src.lines()
        .map(|s| {
            let mut tirnak: Option<char> = None;
            for (i, c) in s.char_indices() {
                match (tirnak, c) {
                    (None, '\'' | '"') => tirnak = Some(c),
                    (Some(q), _) if c == q => tirnak = None,
                    (None, '#') => return &s[..i],
                    _ => {}
                }
            }
            s
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// `ad = [ … ]` listesinin dize öğeleri ve kapanıştan sonraki metin (yorum-soyulmuş kaynaktan).
fn py_liste<'a>(src: &'a str, ad: &str) -> (Vec<String>, &'a str, &'a str) {
    let (_, kalan) = src.split_once(&format!("\n{ad} = [")).unwrap_or_else(|| panic!("make_base_zip.py icinde `{ad} = [` yok"));
    let (blok, sonrasi) = kalan.split_once(']').unwrap_or_else(|| panic!("`{ad}` listesi kapanmamis"));
    let ogeler = blok
        .split(['\'', '"'])
        .enumerate()
        .filter(|(i, _)| i % 2 == 1)
        .map(|(_, s)| s.to_string())
        .collect();
    (ogeler, blok, sonrasi)
}

/// ⚠️ TATBİKATIN GERÇEKLE BAĞI. Sınır listesi ürünle ayrışırsa tatbikat kendi kurgusunu doğrular.
/// (İlk yazımda tam bu oldu: exe sınırın dışında bırakılmıştı ve iki test yanlış sonuç verdi.)
///
/// LN L10 · D4.29: İKİ YÖNLÜ küme eşitliği (eskiden yalnız tatbikat ⊆ üretim — üretime eklenen kökü tatbikat bilmiyordu),
/// YORUM-SOYULMUŞ (yoruma alınmış bir kök "var" sayılıyordu), `APP_ROOTS_FILE` sabiti ve `ADD_SCRIPTS` genişletmesi dahil; dosya
/// YOKSA PANİK (eskiden "atlaniyor" deyip yeşil dönüyordu — kör kapı).
#[test]
fn tatbikat_sinirlari_URETIMLE_ayni() {
    let py = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tools/build/make_base_zip.py");
    let src = py_yorumsuz(&fs::read_to_string(&py).unwrap_or_else(|e| panic!("make_base_zip.py okunamadi ({py:?}): {e}")));
    let (mut uretim, blok, sonrasi) = py_liste(&src, "APP_ROOTS");
    if blok.contains("APP_ROOTS_FILE") {
        let (_, k) = src.split_once("\nAPP_ROOTS_FILE = '").expect("APP_ROOTS_FILE tanimi yok");
        uretim.push(k.split_once('\'').expect("APP_ROOTS_FILE kapanmamis").0.to_string());
    }
    let ek = sonrasi.lines().next().unwrap_or("").trim();
    if !ek.is_empty() {
        assert_eq!(ek, "+ ['PEMF_Backend/' + s for s in ADD_SCRIPTS]", "APP_ROOTS ifadesi degisti — tatbikat siniri guncellenmeli");
        uretim.extend(py_liste(&src, "ADD_SCRIPTS").0.into_iter().map(|s| format!("PEMF_Backend/{s}")));
    }
    let uretim: std::collections::BTreeSet<String> = uretim.into_iter().collect();
    let tatbikat: std::collections::BTreeSet<String> = APP_ROOTS.iter().map(|s| s.to_string()).collect();
    let eksik: Vec<_> = uretim.difference(&tatbikat).collect();
    let fazla: Vec<_> = tatbikat.difference(&uretim).collect();
    assert!(eksik.is_empty() && fazla.is_empty(), "tatbikat APP_ROOTS uretimle AYNI degil — uretimde olup tatbikatta yok: {eksik:?} · tatbikatta olup uretimde yok: {fazla:?}");
    assert!(uretim.len() >= 9, "uretim listesi ayristirilamadi: {uretim:?}");
}

/// SÜRÜM DOSYASI APP KATMANINDA OLMALI — bu tatbikatın bulduğu gerçek kusur.
///
/// `_internal/VERSION` app kökleri arasında DEĞİLDİ → deps'e düşüyordu. Sıradan bir yayın yalnız
/// app katmanını yeniler (~71 MB); dolayısıyla sürüm dosyası aylarca TAZELENMEZDİ. Launcher'ın
/// `kurulu_surum()`u tam bu dosyayı okur ve GERİ ÇAĞIRMA (`min_supported_version`) ona bakar →
/// düzeltilmiş bir cihaz "destek dışı" sanılıp zorla güncellenebilir, ya da tersi.
#[test]
fn KRITIK_surum_dosyasi_APP_katmaninda_ve_app_guncellemesinde_TAZELENIR() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, _app1) = v1_kur(kok);
    assert_eq!(install::kurulu_surum(kok), "v1");

    // Yalnız app değişiyor (sıradan yayın senaryosu) — deps AYNI.
    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 0, true)), "base-app.zip");
    app2.onbellege_koy(kok, "app");
    let geri = flow::update_installed(&manifest(&deps1, &app2), kok, &mut sessiz(), &devam()).unwrap();
    assert!(geri.app_yedegi && !geri.tam_takas, "app-yolu beklenirken: {geri:?}");

    assert_eq!(
        install::kurulu_surum(kok),
        "v2",
        "app guncellemesi surum dosyasini TAZELEMEDI — geri cagirma yanlis surume bakar"
    );

    // Geri alınırsa sürüm de v1'e dönmeli (aksi hâlde cihaz kendini yanlış tanıtır).
    flow::guncellemeyi_geri_al(kok, &geri).unwrap();
    assert_eq!(install::kurulu_surum(kok), "v1", "geri alma surumu geri getirmedi");
}

#[test]
fn onbellek_yolu_AGA_CIKMADAN_calisiyor() {
    // Tatbikat ağa çıkarsa CI'da kırılgan olur ve "geri alma testi" bir ağ testine dönüşür.
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1) = v1_kur(kok);
    let cache = install::cache_dir(kok);
    for (p, etiket) in [(&deps1, "deps"), (&app1, "app")] {
        let pkg = pemf_launcher_core::Package {
            url: p.url.clone(),
            sha256: p.sha.clone(),
            size: p.bayt.len() as u64,
            kind: "zip".into(),
        };
        assert!(
            flow::paket_onbellekte_hazir(&pkg, &cache, etiket),
            "{etiket} onbellekte degil — test ag'a cikmis olabilir"
        );
    }
}

/// Yardımcı: derleyici uyarısını sustur (PathBuf yalnız imzalarda kullanılıyor).
#[allow(dead_code)]
fn _tip_kullanimi(_p: PathBuf) {}


// ───────────────────────────────────────────────────────────────────────────
// TATBİKAT 4 — takastan SONRA profil adımında İPTAL → geri alma ÇAĞRILMALI
// (denetim 2026-08-17, bulgu 19). Bu dal HİÇBİR testte koşmuyordu: yukarıdaki
// `manifest()` `"models": {}` kullanıyor, yani plana profil HİÇ girmiyordu.
// ───────────────────────────────────────────────────────────────────────────

/// `manifest()`in profil TAŞIYAN sürümü.
///
/// ⚠️ Mevcut `manifest()`in `"models": {}` olması bu bulgunun KÖR NOKTASIYDI: profil adımı
/// planda hiç yer almadığı için takas-sonrası erken çıkış dalı hiçbir tatbikatta yürütülmedi.
fn manifest_modelli(deps: &Paket, app: &Paket, profil: (&str, &Paket)) -> String {
    format!(
        r#"{{ "schema": 2, "version": "9.9.9",
              "layers": {{ "{}": {{ "deps": {}, "app": {} }} }},
              "models": {{ "{}": {} }} }}"#,
        platform::current(),
        deps.json(),
        app.json(),
        profil.0,
        profil.1.json()
    )
}

#[test]
#[allow(non_snake_case)]
fn KRITIK_profil_adiminda_IPTAL_v1e_GERI_DONER() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    v1_kur(kok);
    let v1_izi = agac_parmak_izi(&install::runtime_dir(kok));

    // v2 katmanları + bir profil paketi.
    let deps2 = Paket::yeni(zip_uret(&deps_agaci("v2")), "base-deps.zip");
    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 8, true)), "base-app.zip");
    let mut model = std::collections::BTreeMap::new();
    model.insert(
        "ai_models/ai_hub/em_kedi/x.onnx".to_string(),
        b"ONNX-v2".to_vec(),
    );
    let vet = Paket::yeni(zip_uret(&model), "vet.zip");
    deps2.onbellege_koy(kok, "deps");
    app2.onbellege_koy(kok, "app");
    vet.onbellege_koy(kok, "vet");

    // Profilin PLANA girmesi için iki ön koşul: kurulu olmalı VE bir sha kaydı olmalı.
    install::add_installed_profiles(kok, &["vet".to_string()]);
    install::record_model_sha(kok, "vet", &"0".repeat(64));

    let m2 = manifest_modelli(&deps2, &app2, ("vet", &vet));

    // ⚠️ ÖN KOŞUL KAPISI: plan boşsa test hiçbir şeyi ölçmemiş olur (yanlış-yeşil).
    let plan = flow::pending_updates(&m2, kok).unwrap();
    assert!(plan.deps && plan.app, "katman guncellemesi planlanmadi: {plan:?}");
    assert_eq!(plan.profiles, vec!["vet".to_string()], "profil plana girmedi: {plan:?}");

    // İptali TAM profil adımında tetikle + o anda canlı ağacın sürümünü OKU.
    let iptal = std::sync::atomic::AtomicBool::new(false);
    let gorulen = std::sync::Mutex::new(None::<String>);
    let mut on = |p: flow::Progress| {
        if let flow::Progress::Extracting { what } = &p {
            if what == "vet" {
                // ⚠️ YANLIŞ-YEŞİL KAPISI: testin GERÇEKTEN takas sonrası dala girdiğini kanıtlar.
                // Disk kapısı / ensure_package / app extract'ında düşen bir koşuda bu None kalır.
                let v = install::runtime_dir(kok)
                    .join("PEMF_Backend/_internal/VERSION");
                *gorulen.lock().unwrap() = fs::read_to_string(v).ok();
                iptal.store(true, std::sync::atomic::Ordering::SeqCst);
            }
        }
    };
    let control = || {
        if iptal.load(std::sync::atomic::Ordering::SeqCst) {
            pemf_launcher_core::net::Control::Cancel
        } else {
            pemf_launcher_core::net::Control::Continue
        }
    };

    let sonuc = flow::update_installed(&m2, kok, &mut on, &control);

    assert!(sonuc.is_err(), "iptal edilmis guncelleme BASARILI dondu: {sonuc:?}");
    assert_eq!(
        gorulen.lock().unwrap().as_deref().map(str::trim),
        Some("v2"),
        "profil adimina TAKAS SONRASI girilmedi → test yanlis dali olcuyor"
    );

    assert_eq!(
        agac_parmak_izi(&install::runtime_dir(kok)),
        v1_izi,
        "profil adiminda iptal sonrasi canli agac v1'e DONMEDI → dogrulanmamis surum saglik kapisi \
         ATLANARAK canlida kaldi (start_backend hic kosmadi) ve runtime.old bir sonraki turda \
         atomik_takas tarafindan TUKETILIR"
    );
    assert!(
        !install::runtime_old_dir(kok).exists(),
        "runtime.old temizlenmedi (~1,5 GB diskte kaldi)"
    );

    // ⚠️ KASITLI FAIL-SAFE: geri alınan güncelleme KAYIT BIRAKMAZ.
    assert_ne!(
        install::read_installed_packages(kok).deps,
        deps2.sha,
        "geri alinan guncelleme kayit YAZDI (kasitli fail-safe bozuldu)"
    );
}

// ───────────────────────────────────────────────────────────────────────────
// TATBİKAT 5 — GERİ ALMANIN KENDİSİ DÜŞERSE (2. tur denetimi [3.1], 2026-08-20).
// Tatbikat 4'ün düzeltmesi `let _ = guncellemeyi_geri_al(...)` ile hatayı YUTUYORDU:
// geri alma düşerse (kilitli dosya / AV / zehirli artık) çağırana yalnız profil
// hatası/iptal gider — UI "iptal edildi" derken cihaz DOĞRULANMAMIŞ yeni sürümde
// kalır ve runtime.old bir sonraki turda TÜKETİLİR (son-bilinen-çalışan yok olur).
// Alt-durum: tam_takas geri almasında rt→runtime.bozuk BAŞARILI olup eski→rt
// DÜŞERSE kurulum o oturum boyunca HİÇ runtime dizinsiz kalıyordu.
// ───────────────────────────────────────────────────────────────────────────

/// Tatbikat 4'ün kurulumunu paylaşan yardımcı: v1 kur, v2 katman + vet profili
/// önbelleğe koy, iptali TAM `vet` çıkarımında tetikleyen hook'ları döndür.
fn takas_sonrasi_iptal_kurulumu(
    kok: &Path,
) -> (
    String,
    std::sync::Arc<std::sync::atomic::AtomicBool>,
    std::sync::Arc<std::sync::Mutex<Option<fs::File>>>,
) {
    v1_kur(kok);
    let deps2 = Paket::yeni(zip_uret(&deps_agaci("v2")), "base-deps.zip");
    let app2 = Paket::yeni(zip_uret(&app_agaci("v2", 8, true)), "base-app.zip");
    let mut model = BTreeMap::new();
    model.insert("ai_models/ai_hub/em_kedi/x.onnx".to_string(), b"ONNX-v2".to_vec());
    let vet = Paket::yeni(zip_uret(&model), "vet.zip");
    deps2.onbellege_koy(kok, "deps");
    app2.onbellege_koy(kok, "app");
    vet.onbellege_koy(kok, "vet");
    install::add_installed_profiles(kok, &["vet".to_string()]);
    install::record_model_sha(kok, "vet", &"0".repeat(64));

    let m2 = manifest_modelli(&deps2, &app2, ("vet", &vet));
    let plan = flow::pending_updates(&m2, kok).unwrap();
    assert!(plan.deps && plan.app, "katman guncellemesi planlanmadi: {plan:?}");
    assert_eq!(plan.profiles, vec!["vet".to_string()], "profil plana girmedi: {plan:?}");

    (
        m2,
        std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
        std::sync::Arc::new(std::sync::Mutex::new(None)),
    )
}

#[test]
#[cfg(windows)]
#[allow(non_snake_case)]
fn KRITIK_geri_alma_DUSERSE_hata_yutulmaz_iptal_maskesi_takilmaz() {
    // Geri almayı DETERMİNİSTİK düşürme: runtime.old içinden bir dosyayı AÇIK tut (Windows,
    // içinde açık handle olan dizinin taşınmasını reddeder; üretimde karşılığı AV taraması /
    // kilitli model dosyası). rename(eski→rt) düşer → geri alma Err döner; eski davranış bu
    // Err'i YUTUP çağırana yalnız "açma iptal edildi" gösteriyordu.
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (m2, iptal, tutamac) = takas_sonrasi_iptal_kurulumu(kok);

    let iptal_c = iptal.clone();
    let tutamac_c = tutamac.clone();
    let kok_yol = kok.to_path_buf();
    let mut on = move |p: flow::Progress| {
        if let flow::Progress::Extracting { what } = &p {
            if what == "vet" {
                let f = fs::File::open(
                    install::runtime_old_dir(&kok_yol).join("PEMF_Backend/_internal/VERSION"),
                )
                .expect("runtime.old bekleniyordu (takas sonrasi dala girilmedi mi?)");
                *tutamac_c.lock().unwrap() = Some(f);
                iptal_c.store(true, std::sync::atomic::Ordering::SeqCst);
            }
        }
    };
    let control = || {
        if iptal.load(std::sync::atomic::Ordering::SeqCst) {
            pemf_launcher_core::net::Control::Cancel
        } else {
            pemf_launcher_core::net::Control::Continue
        }
    };

    let sonuc = flow::update_installed(&m2, kok, &mut on, &control);
    let hata = format!("{}", sonuc.err().expect("iptal edilen guncelleme basarili dondu"));
    assert!(
        hata.contains("GERİ ALINAMADI"), // INC-C-25: TR ileti düzgün Türkçe (rust.kurulum.guncellemeGeriAlinamadi)
        "geri alma DUSTU ama hata yutuldu — cagiran 'iptal edildi' sanir, cihaz dogrulanmamis \
         surumde kalir ve runtime.old sonraki turda tuketilir (bulgu [3.1]). Donen hata: {hata}"
    );
    // Gerçeklik: runtime.old duruyor (rename düştü, tüketilmedi) — 'Onar'/sonraki tur için dönüş
    // yolu yerinde. Canlı ağaç doğrulanmamış-yeni olarak geri kondu (alt-durum testi aşağıda).
    assert!(install::runtime_old_dir(kok).is_dir(), "runtime.old kaybolmus — 'Onar' icin donus yolu yok");
    drop(tutamac.lock().unwrap().take());
    let v = fs::read_to_string(install::runtime_dir(kok).join("PEMF_Backend/_internal/VERSION")).unwrap();
    assert_eq!(v.trim(), "v2");
}

#[test]
#[cfg(windows)]
#[allow(non_snake_case)]
fn KRITIK_geri_alma_duserken_canli_agac_DIZINSIZ_birakilmaz() {
    // Alt-durum: rt→runtime.bozuk BAŞARILI, eski→rt DÜŞTÜ (runtime.old içinde açık dosya
    // tutamacı — Windows, içinde açık handle olan dizinin taşınmasını reddeder; std zaten
    // FILE_SHARE_DELETE ile açar ama ATA dizin rename'i yine düşer). Eski davranış kurulumu
    // o oturum boyunca HİÇ runtime'sız bırakıyordu; doğru davranış doğrulanmamış-yeni'yi geri
    // koymak (çalışan-bilinmeyen > hiç yok) + hatayı yükseltmek.
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (m2, iptal, tutamac) = takas_sonrasi_iptal_kurulumu(kok);

    let iptal_c = iptal.clone();
    let tutamac_c = tutamac.clone();
    let kok_yol = kok.to_path_buf();
    let mut on = move |p: flow::Progress| {
        if let flow::Progress::Extracting { what } = &p {
            if what == "vet" {
                // TAKAS SONRASI an: runtime.old artık v1'i tutuyor — içinden bir dosyayı AÇIK tut.
                let f = fs::File::open(
                    install::runtime_old_dir(&kok_yol).join("PEMF_Backend/_internal/VERSION"),
                )
                .expect("runtime.old bekleniyordu (takas sonrasi dala girilmedi mi?)");
                *tutamac_c.lock().unwrap() = Some(f);
                iptal_c.store(true, std::sync::atomic::Ordering::SeqCst);
            }
        }
    };
    let control = || {
        if iptal.load(std::sync::atomic::Ordering::SeqCst) {
            pemf_launcher_core::net::Control::Cancel
        } else {
            pemf_launcher_core::net::Control::Continue
        }
    };

    let sonuc = flow::update_installed(&m2, kok, &mut on, &control);
    assert!(sonuc.is_err());
    assert!(
        install::runtime_dir(kok).is_dir(),
        "geri alma duserken canli agac DIZINSIZ birakildi — cihaz o oturumda hic acilamaz \
         (dogrulanmamis-yeni'yi geri koymak, hic agac birakmamaktan guvenlidir)"
    );
    drop(tutamac.lock().unwrap().take()); // tutamaci birak → dosya sistemi serbest
    let v = fs::read_to_string(install::runtime_dir(kok).join("PEMF_Backend/_internal/VERSION")).unwrap();
    assert_eq!(v.trim(), "v2", "geri konan agac beklenen (dogrulanmamis-yeni) icerik degil");
}

// ═══════════════════════════════════════════════════════════════════════════
// TATBİKAT DK (istem 61, Y315) — PROFİL DOSYA LİSTESİ + MODEL YETİMLERİ
// Model güncellemesi yeni zip'i ÜSTÜNE açıyordu: yeni sürümde KALKAN model dosyası hiç silinmiyordu (yetim birikir) ve profil
// kaldırma KEEP / DELETE kümesini zip'ten okuduğu için her profil zip'i KALICI tutuluyordu. Gerçek kurulum + güncelleme + kaldırma
// akışları (ağ yok; paketler önbellekte doğru ad + sha ile).
// ═══════════════════════════════════════════════════════════════════════════

/// Katmanlar + istenen profiller (tek parça) taşıyan manifest.
fn manifest_profiller(deps: &Paket, app: &Paket, profiller: &[(&str, &Paket)]) -> String {
    let modeller: Vec<String> = profiller.iter().map(|(ad, p)| format!(r#""{ad}": {}"#, p.json())).collect();
    format!(
        r#"{{ "schema": 2, "version": "9.9.9",
              "layers": {{ "{}": {{ "deps": {}, "app": {} }} }},
              "models": {{ {} }} }}"#,
        platform::current(),
        deps.json(),
        app.json(),
        modeller.join(", ")
    )
}

fn model_zip(girdiler: &[(&str, &str)], ad: &str) -> Paket {
    let m: BTreeMap<String, Vec<u8>> = girdiler.iter().map(|(y, v)| (y.to_string(), v.as_bytes().to_vec())).collect();
    Paket::yeni(zip_uret(&m), ad)
}

const VET_KALKAN: &str = "ai_models/vet_modelleri/kalkan_v1.onnx";
const VET_KALAN: &str = "ai_models/vet_modelleri/kalan.onnx";
const ORTAK: &str = "ai_models/ortak/yolo.pt";
const VET_YENI: &str = "ai_models/vet_modelleri/yeni_v2.onnx";
const LISTE_DISI: &str = "ai_models/vet_modelleri/kullanicinin.onnx";

/// v1 + vet (kalkan / kalan / ortak) + home (ortak / ev) kurulu; vet'in klasöründe kullanıcının bıraktığı liste dışı bir dosya.
fn dk_kurulum(kok: &Path) -> (Paket, Paket, Paket, Paket) {
    let (deps1, app1) = v1_kur(kok);
    let vet1 = model_zip(&[(VET_KALKAN, "KALKAN"), (VET_KALAN, "KALAN-v1"), (ORTAK, "ORTAK")], "vet.zip");
    let home1 = model_zip(&[(ORTAK, "ORTAK"), ("ai_models/ev/ev.onnx", "EV")], "home.zip");
    vet1.onbellege_koy(kok, "vet");
    home1.onbellege_koy(kok, "home");
    let m1 = manifest_profiller(&deps1, &app1, &[("vet", &vet1), ("home", &home1)]);
    flow::install_profiles(&m1, &["vet".into(), "home".into()], kok, &mut sessiz(), &devam()).unwrap();
    fs::write(kok.join(LISTE_DISI), b"KULLANICI").unwrap();
    (deps1, app1, vet1, home1)
}

fn liste_yollari(kok: &Path, profil: &str) -> Vec<String> {
    pemf_launcher_core::model_list::bilinen(kok, profil)
        .unwrap_or_else(|| panic!("{profil} listesi bilinmiyor"))
        .dosyalar
        .into_iter()
        .map(|g| g.yol)
        .collect()
}

/// (i) model güncellemesinde KALKAN dosya silinir · ORTAK dosya (başka profil) KALIR · liste DIŞI dosya KALIR · liste + sha yeni.
#[test]
#[allow(non_snake_case)]
fn KRITIK_DK2_model_guncellemesi_KALKAN_dosyayi_siler_ORTAK_ve_LISTE_DISI_kalir() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1, _vet1, home1) = dk_kurulum(kok);
    // Kurulum listeyi sha ile AYNI anda yazdı (madde 1).
    assert_eq!(liste_yollari(kok, "vet"), vec![ORTAK, VET_KALAN, VET_KALKAN]);
    assert_eq!(liste_yollari(kok, "home"), vec!["ai_models/ev/ev.onnx", ORTAK]);
    let vet1_boyut = fs::metadata(kok.join(VET_KALKAN)).unwrap().len();
    assert!(vet1_boyut > 0);

    let vet2 = model_zip(&[(VET_KALAN, "KALAN-v2"), (VET_YENI, "YENI")], "vet.zip"); // kalkan + ortak çıktı
    vet2.onbellege_koy(kok, "vet");
    let m2 = manifest_profiller(&deps1, &app1, &[("vet", &vet2), ("home", &home1)]);
    let plan = flow::pending_updates(&m2, kok).unwrap();
    assert_eq!(plan.profiles, vec!["vet".to_string()], "ÖN KOŞUL: vet plana girmedi: {plan:?}");
    flow::update_installed(&m2, kok, &mut sessiz(), &devam()).unwrap();

    assert!(!kok.join(VET_KALKAN).exists(), "yeni sürümde KALKAN model dosyası silinmedi (yetim)");
    assert!(kok.join(ORTAK).is_file(), "kurulu başka profilin (home) ORTAK dosyası silindi");
    assert!(kok.join(LISTE_DISI).is_file(), "liste DIŞI (kullanıcının) dosya silindi");
    assert_eq!(fs::read_to_string(kok.join(VET_KALAN)).unwrap(), "KALAN-v2");
    assert!(kok.join(VET_YENI).is_file());
    assert_eq!(liste_yollari(kok, "vet"), vec![VET_KALAN, VET_YENI], "yeni liste yazılmadı");
    let e = pemf_launcher_core::model_list::oku(kok).remove("vet").unwrap();
    assert!(e.onceki.is_empty(), "silinen yetimler aday listesinde kaldı: {:?}", e.onceki);
    assert_eq!(install::read_installed_packages(kok).models.get("vet"), Some(&vet2.sha), "sha kaydı yeni sürümü göstermiyor");
}

/// (ii) açılım YARIDA (iptal) → hiçbir şey silinmez, sha YAZILMAZ, liste "bilinmiyor"; adaylar korunur → sonraki deneme temizler.
#[test]
#[allow(non_snake_case)]
fn KRITIK_DK2_acilim_YARIDA_hicbir_sey_silinmez_sha_yazilmaz_sonraki_deneme_temizler() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1, _vet1, home1) = dk_kurulum(kok);
    let vet2 = model_zip(&[(VET_KALAN, "KALAN-v2"), (VET_YENI, "YENI")], "vet.zip");
    vet2.onbellege_koy(kok, "vet");
    let m2 = manifest_profiller(&deps1, &app1, &[("vet", &vet2), ("home", &home1)]);
    let iptal = std::sync::atomic::AtomicBool::new(false);
    let mut on = |p: flow::Progress| {
        if matches!(&p, flow::Progress::Extracting { what } if what == "vet") {
            iptal.store(true, std::sync::atomic::Ordering::SeqCst);
        }
    };
    let control = || {
        if iptal.load(std::sync::atomic::Ordering::SeqCst) {
            pemf_launcher_core::net::Control::Cancel
        } else {
            pemf_launcher_core::net::Control::Continue
        }
    };
    let r = flow::update_installed(&m2, kok, &mut on, &control);
    assert!(r.is_err() && iptal.load(std::sync::atomic::Ordering::SeqCst), "ÖN KOŞUL: açılım yarıda kesilmedi: {r:?}");
    assert!(kok.join(VET_KALKAN).is_file() && kok.join(ORTAK).is_file(), "yarım açılımda dosya SİLİNDİ");
    assert_eq!(install::read_installed_packages(kok).models.get("vet").map(String::as_str), Some(""), "yarım açılımda sha YAZILDI (C12)");
    assert!(pemf_launcher_core::model_list::bilinen(kok, "vet").is_none(), "yarım açılımda liste 'bilinen' kaldı");
    let e = pemf_launcher_core::model_list::oku(kok).remove("vet").unwrap();
    assert_eq!(e.onceki.len(), 3, "yetim adayları KAYBOLDU (sonraki deneme temizleyemez): {:?}", e.onceki);
    // Sonraki açılış (iptal yok) güncellemeyi yeniden dener → yetim artık silinir.
    flow::update_installed(&m2, kok, &mut sessiz(), &devam()).unwrap();
    assert!(!kok.join(VET_KALKAN).exists() && kok.join(ORTAK).is_file() && kok.join(LISTE_DISI).is_file());
    assert_eq!(install::read_installed_packages(kok).models.get("vet"), Some(&vet2.sha));
}

/// (iv) ZİPSİZ profil kaldırma listeden çalışır (ortak dosya kalır) · liste + zip YOK → REDDET, hiçbir şey silinmez.
#[test]
#[allow(non_snake_case)]
fn KRITIK_DK1_zipsiz_profil_kaldirma_LISTEDEN_calisir_liste_ve_zip_YOKSA_REDDEDER() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1, vet1, home1) = dk_kurulum(kok);
    let m1 = manifest_profiller(&deps1, &app1, &[("vet", &vet1), ("home", &home1)]);
    let man = pemf_launcher_core::Manifest::parse(&m1).unwrap();
    let cache = install::cache_dir(kok);
    for z in ["vet.zip", "home.zip"] {
        fs::remove_file(cache.join(z)).unwrap(); // saklama kuralı zip'leri sildi
    }
    // liste + zip YOK (eski kurulum gibi listeler kayıp) → REDDET, dokunma
    let listeler = pemf_launcher_core::model_list::yol(kok);
    let yedek = fs::read(&listeler).unwrap();
    fs::remove_file(&listeler).unwrap();
    let e = flow::remove_profiles(kok, &man, &["vet".into()], &mut sessiz()).unwrap_err();
    assert!(matches!(e, flow::FlowError::ProfilKaldirma(_)), "{e:?}");
    assert!(kok.join(VET_KALKAN).is_file() && install::read_installed_profiles(kok).contains(&"vet".to_string()), "red ama dosya / kayıt değişti");
    // liste VAR, zip yok → kaldırma listeden
    fs::write(&listeler, yedek).unwrap();
    let r = flow::remove_profiles(kok, &man, &["vet".into()], &mut sessiz()).unwrap();
    assert_eq!(r.installed, vec!["home".to_string()]);
    assert_eq!(r.kept_shared, 1, "ortak dosya sayılmadı");
    assert!(!kok.join(VET_KALKAN).exists() && !kok.join(VET_KALAN).exists(), "vet dosyaları silinmedi");
    assert!(kok.join(ORTAK).is_file(), "kalan profilin (home) ORTAK dosyası silindi");
    assert!(kok.join(LISTE_DISI).is_file(), "liste DIŞI dosya silindi");
    assert!(pemf_launcher_core::model_list::oku(kok).get("vet").is_none(), "kaldırılan profilin listesi kaldı");
}

/// (v) GÖÇ: listesi olmayan ESKİ kurulum + önbellekte sha'sı kayıtla tutan zip → liste zip'ten üretilir.
#[test]
#[allow(non_snake_case)]
fn KRITIK_DK1_GOC_liste_yok_zip_var_LISTE_URETILIR() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, app1, vet1, home1) = dk_kurulum(kok);
    let m1 = manifest_profiller(&deps1, &app1, &[("vet", &vet1), ("home", &home1)]);
    fs::remove_file(pemf_launcher_core::model_list::yol(kok)).unwrap(); // bu sürümden ÖNCEki kurulum
    assert!(pemf_launcher_core::model_list::bilinen(kok, "vet").is_none());
    assert_eq!(pemf_launcher_core::model_list::listeleri_gocla(&m1, kok), 2);
    assert_eq!(liste_yollari(kok, "vet"), vec![ORTAK, VET_KALAN, VET_KALKAN]);
    assert_eq!(liste_yollari(kok, "home"), vec!["ai_models/ev/ev.onnx", ORTAK]);
    // Göçten sonra model güncellemesi yetimi temizler (göç olmasaydı eski liste bilinmezdi).
    let vet2 = model_zip(&[(VET_KALAN, "KALAN-v2")], "vet.zip");
    vet2.onbellege_koy(kok, "vet");
    flow::update_installed(&manifest_profiller(&deps1, &app1, &[("vet", &vet2), ("home", &home1)]), kok, &mut sessiz(), &devam()).unwrap();
    assert!(!kok.join(VET_KALKAN).exists() && kok.join(ORTAK).is_file());
}

// ── Y791: her profil kendi ekranının BÜTÜN modellerini taşır → aynı dosya iki pakette de vardır (aynı yol, aynı bayt) ──────────
// Yollar gerçek paketlerden (`tools/build/make_model_zip.py::PROFILLER`).
const Y791_FANTOM: &str = "ai_models/ai_hub/odak/veri/kal_e6b7e5775c1ce306/model_FANTOM.onnx";
const Y791_KEDI: &str = "ai_models/ai_hub/odak/veri/kal_e6b7e5775c1ce306/model_KEDI_TV.onnx";
const Y791_ALAN: &str = "ai_models/ai_hub/odak/veri/alan_tablosu.npz";
const Y791_RETIK: &str = "ai_models/ai_hub/feline_reticulocytes/yolov8s.onnx";
const Y791_YUZ: &str = "ai_models/ai_hub/cat_landmark/yolo26m-pose.onnx";
const Y791_HASTALIK: &str = "ai_models/ai_hub/cat_disease/XGBoost.pkl";
const Y791_YALNIZ_HOME: &str = "ai_models/ai_hub/cat_disease/XGBoost.onnx";
const Y791_YALNIZ_RESEARCH: &str = "ai_models/ai_hub/inference_petri_dish/yolo11m-seg.onnx";

fn y791_paket(yollar: &[&str], ad: &str) -> Paket {
    let girdiler: Vec<(&str, &str)> = yollar.iter().map(|y| (*y, *y)).collect(); // içerik = yol → iki pakette aynı bayt
    model_zip(&girdiler, ad)
}
fn y791_vet_2_4_3() -> Paket {
    y791_paket(&[Y791_ALAN, Y791_FANTOM, Y791_KEDI], "vet.zip")
}
fn y791_vet_yeni() -> Paket {
    y791_paket(&[Y791_ALAN, Y791_KEDI, Y791_RETIK, Y791_YUZ, Y791_HASTALIK], "vet.zip")
}
fn y791_home() -> Paket {
    y791_paket(&[Y791_YUZ, Y791_HASTALIK, Y791_YALNIZ_HOME], "home.zip")
}
fn y791_research() -> Paket {
    y791_paket(&[Y791_ALAN, Y791_FANTOM, Y791_KEDI, Y791_RETIK, Y791_YALNIZ_RESEARCH], "research.zip")
}
/// v1 katmanları + verilen profiller kurulu; dönen manifest bu kurulumunkidir.
fn y791_kur(kok: &Path, profiller: &[(&str, &Paket)]) -> (Paket, Paket, String) {
    let (deps, app) = v1_kur(kok);
    for (ad, p) in profiller {
        p.onbellege_koy(kok, ad);
    }
    let m = manifest_profiller(&deps, &app, profiller);
    let adlar: Vec<String> = profiller.iter().map(|(ad, _)| ad.to_string()).collect();
    flow::install_profiles(&m, &adlar, kok, &mut sessiz(), &devam()).unwrap();
    (deps, app, m)
}
fn y791_var(kok: &Path, yollar: &[&str]) {
    for y in yollar {
        assert_eq!(fs::read_to_string(kok.join(y)).ok().as_deref(), Some(*y), "kurulu profilin kullandığı model dosyası yok / bozuk: {y}");
    }
}
fn y791_yok(kok: &Path, yollar: &[&str]) {
    for y in yollar {
        assert!(!kok.join(y).exists(), "hiçbir kurulu profilin kullanmadığı model dosyası diskte kaldı: {y}");
    }
}

/// 2.4.3 → 2.4.4: vet paketinden petri / fantom modelleri ÇIKAR. Araştırma da kuruluysa onlar araştırmanındır, SİLİNMEZ; sonra araştırma
/// kaldırılınca gider, hekim ekranının modelleri (retikülosit + kedi ODAK dahil) kalır.
#[test]
#[allow(non_snake_case)]
fn KRITIK_Y791_vet_guncellenince_ARASTIRMANIN_petri_fantom_modelleri_KALIR() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (vet1, vet2, arastirma) = (y791_vet_2_4_3(), y791_vet_yeni(), y791_research());
    let (deps, app, _) = y791_kur(kok, &[("vet", &vet1), ("research", &arastirma)]);
    vet2.onbellege_koy(kok, "vet");
    let m2 = manifest_profiller(&deps, &app, &[("vet", &vet2), ("research", &arastirma)]);
    let plan = flow::pending_updates(&m2, kok).unwrap();
    assert_eq!(plan.profiles, vec!["vet".to_string()], "ÖN KOŞUL: yalnız vet yenilenmeliydi: {plan:?}");
    flow::update_installed(&m2, kok, &mut sessiz(), &devam()).unwrap();
    y791_var(kok, &[Y791_FANTOM, Y791_YALNIZ_RESEARCH, Y791_ALAN, Y791_KEDI, Y791_RETIK, Y791_YUZ, Y791_HASTALIK]);

    let man = pemf_launcher_core::Manifest::parse(&m2).unwrap();
    flow::remove_profiles(kok, &man, &["research".into()], &mut sessiz()).unwrap();
    y791_var(kok, &[Y791_ALAN, Y791_KEDI, Y791_RETIK, Y791_YUZ, Y791_HASTALIK]);
    y791_yok(kok, &[Y791_FANTOM, Y791_YALNIZ_RESEARCH]);
}

/// İki profilin paketi AYNI güncellemede değişirse de (2.4.3'ten eski kurulum) ortak dosya hangi sırayla yenilenirse yenilensin kalır.
#[test]
#[allow(non_snake_case)]
fn KRITIK_Y791_vet_ve_arastirma_BIRLIKTE_guncellenince_ortak_modeller_KALIR() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (vet1, vet2, yeni) = (y791_vet_2_4_3(), y791_vet_yeni(), y791_research());
    let eski = y791_paket(&[Y791_ALAN, Y791_FANTOM, Y791_KEDI, Y791_YALNIZ_RESEARCH], "research.zip"); // retikülosit sonradan geldi
    let (deps, app, _) = y791_kur(kok, &[("vet", &vet1), ("research", &eski)]);
    vet2.onbellege_koy(kok, "vet");
    yeni.onbellege_koy(kok, "research");
    let m2 = manifest_profiller(&deps, &app, &[("vet", &vet2), ("research", &yeni)]);
    assert_eq!(flow::pending_updates(&m2, kok).unwrap().profiles.len(), 2, "ÖN KOŞUL: iki profil de yenilenmeliydi");
    flow::update_installed(&m2, kok, &mut sessiz(), &devam()).unwrap();
    y791_var(kok, &[Y791_FANTOM, Y791_YALNIZ_RESEARCH, Y791_ALAN, Y791_KEDI, Y791_RETIK, Y791_YUZ, Y791_HASTALIK]);
}

/// Yalnız vet kurulu: petri / fantom modellerini artık kimse okumaz → güncellemede yer açılır (137 MB).
#[test]
#[allow(non_snake_case)]
fn Y791_yalniz_vet_kuruluyken_guncelleme_petri_fantom_modellerini_TEMIZLER() {
    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (vet1, vet2) = (y791_vet_2_4_3(), y791_vet_yeni());
    let (deps, app, _) = y791_kur(kok, &[("vet", &vet1)]);
    y791_var(kok, &[Y791_FANTOM]);
    vet2.onbellege_koy(kok, "vet");
    flow::update_installed(&manifest_profiller(&deps, &app, &[("vet", &vet2)]), kok, &mut sessiz(), &devam()).unwrap();
    y791_var(kok, &[Y791_ALAN, Y791_KEDI, Y791_RETIK, Y791_YUZ, Y791_HASTALIK]);
    y791_yok(kok, &[Y791_FANTOM]);
}

/// vet + home kurulu: biri kaldırılınca ötekinin de kullandığı yüz / hastalık modelleri silinmez (iki yönde).
#[test]
#[allow(non_snake_case)]
fn KRITIK_Y791_vet_home_BIRI_kaldirilinca_ortak_modeller_KALIR() {
    for (kaldir, kalanlar, gidenler) in [
        ("home", &[Y791_YUZ, Y791_HASTALIK, Y791_ALAN, Y791_KEDI, Y791_RETIK][..], &[Y791_YALNIZ_HOME][..]),
        ("vet", &[Y791_YUZ, Y791_HASTALIK, Y791_YALNIZ_HOME][..], &[Y791_ALAN, Y791_KEDI, Y791_RETIK][..]),
    ] {
        let d = tempfile::tempdir().unwrap();
        let kok = d.path();
        let (vet, home) = (y791_vet_yeni(), y791_home());
        let (_deps, _app, m) = y791_kur(kok, &[("vet", &vet), ("home", &home)]);
        let man = pemf_launcher_core::Manifest::parse(&m).unwrap();
        let r = flow::remove_profiles(kok, &man, &[kaldir.into()], &mut sessiz()).unwrap();
        assert_eq!(r.kept_shared, 2, "{kaldir}: ortak dosya sayısı");
        y791_var(kok, kalanlar);
        y791_yok(kok, gidenler);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// C0 · Y1 UYUM YAYINI İLERİ KÖKÜ (Y366-8 · PLAN-C §b 5b)
// ═══════════════════════════════════════════════════════════════════════════

/// Y2 "ad alanı yayını": korumalı paket `_internal/ai_hub` → `_internal/pemf_ai` (eski kök sınırda MEZAR TAŞI). `bayat` = yalnız bu
/// sürümde bulunan bir modül (sonraki sürümde KALDIRILMIŞ olacak).
fn y2_app_agaci(surum: &str, bayat: bool) -> BTreeMap<String, Vec<u8>> {
    let mut m: BTreeMap<String, Vec<u8>> = app_agaci(surum, 0, true)
        .into_iter()
        .map(|(k, v)| (k.replace("/_internal/ai_hub/", "/_internal/pemf_ai/"), v))
        .collect();
    if bayat {
        m.insert("PEMF_Backend/_internal/pemf_ai/bayat_y2.pyd".into(), format!("yalniz {surum}").into_bytes());
    }
    m
}

/// Y1 kur → Y2'ye yükselt → sağlık DÜŞTÜ, geri al → Y3'e yükselt. `ileri_kok_var` = kurulu Y1 sınırında `_internal/pemf_ai` var mı
/// (yoksa: C0 öncesi 1.9.53 sınırı). Dönen: Y3 sonrası runtime ağacında Y2'nin bayat modülü KALDI mı.
fn y2_geri_alma_sonrasi_bayat_kalir_mi(kok: &Path, ileri_kok_var: bool) -> bool {
    let (deps1, _app1) = v1_kur(kok);
    let rt = install::runtime_dir(kok);
    if !ileri_kok_var {
        let eski: Vec<&str> = APP_ROOTS.iter().copied().filter(|r| !r.ends_with("/pemf_ai")).collect();
        fs::write(install::app_roots_path(kok), format!(r#"{{"roots":{}}}"#, serde_json::to_string(&eski).unwrap())).unwrap();
    }
    let app2 = Paket::yeni(zip_uret(&y2_app_agaci("y2", true)), "base-app.zip");
    app2.onbellege_koy(kok, "app");
    let geri = flow::update_installed(&manifest(&deps1, &app2), kok, &mut sessiz(), &devam()).unwrap();
    assert!(geri.app_yedegi && !geri.tam_takas, "app-yolu beklenirken: {geri:?}");
    assert!(rt.join("PEMF_Backend/_internal/pemf_ai/bayat_y2.pyd").is_file(), "Y2 açılmadı");
    flow::guncellemeyi_geri_al(kok, &geri).unwrap();
    assert_eq!(install::kurulu_surum(kok), "v1", "geri alma Y1'i getirmedi");
    // Kök eski sınırda yazılıysa (ileri kök) geri alma ona dokunmaz; sınırda yoksa ve takastan önce diskte değilse siler (R3-1).
    assert_eq!(rt.join("PEMF_Backend/_internal/pemf_ai/bayat_y2.pyd").is_file(), ileri_kok_var, "tatbikat varsayımı");
    assert!(rt.join("PEMF_Backend/_internal/ai_hub/model0.onnx").is_file(), "Y1 ai_hub geri gelmedi");

    let app3 = Paket::yeni(zip_uret(&y2_app_agaci("y3", false)), "base-app.zip");
    app3.onbellege_koy(kok, "app");
    let geri3 = flow::update_installed(&manifest(&deps1, &app3), kok, &mut sessiz(), &devam()).unwrap();
    assert!(geri3.app_yedegi, "Y3 app-yolu beklenirken: {geri3:?}");
    assert_eq!(install::kurulu_surum(kok), "y3");
    agac_parmak_izi(&rt).keys().any(|k| k.ends_with("pemf_ai/bayat_y2.pyd"))
}

/// İLERİ KÖK İŞE YARIYOR: Y1 sınırı `_internal/pemf_ai`yi taşıdığı için Y2'den geri alınan kurulumda kalan bayat modül, sonraki
/// güncellemede yedeğe TAŞINIR ve diskten kalkar (sınırın İÇİNDE).
#[test]
#[allow(non_snake_case)]
fn KRITIK_C0_ileri_kok_Y2den_GERI_ALINAN_kurulumda_bayat_pemf_ai_TEMIZLENIR() {
    let d = tempfile::tempdir().unwrap();
    assert!(APP_ROOTS.contains(&"PEMF_Backend/_internal/pemf_ai"), "tatbikat sınırında ileri kök yok");
    assert!(
        !y2_geri_alma_sonrasi_bayat_kalir_mi(d.path(), true),
        "ileri kök sınırdayken Y2'nin bayat modülü Y3'ten sonra diskte KALDI"
    );
}

/// C0 öncesi sınır (1.9.53, ileri kök yok): bayat modül eskiden sınırın DIŞINDA kalıp Y3'ten sonra da diskte yaşıyordu. R3-1'den beri geri
/// almanın kendisi yeni gelen klasörü kaldırır. İleri kök yine gerekli: geri almayı yapan başlatıcı eski sürümse klasörü silmez.
#[test]
#[allow(non_snake_case)]
fn C0_ileri_kok_YOKKEN_de_bayat_pemf_ai_KALMAZ() {
    let d = tempfile::tempdir().unwrap();
    assert!(!y2_geri_alma_sonrasi_bayat_kalir_mi(d.path(), false), "ileri kök yokken Y2'nin bayat modülü Y3'ten sonra diskte KALDI");
}

// ═══════════════════════════════════════════════════════════════════════════
// GI3 GI2-C.3 — sınır dosyası (`_app_roots.json`) KAYIPKEN eksik app katmanı: "eski sürüme dönüldü" DENMEZ
// ═══════════════════════════════════════════════════════════════════════════

/// Kurulu app işaretsiz (`_app_roots.json` AV karantinası / yarım açılım) ve arayüz girişi (`index.html`) de kayıpken onu taşımayan yeni
/// app paketi gelir: app yedeksiz açılır, yapısal kapı düşer, geri alma yapılamaz (exe silinemez — `pending_updates` exe'siz kurulumu
/// "kurulu değil" sayar). Eskiden yapısal kapı `{app_yedegi: false}` ile geri alıyor, `Ok` alıp
/// `katmanEksikDonuldu` ("eski sürüme dönüldü") diyordu. Artık `katmanEksikGeriAlinamadi` ("GERİ ALINAMADI … 'Onar'"). Karşıt: sınır
/// dosyası varken (yedek alınır) aynı bozuk paket gerçekten geri alınır ve "dönüldü" doğrudur.
#[test]
fn KRITIK_GI3_GI2C3_sinirsiz_kurulumda_eksik_app_katmani_DONULDU_DEMEZ() {
    let dondu = pemf_launcher_core::lang::t("rust.kurulum.katmanEksikDonuldu");
    let alinamadi = pemf_launcher_core::lang::t("rust.kurulum.katmanEksikGeriAlinamadi");

    let d = tempfile::tempdir().unwrap();
    let kok = d.path();
    let (deps1, _app1) = v1_kur(kok);
    let rt = install::runtime_dir(kok);
    fs::remove_file(install::app_roots_path(kok)).unwrap();
    let giris = "PEMF_Backend/_internal/frontend/dist/index.html";
    fs::remove_file(rt.join(giris.replace('/', std::path::MAIN_SEPARATOR_STR))).unwrap();
    let mut bozuk_agac = app_agaci("v2-BOZUK", 0, true);
    bozuk_agac.remove(giris).expect("aparat: app ağacında giriş yok");
    let bozuk = Paket::yeni(zip_uret(&bozuk_agac), "base-app.zip");
    bozuk.onbellege_koy(kok, "app");
    let hata = flow::update_installed(&manifest(&deps1, &bozuk), kok, &mut sessiz(), &devam())
        .expect_err("girişsiz yeni app kabul edildi");
    let metin = hata.to_string();
    assert!(!metin.contains(&dondu), "yedeksiz kurulumda 'eski sürüme dönüldü' dendi (hiçbir şey geri alınmadı): {metin}");
    assert!(metin.contains(&alinamadi), "geri alınamadığı ve 'Onar' gerektiği söylenmiyor: {metin}");

    let d2 = tempfile::tempdir().unwrap();
    let kok2 = d2.path();
    let (deps1, _app1) = v1_kur(kok2);
    bozuk.onbellege_koy(kok2, "app");
    let metin2 = flow::update_installed(&manifest(&deps1, &bozuk), kok2, &mut sessiz(), &devam())
        .expect_err("girişsiz yeni app kabul edildi")
        .to_string();
    assert!(metin2.contains(&dondu) && !metin2.contains(&alinamadi), "yedekli kurulumda geri alma doğru söylenmiyor: {metin2}");
}
