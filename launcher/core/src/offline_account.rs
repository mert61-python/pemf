// Author: mertaygn, cglrgrkn
//! ÇEVRİMDIŞI AÇMA KAYDI (2.4.5 #40): «Beni hatırla» işaretlenmemişken internet kesilirse «Çevrimdışı başlat», bu bilgisayarda daha önce
//! sunucuyla doğrulanmış hesabı yerelde açar. Eskiden program açılıyor ama internet isteyen giriş ekranında kalıyordu: cihaz kullanılamıyordu.
//!
//! NE SAKLANIR: hesap başına e-posta + rastgele tuz + şifreden türetilen, geri döndürülemeyen doğrulama değeri (PBKDF2-HMAC-SHA256,
//! 600.000 tur) + doğrulama zamanı. Dosyanın tamamı Windows kullanıcı kasasıyla (DPAPI, `secret_store`) şifrelenir. ŞİFRE ve oturum
//! jetonu SAKLANMAZ, günlüğe yazılmaz. Yerel açılış bulut yetkisi vermez: jeton yoktur, bulut işleri yeniden giriş ister.
//!
//! NE ZAMAN YAZILIR: yalnız başlatıcıda internetliyken BAŞARILI girişte. NE ZAMAN SİLİNİR: başlatıcıda ya da pencerede «Çıkış yap» · sunucu
//! oturumu iptal ettiyse · sunucu o şifreyi artık kabul etmiyorsa · pencerede şifre değişti / hesap silindi (`cevrimdisi_sil`) · kaldırma.
//! Son ikisini sunucu bildirir; bildirim diskte de durur (`SILME_ISARETI_DOSYASI`), sunucu o arada çökse de uygulanır (2.4.5 #2).
//! Süre sınırı YOK (Y57: internetsiz klinik kilitlenmez). Windows dışında kasa olmadığı için hiç yazılmaz.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::secret_store;

/// Kurulum kökünde; kaldırmada `hooks.nsi` siler, profil paketi yazamaz (`extract::PROFILE_FORBIDDEN_TOP`).
pub const CEVRIMDISI_HESAP_DOSYASI: &str = "auth_offline.bin";

/// Sunucunun bıraktığı silme işareti: `{hesabın özeti: bildirimin anı}` (e-posta / şifre / jeton YOK) + pencerede çıkışta `"cikis": an`. Yolu
/// sunucuya `install::ENV_CEVRIMDISI_SIL` ile verilir, burada okununca kaldırılır.
pub const SILME_ISARETI_DOSYASI: &str = "auth_offline_revoked.json";

/// İşarette «pencerede çıkış yapıldı» anahtarı (sunucudaki eşi `auth_router._sil_isareti_birak`).
const CIKIS: &str = "cikis";

/// PBKDF2 tur sayısı (OWASP önerisi). Kayıtta da durur: ileride artarsa eski kayıt kendi turuyla doğrulanır.
const TUR: u64 = 600_000;

/// Bir bilgisayarda en çok bu kadar hesap; dolunca en eski doğrulanan düşer.
const AZAMI_HESAP: usize = 8;

/// Oku → değiştir → yaz adımları iç içe geçmesin (giriş ile 60 sn'lik oturum döngüsü aynı anda koşabilir).
static KILIT: Mutex<()> = Mutex::new(());

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Kayit {
    email: String,
    tuz: [u8; 16],
    ozet: [u8; 32],
    tur: u64,
    /// Sunucuyla son doğrulama (Unix saniye).
    an: i64,
}

impl Kayit {
    fn hesap_mi(&self, email: &str) -> bool {
        self.email == sade_adres(email)
    }

    /// Kayıt `an`daki bildirimden eski mi? Anı şu saatten İLERİDE olan kayıt da eskidir: saat ileriyken yazılmış, sonra saat düzeltilmiş.
    fn eski_mi(&self, an: i64) -> bool {
        self.an <= an || self.an > crate::auth::now_unix()
    }
}

/// Adresin sunucudaki hâli: kırpılmış, harf harf küçültülmüş (sunucu Go `strings.ToLower`). Türkçe klavyeyle yazılan `İsmail@…` sunucudan
/// `ismail@…` diye döner; kayıt yazılan adla dursa çıkış ve şifre değişikliği onu bulamazdı.
pub fn sade_adres(email: &str) -> String {
    email.trim().chars().filter_map(|c| c.to_lowercase().next()).collect()
}

