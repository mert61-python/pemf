// Author: mertaygn, cglrgrkn
//! PROFİL DOSYA LİSTESİ — DK (istem 61, Y315) madde 1–2.
//!
//! NEDEN: profil kaldırma KEEP/DELETE kümesini önbellekteki profil zip'inin merkezi dizininden kuruyordu (bkz.
//! `flow::remove_profiles`) — bu yüzden her profilin zip'i KALICI tutuluyordu (vet müşteride ~1,6 GB, araştırma makinesinde
//! ~5 GB çift kopya). Ayrıca `profilleri_yenile` yeni model zip'ini ÜSTÜNE açıyor, yeni sürümde KALKAN model dosyası hiç
//! silinmiyordu (yetim birikir).
//!
//! ÇÖZÜM: kurulum / onarım / model güncellemesi her profil için AÇILAN dosyaların listesini (göreli yol `ai_models/...`, boyut,
//! sha256) paketin BİRLEŞİK model sha'sıyla birlikte kurulum kökündeki `model_listeleri.json`a yazar. Liste, sha kaydıyla
//! (`installed_packages.json` → `models`) AYNI anda yazılır ve yalnız ikisi EŞLEŞİRSE "bilinen" sayılır (C12: açılım bitmeden
//! yazılmaz; yarım açılımda kayıt "" olduğu için liste kendiliğinden "bilinmiyor"dur).
//!
//! `onceki`: açılım başlarken eski listenin dosyaları buraya TAŞINIR (yetim adayları). Yeni sürüm tamamen açılınca adaylar
//! (− yeni liste − kurulu diğer profillerin kümeleri) silinir ve alan boşalır. Açılım ya da silme yarıda kalırsa adaylar
//! dosyada KALIR → sonraki açılış (sha "" olduğu için güncellemeyi yeniden dener) onları yeniden ele alır; bilgi kaybolmaz.
//!
//! SINIRLAR: silme yalnız kurulum kökünün `ai_models/` altında, listede kayıtlı ve boyutu + sha256'sı kayıtla TUTAN dosyaya
//! yapılır. Liste dışı dosya (kullanıcının / başka aracın koyduğu) ya da kayıttan sonra değişmiş dosya DOKUNULMAZ.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::flow::FlowError;
use crate::{extract, install};

/// Liste dosyası — kurulum kökünde (profil paketi kök seviyeye bu adla dosya koyamaz: `extract::PROFILE_FORBIDDEN_TOP`).
pub const DOSYA: &str = "model_listeleri.json";

/// Açılan tek model dosyası.
#[derive(Debug, Clone, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
pub struct ListeGirdisi {
    /// `ai_models/...` (normalize: `/` ayraçlı, `..` / sürücü / sondaki nokta YOK — `flow::model_yolunu_normalize_et`).
    pub yol: String,
    pub boyut: u64,
    pub sha256: String,
}

/// Bir profilin kaydı.
#[derive(Debug, Clone, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
pub struct ProfilListesi {
    /// Paketin BİRLEŞİK model sha'sı (`installed_packages.json` ile aynı biçim). Boş = BİLİNMİYOR.
    #[serde(default)]
    pub sha: String,
    #[serde(default)]
    pub dosyalar: Vec<ListeGirdisi>,
    /// Yetim adayları: önceki sürümün listesi (yeni sürüm tam açılınca temizlenir).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub onceki: Vec<ListeGirdisi>,
}

pub fn yol(install_root: &Path) -> PathBuf {
    install_root.join(DOSYA)
}

