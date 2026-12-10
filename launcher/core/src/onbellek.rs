// Author: mertaygn, cglrgrkn
//! İNDİRME ÖNBELLEĞİ — DK (istem 61, Y315) madde 3–4: zip saklama kuralı, "Önbelleği temizle", depolama özeti.
//!
//! Önbellek her paketin zip'ini KALICI tutuyordu (kurulu ağacın ikinci kopyası: vet ~1,6 GB, araştırma ~5 GB). Zip'in tek
//! işlevi artık İNTERNETSİZ ONARIM (profil kaldırma dosya listesini `model_listesi`nden okur). Kural:
//!   • ADAY = kayıtlı sha'sı KURULU olanla aynı paketin zip'i (`installed_packages.json` = manifest sha'sı, boyut = manifest boyutu);
//!     profil zip'i ayrıca listesi BİLİNEN profilin olmalı. Asla aday değil: `.part` (yarım indirme — adı manifest adı değildir),
//!     bekleyen güncellemenin zip'i (manifest sha'sı kayıttan FARKLI), listesi henüz yazılmamış profilin zip'i.
//!   • Sağlık kapısı geçince / profil kurulumu bitince: kurulum birimindeki boş alan (zip'ler sayılmadan) `disk::ZIP_SAKLAMA_*`
//!     eşiğinin altındaysa adaylar SİLİNİR, değilse TUTULUR. Ölçülemeyen alan → TUT.
//!   • `disk_kapisi` yer yetmezse "yetersiz disk" demeden önce adayları (o işlemin GEREKLİ paketleri hariç) siler.
//!   • "Önbelleği temizle" (başlatıcı arayüzü): eşiksiz + kurulum kilidiyle; manifestten düşmüş ölü zip'ler de gider.

use std::fs;
use std::path::{Path, PathBuf};

use crate::{flow, install, Manifest};

/// Silinebilir önbellek zip'i.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Aday {
    pub yol: PathBuf,
    pub boyut: u64,
}

fn ayni(kayit: &str, manifest_sha: &str) -> bool {
    !kayit.is_empty() && kayit.eq_ignore_ascii_case(manifest_sha)
}

/// Saklama kuralının ADAYLARI (bkz. modül başlığı).
pub(crate) fn saklama_adaylari(manifest: &Manifest, install_root: &Path) -> Vec<Aday> {
    let cache = install::cache_dir(install_root);
    let kayit = install::read_installed_packages(install_root);
    let mut paketler: Vec<(&crate::Package, String)> = Vec::new();
    if let Some(l) = manifest.layers_for_current_platform() {
        if ayni(&kayit.deps, &l.deps.sha256) {
            paketler.push((&l.deps, "deps".into()));
        }
        if ayni(&kayit.app, &l.app.sha256) {
            paketler.push((&l.app, "app".into()));
        }
    } else if let Ok(p) = manifest.runtime_for_current_platform() {
        if ayni(&kayit.base, &p.sha256) {
            paketler.push((p, "base".into()));
        }
    }
    for ad in install::read_installed_profiles(install_root) {
        let Ok(ciftler) = flow::profil_paketleri(manifest, &ad) else { continue };
        let pkgs: Vec<&crate::Package> = ciftler.iter().map(|(p, _)| *p).collect();
        let kayitli = kayit.models.get(&ad).cloned().unwrap_or_default();
        if ayni(&kayitli, &flow::birlesik_model_sha(&pkgs)) && crate::model_listesi::bilinen(install_root, &ad).is_some() {
            paketler.extend(ciftler);
        }
    }
    paketler
        .into_iter()
        .filter_map(|(pkg, etiket)| {
            let yol = flow::cache_path_for(pkg, &cache, &etiket);
            let m = fs::metadata(&yol).ok().filter(|m| m.is_file() && pkg.size > 0 && m.len() == pkg.size)?;
            Some(Aday { yol, boyut: m.len() })
        })
        .collect()
}

/// Adayları sil (best-effort: kilitli olan kalır). Döner: silinen bayt.
pub(crate) fn adaylari_sil(adaylar: &[Aday]) -> u64 {
    adaylar.iter().filter(|a| fs::remove_file(&a.yol).is_ok()).map(|a| a.boyut).sum()
}