pub fn yol(install_root: &Path) -> PathBuf {
    install_root.join(CEVRIMDISI_HESAP_DOSYASI)
}

/// Dosya yok / çözülemiyor / bozuk → boş (= hiçbir hesap yerelde açılmaz).
fn oku(install_root: &Path) -> Vec<Kayit> {
    std::fs::read(yol(install_root))
        .ok()
        .and_then(|b| secret_store::unprotect(&b))
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

/// Atomik yazım (aynı dizinde geçici dosya + yeniden adlandırma); kayıt kalmadıysa dosya silinir.
fn yaz(install_root: &Path, kayitlar: &[Kayit]) -> bool {
    let hedef = yol(install_root);
    if kayitlar.is_empty() {
        return std::fs::remove_file(&hedef).is_ok();
    }
    let Some(sifreli) = serde_json::to_vec(kayitlar).ok().and_then(|j| secret_store::protect(&j)) else { return false };
    let gecici = install_root.join(format!("{CEVRIMDISI_HESAP_DOSYASI}.{}.tmp", std::process::id()));
    let _ = std::fs::create_dir_all(install_root);
    let oldu = std::fs::write(&gecici, sifreli).is_ok() && std::fs::rename(&gecici, &hedef).is_ok();
    if !oldu {
        let _ = std::fs::remove_file(&gecici);
    }
    oldu
}

/// Sunucuyla BAŞARILI girişten sonra: hesabın doğrulama değerini yaz ya da yenile. Döner: yazıldı mı.
pub fn kaydet(install_root: &Path, email: &str, sifre: &str, simdi: i64) -> bool {
    if email.trim().is_empty() || sifre.is_empty() {
        return false;
    }
    let Some(tuz) = rastgele_tuz() else { return false };
    let Some(ozet) = turet(sifre, &tuz, TUR) else { return false };
    let _kilit = KILIT.lock().unwrap_or_else(|e| e.into_inner());
    let mut v = oku(install_root);
    v.retain(|k| !k.hesap_mi(email));
    v.push(Kayit { email: sade_adres(email), tuz, ozet, tur: TUR, an: simdi });
    v.sort_by_key(|k| std::cmp::Reverse(k.an));
    v.truncate(AZAMI_HESAP);
    yaz(install_root, &v)
}

/// Bu e-posta + şifre bu bilgisayarda daha önce sunucuyla doğrulandı mı? Yalnız yerel dosya okunur, ağa çıkılmaz. Kayıt sunucunun kabul
/// ettiği şifreyi tutar; yazılan, girişteki gibi önce aynen sonra boşluksuz denenir (#Z1).
pub fn dogrula(install_root: &Path, email: &str, sifre: &str) -> bool {
    let Some(k) = isaretleri_uygula(install_root).into_iter().find(|k| k.hesap_mi(email)) else { return false };
    crate::auth::iki_bicimden_biri(sifre, |s| {
        turet(s, &k.tuz, k.tur).is_some_and(|o| o.iter().zip(&k.ozet).fold(0u8, |fark, (a, b)| fark | (a ^ b)) == 0)
    })
}

/// Hesabın kaydını sil (çıkış, iptal edilen oturum, eskiyen şifre).
pub fn sil(install_root: &Path, email: &str) {
    eskiyse_sil(install_root, email, i64::MAX);
}

/// Hesabın kaydı `an` ya da daha önce yazıldıysa sil: penceredeki şifre değişikliğinden SONRA yapılan yeni giriş korunur.
pub fn eskiyse_sil(install_root: &Path, email: &str, an: i64) {
    kosulla_sil(install_root, email, |k| k.eski_mi(an));
}

/// Dönen: silinecek kayıt kalmadı mı (diske yazılamadıysa `false`).
fn kosulla_sil(install_root: &Path, email: &str, eski: impl Fn(&Kayit) -> bool) -> bool {
    let _kilit = KILIT.lock().unwrap_or_else(|e| e.into_inner());
    let mut v = oku(install_root);
    let once = v.len();
    v.retain(|k| !(k.hesap_mi(email) && eski(k)));
    v.len() == once || yaz(install_root, &v)
}

/// Sunucunun yanıtındaki silme bildirimi. Sunucu onu kapanana dek 60 sn'de bir yineler: anı ileride görünen kayıt yalnız bildirim İLK
/// uygulanırken eski sayılır. Sonra yapılan girişin kaydı, bilgisayarın saati geri alınsa da kalır (147V V-2).
pub fn bildirimi_uygula(install_root: &Path, email: &str, an: i64) {
    static UYGULANAN: Mutex<BTreeSet<(PathBuf, String, i64)>> = Mutex::new(BTreeSet::new());
    let mut uygulanan = UYGULANAN.lock().unwrap_or_else(|e| e.into_inner());
    let bu = (install_root.to_path_buf(), sade_adres(email), an);
    let ilk = !uygulanan.contains(&bu);
    if kosulla_sil(install_root, email, |k| k.an <= an || (ilk && k.eski_mi(an))) {
        uygulanan.insert(bu);
    }
}

/// İşaretin okunan içeriği + dosyanın BAŞKASINA KAPALI tutamacı (#Z4): elde tutulurken sunucu üstüne yazamaz (kısa bekleyip yeniden dener,
/// `auth_router._sil_isareti_birak`) → okunmamış bildirim silinmez. Kapalı açılamıyorsa (salt okunur) yalnız içerik; işaret yoksa `None`.
fn isareti_ac(isaret: &Path) -> Option<(BTreeMap<String, i64>, Option<File>)> {
    let mut o = File::options();
    o.read(true).write(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Foundation::{GENERIC_READ, GENERIC_WRITE};
        o.access_mode(GENERIC_READ | GENERIC_WRITE | windows_sys::Win32::Storage::FileSystem::DELETE).share_mode(0);
    }
    let mut ham = Vec::new();
    for _ in 0..10 {
        match o.open(isaret) {
            Ok(mut f) => {
                f.read_to_end(&mut ham).ok()?;
                return Some((serde_json::from_slice(&ham).unwrap_or_default(), Some(f)));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
            Err(_) => std::thread::sleep(std::time::Duration::from_millis(20)), // sunucu o anda yazıyor olabilir
        }
    }
    std::fs::read(isaret).ok().map(|b| (serde_json::from_slice(&b).unwrap_or_default(), None))
}

/// İşareti tutamacından siler: araya giren yazım silinemez.
#[cfg(windows)]
fn isareti_sil(_isaret: &Path, f: File) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{FileDispositionInfo, SetFileInformationByHandle, FILE_DISPOSITION_INFO};
    let bilgi = FILE_DISPOSITION_INFO { DeleteFile: 1 };
    // SAFETY: tutamaç yaşayan `f`nin; gösterici ve boyut aynı yerel yapının.
    unsafe {
        SetFileInformationByHandle(f.as_raw_handle(), FileDispositionInfo, std::ptr::from_ref(&bilgi).cast(), size_of_val(&bilgi) as u32);
    }
}

#[cfg(not(windows))]
fn isareti_sil(isaret: &Path, _f: File) {
    let _ = std::fs::remove_file(isaret);
}

/// Sunucunun diske bıraktığı silme işaretini uygula, sonra kaldır; kalan geçerli kayıtları döner. Hem 60 sn'lik oturum döngüsünde hem
/// yerelde açmadan ÖNCE koşar: bildirimden hemen sonra sunucu da bilgisayar da kapansa eski şifre açmaz. Kayıt diskten silinemezse
/// işaret kalır (sonraki okumada yeniden denenir), hesap yine açılmaz. Çıkış da yazılıysa işareti yalnız `cikisi_uygula` harcar.
pub fn isaretleri_uygula(install_root: &Path) -> Vec<Kayit> {
    let _kilit = KILIT.lock().unwrap_or_else(|e| e.into_inner());
    let mut v = oku(install_root);
    let isaret = install_root.join(SILME_ISARETI_DOSYASI);
    let Some((anlar, dosya)) = isareti_ac(&isaret) else { return v };
    let once = v.len();
    v.retain(|k| !anlar.get(&ozet_adi(&k.email)).is_some_and(|an| k.eski_mi(*an)));
    if !anlar.contains_key(CIKIS) && (v.len() == once || yaz(install_root, &v)) {
        if let Some(f) = dosya {
            isareti_sil(&isaret, f);
        }
    }
    v
}

/// Pencerede çıkış diskteki işarette yazılıysa onu işaretten düşürür, SONRA `kapat`ı çağırır. Çıkış yazılı değilse, işaret yoksa ya da
/// okunamıyorsa hiçbir şey yapılmaz: çökme ve bozuk dosya oturumu düşürmez. Düşürülemeyen işaret de uygulanmaz (her okumada yeni girişi silerdi).
pub fn cikisi_uygula(install_root: &Path, kapat: impl FnOnce()) {
    let dustu = {
        let _kilit = KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let Some((mut anlar, Some(mut f))) = isareti_ac(&install_root.join(SILME_ISARETI_DOSYASI)) else { return };
        let cikis = anlar.remove(CIKIS).is_some();
        let yeni = serde_json::json!(anlar).to_string();
        cikis && f.rewind().is_ok() && f.write_all(yeni.as_bytes()).is_ok() && f.set_len(yeni.len() as u64).is_ok()
    };
    if dustu {
        kapat();
        isaretleri_uygula(install_root);
    }
}

/// Hesabın işaretteki adı (sunucudaki eşi `auth_router._sil_isareti_birak`).
fn ozet_adi(email: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(email.trim().to_ascii_lowercase()).iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(windows)]
fn turet(sifre: &str, tuz: &[u8; 16], tur: u64) -> Option<[u8; 32]> {
    use windows_sys::Win32::Security::Cryptography::{BCryptDeriveKeyPBKDF2, BCRYPT_HMAC_SHA256_ALG_HANDLE};
    let mut cikti = [0u8; 32];
    let s = sifre.as_bytes();
    // SAFETY: göstericiler ve uzunluklar bu işlevin yaşayan dilimlerinden; çıktı arabelleği 32 bayt.
    let durum = unsafe {
        BCryptDeriveKeyPBKDF2(
            BCRYPT_HMAC_SHA256_ALG_HANDLE,
            s.as_ptr(),
            s.len() as u32,
            tuz.as_ptr(),
            tuz.len() as u32,
            tur,
            cikti.as_mut_ptr(),
            cikti.len() as u32,
            0,
        )
    };
    (durum == 0).then_some(cikti)
}

#[cfg(windows)]
fn rastgele_tuz() -> Option<[u8; 16]> {
    use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
    let mut tuz = [0u8; 16];
    // SAFETY: arabellek ve uzunluğu aynı diziden; algoritma tutamacı bu bayrakla boş olmalıdır.
    let durum = unsafe { BCryptGenRandom(std::ptr::null_mut(), tuz.as_mut_ptr(), tuz.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    (durum == 0).then_some(tuz)
}

/// Windows dışı: işletim sistemi kasası yok (bkz. `secret_store`) → kayıt hiç yazılmaz, çevrimdışı hesap açılmaz.
#[cfg(not(windows))]
fn turet(_sifre: &str, _tuz: &[u8; 16], _tur: u64) -> Option<[u8; 32]> {
    None
}

#[cfg(not(windows))]
fn rastgele_tuz() -> Option<[u8; 16]> {
    None
}

#[cfg(all(test, windows))]
#[allow(non_snake_case)]
mod tests {
    use super::*;

    /// Beklenen değerler bağımsız hesap (Python `hashlib.pbkdf2_hmac`); ikincisi Türkçe harfli şifre.
    #[test]
    fn KRITIK_245_40_turetme_PBKDF2_HMAC_SHA256_ile_AYNI() {
        let onaltilik = |b: [u8; 32]| b.iter().map(|x| format!("{x:02x}")).collect::<String>();
        assert_eq!(onaltilik(turet("password", b"saltsaltsaltsalt", 1).unwrap()), "b13d6697e99cd6d1745da097ee03e4be501341e76fe9161a788de3d4cd0be219");
        assert_eq!(onaltilik(turet("şifre Ğ1", b"0123456789abcdef", 4096).unwrap()), "c61917ceb52001c5d4851a87c686a6a77fcc09315dc903389b289392f53223e4");
    }

    /// 2.4.5 #40 ÖNCE-KIRMIZI: doğrulanmış hesap doğru şifreyle açılır; yanlış şifre, tanınmayan hesap ve boş alan açılmaz. Diskte ne
    /// şifre ne e-posta okunur.
    #[test]
    fn KRITIK_245_40_dogrulanmis_hesap_ACILIR_yanlis_sifre_ve_yabanci_hesap_ACILMAZ() {
        let d = tempfile::tempdir().unwrap();
        let r = &d.path().join("kok"); // kök henüz yok: ilk girişte oluşur
        assert!(!dogrula(r, "vet@klinik.com", "Gizli-1"), "hiç doğrulanmamış hesap açıldı");
        assert!(kaydet(r, " Vet@Klinik.com ", "Gizli-1", 100));
        assert!(dogrula(r, "vet@klinik.com", "Gizli-1"), "doğrulanmış hesap açılmadı");
        for (e, s) in [("vet@klinik.com", "gizli-1"), ("vet@klinik.com", ""), ("baska@klinik.com", "Gizli-1"), ("", "Gizli-1")] {
            assert!(!dogrula(r, e, s), "{e:?} yanlış bilgiyle açıldı");
        }
        assert!(!kaydet(r, "", "x", 1) && !kaydet(r, "a@b.c", "", 1), "boş hesap / şifre yazıldı");
        let ham = std::fs::read(yol(r)).unwrap();
        for acik in ["Gizli-1", "klinik"] {
            assert!(!ham.windows(acik.len()).any(|p| p.eq_ignore_ascii_case(acik.as_bytes())), "diskte düz metin: {acik}");
        }
        // Aynı şifre iki hesapta aynı değeri üretmez (tuz) ve şifre değişince eski şifre açmaz.
        kaydet(r, "ikinci@klinik.com", "Gizli-1", 101);
        let v = oku(r);
        assert!(v.len() == 2 && v[0].ozet != v[1].ozet && v[0].tuz != v[1].tuz);
        kaydet(r, "vet@klinik.com", "Yeni-2", 102);
        assert!(!dogrula(r, "vet@klinik.com", "Gizli-1") && dogrula(r, "vet@klinik.com", "Yeni-2"));
        assert_eq!(oku(r).len(), 2, "aynı hesap iki kez yazıldı");
    }

    /// 2.4.5 #Z1: internetsiz açma da girişteki kuralla — yazıldığı gibi, olmazsa boşluksuz. İç boşluk ve eksik boşluk uydurulmaz.
    #[test]
    fn KRITIK_245_Z1_internetsiz_acma_sifreyi_YAZILDIGI_gibi_sonra_BOSLUKSUZ_dener() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        for (kayitli, yazilan, acar) in [
            ("Gizli 1", " Gizli 1\t", true),
            ("Gizli 1", "\u{feff}Gizli 1", true),
            ("Gizli 1 ", "Gizli 1 ", true),
            ("Gizli 1 ", "Gizli 1", false),
            ("Gizli 1", "Gizli1", false),
            ("Gizli 1", "  ", false),
        ] {
            assert!(kaydet(r, "vet@k.tr", kayitli, 100));
            assert_eq!(dogrula(r, "vet@k.tr", yazilan), acar, "kayıtlı {kayitli:?} · yazılan {yazilan:?}");
        }
    }

    /// 147O O-3 ÖNCE-KIRMIZI: bilgisayarın saati ileriyken giriş yapılmış, saat düzeltildikten sonra şifre değişmiş. İşaretin anı kayıttan küçük
    /// kalıyordu: kayıt silinmiyor, işaret kaldırılıyor, eski şifre internetsiz açmayı sürdürüyordu. Sunucunun yanıtıyla gelen bildirim de aynı.
    #[test]
    fn KRITIK_147O_3_saat_GERI_alindiktan_sonra_sifre_degisince_eski_sifre_ACMAZ() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let simdi = crate::auth::now_unix();
        assert!(kaydet(r, "vet@k.tr", "Eski-1", simdi + 86_400) && dogrula(r, "vet@k.tr", "Eski-1"));
        std::fs::write(r.join(SILME_ISARETI_DOSYASI), format!(r#"{{"{}":{simdi}}}"#, ozet_adi("vet@k.tr"))).unwrap();
        assert!(!dogrula(r, "vet@k.tr", "Eski-1"), "saat geri alınmışken değişen şifrenin eskisi internetsiz açıyor");
        assert!(kaydet(r, "vet@k.tr", "Eski-1", simdi + 86_400));
        bildirimi_uygula(r, "vet@k.tr", simdi);
        assert!(oku(r).is_empty(), "yanıtla gelen bildirim kaydı silmedi");
    }

    /// 147V V-2 ÖNCE-KIRMIZI: çıkıştan sonra yeniden giriş yapılmış, ardından saat giriş anından geriye düzelmiş. Sunucu eski bildirimi her
    /// 60 sn'de yinelediği için geçerli yeni kayıt siliniyordu. Bildirimden eski kayıt yinelemede de silinir.
    #[test]
    #[allow(non_snake_case)]
    fn KRITIK_147V_2_yinelenen_bildirim_SONRAKI_girisi_saat_geri_alininca_SILMEZ() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let simdi = crate::auth::now_unix();
        assert!(kaydet(r, "vet@k.tr", "Eski-1", simdi - 400));
        bildirimi_uygula(r, "vet@k.tr", simdi - 300);
        assert!(oku(r).is_empty(), "çıkış bildirimi eski kaydı silmedi");
        assert!(kaydet(r, "vet@k.tr", "Yeni-1", simdi + 86_400));
        bildirimi_uygula(r, "Vet@K.tr", simdi - 300);
        assert!(dogrula(r, "vet@k.tr", "Yeni-1"), "yinelenen bildirim sonraki girişin kaydını sildi");
        assert!(kaydet(r, "vet@k.tr", "Eski-1", simdi - 400));
        bildirimi_uygula(r, "vet@k.tr", simdi - 300);
        assert!(oku(r).is_empty(), "bildirimden eski kayıt yinelemede kaldı");
        assert!(kaydet(r, "vet@k.tr", "Yeni-1", simdi + 86_400));
        bildirimi_uygula(r, "vet@k.tr", simdi - 200);
        assert!(oku(r).is_empty(), "YENİ bildirim (şifre yeniden değişti) ileri saatli kaydı silmedi");
    }

    /// Kayıt diskten silinemediyse bildirim uygulanmış sayılmaz: sonraki yineleme yeniden dener.
    #[test]
    #[cfg(windows)]
    fn silinemeyen_kayit_sonraki_bildirimde_yeniden_denenir() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let simdi = crate::auth::now_unix();
        assert!(kaydet(r, "vet@k.tr", "Eski-1", simdi + 86_400));
        let tutan = std::os::windows::fs::OpenOptionsExt::share_mode(std::fs::OpenOptions::new().read(true), 1).open(yol(r)).unwrap();
        bildirimi_uygula(r, "vet@k.tr", simdi);
        assert_eq!(oku(r).len(), 1, "aparat: başka programın tuttuğu dosya silindi");
        drop(tutan);
        bildirimi_uygula(r, "vet@k.tr", simdi);
        assert!(oku(r).is_empty(), "silinemeyen kayıt bir daha denenmedi");
    }

    /// 2.4.5 #40: çıkış yalnız o hesabı kapatır, son kayıt gidince dosya kalmaz; pencerede şifre değiştikten SONRAKİ giriş korunur.
    #[test]
    fn KRITIK_245_40_cikis_ve_sifre_degisikligi_HESABI_KAPATIR_sonraki_giris_KALIR() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        kaydet(r, "a@k.tr", "A-1", 100);
        kaydet(r, "b@k.tr", "B-1", 100);
        sil(r, "A@K.TR");
        assert!(!dogrula(r, "a@k.tr", "A-1") && dogrula(r, "b@k.tr", "B-1"), "çıkış yanlış hesabı kapattı");
        eskiyse_sil(r, "b@k.tr", 99);
        assert!(dogrula(r, "b@k.tr", "B-1"), "şifre değişikliğinden sonraki giriş silindi");
        eskiyse_sil(r, "b@k.tr", 100);
        assert!(!yol(r).exists(), "son hesap gidince dosya kaldı");
        sil(r, "b@k.tr"); // kayıt yokken de güvenli
    }

    /// 147U/2: diskteki çıkış yalnız bir kez uygulanır. İşaret yok / bozuk / yalnız şifre değişikliği / yazılamıyor → oturuma dokunulmaz.
    #[test]
    fn KRITIK_147U_2_cikis_isareti_BIR_KEZ_uygulanir_belirsizlikte_UYGULANMAZ() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let isaret = r.join(SILME_ISARETI_DOSYASI);
        let vet = ozet_adi("vet@klinik.com");
        let uygula = || {
            let mut kez = 0;
            cikisi_uygula(r, || kez += 1);
            kez
        };
        assert_eq!(uygula(), 0, "işaret yokken çıkış uygulandı");
        for icerik in ["bozuk".to_string(), r#"{"cikis":"#.into(), "[]".into(), format!("{{\"{vet}\":100}}")] {
            std::fs::write(&isaret, &icerik).unwrap();
            assert_eq!(uygula(), 0, "{icerik}");
            assert_eq!(std::fs::read_to_string(&isaret).unwrap(), icerik, "çıkış yazmayan işarete dokunuldu");
        }
        assert!(kaydet(r, "vet@klinik.com", "A-1", 100));
        std::fs::write(&isaret, format!("{{\"{vet}\":100,\"cikis\":100}}")).unwrap();
        assert!(!dogrula(r, "vet@klinik.com", "A-1") && isaret.exists(), "çıkış uygulanmadan işaret harcandı");
        let salt_okunur = |acik: bool| {
            let mut p = std::fs::metadata(&isaret).unwrap().permissions();
            p.set_readonly(acik);
            std::fs::set_permissions(&isaret, p).unwrap();
        };
        salt_okunur(true);
        assert_eq!(uygula(), 0, "düşürülemeyen işaret her okumada yeni girişi silerdi");
        salt_okunur(false);
        assert_eq!((uygula(), uygula()), (1, 0));
        assert!(!isaret.exists() && oku(r).is_empty());
    }

    /// 2.4.5 #2 ÖNCE-KIRMIZI: sunucu bildirimden sonra çökse de diskteki işaret hesabı kapatır (döngü beklenmeden, açma anında) ve kalkar.
    /// Bildirimden sonraki giriş, başka hesap ve bozuk işaret hiçbir kaydı düşürmez.
    #[test]
    fn KRITIK_245_2_sunucunun_DISKTEKI_isareti_eski_sifreyi_KAPATIR_ve_okununca_KALKAR() {
        const VET: &str = "0a64d6e52ed51f746fd78c0b7c26ce41b5cd4d5a1e3cb23827f7fef2545663ca"; // aynı değer sunucu testinde
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let isaret = r.join(SILME_ISARETI_DOSYASI);
        kaydet(r, "Vet@Klinik.com", "Eski-1", 100);
        kaydet(r, "b@k.tr", "B-1", 100);
        for (icerik, acar) in [("bozuk".to_string(), true), (format!("{{\"{VET}\":99}}"), true), (format!("{{\"{VET}\":100}}"), false)] {
            std::fs::write(&isaret, &icerik).unwrap();
            assert_eq!(dogrula(r, "vet@klinik.com", "Eski-1"), acar, "{icerik}");
            assert!(!isaret.exists(), "okunan işaret kaldı: {icerik}");
        }
        assert!(dogrula(r, "b@k.tr", "B-1"), "işaret başka hesabı kapattı");
        // Kayıt diskten silinemiyorsa (geçici dosyanın adında klasör) hesap yine açılmaz, işaret sonraki okuma için kalır.
        kaydet(r, "vet@klinik.com", "Eski-1", 100);
        std::fs::write(&isaret, format!("{{\"{VET}\":100}}")).unwrap();
        let engel = r.join(format!("{CEVRIMDISI_HESAP_DOSYASI}.{}.tmp", std::process::id()));
        std::fs::create_dir_all(engel.join("dolu")).unwrap();
        assert!(!dogrula(r, "vet@klinik.com", "Eski-1") && isaret.exists());
        std::fs::remove_dir_all(&engel).unwrap();
        assert!(!dogrula(r, "vet@klinik.com", "Eski-1") && !isaret.exists() && oku(r).len() == 1);
        // Salt okunur işaret silinemez ama UYGULANIR (#Z4).
        kaydet(r, "vet@klinik.com", "Eski-1", 100);
        std::fs::write(&isaret, format!("{{\"{VET}\":100}}")).unwrap();
        let mut izin = std::fs::metadata(&isaret).unwrap().permissions();
        izin.set_readonly(true);
        std::fs::set_permissions(&isaret, izin.clone()).unwrap();
        assert!(!dogrula(r, "vet@klinik.com", "Eski-1"), "salt okunur işaret yok sayıldı");
        #[allow(clippy::permissions_set_readonly_false)]
        izin.set_readonly(false);
        let _ = std::fs::set_permissions(&isaret, izin);
    }

    /// 2.4.5 #Z4 ÖNCE-KIRMIZI (147O'nun şüphesi): başlatıcı işareti okuyup silerken sunucu ikinci bir bildirim yazarsa o bildirim de
    /// siliniyordu → şifresi değişen hesabın eski şifresi internetsiz açmayı sürdürüyordu. Yazan taraf sunucudaki `_sil_isareti_birak`ın eşi.
    #[test]
    fn KRITIK_245_Z4_okunurken_yazilan_IKINCI_isaret_KAYBOLMAZ() {
        const HESAP: usize = 200;
        let d = tempfile::tempdir().unwrap();
        let r = d.path().to_path_buf();
        let v: Vec<Kayit> = (0..HESAP).map(|i| Kayit { email: format!("v{i}@k.tr"), tuz: [0; 16], ozet: [0; 32], tur: 1, an: 100 }).collect();
        assert!(yaz(&r, &v));
        let yazan = std::thread::spawn({
            let isaret = r.join(SILME_ISARETI_DOSYASI);
            move || {
                for i in 0..HESAP {
                    let ekle = || -> std::io::Result<()> {
                        let mut anlar: BTreeMap<String, i64> = match std::fs::read(&isaret) {
                            Ok(b) => serde_json::from_slice(&b).unwrap_or_default(),
                            Err(e) if e.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
                            Err(e) => return Err(e),
                        };
                        anlar.insert(ozet_adi(&format!("v{i}@k.tr")), 100);
                        let gecici = isaret.with_extension("json.tmp");
                        std::fs::write(&gecici, serde_json::json!(anlar).to_string())?;
                        std::fs::rename(&gecici, &isaret)
                    };
                    assert!((0..400).any(|_| ekle().is_ok() || { std::thread::sleep(std::time::Duration::from_millis(5)); false }), "{i}. bildirim hiç yazılamadı");
                }
            }
        });
        while !yazan.is_finished() {
            isaretleri_uygula(&r);
        }
        yazan.join().unwrap();
        let kalan: Vec<String> = isaretleri_uygula(&r).into_iter().map(|k| k.email).collect();
        assert!(kalan.is_empty(), "bildirimi kaybolan hesap: {kalan:?}");
        assert!(!r.join(SILME_ISARETI_DOSYASI).exists());
    }

    #[test]
    fn KRITIK_245_40_en_cok_SEKIZ_hesap_ve_bozuk_dosya_HICBIR_hesabi_acmaz() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        let v: Vec<Kayit> = (0..8).map(|i| Kayit { email: format!("v{i}@k.tr"), tuz: [i; 16], ozet: [i; 32], tur: 1, an: i as i64 }).collect();
        assert!(yaz(r, &v));
        assert!(kaydet(r, "yeni@k.tr", "Y-1", 50));
        let kalan: Vec<String> = oku(r).into_iter().map(|k| k.email).collect();
        assert!(kalan.len() == 8 && kalan[0] == "yeni@k.tr" && !kalan.contains(&"v0@k.tr".to_string()), "{kalan:?}");
        std::fs::write(yol(r), b"bozuk").unwrap();
        assert!(!dogrula(r, "yeni@k.tr", "Y-1"));
        // Hedef yazılamıyorsa (aynı adda klasör) geçici dosya kalmaz.
        std::fs::remove_file(yol(r)).unwrap();
        std::fs::create_dir_all(yol(r).join("dolu")).unwrap();
        assert!(!kaydet(r, "yeni@k.tr", "Y-1", 51));
        assert_eq!(std::fs::read_dir(r).unwrap().count(), 1, "geçici dosya kaldı");
    }
}