/// Tüm kayıt. Dosya yok / bozuk → BOŞ (= her profil "bilinmiyor" — kaldırma zip'e düşer ya da reddeder).
pub fn oku(install_root: &Path) -> BTreeMap<String, ProfilListesi> {
    fs::read_to_string(yol(install_root))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Atomik yazım: geçici dosya + yeniden adlandırma (yarım JSON "bozuk" okunup tüm listeleri silmesin).
fn yaz(install_root: &Path, kayit: &BTreeMap<String, ProfilListesi>) -> std::io::Result<()> {
    let hedef = yol(install_root);
    let gecici = install_root.join(format!("{DOSYA}.yaziliyor"));
    fs::write(&gecici, serde_json::to_vec_pretty(kayit)?)?;
    fs::rename(&gecici, &hedef)
}

/// Profilin listesi BİLİNİYOR mu: sha dolu VE kurulu paket kaydıyla (`installed_packages.json`) AYNI.
pub fn bilinen(install_root: &Path, profil: &str) -> Option<ProfilListesi> {
    let kayitli = install::read_installed_packages(install_root).models.get(profil).cloned().unwrap_or_default();
    oku(install_root)
        .remove(profil)
        .filter(|l| !l.sha.is_empty() && l.sha.eq_ignore_ascii_case(&kayitli))
}

/// İki listeyi anahtar (harf duyarsız yol) üzerinden birleştir; aynı yol `ikinci`deki girdiyle kalır.
pub(crate) fn birlestir(birinci: &[ListeGirdisi], ikinci: &[ListeGirdisi]) -> Vec<ListeGirdisi> {
    let mut h: BTreeMap<String, ListeGirdisi> = BTreeMap::new();
    for g in birinci.iter().chain(ikinci) {
        h.insert(crate::flow::yol_anahtari(&g.yol), g.clone());
    }
    h.into_values().collect()
}

pub(crate) fn anahtarlar(girdiler: &[ListeGirdisi]) -> HashSet<String> {
    girdiler.iter().map(|g| crate::flow::yol_anahtari(&g.yol)).collect()
}

/// Açılım BAŞLARKEN: liste "bilinmiyor" olur, eski dosyalar yetim adayına (`onceki`) taşınır. Döner: güncel aday listesi.
pub(crate) fn gecersiz_kil(install_root: &Path, profil: &str) -> Vec<ListeGirdisi> {
    let mut kayit = oku(install_root);
    let g = kayit.entry(profil.to_string()).or_default();
    g.onceki = birlestir(&g.onceki, &g.dosyalar);
    g.dosyalar.clear();
    g.sha.clear();
    let adaylar = g.onceki.clone();
    let _ = yaz(install_root, &kayit);
    adaylar
}

/// Açılım BİTİNCE (sha kaydından hemen ÖNCE): profilin listesi + kalan yetim adayları. `sha` boş = liste üretilemedi.
pub(crate) fn kaydet(install_root: &Path, profil: &str, sha: &str, dosyalar: Vec<ListeGirdisi>, onceki: Vec<ListeGirdisi>) {
    let mut kayit = oku(install_root);
    kayit.insert(profil.to_string(), ProfilListesi { sha: sha.to_ascii_lowercase(), dosyalar, onceki });
    let _ = yaz(install_root, &kayit);
}

/// Profil kaldırıldı → kaydı da gider.
pub(crate) fn kaldir(install_root: &Path, profil: &str) {
    let mut kayit = oku(install_root);
    if kayit.remove(profil).is_some() {
        let _ = yaz(install_root, &kayit);
    }
}

/// Zip(ler)in `ai_models/...` girdilerinden liste: boyut + sha256 girdinin İÇERİĞİNDEN (açmadan, akışla). Parçalar sırayla
/// okunur; aynı yol sonraki parçadakiyle kalır (açılım sırası). Güvensiz ad / okunamayan zip → `None` (liste "bilinmiyor").
pub(crate) fn zipten_liste(zipler: &[PathBuf]) -> Option<Vec<ListeGirdisi>> {
    let mut v: Vec<ListeGirdisi> = Vec::new();
    for z in zipler {
        let mut arsiv = zip::ZipArchive::new(fs::File::open(z).ok()?).ok()?;
        for i in 0..arsiv.len() {
            let mut g = arsiv.by_index(i).ok()?;
            let ad = g.name().ok()?.to_string();
            let Some(yol) = crate::flow::model_yolunu_normalize_et(&ad).ok()? else { continue };
            let (sha256, boyut) = crate::verify::sha256_akis(&mut g).ok()?;
            v.push(ListeGirdisi { yol, boyut, sha256 });
        }
    }
    Some(birlestir(&[], &v))
}

/// Kurulu DİĞER profillerin dosya kümesi (liste + yetim adayları). Biri bilinmiyorsa `None` → çağıran SİLMEZ (ortak dosya
/// hesaplanamaz; bilinmeyen sınırla silme yok).
pub(crate) fn diger_profillerin_kumesi(install_root: &Path, profil: &str) -> Option<HashSet<String>> {
    let tum = oku(install_root);
    let mut kume = HashSet::new();
    for q in install::read_installed_profiles(install_root).iter().filter(|q| q.as_str() != profil) {
        let l = bilinen(install_root, q)?;
        kume.extend(anahtarlar(&l.dosyalar));
        kume.extend(anahtarlar(&tum.get(q).map(|e| e.onceki.clone()).unwrap_or_default()));
    }
    Some(kume)
}

/// Boşalan dizinleri derinden yukarı buda (`ai_models/`in KENDİSİ hariç) — kaldırma ve yetim temizliği aynı kural.
pub(crate) fn bos_dizinleri_buda(models: &Path, ebeveynler: BTreeSet<PathBuf>) {
    let mut adaylar: Vec<PathBuf> = ebeveynler.into_iter().collect();
    adaylar.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    for mut d in adaylar {
        while d.starts_with(models) && d != models {
            let bos = fs::read_dir(&d).map(|mut it| it.next().is_none()).unwrap_or(false);
            if !bos || fs::remove_dir(&d).is_err() {
                break;
            }
            d.pop(); // bir üst dizin (d `ai_models/` altında ve ondan farklı → ebeveyni HER ZAMAN var)
        }
    }
}

/// YETİM TEMİZLİĞİ (madde 2): `adaylar` − `yeni` − `diger` dosyalarını sil. Döner: hâlâ bekleyen adaylar (`diger` bilinmiyorsa
/// hiçbiri silinmez, adaylar AYNEN döner) ve silinen bayt. Silinmeyen-ve-bırakılan: başka profilin dosyası, diskte olmayan,
/// `ai_models/` dışına çözülen (junction), dizin / bağ, boyutu ya da sha256'sı kayıttan farklı (değiştirilmiş — kullanıcının).
/// Silme hatası (kilitli dosya) → `Err`: çağıran sha'yı YAZMAZ, adaylar dosyada kalır, sonraki açılış yeniden dener.
pub(crate) fn yetimleri_sil(
    install_root: &Path,
    adaylar: &[ListeGirdisi],
    yeni: &HashSet<String>,
    diger: Option<&HashSet<String>>,
) -> Result<(Vec<ListeGirdisi>, u64), FlowError> {
    let kalan: Vec<ListeGirdisi> = adaylar.iter().filter(|g| !yeni.contains(&crate::flow::yol_anahtari(&g.yol))).cloned().collect();
    let Some(diger) = diger else { return Ok((kalan, 0)) };
    let models = install::models_dir(install_root);
    let mut silinen = 0u64;
    let mut ebeveynler = BTreeSet::new();
    for g in kalan.iter().filter(|g| !diger.contains(&crate::flow::yol_anahtari(&g.yol))) {
        let hedef = install_root.join(&g.yol);
        let Ok(meta) = fs::symlink_metadata(&hedef) else { continue };
        let ust = hedef.parent().unwrap_or(&models).to_path_buf();
        if !meta.is_file() || meta.len() != g.boyut || !extract::is_within(&models, &ust) {
            continue;
        }
        if !crate::verify::sha256_file(&hedef).is_ok_and(|s| s.eq_ignore_ascii_case(&g.sha256)) {
            continue;
        }
        fs::remove_file(&hedef).map_err(|e| crate::flow::silme_hatasi(&g.yol, &e))?;
        silinen += g.boyut;
        ebeveynler.insert(ust);
    }
    bos_dizinleri_buda(&models, ebeveynler);
    Ok((Vec::new(), silinen))
}

/// GÖÇ (madde 1): listesi olmayan eski kurulum — kurulu profilin zip(ler)i önbellekte, manifestin birleşik sha'sı kayıtla aynı,
/// boyutları manifestle aynı VE gerçek sha256'ları kayıtla tutuyorsa listeyi zip'ten üret. Pahalı (zip'i iki kez okur) ama
/// profil başına BİR KEZ; manifest sha'sı kayıttan farklıysa (bekleyen güncelleme) hiç okunmaz. Döner: üretilen liste sayısı.
pub fn listeleri_gocla(manifest_raw: &str, install_root: &Path) -> usize {
    let Ok(manifest) = crate::Manifest::parse(manifest_raw) else { return 0 };
    let cache = install::cache_dir(install_root);
    let kayit = install::read_installed_packages(install_root);
    let mut n = 0;
    for p in install::read_installed_profiles(install_root) {
        let kayitli = kayit.models.get(&p).cloned().unwrap_or_default();
        let Ok(ciftler) = crate::flow::profil_paketleri(&manifest, &p) else { continue };
        let pkgs: Vec<&crate::Package> = ciftler.iter().map(|(k, _)| *k).collect();
        if kayitli.is_empty() || bilinen(install_root, &p).is_some() || !crate::flow::birlesik_model_sha(&pkgs).eq_ignore_ascii_case(&kayitli) {
            continue;
        }
        let zipler: Vec<PathBuf> = ciftler.iter().map(|(k, e)| crate::flow::cache_path_for(k, &cache, e)).collect();
        // Önce ucuz boyut denetimi — tutmuyorsa GB'lık zip hiç okunmaz.
        if !zipler.iter().zip(&pkgs).all(|(z, k)| fs::metadata(z).is_ok_and(|m| m.is_file() && m.len() == k.size)) {
            continue;
        }
        let shalar: Vec<String> = zipler.iter().filter_map(|z| crate::verify::sha256_file(z).ok()).collect();
        if shalar.len() != zipler.len() || !shalar.join("+").eq_ignore_ascii_case(&kayitli) {
            continue;
        }
        let Some(dosyalar) = zipten_liste(&zipler) else { continue };
        let onceki = oku(install_root).remove(&p).map(|e| e.onceki).unwrap_or_default();
        kaydet(install_root, &p, &kayitli, dosyalar, onceki);
        n += 1;
    }
    n
}

/// ESKİ ÜRÜN DOSYALARI (2.4.5 #56): ürünün bir zamanlar model klasörüne koyduğu, bugün HİÇBİR pakette olmayan dosyalar (yol + boyut +
/// sha256). Dosya listesi (`model_listeleri.json`) tutulmaya başlamadan önce kurulan bilgisayarlarda bunları hiçbir liste bilmiyordu, bu
/// yüzden hiç silinmediler (38 dosya, 816 MB). Bir paketten model çıkarılırsa buraya eklenir; kapı `launcher/tests/test_retired_model_files.py`.
const ESKI_URUN_DOSYALARI: &str = include_str!("retired_models.json");

/// 2.4.4 ve öncesinin arka ucu bu klasördeki dosya YOLUNU bellekte tutuyor olabilir (kedi organ modelleri; aynıları program paketinin içinde)
/// → öyle bir arka uç açıkken dokunulmaz (`backend::eski_kedi_modelini_tutabilir`), bir sonraki açılışta silinir.
const ACIKKEN_DOKUNULMAZ: &str = "ai_models/ai_hub/inference_cat_organ/";

/// Eski model dosyası temizliğinin sonucu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct EskiTemizlik {
    pub adet: usize,
    pub bayt: u64,
}