/// Sağlık kapısından / profil kurulumundan SONRA saklama kuralı (gerçek disk ölçümü).
pub fn zip_saklamasini_uygula(manifest_raw: &str, install_root: &Path) -> u64 {
    match Manifest::parse(manifest_raw) {
        Ok(m) => zip_saklamasi(&m, install_root, &crate::disk::bos_ve_toplam),
        Err(_) => 0,
    }
}

/// Kuralın gövdesi — alan ölçümü ENJEKTE (testte sahte disk; gerçek diske bağlı test YOK).
pub(crate) fn zip_saklamasi(manifest: &Manifest, install_root: &Path, alan: &dyn Fn(&Path) -> Option<(u64, u64)>) -> u64 {
    let adaylar = saklama_adaylari(manifest, install_root);
    if adaylar.is_empty() || !crate::disk::zip_silinmeli_mi(alan(install_root)) {
        return 0;
    }
    adaylari_sil(&adaylar)
}

/// "Önbelleği temizle" sonucu (arayüz JSON'u).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct TemizlikRaporu {
    /// Silinen bayt (kurulu paketlerin zip'leri + manifestten düşmüş ölü zip'ler).
    pub silinen_bayt: u64,
}

/// "Önbelleği temizle" — eşiksiz. KURULUM KİLİDİ alınır: kurulum / onarım / güncelleme sürerken REDDEDER (kilit metni döner).
/// Korunanlar: `.part` (yarım indirme), bekleyen güncellemenin zip'i, listesi yazılmamış profilin zip'i.
pub fn onbellegi_temizle(manifest_raw: &str, install_root: &Path) -> Result<TemizlikRaporu, String> {
    let _kilit = install::kurulum_kilidi_al(install_root)?;
    let manifest = Manifest::parse(manifest_raw).map_err(|e| e.to_string())?;
    let mut silinen = adaylari_sil(&saklama_adaylari(&manifest, install_root));
    // Manifestten DÜŞMÜŞ ölü zip'ler: bugünkü güvenli kural (`disk_kapisi` ile aynı koruma listesi; `.part` dokunulmaz).
    let cache = install::cache_dir(install_root);
    let koru = flow::cihazin_guncel_paket_adlari(&manifest, install_root, &cache);
    silinen += crate::disk::olu_onbellek_temizle(&cache, &koru);
    Ok(TemizlikRaporu { silinen_bayt: silinen })
}

/// Başlatıcı "Depolama" satırı: uygulama (`runtime`), modeller (`ai_models`), indirme önbelleği (`cache`) bayt.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DepolamaOzeti {
    pub uygulama: u64,
    pub modeller: u64,
    pub onbellek: u64,
    /// İstem 110 R1 (DK, tezgâh 09-12 LattePanda: 5 GB önbellek, "Önbelleği temizle" ne sileceğini söylemiyordu): "Önbelleği temizle"nin
    /// SİLECEĞİ bayt (kuru hesap). Manifest yoksa / okunamazsa yok (JSON'da alan YAZILMAZ — arayüz eski satırı gösterir).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub silinebilir: Option<u64>,
}

/// Bağları (junction / symlink) İZLEMEZ (`install::kurulum_boyutu` kuralı). Arka planda çağrılmalı (GB'lık ağaç). `manifest_raw` varsa
/// silinebilir miktar da hesaplanır (`silinebilir_bayt`).
pub fn depolama_ozeti(install_root: &Path, manifest_raw: Option<&str>) -> DepolamaOzeti {
    DepolamaOzeti {
        uygulama: install::kurulum_boyutu(&install::runtime_dir(install_root)),
        modeller: install::kurulum_boyutu(&install::models_dir(install_root)),
        onbellek: install::kurulum_boyutu(&install::cache_dir(install_root)),
        silinebilir: manifest_raw.and_then(|m| silinebilir_bayt(m, install_root)),
    }
}

