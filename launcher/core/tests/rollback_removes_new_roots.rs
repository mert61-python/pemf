// Author: mertaygn, cglrgrkn
//! GERİ ALMA YENİ SÜRÜMLE İLK KEZ GELEN KLASÖRÜ DE KALDIRIR, BAŞKA HİÇBİR ŞEYİ SİLMEZ (2.4.5 R3-1).
//!
//! Geri alma yalnız yedekteki eski kökleri geri koyuyordu; 2.4.5'in yeni klasörü (`_internal/board_firmware`) dönülen 2.4.4'ün içinde
//! kalıyordu. Burada tek tek sınırlar ölçülür (silme kodu); gerçek paket akışı `upgrade_drill.rs`te.

use std::fs;
use std::path::Path;

use pemf_launcher_core::{flow, install, secret_store};

const ORTAK: &str = "PEMF_Backend/_internal/ortak";
const YENI: &str = "PEMF_Backend/_internal/yeni";

fn yaz(taban: &Path, yol: &str, veri: &str) {
    let p = taban.join(yol);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, veri).unwrap();
}

fn liste(kokler: &[&str]) -> String {
    serde_json::json!({ "roots": kokler }).to_string()
}

/// Takas bitmiş, sağlık kapısı düşmüş kurulum: canlı ağaçta yeni sürüm, yedekte eskisi. `None` = o dosya yok.
struct Takas<'a> {
    eski: Option<String>,
    ilk_kez: Option<String>,
    diskte: &'a [&'a str],
    yedekte: &'a [&'a str],
}

impl Takas<'_> {
    fn kur(&self, kok: &Path) {
        let (rt, yedek) = (install::runtime_dir(kok), install::app_backup_dir(kok));
        for (taban, metin, ad) in [
            (&yedek, &self.eski, "PEMF_Backend/_app_roots.json"),
            (&yedek, &self.ilk_kez, "_ilk_kez_gelen_kokler.json"),
        ] {
            if let Some(m) = metin {
                yaz(taban, ad, m);
            }
        }
        yaz(&rt, "PEMF_Backend/_internal/torch/t.dll", "DEPS");
        yaz(&rt, &format!("{ORTAK}/a.pyd"), "YENI");
        yaz(&yedek, &format!("{ORTAK}/a.pyd"), "ESKI");
        self.diskte.iter().for_each(|d| yaz(&rt, d, "YENI"));
        self.yedekte.iter().for_each(|d| yaz(&yedek, d, "ESKI"));
    }

    /// Geri al; `diskte`kilerden hangileri duruyor?
    fn geri_al(&self, kok: &Path) -> Vec<bool> {
        self.kur(kok);
        let b = flow::GeriAlmaBilgisi { app_yedegi: true, ..Default::default() };
        flow::guncellemeyi_geri_al(kok, &b).expect("geri alma düştü");
        let rt = install::runtime_dir(kok);
        assert_eq!(fs::read_to_string(rt.join("PEMF_Backend/_internal/torch/t.dll")).unwrap(), "DEPS", "bağımlılık katmanına dokunuldu");
        self.diskte.iter().map(|d| rt.join(d).exists()).collect()
    }
}

fn olagan<'a>() -> Takas<'a> {
    Takas {
        eski: Some(liste(&[ORTAK])),
        ilk_kez: Some(liste(&[YENI, "PEMF_Backend/yeni.txt", "PEMF_Backend/pakette_yok"])),
        diskte: &["PEMF_Backend/_internal/yeni/alt/dosya.bin", "PEMF_Backend/yeni.txt"],
        yedekte: &[],
    }
}

#[test]
fn KRITIK_ilk_kez_gelen_klasor_ve_dosya_GIDER_ortak_kok_eski_haline_DONER() {
    let d = tempfile::tempdir().unwrap();
    assert_eq!(olagan().geri_al(d.path()), [false, false], "yeni sürümün klasörü / dosyası eski sürümde kaldı");
    let rt = install::runtime_dir(d.path());
    assert!(!rt.join(YENI).exists(), "boş klasör kaldı");
    assert_eq!(fs::read_to_string(rt.join(ORTAK).join("a.pyd")).unwrap(), "ESKI");
    assert!(!secret_store::oturum_gunlugu_path(d.path()).exists(), "sorunsuz silme (ya da pakette olmayan kök) günlüğe hata yazdı");
}

/// Her satır silmeyi tek başına durdurur: bir bilgi eksikse ya da çelişiyorsa klasör KALIR.
#[test]
fn KRITIK_bir_kosul_eksikse_HICBIR_SEY_silinmez() {
    let bozuk = || Some("{bozuk".to_string());
    let kollar: [(&str, Takas); 6] = [
        ("takas kaydı yok (eski başlatıcının yedeği)", Takas { ilk_kez: None, ..olagan() }),
        ("takas kaydı bozuk", Takas { ilk_kez: bozuk(), ..olagan() }),
        ("takastan önce de vardı", Takas { ilk_kez: Some(liste(&[])), ..olagan() }),
        ("eski liste bozuk", Takas { eski: bozuk(), ..olagan() }),
        ("eski liste boş", Takas { eski: Some(liste(&[])), ..olagan() }),
        ("eski listede tanınmayan kök", Takas { eski: Some(liste(&[ORTAK, "PEMF_Backend//x"])), ..olagan() }),
    ];
    for (ad, t) in kollar {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(t.geri_al(d.path()), [true, true], "{ad}");
    }
}