/// Eski sürümlerden kalan ürün modellerini sil (2.4.5 #56); silinen miktar başlatıcı günlüğüne yazılır.
///
/// SİLİNMEZ: manifest okunamıyorsa · kurulu sürüm manifestteki değilse (güncelleme bekliyor / kademeli dağıtım) · geri alma penceresi açıksa
/// (eski sürüm yedekte duruyor) · kurulu bir profilin dosya listesi bilinmiyorsa ya da manifestteki pakete ait değilse → HİÇBİRİ. Tek tek:
/// bir paketin listesindeki dosya, boyutu ya da içeriği üründekinden farklı olan (değiştirilmiş) ve tabloda adı geçmeyen her şey kalır:
/// kullanıcının / hocanın modeli, kalibrasyon setleri (`odak/veri`), tanınmayan klasör.
/// `kedi_modeli_kullanimda`: çalışan arka uç kedi organ klasörünü kullanıyor olabilir → o klasör kalır.
pub fn eski_dosyalari_sil(manifest_raw: &str, install_root: &Path, kedi_modeli_kullanimda: bool) -> EskiTemizlik {
    let adaylar: Vec<ListeGirdisi> = serde_json::from_str(ESKI_URUN_DOSYALARI).unwrap_or_default();
    eski_dosyalari_sil_ile(&adaylar, manifest_raw, install_root, kedi_modeli_kullanimda)
}