/// İstem 110 R1 (DK): `onbellegi_temizle`in SİLECEĞİ bayt — KURU hesap (silmez, kilit ALMAZ). Aynı kurallar: kurulu paketlerin zip'leri
/// (`saklama_adaylari`) + manifestten düşmüş ölü zip'ler (koruma listesi boşsa ölü yok — "bilmiyoruz"); `.part`, bekleyen güncelleme,
/// listesi yazılmamış profil korunur. Bir dosya iki kez sayılmaz. Manifest okunamazsa `None`.
pub fn silinebilir_bayt(manifest_raw: &str, install_root: &Path) -> Option<u64> {
    let manifest = Manifest::parse(manifest_raw).ok()?;
    let adaylar = saklama_adaylari(&manifest, install_root);
    let cache = install::cache_dir(install_root);
    let mut koru = flow::cihazin_guncel_paket_adlari(&manifest, install_root, &cache);
    let mut toplam = adaylar.iter().fold(0u64, |t, a| t.saturating_add(a.boyut));
    if !koru.is_empty() {
        // temizlikte adaylar ÖNCE silinir → ölü taramasında görünmezler; kuru hesapta çift sayılmasın diye korunanlara eklenir
        koru.extend(adaylar.iter().filter_map(|a| a.yol.file_name().map(|n| n.to_string_lossy().into_owned())));
        toplam = toplam.saturating_add(crate::disk::olu_onbellek_boyutu(&cache, &koru));
    }
    Some(toplam)
}