/// Eski sürümün bir kökü yeni kökün içinde, üstünde ya da kendisiyse (Windows'ta büyük / küçük harf ayrılmaz) silmek eski dosyayı götürürdü.
#[test]
fn KRITIK_eski_kokle_ic_ice_ya_da_yedekte_karsiligi_olan_kok_KALIR() {
    for (eski, yeni) in [
        ("PEMF_Backend/_internal/x/alt", "PEMF_Backend/_internal/x"),
        ("PEMF_Backend/_internal/x", "PEMF_Backend/_internal/x/alt"),
        ("PEMF_Backend/_internal/X/alt", "PEMF_Backend/_INTERNAL/x"),
        ("PEMF_Backend/_internal/x/alt", "PEMF_Backend/_internal/x/alt"),
    ] {
        let d = tempfile::tempdir().unwrap();
        let t = Takas {
            eski: Some(liste(&[ORTAK, eski])),
            ilk_kez: Some(liste(&[yeni])),
            diskte: &["PEMF_Backend/_internal/x/alt/dosya.bin"],
            yedekte: &[],
        };
        assert_eq!(t.geri_al(d.path()), [true], "eski {eski} · yeni {yeni}");
    }
    // Ada bakarak değil parçaya bakarak: `yeni2` `yeni`nin altı değildir.
    let d = tempfile::tempdir().unwrap();
    let t = Takas { eski: Some(liste(&[ORTAK, "PEMF_Backend/_internal/yeni2"])), ..olagan() };
    assert_eq!(t.geri_al(d.path()), [false, false]);

    let d = tempfile::tempdir().unwrap();
    let t = Takas { yedekte: &["PEMF_Backend/_internal/yeni/eski.bin"], ..olagan() };
    assert_eq!(t.geri_al(d.path()), [true, false], "yedekte karşılığı olan kök silindi");
}

/// Çalışma dizininin dışına, kökün kendisine ya da belirsiz bir ada giden satır silme yolu OLAMAZ.
#[test]
fn KRITIK_duz_goreli_yol_olmayan_kok_REDDEDILIR() {
    for kok_adi in [
        "", ".", "..", "/", "PEMF_Backend", "PEMF_Backend/", "PEMF_Backend/.", "PEMF_Backend/..", "PEMF_Backend/../../veri", "../veri",
        "PEMF_Backend//_internal/yeni", "PEMF_Backend/./_internal/yeni", "PEMF_Backend/_internal/yeni/", "PEMF_Backend/_internal/yeni.",
        "PEMF_Backend/_internal/yeni ", "PEMF_Backend\\_internal\\yeni", "PEMF_Backend/_internal\\yeni", "baska/klasor", "_app_yedek",
    ] {
        let d = tempfile::tempdir().unwrap();
        yaz(d.path(), "veri/hasta.db", "VERI");
        let mutlak = d.path().join("veri").to_string_lossy().replace('\\', "/");
        for ad in [kok_adi, &mutlak] {
            let t = Takas {
                eski: Some(liste(&[ORTAK])),
                ilk_kez: Some(liste(&[ad])),
                diskte: &["PEMF_Backend/_internal/yeni/dosya.bin", "baska/klasor/dosya.bin"],
                yedekte: &[],
            };
            assert_eq!(t.geri_al(d.path()), [true, true], "«{ad}»");
            assert!(d.path().join("veri/hasta.db").is_file(), "«{ad}» çalışma dizininin dışını sildi");
        }
    }
}

/// Kilitli dosya (virüs tarayıcı) eski sürüme dönüşü bozmaz: geri alma başarılıdır, kalan klasör günlükte yazar.
#[test]
#[cfg(windows)]
fn KRITIK_silme_duserse_geri_alma_YINE_basarili_ve_gunlukte() {
    use std::os::windows::fs::OpenOptionsExt as _;
    let d = tempfile::tempdir().unwrap();
    let t = olagan();
    t.kur(d.path());
    let kilitli = install::runtime_dir(d.path()).join(t.diskte[0]);
    let tutan = fs::OpenOptions::new().read(true).share_mode(1).open(&kilitli).unwrap();
    let b = flow::GeriAlmaBilgisi { app_yedegi: true, ..Default::default() };
    flow::guncellemeyi_geri_al(d.path(), &b).expect("silinemeyen klasör geri almayı düşürdü");
    drop(tutan);
    let rt = install::runtime_dir(d.path());
    assert!(kilitli.exists() && !rt.join("PEMF_Backend/yeni.txt").exists(), "kilitli klasör ötekileri de durdurdu");
    assert_eq!(fs::read_to_string(rt.join(ORTAK).join("a.pyd")).unwrap(), "ESKI");
    assert!(!install::app_backup_dir(d.path()).exists(), "yedek kaldı");
    let gunluk = fs::read_to_string(secret_store::oturum_gunlugu_path(d.path())).unwrap();
    assert!(gunluk.contains(YENI) && !gunluk.contains("yeni.txt"), "{gunluk}");
}