fn eski_dosyalari_sil_ile(adaylar: &[ListeGirdisi], manifest_raw: &str, install_root: &Path, kedi_modeli_kullanimda: bool) -> EskiTemizlik {
    let mut sonuc = EskiTemizlik::default();
    let Some(paketteki) = guncel_paket_dosyalari(manifest_raw, install_root) else { return sonuc };
    for g in adaylar.iter().filter(|g| !kedi_modeli_kullanimda || !g.yol.starts_with(ACIKKEN_DOKUNULMAZ)) {
        // Kilitli dosya diğerlerini durdurmaz; sonraki açılışta yeniden denenir.
        if let Ok((_, bayt @ 1..)) = yetimleri_sil(install_root, std::slice::from_ref(g), &HashSet::new(), Some(&paketteki)) {
            sonuc.adet += 1;
            sonuc.bayt += bayt;
        }
    }
    if sonuc.adet > 0 {
        let satir = format!("eski model dosyalari silindi: {} dosya, {} MB", sonuc.adet, sonuc.bayt / 1_000_000);
        crate::secret_store::oturum_gunlugune_yaz(install_root, &satir);
    }
    sonuc
}

/// Kurulu BÜTÜN profillerin dosyaları, ancak kurulum manifestle birebir aynıyken; kuşkulu her durumda `None` (= hiçbir şey silinmez).
fn guncel_paket_dosyalari(manifest_raw: &str, install_root: &Path) -> Option<HashSet<String>> {
    let manifest = crate::Manifest::parse(manifest_raw).ok()?;
    let plan = crate::flow::pending_updates(manifest_raw, install_root).ok()?;
    let geri_alinabilir = install::runtime_old_dir(install_root).exists() || install::app_backup_dir(install_root).exists();
    let profiller = install::read_installed_profiles(install_root);
    if plan.needed() || plan.rollout_bekliyor || geri_alinabilir || profiller.is_empty() || !install::backend_path(install_root).exists() {
        return None;
    }
    for p in &profiller {
        let hedef = crate::flow::birlesik_model_sha(&manifest.model_packages(p).ok()?);
        bilinen(install_root, p).filter(|l| l.sha.eq_ignore_ascii_case(&hedef))?;
    }
    diger_profillerin_kumesi(install_root, "")
}