#[allow(non_snake_case)]
#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) const GB: u64 = 1024 * 1024 * 1024;

    /// Katmanlı manifest: deps / app + `vet` (tek parça) + `research` (iki parça). Boyutlar gerçek dosya boyutlarıyla verilir.
    pub(crate) fn manifest(deps: (&str, u64), app: (&str, u64), vet: (&str, u64), research: [(&str, u64); 2]) -> String {
        let plat = crate::platform::current();
        format!(
            r#"{{"schema":2,"version":"9.9.9","runtimes":{{"{plat}":{{"url":"https://github.com/a/base.zip","sha256":"{}","size":10}}}},
              "layers":{{"{plat}":{{"deps":{{"url":"https://github.com/a/base-deps.zip","sha256":"{}","size":{}}},
                                   "app":{{"url":"https://github.com/a/base-app.zip","sha256":"{}","size":{}}}}}}},
              "models":{{"vet":{{"url":"https://github.com/a/vet.zip","sha256":"{}","size":{}}},
                        "research":{{"url":"https://github.com/a/research.zip","sha256":"{}","size":{}}}}},
              "model_parts":{{"research":[{{"url":"https://github.com/a/research-2.zip","sha256":"{}","size":{}}}]}}}}"#,
            "e".repeat(64),
            deps.0, deps.1, app.0, app.1, vet.0, vet.1, research[0].0, research[0].1, research[1].0, research[1].1
        )
    }

    pub(crate) fn h(c: char) -> String {
        c.to_string().repeat(64)
    }

    /// Kurulu cihaz: önbellekte 5 zip (boyutlar 10..50) + kayıtlar kurulu sha'larla + vet / research listeleri bilinen.
    pub(crate) fn kurulu_cihaz(r: &Path) -> String {
        let c = install::cache_dir(r);
        fs::create_dir_all(&c).unwrap();
        for (ad, n) in [("base-deps.zip", 10), ("base-app.zip", 20), ("vet.zip", 30), ("research.zip", 40), ("research-2.zip", 50)] {
            fs::write(c.join(ad), vec![0u8; n]).unwrap();
        }
        install::record_layer_sha(r, "deps", &h('1'));
        install::record_layer_sha(r, "app", &h('2'));
        install::add_installed_profiles(r, &["vet".into(), "research".into()]);
        install::record_model_sha(r, "vet", &h('3'));
        install::record_model_sha(r, "research", &format!("{}+{}", h('4'), h('5')));
        crate::model_listesi::kaydet(r, "vet", &h('3'), vec![], vec![]);
        crate::model_listesi::kaydet(r, "research", &format!("{}+{}", h('4'), h('5')), vec![], vec![]);
        manifest((&h('1'), 10), (&h('2'), 20), (&h('3'), 30), [(&h('4'), 40), (&h('5'), 50)])
    }

    fn adlar(v: &[Aday]) -> Vec<String> {
        let mut a: Vec<String> = v.iter().map(|x| x.yol.file_name().unwrap().to_string_lossy().into_owned()).collect();
        a.sort();
        a
    }

    #[test]
    fn DK3_adaylar_kurulu_sha_ve_boyut_ve_LISTE() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let m = Manifest::parse(&kurulu_cihaz(r)).unwrap();
        assert_eq!(adlar(&saklama_adaylari(&m, r)), ["base-app.zip", "base-deps.zip", "research-2.zip", "research.zip", "vet.zip"]);
        // bekleyen güncelleme: manifestte app sha'sı FARKLI → app zip'i aday DEĞİL; vet listesi bilinmiyor → vet zip'i aday DEĞİL
        install::record_layer_sha(r, "app", &h('9'));
        crate::model_listesi::kaydet(r, "vet", "", vec![], vec![]);
        // boyut tutmayan (yarım / başka sürüm) research-2 aday DEĞİL — karar DOSYA başına (research.zip kurulu kopyadır)
        fs::write(install::cache_dir(r).join("research-2.zip"), vec![0u8; 7]).unwrap();
        assert_eq!(adlar(&saklama_adaylari(&m, r)), ["base-deps.zip", "research.zip"], "boyutu tutmayan parça aday sayıldı");
        // katmansız (eski) manifest: base kaydı tutarsa base zip'i aday
        let plat = crate::platform::current();
        let tek = format!(r#"{{"schema":2,"version":"1.0.0","runtimes":{{"{plat}":{{"url":"https://github.com/a/base.zip","sha256":"{}","size":5}}}},"models":{{}}}}"#, h('7'));
        fs::write(install::cache_dir(r).join("base.zip"), vec![0u8; 5]).unwrap();
        let tek = Manifest::parse(&tek).unwrap();
        assert!(saklama_adaylari(&tek, r).is_empty(), "kayıtsız base aday sayıldı");
        install::record_base_sha(r, &h('7'));
        assert_eq!(adlar(&saklama_adaylari(&tek, r)), ["base.zip"]);
    }

    #[test]
    fn DK3_saklama_ESIK_ALTI_siler_USTU_tutar_part_ve_bekleyen_ASLA() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let raw = kurulu_cihaz(r);
        let c = install::cache_dir(r);
        fs::write(c.join(format!("base-app.zip.{}.part", h('9'))), b"yarim").unwrap();
        install::record_layer_sha(r, "app", &h('8')); // app = bekleyen güncelleme (manifest h2 ≠ kayıt h8)
        let m = Manifest::parse(&raw).unwrap();
        assert_eq!(zip_saklamasi(&m, r, &|_| Some((500 * GB, 1000 * GB))), 0, "bol yerde zip silindi");
        assert_eq!(zip_saklamasi(&m, r, &|_| None), 0, "ölçülemeyen diskte zip silindi");
        assert!(c.join("vet.zip").is_file());
        assert_eq!(zip_saklamasi(&m, r, &|_| Some((5 * GB, 1000 * GB))), 10 + 30 + 40 + 50, "dar yerde silinmedi");
        for ad in ["base-deps.zip", "vet.zip", "research.zip", "research-2.zip"] {
            assert!(!c.join(ad).exists(), "{ad} silinmedi");
        }
        assert!(c.join("base-app.zip").is_file(), "BEKLEYEN güncellemenin zip'i silindi");
        assert!(c.join(format!("base-app.zip.{}.part", h('9'))).is_file(), ".part silindi");
        assert_eq!(zip_saklamasi(&m, r, &|_| Some((5 * GB, 1000 * GB))), 0, "aday kalmamışken silme sayıldı");
        assert_eq!(zip_saklamasini_uygula("bozuk", r), 0);
        assert_eq!(zip_saklamasini_uygula(&raw, r), 0);
    }

    #[test]
    fn DK4_onbellegi_temizle_esiksiz_olu_zip_ve_KILITLIYKEN_reddeder() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let raw = kurulu_cihaz(r);
        let c = install::cache_dir(r);
        fs::write(c.join("ESKI-surum.zip"), vec![0u8; 3]).unwrap(); // manifestten düşmüş
        fs::write(c.join(format!("vet.zip.{}.part", h('9'))), b"yarim").unwrap();
        install::record_model_sha(r, "vet", &h('6')); // vet bekleyen güncelleme → korunur
        {
            let _k = install::kurulum_kilidi_al(r).unwrap();
            let e = onbellegi_temizle(&raw, r).unwrap_err();
            assert!(!e.is_empty() && c.join("base-deps.zip").is_file(), "kilit varken temizlendi: {e}");
        }
        assert!(onbellegi_temizle("bozuk", r).is_err());
        let rap = onbellegi_temizle(&raw, r).unwrap();
        assert_eq!(rap.silinen_bayt, 10 + 20 + 40 + 50 + 3);
        assert!(c.join("vet.zip").is_file() && c.join(format!("vet.zip.{}.part", h('9'))).is_file());
        assert!(!c.join("ESKI-surum.zip").exists() && !c.join("base-app.zip").exists());
    }

    #[test]
    fn DK4_depolama_ozeti_uc_kok() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        assert_eq!(depolama_ozeti(r, None), DepolamaOzeti { uygulama: 0, modeller: 0, onbellek: 0, silinebilir: None });
        for (p, n) in [("runtime/PEMF_Backend/a.exe", 7usize), ("runtime/x", 3), ("ai_models/vet/m.onnx", 11), ("cache/vet.zip", 13)] {
            let y = r.join(p);
            fs::create_dir_all(y.parent().unwrap()).unwrap();
            fs::write(y, vec![0u8; n]).unwrap();
        }
        assert_eq!(depolama_ozeti(r, None), DepolamaOzeti { uygulama: 10, modeller: 11, onbellek: 13, silinebilir: None });
        assert_eq!(depolama_ozeti(r, Some("bozuk")).silinebilir, None, "okunamayan manifestle silinebilir uyduruldu");
    }

    /// İstem 110 R1 (DK, tezgâh 09-12): "Depolama" satırı silinebilir miktarı söyler — temizliğin GERÇEKTEN sildiğiyle AYNI sayı
    /// (kuru hesap ile `onbellegi_temizle` aynı kural; çift sayım yok; `.part` / bekleyen güncelleme sayılmaz).
    #[test]
    fn R241_DK_silinebilir_KURU_hesap_TEMIZLIGIN_sildigine_ESIT() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let raw = kurulu_cihaz(r);
        let c = install::cache_dir(r);
        fs::write(c.join("ESKI-surum.zip"), vec![0u8; 3]).unwrap(); // manifestten düşmüş ölü zip
        fs::write(c.join(format!("vet.zip.{}.part", h('9'))), b"yarim").unwrap();
        install::record_model_sha(r, "vet", &h('6')); // vet = bekleyen güncelleme → korunur
        let once = install::kurulum_boyutu(&c);
        let oz = depolama_ozeti(r, Some(&raw));
        assert_eq!(oz.silinebilir, Some(10 + 20 + 40 + 50 + 3), "{oz:?}");
        assert_eq!(install::kurulum_boyutu(&c), once, "kuru hesap dosya sildi");
        assert_eq!(onbellegi_temizle(&raw, r).unwrap().silinen_bayt, oz.silinebilir.unwrap());
        assert_eq!(silinebilir_bayt(&raw, r), Some(0), "temizlikten sonra silinebilir kaldı");
        assert_eq!(silinebilir_bayt("bozuk", r), None);
        // kurulu paketi olmayan cihaz: ölü zip kuralı (çekirdeğin koruma listesi) neyi siliyorsa kuru hesap da AYNISINI söyler
        let d2 = tempfile::tempdir().unwrap();
        let r2 = d2.path();
        fs::create_dir_all(install::cache_dir(r2)).unwrap();
        fs::write(install::cache_dir(r2).join("x.zip"), vec![0u8; 9]).unwrap();
        fs::write(install::cache_dir(r2).join(format!("x.zip.{}.part", h('9'))), b"yarim").unwrap();
        let raw2 = manifest((&h('1'), 10), (&h('2'), 20), (&h('3'), 30), [(&h('4'), 40), (&h('5'), 50)]);
        let kuru = silinebilir_bayt(&raw2, r2).unwrap();
        assert_eq!(onbellegi_temizle(&raw2, r2).unwrap().silinen_bayt, kuru, "kuru hesap temizlikten farklı");
        assert!(install::cache_dir(r2).join(format!("x.zip.{}.part", h('9'))).is_file(), ".part sayıldı / silindi");
    }
}