#[allow(non_snake_case)]
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    pub(crate) fn zip_yaz(yol: &Path, girdiler: &[(&str, &[u8])]) {
        // CY1 (istem 70): tek satır — GitHub'ın Rust kapsam eşlemesi `if let`in koşmayan örtük else kolunu kapanış `}` satırına
        // bağlıyor (yerel araç zinciri bağlamıyor) → fark kapsamında açık test satırı (run 46486479757, taban production-hardening).
        if let Some(u) = yol.parent() { fs::create_dir_all(u).unwrap(); }
        let mut w = zip::ZipWriter::new(fs::File::create(yol).unwrap());
        let o: zip::write::SimpleFileOptions =
            zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for (ad, veri) in girdiler {
            w.start_file(*ad, o).unwrap();
            w.write_all(veri).unwrap();
        }
        w.finish().unwrap();
    }

    fn sha(veri: &[u8]) -> String {
        crate::verify::sha256_akis(&mut &veri[..]).unwrap().0
    }

    fn g(yol: &str, veri: &[u8]) -> ListeGirdisi {
        ListeGirdisi { yol: yol.into(), boyut: veri.len() as u64, sha256: sha(veri) }
    }

    fn dosya(kok: &Path, yol: &str, veri: &[u8]) {
        let p = kok.join(yol);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, veri).unwrap();
    }

    #[test]
    fn DK1_zipten_liste_boyut_sha_ve_parca_sirasi() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a.zip"), d.path().join("b.zip"));
        zip_yaz(&a, &[("ai_models/vet/", b""), ("ai_models/vet/m.onnx", b"AAA"), ("./ai_models/ortak.pt", b"eski")]);
        zip_yaz(&b, &[("ai_models/ortak.pt", b"yeni!")]);
        let l = zipten_liste(&[a.clone(), b]).unwrap();
        assert_eq!(l, vec![g("ai_models/ortak.pt", b"yeni!"), g("ai_models/vet/m.onnx", b"AAA")], "dizin atlanmalı, sonraki parça kazanmalı");
        // güvensiz ad / ai_models dışı / okunamayan zip → bilinmiyor
        zip_yaz(&a, &[("README.txt", b"x")]);
        assert!(zipten_liste(&[a.clone()]).is_none());
        fs::write(&a, b"zip degil").unwrap();
        assert!(zipten_liste(&[a]).is_none());
        assert!(zipten_liste(&[d.path().join("yok.zip")]).is_none());
    }

    #[test]
    fn DK1_bilinen_ancak_sha_kaydiyla_ESLESIRSE() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        kaydet(r, "vet", "ABC", vec![g("ai_models/a", b"1")], vec![]);
        assert!(bilinen(r, "vet").is_none(), "kayıt yokken liste bilinen sayıldı");
        install::record_model_sha(r, "vet", "abc");
        assert_eq!(bilinen(r, "vet").unwrap().dosyalar.len(), 1, "sha eşleşirken (harf duyarsız) bilinmedi");
        install::record_model_sha(r, "vet", "");
        assert!(bilinen(r, "vet").is_none(), "C12: kayıt boşken liste bilinen sayıldı");
        kaydet(r, "home", "", vec![], vec![]);
        install::record_model_sha(r, "home", "");
        assert!(bilinen(r, "home").is_none(), "boş sha boş kayıtla eşleşip bilinen sayıldı");
        fs::write(yol(r), b"{bozuk").unwrap();
        assert!(oku(r).is_empty() && bilinen(r, "vet").is_none());
    }

    #[test]
    fn DK1_gecersiz_kil_eskiyi_ADAYA_tasir_kaydet_ve_kaldir() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        kaydet(r, "vet", "s1", vec![g("ai_models/a", b"1"), g("ai_models/b", b"2")], vec![g("ai_models/c", b"3")]);
        let adaylar = gecersiz_kil(r, "vet");
        assert_eq!(anahtarlar(&adaylar), anahtarlar(&[g("ai_models/a", b""), g("ai_models/b", b""), g("ai_models/c", b"")]));
        let e = oku(r).remove("vet").unwrap();
        assert!(e.sha.is_empty() && e.dosyalar.is_empty() && e.onceki.len() == 3, "{e:?}");
        assert!(!r.join(format!("{DOSYA}.yaziliyor")).exists(), "geçici dosya kaldı");
        kaldir(r, "vet");
        kaldir(r, "yok"); // kayıtsız profil: dokunmaz
        assert!(oku(r).is_empty());
        // yeni profil için de güvenli (kayıt yok)
        assert!(gecersiz_kil(r, "home").is_empty());
    }

    #[test]
    fn DK2_diger_profillerin_kumesi_biri_bilinmiyorsa_None() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        install::add_installed_profiles(r, &["vet".into(), "home".into(), "research".into()]);
        for (p, f) in [("home", "ai_models/h"), ("research", "ai_models/r")] {
            kaydet(r, p, "s", vec![g(f, b"x")], vec![g("ai_models/eski_r", b"y")]);
            install::record_model_sha(r, p, "s");
        }
        let k = diger_profillerin_kumesi(r, "vet").unwrap();
        assert!(k.contains("ai_models/h") && k.contains("ai_models/r") && k.contains("ai_models/eski_r") && k.len() == 3, "{k:?}");
        install::record_model_sha(r, "research", "");
        assert!(diger_profillerin_kumesi(r, "vet").is_none(), "bilinmeyen profil varken küme üretildi");
        kaydet(r, "vet", "s", vec![g("ai_models/v", b"x")], vec![]);
        install::record_model_sha(r, "vet", "s");
        let k = diger_profillerin_kumesi(r, "research").expect("kendisi bilinmiyor diye diğerleri reddedildi");
        assert!(k.contains("ai_models/v") && !k.contains("ai_models/r"), "{k:?}");
    }

    #[test]
    fn DK2_yetim_silinir_ortak_ve_liste_disi_ve_degismis_KALIR() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        dosya(r, "ai_models/vet/kalkan/eski.onnx", b"ESKI");
        dosya(r, "ai_models/vet/kalan.onnx", b"KALAN");
        dosya(r, "ai_models/ortak.pt", b"ORTAK");
        dosya(r, "ai_models/vet/degisti.onnx", b"KULLANICI");
        dosya(r, "ai_models/vet/kullanici_ekledi.onnx", b"U");
        fs::create_dir_all(r.join("ai_models/vet/dizin_oldu")).unwrap();
        let adaylar = vec![
            g("ai_models/vet/kalkan/eski.onnx", b"ESKI"),
            g("ai_models/vet/kalan.onnx", b"KALAN"),
            g("ai_models/ortak.pt", b"ORTAK"),
            g("ai_models/vet/degisti.onnx", b"KAYITTAKI"), // aynı boyut değil
            g("ai_models/vet/degisti2.onnx", b"YOK"),      // diskte yok
            g("ai_models/vet/dizin_oldu", b""),
        ];
        dosya(r, "ai_models/vet/ayni_boy.onnx", b"ABCD");
        let mut adaylar = adaylar;
        adaylar.push(g("ai_models/vet/ayni_boy.onnx", b"WXYZ")); // aynı boyut, farklı sha
        let yeni = anahtarlar(&[g("ai_models/vet/kalan.onnx", b"")]);
        let diger = anahtarlar(&[g("AI_MODELS/ORTAK.PT", b"")]);
        let (kalan, silinen) = yetimleri_sil(r, &adaylar, &yeni, Some(&diger)).unwrap();
        assert!(kalan.is_empty() && silinen == 4, "kalan {kalan:?} silinen {silinen}");
        assert!(!r.join("ai_models/vet/kalkan").exists(), "yetim silinmedi ya da boş dizin budanmadı");
        for f in ["ai_models/vet/kalan.onnx", "ai_models/ortak.pt", "ai_models/vet/degisti.onnx", "ai_models/vet/kullanici_ekledi.onnx", "ai_models/vet/ayni_boy.onnx"] {
            assert!(r.join(f).is_file(), "{f} silindi");
        }
        assert!(r.join("ai_models/vet/dizin_oldu").is_dir());
        // diğer profil bilinmiyorsa hiçbir şey silinmez, adaylar (− yeni) aynen döner
        dosya(r, "ai_models/x.bin", b"X");
        let (kalan, silinen) = yetimleri_sil(r, &[g("ai_models/x.bin", b"X"), g("ai_models/vet/kalan.onnx", b"KALAN")], &yeni, None).unwrap();
        assert!(silinen == 0 && kalan == vec![g("ai_models/x.bin", b"X")] && r.join("ai_models/x.bin").is_file());
    }

    #[cfg(windows)]
    #[test]
    fn DK2_yetim_JUNCTION_ile_kok_disina_cikmaz_ve_kilitli_dosya_HATA() {
        let d = tempfile::tempdir().unwrap();
        let (r, dis) = (d.path().join("kok"), d.path().join("dis"));
        dosya(&dis, "kurban.onnx", b"V");
        fs::create_dir_all(r.join("ai_models")).unwrap();
        let st = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .arg(r.join("ai_models").join("bag"))
            .arg(&dis)
            .output()
            .unwrap();
        assert!(st.status.success());
        let (_, silinen) = yetimleri_sil(&r, &[g("ai_models/bag/kurban.onnx", b"V")], &HashSet::new(), Some(&HashSet::new())).unwrap();
        assert!(silinen == 0 && dis.join("kurban.onnx").is_file(), "junction üzerinden kök DIŞI silindi");
        fs::remove_dir(r.join("ai_models").join("bag")).unwrap();
        // kilitli (paylaşımsız açık) dosya → Err (çağıran sha yazmaz)
        dosya(&r, "ai_models/kilitli.onnx", b"K");
        use std::os::windows::fs::OpenOptionsExt;
        let _tut = fs::OpenOptions::new().read(true).share_mode(1).open(r.join("ai_models/kilitli.onnx")).unwrap();
        let e = yetimleri_sil(&r, &[g("ai_models/kilitli.onnx", b"K")], &HashSet::new(), Some(&HashSet::new()));
        assert!(matches!(e, Err(FlowError::ProfilKaldirma(_))), "{e:?}");
    }

    #[test]
    fn DK1_gocla_zip_sha_kayitla_tutarsa_liste_URETIR() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let z = install::cache_dir(r).join("vet.zip");
        zip_yaz(&z, &[("ai_models/vet/m.onnx", b"MODEL")]);
        let zsha = crate::verify::sha256_file(&z).unwrap();
        let boyut = fs::metadata(&z).unwrap().len();
        let plat = crate::platform::current();
        let man = |sha: &str, boy: u64| {
            format!(
                r#"{{"schema":2,"version":"9.9.9","runtimes":{{"{plat}":{{"url":"https://github.com/a/base.zip","sha256":"{}","size":10}}}},
                    "models":{{"vet":{{"url":"https://github.com/a/vet.zip","sha256":"{sha}","size":{boy}}}}}}}"#,
                "a".repeat(64)
            )
        };
        install::add_installed_profiles(r, &["vet".into(), "yok".into()]);
        assert_eq!(listeleri_gocla("bozuk", r), 0);
        install::record_model_sha(r, "vet", &zsha);
        assert_eq!(listeleri_gocla(&man(&"b".repeat(64), boyut), r), 0, "manifest sha kayıttan farklıyken (bekleyen güncelleme) göç yapıldı");
        assert_eq!(listeleri_gocla(&man(&zsha, boyut + 1), r), 0, "boyut tutmazken göç yapıldı");
        install::record_model_sha(r, "vet", &"c".repeat(64));
        assert_eq!(listeleri_gocla(&man(&"c".repeat(64), boyut), r), 0, "zip'in gerçek sha'sı kayıtla tutmazken göç yapıldı");
        install::record_model_sha(r, "vet", &zsha);
        assert_eq!(listeleri_gocla(&man(&zsha, boyut), r), 1);
        assert_eq!(bilinen(r, "vet").unwrap().dosyalar, vec![g("ai_models/vet/m.onnx", b"MODEL")]);
        assert_eq!(listeleri_gocla(&man(&zsha, boyut), r), 0, "bilinen liste yeniden üretildi");
        // zip okunamaz (güvensiz ad) → liste yok
        kaldir(r, "vet");
        zip_yaz(&z, &[("README.txt", b"MODEL")]);
        let zsha = crate::verify::sha256_file(&z).unwrap();
        install::record_model_sha(r, "vet", &zsha);
        assert_eq!(listeleri_gocla(&man(&zsha, fs::metadata(&z).unwrap().len()), r), 0);
    }

    /// #56 sahnesi: güncel kurulum (runtime manifestle aynı, `vet` profilinin listesi biliniyor) + tarihî ürün dosyaları + dokunulmayacaklar.
    fn eski_sahne(r: &Path) -> (String, Vec<ListeGirdisi>) {
        let exe = install::backend_path(r);
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        fs::write(exe, b"exe").unwrap();
        install::record_base_sha(r, &"a".repeat(64));
        install::add_installed_profiles(r, &["vet".into()]);
        kaydet(r, "vet", &"b".repeat(64), vec![g("ai_models/ai_hub/cat_thermal/m.onnx", b"PAKETTE")], vec![]);
        install::record_model_sha(r, "vet", &"b".repeat(64));
        for (y, v) in [
            ("ai_models/ai_hub/cat_thermal/m.onnx", b"PAKETTE".as_slice()),
            ("ai_models/ai_hub/em_kedi/eski.onnx", b"ESKI-MODEL"),
            ("ai_models/ai_hub/inference_cat_organ/models/organ.onnx", b"ORGAN"),
            ("ai_models/ai_hub/em_petri/degisti.onnx", b"HOCANIN"),
            ("ai_models/ai_hub/em_kedi/hoca_yeni.onnx", b"HOCA"),
            ("ai_models/ai_hub/odak/veri/kal_1/model.onnx", b"KAL"),
            ("ai_models/ft_bekleyen/model.pt", b"FT"),
            ("ai_models/ai_hub/taninmayan/x.onnx", b"X"),
        ] {
            dosya(r, y, v);
        }
        let plat = crate::platform::current();
        let m = format!(
            r#"{{"schema":2,"version":"9.9.9","runtimes":{{"{plat}":{{"url":"https://github.com/a/base.zip","sha256":"{}","size":10}}}},
                "models":{{"vet":{{"url":"https://github.com/a/vet.zip","sha256":"{}","size":7}}}}}}"#,
            "a".repeat(64),
            "b".repeat(64)
        );
        let adaylar = vec![
            g("ai_models/ai_hub/cat_thermal/m.onnx", b"PAKETTE"), // tabloda olsa da pakette → KALIR
            g("ai_models/ai_hub/em_kedi/eski.onnx", b"ESKI-MODEL"),
            g("ai_models/ai_hub/inference_cat_organ/models/organ.onnx", b"ORGAN"),
            g("ai_models/ai_hub/em_petri/degisti.onnx", b"URUNUNK"), // aynı boyut, başka içerik → KALIR
            g("ai_models/ai_hub/em_petri/yok.onnx", b"YOK"),
        ];
        (m, adaylar)
    }

    const KALACAKLAR: [&str; 6] = [
        "ai_models/ai_hub/cat_thermal/m.onnx",
        "ai_models/ai_hub/em_petri/degisti.onnx",
        "ai_models/ai_hub/em_kedi/hoca_yeni.onnx",
        "ai_models/ai_hub/odak/veri/kal_1/model.onnx",
        "ai_models/ft_bekleyen/model.pt",
        "ai_models/ai_hub/taninmayan/x.onnx",
    ];

    /// 2.4.5 #56 ÖNCE-KIRMIZI: hiçbir pakette olmayan eski ürün modeli silinir ve miktarı günlüğe yazılır; paketteki, değiştirilmiş,
    /// kullanıcının / hocanın koyduğu ve tanınmayan dosya kalır. Arka uç açıkken yolunu tutabileceği klasör sonraki açılışa kalır.
    #[test]
    fn KRITIK_245_56_eski_urun_modeli_SILINIR_kullanicinin_ve_paketin_dosyasi_KALIR() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let (m, adaylar) = eski_sahne(r);
        assert_eq!(eski_dosyalari_sil_ile(&adaylar, &m, r, true), EskiTemizlik { adet: 1, bayt: 10 });
        assert!(r.join(&adaylar[2].yol).is_file(), "arka uç açıkken kedi organ modeli silindi");
        assert_eq!(eski_dosyalari_sil_ile(&adaylar, &m, r, false), EskiTemizlik { adet: 1, bayt: 5 });
        assert!(!r.join("ai_models/ai_hub/inference_cat_organ").exists(), "boş klasör kaldı");
        for f in KALACAKLAR {
            assert!(r.join(f).is_file(), "{f} silindi");
        }
        assert_eq!(eski_dosyalari_sil_ile(&adaylar, &m, r, false), EskiTemizlik::default(), "silinecek kalmamışken silme sayıldı");
        let gunluk = fs::read_to_string(crate::secret_store::oturum_gunlugu_path(r)).unwrap();
        assert_eq!(gunluk.matches("eski model dosyalari silindi: 1 dosya").count(), 2, "{gunluk}");
    }

    /// 2.4.5 #56: kuşkulu her durumda HİÇBİR ŞEY silinmez.
    #[test]
    fn KRITIK_245_56_manifest_okunamaz_geri_alma_acik_ya_da_liste_bilinmezken_HICBIR_SEY_silinmez() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let (m, adaylar) = eski_sahne(r);
        let sil = |m: &str| eski_dosyalari_sil_ile(&adaylar, m, r, false).adet;
        assert_eq!(sil("{bozuk"), 0, "manifest okunamadı");
        assert_eq!(sil(&m.replace(&"a".repeat(64), &"c".repeat(64))), 0, "program güncellemesi bekliyor");
        assert_eq!(sil(&m.replace(&"b".repeat(64), &"c".repeat(64))), 0, "model güncellemesi bekliyor");
        assert_eq!(sil(&m.replace(r#""vet":"#, r#""home":"#)), 0, "kurulu profil manifestte yok");
        for yedek in [install::runtime_old_dir(r), install::app_backup_dir(r)] {
            fs::create_dir_all(&yedek).unwrap();
            assert_eq!(sil(&m), 0, "eski sürüme dönüş hâlâ mümkün: {yedek:?}");
            fs::remove_dir_all(&yedek).unwrap();
        }
        let liste = fs::read(yol(r)).unwrap();
        fs::remove_file(yol(r)).unwrap();
        assert_eq!(sil(&m), 0, "profilin dosya listesi bilinmiyor");
        fs::write(yol(r), liste).unwrap();
        let exe = install::backend_path(r);
        fs::rename(&exe, exe.with_extension("yok")).unwrap();
        assert_eq!(sil(&m), 0, "program kurulu değil");
        fs::rename(exe.with_extension("yok"), &exe).unwrap();
        assert_eq!(sil(&m), 2, "ön koşul: sahne sağlamken temizlik koşmalı");
    }

    /// Gömülü tablo okunur; yalnız ürünün model klasörlerini söyler (kalibrasyon ve bekleyen modeller tabloya giremez).
    #[test]
    fn KRITIK_245_56_gomulu_tablo_OKUNUR_ve_yalniz_urun_klasorleri() {
        let v: Vec<ListeGirdisi> = serde_json::from_str(ESKI_URUN_DOSYALARI).unwrap();
        assert!(v.len() >= 38 && v.iter().map(|g| g.boyut).sum::<u64>() > 800_000_000, "{}", v.len());
        for g in &v {
            assert_eq!(crate::flow::model_yolunu_normalize_et(&g.yol).unwrap().as_deref(), Some(g.yol.as_str()));
            assert!(g.yol.starts_with("ai_models/ai_hub/") && !g.yol.contains("/odak/") && g.sha256.len() == 64, "{g:?}");
        }
        let d = tempfile::tempdir().unwrap();
        let (m, _) = eski_sahne(d.path());
        let y = "ai_models/ai_hub/inference_human_kidney_disease/best_model.txt";
        dosya(d.path(), y, b"ExtraTrees\r\n");
        assert_eq!(eski_dosyalari_sil(&m, d.path(), true), EskiTemizlik { adet: 1, bayt: 12 });
        assert!(!d.path().join(y).exists());
    }
}
