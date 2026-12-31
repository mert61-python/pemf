// Author: mertaygn, cglrgrkn
//! manifest.json ayrıştırma — v1 (sahadaki) ve v2 (hedef) formatlarının İKİSİ de okunur.
//!
//! v1 (bugün yayında, `client-app-v1.8.0`): platform anahtarları ad-hoc —
//! `base` = Windows, `base_linux` = Linux, `base_mac` = macOS. Sahadaki v1.8.0
//! kurulumları bozulmasın diye desteklenmeye devam eder.
//!
//! v2 (hedef): `runtimes` altında AÇIK platform anahtarları + `models` altında profiller.
//! `"schema": 2` alanıyla ayırt edilir.

use std::collections::HashMap;

use serde::Deserialize;

use crate::platform;

#[derive(Debug, thiserror::Error)]
pub enum ManifestError {
    #[error("{}", crate::lang::t_ile("rust.manifest.ayristirilamadi", &[("hata", &(.0).to_string())]))]
    Json(#[from] serde_json::Error),
    #[error("{}", crate::lang::t_ile("rust.manifest.alanYok", &[("alan", &(.0).to_string())]))]
    MissingField(&'static str),
    #[error("{}", crate::lang::t_ile("rust.manifest.platformPaketiYok", &[("platform", &(.platform).to_string()), ("available", &(.available).to_string())]))]
    UnsupportedPlatform { platform: String, available: String },
    #[error("{}", crate::lang::t_ile("rust.manifest.profilYok", &[("profile", &(.profile).to_string()), ("available", &(.available).to_string())]))]
    UnknownProfile { profile: String, available: String },
    #[error("{}", crate::lang::t_ile("rust.manifest.sha256Gecersiz", &[("key", &(.key).to_string()), ("got", &format!("{:?}", .got))]))]
    BadDigest { key: String, got: String },
}

/// İndirilecek tek bir paket (base runtime ya da profil model paketi).
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct Package {
    pub url: String,
    pub sha256: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default = "default_kind")]
    pub kind: String,
}

fn default_kind() -> String {
    "zip".to_string()
}

/// Yayındaki EN SON launcher (client) sürümü + indirme sayfası. Launcher thin-bootstrapper
/// olduğu için kendini güncellemez; açılışta bu alanı kendi sürümüyle kıyaslayıp KULLANICIYA
/// "yeni sürüm var, indir" bildirir (opsiyonel — alan yoksa kontrol sessizce atlanır).
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct LauncherInfo {
    pub version: String,
    #[serde(default)]
    pub url: String,
    /// OTO-GÜNCELLEME: yeni launcher setup'ının DOĞRUDAN indirme URL'i (NSIS `PEMFVetClient-Setup.exe`).
    /// Varsa açılışta sessizce indirilip (host-pinli) SHA doğrulanıp kurulur; yoksa yalnız bildirim.
    #[serde(default)]
    pub installer_url: Option<String>,
    /// Setup exe'nin SHA256'sı — `installer_url` ile birlikte ZORUNLU (imzasız exe'yi çalıştırmadan önce
    /// bütünlük/orijinallik doğrulaması; manifest host-pinli kaynaktan geldiği için sha güven çıpasıdır).
    #[serde(default)]
    pub sha256: Option<String>,
    /// Setup exe boyutu (bayt) — opsiyonel, indirme ilerlemesi/ön-tahsis için.
    #[serde(default)]
    pub size: Option<u64>,
    /// KADEMELİ DAĞITIM / GERİ ÇEKME ANAHTARI (2026-08-09 denetimi, Tier 1).
    ///
    /// ⚠️ Runtime katmanlarında bu fren VARDI ama GÜNCELLEMEYİ YÖNETEN BİLEŞENİN KENDİSİNDE
    /// YOKTU: launcher self-update'i sürüm yeniyse KOŞULSUZ, sessizce ve %100'e uyguluyordu.
    /// Bozuk bir launcher yayını bir sonraki açılışta SAHADAKİ HER cihaza gider ve — runtime'ın
    /// aksine — geri çekmenin hiçbir yolu kalmaz (yeni launcher artık eskisini çalıştırmıyor).
    /// v1.9.5 sınıfı bir hata (backend'i tümüyle donduran) bu yolla tekrarlarsa saha kilitlenir.
    /// `0` yazmak yayını ANINDA durdurur; `10` ile önce küçük bir dilime açıp izleyebilirsiniz.
    /// Dilim kurulum kimliğinden türer → KARARLIDIR (aynı cihaz hep aynı dilimde).
    #[serde(default = "yuzde_yuz")]
    pub rollout: u8,
    /// GÜNCELLEME ONAYI (Y254 a, 2026-11-06): onay penceresinin kısa sürüm notu — kaynak `docs/release_notes.json`
    /// (`launcher.<sürüm>`), yayında `tools/release/release_notes.py baslatici` manifest'e yazar. `notes` Türkçe, `notes_en` İngilizce
    /// (mobil bloğuyla AYNI adlar). Opsiyonel: yoksa pencere notsuz açılır (eski manifest kırılmaz).
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub notes_en: Option<String>,
}

/// Bir platformun KATMANLI runtime paketleri (2026-08-08).
///
/// NEDEN: tek parça `base.zip` ~1,25 GB'dı ve tek satırlık bir yazı değişikliği bile her kliniğe
/// o boyutu indiriyordu. Ölçüldü: ~1,19 GB'ı hiç değişmeyen bağımlılıklar (torch/cv2/xgboost…),
/// yalnız ~71 MB'ı bizim kodumuz. Ayrılınca sıradan bir sürüm 71 MB iner.
///
/// GERİYE UYUM: alan OPSİYONEL. Yoksa (eski manifest) tek parça `runtimes` yolu aynen çalışır.
/// Eski launcher'lar bu alanı görmez, `runtimes`'ı okumaya devam eder → kırılmaz.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct RuntimeLayers {
    /// Bağımlılıklar (Python + torch/cv2 + mosquitto/cloudflared) — seyrek değişir.
    pub deps: Package,
    /// Bizim kodumuz (exe + ai_hub .pyd + web arayüzü + scriptler) — her sürümde değişir.
    pub app: Package,
    /// KADEMELİ YAYIN / GERİ ÇEKME ANAHTARI (0-100, varsayılan 100 = herkese).
    ///
    /// Güncelleme artık OTOMATİK ve kullanıcı onayı olmadan uygulanıyor → bozuk bir yayın, bir
    /// sonraki açılışta SAHADAKİ HER cihaza gider. Eskiden "Onar" kazara fren görevi görüyordu.
    /// `0` yazmak yayını ANINDA durdurur (henüz güncellememişler güncellenmez); `10` ile önce
    /// küçük bir dilime açıp izleyebilirsiniz. Cihaz dilimi kurulum kimliğinden türetilir →
    /// **kararlıdır**: aynı cihaz her açılışta aynı dilimde kalır, yüzde artınca sıra ona gelir.
    #[serde(default = "yuzde_yuz")]
    pub rollout: u8,
}

fn yuzde_yuz() -> u8 {
    100
}

/// Formatı ne olursa olsun normalize edilmiş manifest.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Manifest {
    pub version: String,
    pub tag: Option<String>,
    /// platform anahtarı -> base runtime paketi (tek parça — eski yol / yedek)
    pub runtimes: HashMap<String, Package>,
    /// platform anahtarı -> katmanlı runtime paketleri (varsa TERCİH EDİLİR)
    pub layers: HashMap<String, RuntimeLayers>,
    /// profil adı -> model paketi
    pub models: HashMap<String, Package>,
    /// FAZ 4.5 (2026-08-26, scratch-integration-plan.md): profil adı -> EK model
    /// zip'leri. GitHub release asset sınırı 2 GiB (ÖLÇÜLDÜ: HTTP 422) büyük PT'leri
    /// (renal 858MB + scratch CPN 872MB) tek research.zip'e sığdırmıyor. `models`
    /// girdisi AYNEN kalır (ana zip); parçalar bu OPSİYONEL alanda gelir — layers
    /// göçüyle aynı desen: eski launcher'lar alanı görmez → kırılmaz, bugünkü
    /// davranışları (PT'siz, zarif düşüş) bit değişmeden sürer.
    pub model_parts: HashMap<String, Vec<Package>>,
    /// Yayındaki en son launcher sürümü (opsiyonel; açılışta self-update bildirimi için).
    pub launcher: Option<LauncherInfo>,
    /// Kaynak şema sürümü (1 veya 2) — teşhis/log için.
    pub schema: u8,
    /// GERİ ÇAĞIRMA (2026-08-09 denetimi, Tier 2) — bu sürümden ESKİ kurulumlar DESTEKLENMİYOR.
    ///
    /// ⚠️ `rollout` ile KARIŞTIRMA: `rollout: 0` yalnız YENİ dağıtımı durdurur, sahadaki cihaza
    /// dokunmaz. Bir bobin-güvenliği hatası bulunduğunda asıl gereken, MEVCUT kurulumları
    /// güncellemeye ZORLAMAKTIR. Bu alan doluysa ve kurulu sürüm ondan eskiyse güncelleme
    /// `rollout` dilimine BAKILMAKSIZIN uygulanır.
    pub min_supported_version: Option<String>,
    /// GÜNCELLEME ONAYI (Y254 a): uygulama (`version`) için kısa sürüm notu — kaynak `docs/release_notes.json` `app.<sürüm>.kart` /
    /// `kart_en` (K7: TAM `notes` 880 × 600 kartta onay düğmelerini alt çubuğun arkasına itti — kullanılmaz), yayında
    /// `tools/release/release_notes.py uygulama` yazar (karta sığmazsa yazmaz). `notes` Türkçe, `notes_en` İngilizce. Opsiyonel (yoksa onay
    /// penceresi uygulama satırını notsuz gösterir).
    pub notes: Option<String>,
    pub notes_en: Option<String>,
}

#[derive(Deserialize)]
struct RawV2 {
    version: String,
    #[serde(default)]
    tag: Option<String>,
    #[serde(default)]
    runtimes: HashMap<String, Package>,
    #[serde(default)]
    layers: HashMap<String, RuntimeLayers>,
    #[serde(default)]
    models: HashMap<String, Package>,
    #[serde(default)]
    model_parts: HashMap<String, Vec<Package>>,
    #[serde(default)]
    launcher: Option<LauncherInfo>,
    #[serde(default)]
    min_supported_version: Option<String>,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    notes_en: Option<String>,
}

#[derive(Deserialize)]
struct RawV1 {
    version: String,
    #[serde(default)]
    tag: Option<String>,
    #[serde(default)]
    profiles: HashMap<String, Package>,
    #[serde(default)]
    base: Option<Package>,
    #[serde(default)]
    base_linux: Option<Package>,
    #[serde(default)]
    base_mac: Option<Package>,
    #[serde(default)]
    launcher: Option<LauncherInfo>,
}

impl Manifest {
    /// LN L12: launcher kendini YALNIZ yayındaki sürüm kendisininkinden YENİYSE günceller — eşit ya da ESKİ → `None` (bildirim de,
    /// sessiz kurulum da yok). Karar TEK yerde: açılış bildirimi (`main.rs`) bunu çağırır, `apply_self_update` yalnız onun dolu
    /// döndürdüğü hedefle çağrılır. Yayında 1.9.51 dururken 1.9.52 adayı kendini 1.9.51'e GERİ İNDİRMEZ.
    pub fn launcher_guncellemesi(&self, kendi: &str) -> Option<&LauncherInfo> {
        self.launcher.as_ref().filter(|l| is_newer(&l.version, kendi))
    }

    pub fn parse(raw: &str) -> Result<Self, ManifestError> {
        let probe: serde_json::Value = serde_json::from_str(raw)?;
        let schema = probe.get("schema").and_then(|v| v.as_u64()).unwrap_or(1);

        let manifest = if schema >= 2 {
            let v2: RawV2 = serde_json::from_str(raw)?;
            Manifest {
                version: v2.version,
                tag: v2.tag,
                runtimes: v2.runtimes,
                layers: v2.layers,
                models: v2.models,
                model_parts: v2.model_parts,
                launcher: v2.launcher,
                schema: 2,
                min_supported_version: v2.min_supported_version,
                notes: v2.notes,
                notes_en: v2.notes_en,
            }
        } else {
            let v1: RawV1 = serde_json::from_str(raw)?;
            let mut runtimes = HashMap::new();
            // v1 ad-hoc anahtar -> v2 platform anahtarı eşlemesi.
            if let Some(p) = v1.base {
                runtimes.insert(platform::WIN_X64.to_string(), p);
            }
            if let Some(p) = v1.base_linux {
                runtimes.insert(platform::LINUX_X64.to_string(), p);
            }
            if let Some(p) = v1.base_mac {
                runtimes.insert(platform::MAC_ARM64.to_string(), p);
            }
            Manifest {
                version: v1.version,
                tag: v1.tag,
                runtimes,
                layers: HashMap::new(),   // v1'de katman kavramı yok
                models: v1.profiles,
                model_parts: HashMap::new(), // v1'de parça kavramı yok
                launcher: v1.launcher,
                schema: 1,
                // v1'de geri çağırma kavramı yok — o manifest'ler zaten çok eski.
                min_supported_version: None,
                notes: None,
                notes_en: None,
            }
        };

        if manifest.version.is_empty() {
            return Err(ManifestError::MissingField("version"));
        }
        manifest.validate_digests()?;
        Ok(manifest)
    }

    /// Her kaydın sha256'sı 64 hex olmalı. Bozuk digest'i İNDİRMEDEN ÖNCE yakala —
    /// yoksa gigabaytlarca indirip sonunda doğrulama hatası alınır.
    fn validate_digests(&self) -> Result<(), ManifestError> {
        for (key, pkg) in self.runtimes.iter().chain(self.models.iter()) {
            if !is_hex64(&pkg.sha256) {
                return Err(ManifestError::BadDigest {
                    key: key.clone(),
                    got: pkg.sha256.clone(),
                });
            }
        }
        // FAZ 4.5: parçalar da AYNI kapıdan — bozuk parça digest'i, kurulu olmayan
        // profilinki bile, indirmeden ÖNCE yakalanır (models ile aynı ilke).
        for (key, parcalar) in self.model_parts.iter() {
            for (i, pkg) in parcalar.iter().enumerate() {
                if !is_hex64(&pkg.sha256) {
                    return Err(ManifestError::BadDigest {
                        key: format!("{key}.parca{}", i + 2),
                        got: pkg.sha256.clone(),
                    });
                }
            }
        }
        // Katmanlar (2026-08-08) da AYNI kapıdan geçer: bozuk digest'i indirmeden önce yakala.
        // Kapsam dışı bırakılsaydı, gigabaytlık deps katmanı inip sonunda doğrulama hatası verirdi.
        for (key, l) in self.layers.iter() {
            for (ad, pkg) in [("deps", &l.deps), ("app", &l.app)] {
                if !is_hex64(&pkg.sha256) {
                    return Err(ManifestError::BadDigest {
                        key: format!("{key}.{ad}"),
                        got: pkg.sha256.clone(),
                    });
                }
            }
        }
        // DENETİM 2026-08-04: doğrulama YALNIZ runtimes+models üzerinde dönüyordu; `launcher.sha256`
        // kapsam DIŞINDAYDI — oysa o, açılışta KULLANICI ONAYI OLMADAN indirilip `/S` ile SESSİZCE
        // kurulan İMZASIZ setup.exe'nin tek güven çıpasıdır. Satır 61-62'deki yorum bu alanı
        // `installer_url` ile birlikte "ZORUNLU" ilan ediyor ama tip `Option<String>` ve parse
        // aşamasında hiçbir zorunluluk yoktu; tek kontrol çalışma zamanında (main.rs, boş-mu) idi.
        // Bozuk digest'i İNDİRMEDEN ÖNCE yakala — paketler için zaten uygulanan ilkenin aynısı.
        if let Some(l) = &self.launcher {
            if l.installer_url.as_deref().is_some_and(|u| !u.trim().is_empty()) {
                let got = l.sha256.clone().unwrap_or_default();
                if !is_hex64(&got) {
                    return Err(ManifestError::BadDigest { key: "launcher".into(), got });
                }
            }
        }
        Ok(())
    }

    /// Bu platformun base paketi. Eşleşme yoksa HATA — asla başka platformun paketine düşme.
    pub fn runtime_for_current_platform(&self) -> Result<&Package, ManifestError> {
        let key = platform::current();
        self.runtimes
            .get(key)
            .ok_or_else(|| ManifestError::UnsupportedPlatform {
                platform: key.to_string(),
                available: sorted_keys(&self.runtimes),
            })
    }

    /// Bu platformun KATMANLI paketleri (yoksa `None` → tek parça `runtimes` yoluna düşülür).
    pub fn layers_for_current_platform(&self) -> Option<&RuntimeLayers> {
        self.layers.get(platform::current())
    }

    /// Bu platform için KURULABİLİR bir paket var mı? (UI'ın "paket yayınlanmamış" kapısı.)
    ///
    /// ⚠️ SAHADA KIRDI (2026-09-09 → 2026-09-10). Bu karar `launcher/app/src/main.rs` içinde
    /// satır içi `runtime_for_current_platform().is_ok()` olarak duruyordu — yani YALNIZ
    /// tek-parça `runtimes`e bakıyor, `layers`e BAKMIYORDU. Monolith manifestten çıkarılınca
    /// (`runtimes: {}`) her istemci *"Bu platform (win-x64) için uygulama paketi henüz
    /// yayınlanmadı"* deyip TÜM kurulumu kilitledi — oysa `layers` doluydu ve kurulum/güncelleme
    /// yollarının HEPSİ zaten layers'ı öncelikli kullanıyordu (flow.rs). Yani kurulabilir paket
    /// VARDI, yalnız bu kapı onu göremiyordu.
    ///
    /// Karar buraya taşındı çünkü `fetch_profiles_blocking` ağ I/O yapar ve test edilemez;
    /// burada saf bir fonksiyon olarak aşağıdaki testlerle PİNLENİR. `main.rs` artık bunu çağırır.
    ///
    /// ⚠️ İki kanaldan biri yeterlidir — hangisinin kullanılacağını `flow.rs` seçer (layers
    /// öncelikli). Bu fonksiyonu tekrar tek kanala daraltmayın.
    pub fn platform_desteklenir(&self) -> bool {
        self.layers_for_current_platform().is_some()
            || self.runtime_for_current_platform().is_ok()
    }

    pub fn model_package(&self, profile: &str) -> Result<&Package, ManifestError> {
        self.models
            .get(profile)
            .ok_or_else(|| ManifestError::UnknownProfile {
                profile: profile.to_string(),
                available: sorted_keys(&self.models),
            })
    }

    /// FAZ 4.5: profilin TÜM zip'leri — ana paket + (varsa) parçalar, kurulum
    /// sırasına göre. Parçasız profilde tek elemanlı döner (bugünkü davranış).
    pub fn model_packages(&self, profile: &str) -> Result<Vec<&Package>, ManifestError> {
        let ana = self.model_package(profile)?;
        let mut hepsi = vec![ana];
        if let Some(parcalar) = self.model_parts.get(profile) {
            hepsi.extend(parcalar.iter());
        }
        Ok(hepsi)
    }
}

/// 64 haneli, salt-hex bir SHA256 mi?
fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit())
}

fn sorted_keys(map: &HashMap<String, Package>) -> String {
    let mut keys: Vec<&str> = map.keys().map(|s| s.as_str()).collect();
    keys.sort_unstable();
    keys.join(", ")
}

/// `candidate` sürümü `current`'tan YENİ mi? ("1.9.1" > "1.9.0"). X.Y.Z parçaları sayısal
/// kıyaslanır; eksik parça 0, ayrıştırılamayan parça 0 sayılır → asla panik atmaz (kötü
/// manifest yanlış-güncelleme tetikleyemez). Baştaki `v` yok sayılır. Eşitlikte `false`.
pub fn is_newer(candidate: &str, current: &str) -> bool {
    fn parts(v: &str) -> Vec<u64> {
        v.trim()
            .trim_start_matches('v')
            .split('.')
            .map(|p| {
                p.chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect::<String>()
                    .parse()
                    .unwrap_or(0)
            })
            .collect()
    }
    let (a, b) = (parts(candidate), parts(current));
    for i in 0..a.len().max(b.len()) {
        let (x, y) = (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0));
        if x != y {
            return x > y;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    const D1: &str = "3f77eba1614dd794dfb36eda1c4275de917cc7a1f3c5bfa827860c2cd9014149";
    const D2: &str = "1b49fd93454c4ce558edde8cc345eb3e4aec673167033000e19dd42106aeaf53";

    fn v1_json(extra_base: &str) -> String {
        format!(
            r#"{{
                "version": "1.8.0",
                "tag": "client-app-v1.8.0",
                "profiles": {{ "vet": {{"url":"https://x/vet.zip","sha256":"{D1}","size":1,"kind":"zip"}} }},
                "base": {{"url":"https://x/base.zip","sha256":"{D2}","size":2,"kind":"zip"}}
                {extra_base}
            }}"#
        )
    }

    #[test]
    fn v1_ad_hoc_anahtarlari_platform_anahtarina_esler() {
        let raw = v1_json(&format!(
            r#", "base_linux": {{"url":"https://x/base-linux.zip","sha256":"{D1}","size":3,"kind":"zip"}}"#
        ));
        let m = Manifest::parse(&raw).unwrap();
        assert_eq!(m.schema, 1);
        assert!(m.runtimes.contains_key(platform::WIN_X64));
        assert!(m.runtimes.contains_key(platform::LINUX_X64));
        assert_eq!(m.models["vet"].url, "https://x/vet.zip");
    }

    #[test]
    fn v2_dogrudan_okunur() {
        let raw = format!(
            r#"{{
                "schema": 2, "version": "1.9.0",
                "runtimes": {{ "mac-arm64": {{"url":"https://x/base-mac.zip","sha256":"{D1}","size":1}} }},
                "models": {{ "vet": {{"url":"https://x/vet.zip","sha256":"{D2}","size":2}} }}
            }}"#
        );
        let m = Manifest::parse(&raw).unwrap();
        assert_eq!(m.schema, 2);
        assert_eq!(m.runtimes["mac-arm64"].kind, "zip", "kind varsayilani zip olmali");
    }

    /// EN KRİTİK DAVRANIŞ: platform paketi yoksa başka platformunkine DÜŞMEZ.
    #[test]
    fn eksik_platform_sessizce_baska_pakete_dusmez() {
        // Yalnız Windows base'i var; mac/linux'ta çalışırken hata beklenir.
        let raw = v1_json("");
        let m = Manifest::parse(&raw).unwrap();
        let res = m.runtime_for_current_platform();
        if platform::current() == platform::WIN_X64 {
            assert!(res.is_ok());
        } else {
            let err = res.unwrap_err();
            assert!(matches!(err, ManifestError::UnsupportedPlatform { .. }));
            // Hata mesajı hangi anahtarların mevcut olduğunu SÖYLEMELİ (teşhis edilebilirlik).
            assert!(err.to_string().contains(platform::WIN_X64));
        }
    }

    #[test]
    fn bozuk_sha256_indirmeden_once_yakalanir() {
        let raw = r#"{"version":"1.0","base":{"url":"https://x/b.zip","sha256":"kisa","size":1}}"#;
        let err = Manifest::parse(raw).unwrap_err();
        assert!(matches!(err, ManifestError::BadDigest { .. }));
    }

    #[test]
    fn bilinmeyen_profil_mevcutlari_listeler() {
        let m = Manifest::parse(&v1_json("")).unwrap();
        let err = m.model_package("research").unwrap_err();
        assert!(err.to_string().contains("vet"));
    }

    /// Sahadaki GERÇEK manifest ayrıştırılabiliyor mu? (geriye uyumun asıl testi)
    #[test]
    fn depodaki_gercek_manifest_ayristirilir() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../assets/release/manifest.json");
        // ⚠️ DENETİM 2026-08-04 (P2): burada SESSİZ erken-dönüş vardı ve manifest git'te
        // İZLENMİYORDU → CI (`cargo test --locked --lib`) temiz checkout'ta dosyayı hiç bulamıyor,
        // test `atlandi` deyip YEŞİL raporlanıyordu. Yani URL-pin/şema regresyon kapısı CI'da
        // HİÇ KOŞMUYORDU. Manifest artık izleniyor (3,5 KB) ve yokluğu HATADIR.
        let raw = std::fs::read_to_string(path).unwrap_or_else(|e| {
            panic!(
                "gercek manifest okunamadi ({path}): {e}. Bu dosya BILEREK git'te izlenir —                  URL-pin ve sema regresyon kapisi onun uzerinde kosar."
            )
        });
        let m = Manifest::parse(&raw).expect("gercek manifest ayristirilamadi");
        assert_eq!(m.schema, 2);
        // ⚠️ 2026-08-10: burada `assert_eq!(m.version, "1.8.0")` vardı — yani DEĞİŞMESİ NORMAL
        // olan bir değeri donduruyordu ve her yayında kırılıyordu (1.9.6 yayınında kırıldı).
        // Her yayında güncellenmesi gereken bir iddia, zamanla düşünülmeden güncellenir ve
        // koruma değeri sıfıra iner. Asıl DEĞİŞMEZ şu: sürüm semver biçiminde olmalı ve
        // `tag` ile AYNI sürümü göstermeli — ikisinin ayrışması gerçek bir yayın hatasıdır
        // (paketler bir etikette, manifest başka bir sürüm der).
        let s: Vec<&str> = m.version.split('.').collect();
        assert!(
            s.len() == 3 && s.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())),
            "manifest surumu semver degil: {:?}",
            m.version
        );
        if let Some(tag) = m.tag.as_deref() {
            let etiket_surum = tag.rsplit('v').next().unwrap_or("");
            assert_eq!(
                etiket_surum, m.version,
                "tag ({tag}) ile version ({}) AYRISMIS — paketler bir etikette, manifest baska surum diyor",
                m.version
            );
        }
        // ⚠️ 2026-09-11 DUZELTME — AYNI KOR NOKTA **ALTINCI** YERDE (besincisi flow.rs'te).
        // Burada `m.runtimes.contains_key(WIN_X64)` vardi: tek-parca kopyayi kurulabilirligin
        // TEK olcutu sayiyordu. Monolit 1.9.48'de sahip karariyla yayindan cikarildi → dogru bir
        // manifest bu iddiayi kiriyor. Olculecek sey "base var mi" degil, "win-x64 KURULABILIR mi".
        assert!(
            m.runtimes.contains_key(platform::WIN_X64) || m.layers.contains_key(platform::WIN_X64),
            "win-x64 icin NE `runtimes` NE `layers` var — Windows'ta hicbir kurulum yapilamaz"
        );
        // ⚠️ SAHİP KARARI 2026-08-09 (Tier 1): `mac-arm64` ve `linux-x64` manifest'ten ÇIKARILDI.
        // Gerekçe (ölçüldü): o platformlarda `layers` yoktu → rollout freni çalışmıyordu, ve
        // client self-update'i Windows'a özel (`"Bu platformda oto-güncelleme desteklenmiyor"`)
        // → kurulan cihaz ESKİ sürümde KALICI olarak kilitleniyor ve bozuk bir yayın geri
        // çekilemiyordu. Site zaten "Yakında" diyordu (donanım desteği Windows-özel), yani
        // manifest'in paket sunması tutarsızdı. Client artık "bu platform için paket yok" deyip
        // DURUR — sessizce kilitli bir cihaz kurmaktansa açık hata.
        //
        // GERİ ALMAK İÇİN: paketleri CI ile üret (`linux-backend.yml` / `mac-backend.yml` — Y320 / YS1b'de kaldırıldı, git
        // geçmişinden geri getirilir),
        // `layers` + `rollout` ekle ve bu iddiaları geri getir. Şu hâlde YOKLUĞU kilitliyoruz ki
        // yanlışlıkla geri sızmasın.
        assert!(!m.runtimes.contains_key(platform::LINUX_X64),
            "linux-x64 manifest'e geri girdi — o platformda rollout freni ve self-update YOK");
        assert!(!m.runtimes.contains_key(platform::MAC_ARM64),
            "mac-arm64 manifest'e geri girdi — o platformda rollout freni ve self-update YOK");
        // D5.60 (B-10.242): karar YALNIZ `runtimes` kanalında kilitliydi — `layers.linux-x64` eklenince kapı yeşil kalıyordu.
        // Kurulabilirliğin İKİ kanalı da (`runtimes` YA DA `layers`) kilitli; geri alma yolu yukarıda (iddialar layers ile birlikte).
        for key in [platform::LINUX_X64, platform::MAC_ARM64] {
            assert!(!m.layers.contains_key(key),
                "{key} manifest'e `layers` kanalindan geri girdi — o platformda self-update YOK, kurulan cihaz eski surumde kilitlenir");
        }
        for p in ["home", "vet", "research"] {
            assert!(m.models.contains_key(p), "{p} profili eksik");
        }
        // Self-update alanı eklendi → gerçek manifest launcher sürümünü taşımalı (bildirimi besler).
        let l = m.launcher.clone().expect("gerçek manifest'te launcher alanı olmali");
        assert!(!l.version.is_empty(), "launcher sürümü bos olmamali");

        // ⚠️ DENETİM 2026-08-04 (#97/#99) REGRESYON KAPISI: kaynak-URL pinlemesi daraltıldı
        // (github.com yolu repo'ya sabit, joker sonek kaynak için geçersiz). YAYINDAKİ manifest'in
        // HER URL'si bu kontrolü GEÇMELİ — geçmezse sahadaki tüm indirmeler kırılır. Pin bir daha
        // sıkılaştırılırsa bu test önce KIRILIR, kullanıcı değil.
        for (key, pkg) in m.runtimes.iter().chain(m.models.iter()) {
            crate::net::validate_download_source(&pkg.url)
                .expect(&format!("YAYINDAKI '{key}' url'i kaynak-pinlemesini GECMIYOR: {}", pkg.url));
        }
        if let Some(iu) = l.installer_url.as_deref().filter(|u| !u.is_empty()) {
            crate::net::validate_download_source(iu)
                .expect(&format!("YAYINDAKI launcher installer_url pinlemeyi GECMIYOR: {iu}"));
        }
    }

    /// DENETİM 2026-08-04: `installer_url` VARSA `sha256` de ZORUNLU ve 64-hex olmalı —
    /// o exe imzasızdır, kullanıcı onayı olmadan `/S` ile sessizce kurulur ve TEK güven çıpası
    /// bu digest'tir. Bozuk/eksik digest 2.7 MB indirildikten SONRA değil, ayrıştırmada yakalanmalı.
    #[test]
    fn launcher_installer_sha256i_da_dogrulanir() {
        let mk = |launcher: &str| {
            format!(
                r#"{{ "schema":2, "version":"1.9.1",
                     "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                     "models": {{ "vet": {{"url":"https://x/v.zip","sha256":"{D2}","size":1}} }},
                     "launcher": {launcher} }}"#
            )
        };

        // installer_url VAR + sha256 YOK → REDDET
        let err = Manifest::parse(&mk(
            r#"{ "version":"1.9.3", "installer_url":"https://github.com/o/r/releases/download/v/S.exe" }"#,
        ))
        .unwrap_err();
        assert!(matches!(err, ManifestError::BadDigest { .. }), "eksik sha kabul edildi: {err:?}");

        // installer_url VAR + sha256 BOZUK (kısa) → REDDET
        let err = Manifest::parse(&mk(
            r#"{ "version":"1.9.3", "installer_url":"https://x/S.exe", "sha256":"kisa" }"#,
        ))
        .unwrap_err();
        assert!(matches!(err, ManifestError::BadDigest { .. }));

        // installer_url YOK (yalnız bildirim) → sha256 gerekmez, GEÇMELİ (geriye uyum)
        let m = Manifest::parse(&mk(r#"{ "version":"1.9.3", "url":"https://pemf-vet-web.vercel.app/" }"#))
            .expect("installer_url'siz launcher blogu kabul edilmeli");
        assert_eq!(m.launcher.unwrap().version, "1.9.3");

        // installer_url + geçerli sha256 → GEÇMELİ
        let m = Manifest::parse(&mk(&format!(
            r#"{{ "version":"1.9.3", "installer_url":"https://x/S.exe", "sha256":"{D1}", "size":1 }}"#
        )))
        .expect("gecerli digest reddedildi");
        assert!(m.launcher.unwrap().sha256.is_some());
    }

    #[test]
    fn surum_karsilastirma_dogru() {
        assert!(is_newer("1.9.1", "1.9.0"));
        assert!(is_newer("1.10.0", "1.9.9"), "10 > 9 SAYISAL olmali (leksik degil)");
        assert!(is_newer("2.0.0", "1.9.9"));
        assert!(is_newer("2.4.0", "1.9.55"), "Y370: sahadaki 1.9.55 baslatici 2.4.0'i YENI gormeli (sayisal, 1.x on-eki yok)");
        assert!(!is_newer("1.9.56", "2.4.0"), "Y370: yayinlanmamis 1.9.56 adayi 2.4.0'dan ESKI");
        assert!(!is_newer("1.9.0", "1.9.0"), "esit -> guncelleme YOK");
        assert!(!is_newer("1.9.0", "1.9.1"), "eski -> guncelleme YOK");
        assert!(is_newer("v1.9.1", "1.9.0"), "'v' on eki yok sayilmali");
        assert!(!is_newer("bozuk", "1.0.0"), "ayristirilamaz=0 -> yanlis-guncelleme YOK");
        assert!(is_newer("1.9.1", ""), "bos current = 0.0.0");
    }

    #[test]
    fn launcher_alani_opsiyonel_ve_ayristirilir() {
        // Alan YOKSA None (geriye uyum: launcher alanı olmayan eski manifest kırılmaz).
        let m = Manifest::parse(&v1_json("")).unwrap();
        assert!(m.launcher.is_none(), "launcher alanı yoksa None olmali");
        // Alan VARSA sürüm + url okunur.
        let raw = format!(
            r#"{{ "schema":2, "version":"1.9.1",
                 "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                 "models": {{ "vet": {{"url":"https://x/v.zip","sha256":"{D2}","size":1}} }},
                 "launcher": {{ "version":"1.9.1", "url":"https://pemf-vet-web.vercel.app/" }} }}"#
        );
        let m = Manifest::parse(&raw).unwrap();
        let l = m.launcher.expect("launcher alanı okunmali");
        assert_eq!(l.version, "1.9.1");
        assert!(l.url.contains("vercel.app"));
        // installer_url/sha256/size YOKSA None (geriye uyum: yalnız bildirim).
        assert!(l.installer_url.is_none() && l.sha256.is_none() && l.size.is_none());
    }

    /// OTO-GÜNCELLEME: launcher.installer_url + sha256 + size varsa ayrıştırılır (apply_self_update besler).

    // ═════════════════════════════════════════════════════════════════════════════════════
    // LAUNCHER SELF-UPDATE ROLLOUT (2026-08-09 denetimi, Tier 1)
    //
    // ARIZA: runtime katmanlarında kademeli dağıtım/geri çekme freni VARDI ama GÜNCELLEMEYİ
    // YÖNETEN BİLEŞENİN KENDİSİNDE YOKTU. Launcher self-update'i, sürüm yeniyse KOŞULSUZ,
    // sessizce ve %100'e uyguluyordu. Bozuk bir launcher yayını bir sonraki açılışta sahadaki
    // HER cihaza gider ve — runtime'ın aksine — geri çekmenin yolu kalmaz: yeni launcher artık
    // eskisini çalıştırmıyor. v1.9.5 sınıfı bir hata (backend'i tümüyle donduran) bu yolla
    // tekrarlarsa saha kilitlenir.
    // ═════════════════════════════════════════════════════════════════════════════════════

    #[test]
    fn launcher_rollout_ayristirilir() {
        let raw = format!(
            r#"{{ "schema":2, "version":"1.9.1",
                 "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                 "models": {{}},
                 "launcher": {{ "version":"1.9.3", "rollout": 10 }} }}"#
        );
        let l = Manifest::parse(&raw).unwrap().launcher.unwrap();
        assert_eq!(l.rollout, 10);
    }

    /// GERİYE UYUM: alanı olmayan MEVCUT üretim manifesti %100 sayılmalı. Aksi hâlde yeni
    /// launcher yayınlandığı anda sahadaki hiç kimse güncelleme almazdı (sessiz durma).
    #[test]
    fn launcher_rollout_YOKSA_yuzde_yuz() {
        let raw = format!(
            r#"{{ "schema":2, "version":"1.9.1",
                 "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                 "models": {{}},
                 "launcher": {{ "version":"1.9.3" }} }}"#
        );
        assert_eq!(Manifest::parse(&raw).unwrap().launcher.unwrap().rollout, 100,
            "rollout alani olmayan manifest sahayi durdurdu");
    }

    /// GERİ ÇEKME: `0` yazmak yayını ANINDA durdurur. Bu, bozuk bir launcher yayınından
    /// dönmenin TEK yoludur (yeni launcher kurulduktan sonra eskisi çalıştırılamaz).
    #[test]
    fn launcher_rollout_SIFIR_ayristirilir() {
        let raw = format!(
            r#"{{ "schema":2, "version":"1.9.1",
                 "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                 "models": {{}},
                 "launcher": {{ "version":"1.9.9", "rollout": 0 }} }}"#
        );
        assert_eq!(Manifest::parse(&raw).unwrap().launcher.unwrap().rollout, 0);
    }

    #[test]
    fn launcher_installer_alanlari_ayristirilir() {
        let raw = format!(
            r#"{{ "schema":2, "version":"1.9.1",
                 "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                 "models": {{ "vet": {{"url":"https://x/v.zip","sha256":"{D2}","size":1}} }},
                 "launcher": {{ "version":"1.9.3", "url":"https://pemf-vet-web.vercel.app/",
                    "installer_url":"https://github.com/mert61-python/pemf-update/releases/download/launcher-v1.9.3/PEMFVetClient-Setup.exe",
                    "sha256":"{D1}", "size":2596084 }} }}"#
        );
        let m = Manifest::parse(&raw).unwrap();
        let l = m.launcher.expect("launcher alanı okunmali");
        assert_eq!(l.version, "1.9.3");
        assert_eq!(
            l.installer_url.as_deref(),
            Some("https://github.com/mert61-python/pemf-update/releases/download/launcher-v1.9.3/PEMFVetClient-Setup.exe")
        );
        assert!(l.sha256.is_some());
        assert_eq!(l.size, Some(2596084));
    }

    // ── FAZ 4.5: coklu-model-zip (model_parts) ──────────────────────────────
    // ── PLATFORM KAPISI (2026-09-10, SAHADA KIRILDIKTAN SONRA yazildi) ──────────────────────
    // `main.rs` satir ici `runtime_for_current_platform().is_ok()` kullaniyordu; monolith
    // manifestten cikinca (layers doluyken) HER istemci "paket yayinlanmadi" deyip kilitlendi.
    // O dosyada test yok, bu yuzden kirilma sessiz oldu ve ancak sahada gorundu. Karar core'a
    // tasindi; asagidaki dort test kapinin DORT durumunu da pinler.

    /// Yalniz KATMAN olan manifest (monolith YOK) — sahayi kiran tam durum.
    fn yalniz_katman_json() -> String {
        let plat = platform::current();
        format!(
            r#"{{
                "schema": 2,
                "version": "1.9.46",
                "runtimes": {{}},
                "layers": {{ "{plat}": {{
                    "deps": {{"url":"https://x/base-deps.zip","sha256":"{D1}","size":100,"kind":"zip"}},
                    "app":  {{"url":"https://x/base-app.zip","sha256":"{D2}","size":10,"kind":"zip"}}
                }} }},
                "models": {{ "vet": {{"url":"https://x/vet.zip","sha256":"{D1}","size":1,"kind":"zip"}} }}
            }}"#
        )
    }

    #[test]
    #[allow(non_snake_case)]
    fn KRITIK_yalniz_katman_varken_platform_DESTEKLENIR() {
        // ⚠️ Bu iddia FALSE olursa saha kilitlenir: kurulabilir paket (layers) VARDIR ama UI
        // "bu platform icin paket yayinlanmadi" der ve hicbir kurulum yapilamaz.
        let m = Manifest::parse(&yalniz_katman_json()).expect("katmanli manifest ayrismali");
        assert!(m.runtimes.is_empty(), "fixture bozuk: monolith olmamali");
        assert!(
            m.platform_desteklenir(),
            "layers dolu ama platform DESTEKLENMIYOR sayildi — 2026-09-09 saha arizasinin ta kendisi"
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn yalniz_monolith_varken_platform_DESTEKLENIR() {
        // Eski manifest / linux-mac yolu: katman yok, tek-parca var → yine kurulabilir.
        let m = Manifest::parse(&v1_json("")).expect("v1 manifest ayrismali");
        assert!(m.layers.is_empty(), "fixture bozuk: katman olmamali");
        if platform::current() == platform::WIN_X64 {
            assert!(m.platform_desteklenir(), "tek-parca yolu desteklenmeli");
        }
    }

    #[test]
    #[allow(non_snake_case)]
    fn hicbir_paket_yoksa_platform_DESTEKLENMEZ() {
        // Kapi gercekten olcuyor mu? Iki kanal da bossa FALSE donmeli — yoksa kullanici
        // "kuruluyor" saniip 2 GB indirdikten sonra hata alirdi (kapinin varlik sebebi).
        let raw = r#"{"schema":2,"version":"9.9.9","runtimes":{},"layers":{},"models":{}}"#;
        let m = Manifest::parse(raw).expect("bos manifest ayrismali");
        assert!(!m.platform_desteklenir(), "hicbir paket yokken DESTEKLENIYOR dendi");
    }

    #[test]
    #[allow(non_snake_case)]
    fn baska_platformun_katmani_BU_platformu_desteklemez() {
        // En kritik degismez: asla baska platformun paketine dusme.
        let raw = format!(
            r#"{{"schema":2,"version":"9.9.9","runtimes":{{}},
                "layers": {{ "solaris-sparc": {{
                    "deps": {{"url":"https://x/d.zip","sha256":"{D1}","size":1,"kind":"zip"}},
                    "app":  {{"url":"https://x/a.zip","sha256":"{D2}","size":1,"kind":"zip"}}
                }} }}, "models": {{}} }}"#
        );
        let m = Manifest::parse(&raw).expect("ayrismali");
        assert!(!m.platform_desteklenir(), "baska platformun katmani BIZI destekler sayildi");
    }

    fn parcali_v2_json(parca_sha: &str) -> String {
        format!(
            r#"{{
                "schema": 2,
                "version": "1.9.27",
                "models": {{ "research": {{"url":"https://x/research.zip","sha256":"{D1}","size":10,"kind":"zip"}} }},
                "model_parts": {{ "research": [ {{"url":"https://x/research-2.zip","sha256":"{parca_sha}","size":20,"kind":"zip"}} ] }}
            }}"#
        )
    }

    #[test]
    fn faz45_parcali_manifest_ayristirilir_ve_sirali_doner() {
        let m = Manifest::parse(&parcali_v2_json(D2)).expect("parcali manifest ayrismali");
        let pkgs = m.model_packages("research").expect("profil bulunmali");
        assert_eq!(pkgs.len(), 2, "ana + 1 parca beklenir");
        // SIRA SOZLESMESI: ana zip HEP once (kurulum/acilim sirasi buna dayanir)
        assert!(pkgs[0].url.ends_with("/research.zip"));
        assert!(pkgs[1].url.ends_with("/research-2.zip"));
    }

    #[test]
    fn faz45_parcasiz_profil_tek_elemanli_doner_geriye_uyum() {
        // model_parts alani HIC olmayan manifest (bugunku canli durum) — tek eleman.
        let m = Manifest::parse(&parcali_v2_json(D2)).unwrap();
        // parcali manifestte bile parcasi olmayan profil sorulursa: bilinmeyen profil hatasi
        assert!(m.model_packages("vet").is_err());
        // parcasiz klasik manifest:
        let klasik = format!(
            r#"{{"schema":2,"version":"1.9.27",
                 "models": {{"vet": {{"url":"https://x/vet.zip","sha256":"{D1}","size":1}} }} }}"#
        );
        let m2 = Manifest::parse(&klasik).unwrap();
        assert_eq!(m2.model_packages("vet").unwrap().len(), 1);
        assert!(m2.model_parts.is_empty());
    }

    #[test]
    #[allow(non_snake_case)]
    fn faz45_bozuk_parca_digesti_INDIRMEDEN_once_reddedilir() {
        // validate_digests kurulu olmayan profilin parcasini da denetler (models ilkesi).
        let err = Manifest::parse(&parcali_v2_json("KOTU-HEX")).unwrap_err();
        let msg = format!("{err:?}");
        assert!(msg.contains("parca2"), "parca anahtari hatada gorunmeli: {msg}");
    }

    #[test]
    fn faz45_eski_launcher_semantigi_bilinmeyen_alan_yok_sayilir() {
        // deny_unknown_fields YOK sozlesmesinin dogrudan kaniti: model_parts'i
        // TANIMAYAN v1 yolu (schema alanini silersek) yine ayrisir — alan yok sayilir.
        let v1_gibi = format!(
            r#"{{"version":"1.8.0",
                 "profiles": {{"vet": {{"url":"https://x/vet.zip","sha256":"{D1}","size":1}} }},
                 "model_parts": {{"vet": [ {{"url":"https://x/v2.zip","sha256":"{D2}","size":2}} ] }} }}"#
        );
        let m = Manifest::parse(&v1_gibi).expect("v1 yolu bilinmeyen alani yok saymali");
        assert_eq!(m.schema, 1);
        // v1 normalizasyonu parca tasimaz — eski davranis birebir:
        assert_eq!(m.model_packages("vet").unwrap().len(), 1);
    }

    // ── LN L12 · sürüm adayı 1.9.52 (yayında launcher 1.9.51 · app 1.9.50) ─────────────────────────────────────────────────

    fn launcherli_manifest(surum: &str) -> Manifest {
        Manifest::parse(&format!(
            r#"{{ "schema":2, "version":"1.9.50",
                 "runtimes": {{ "win-x64": {{"url":"https://x/b.zip","sha256":"{D1}","size":1}} }},
                 "models": {{}},
                 "launcher": {{ "version":"{surum}", "url":"https://x/l", "installer_url":"https://x/s.exe",
                                "sha256":"{D2}", "size":5, "rollout":100 }} }}"#
        ))
        .unwrap()
    }

    #[test]
    fn KRITIK_L12_yayinda_1_9_51_iken_1_9_52_kendini_GERI_INDIRMEZ() {
        let m = launcherli_manifest("1.9.51");
        assert!(m.launcher_guncellemesi("1.9.52").is_none(), "1.9.52 yayındaki 1.9.51'i 'yeni' saydı → kendini GERİ indirir");
        assert!(m.launcher_guncellemesi("1.9.51").is_none(), "eşit sürümde güncelleme önerildi");
        // Karşıt: gerçekten eski kurulum (1.9.50) yayındakini ALIR — ölçü kör değil.
        assert_eq!(m.launcher_guncellemesi("1.9.50").map(|l| l.version.as_str()), Some("1.9.51"));
        assert!(launcherli_manifest("1.9.53").launcher_guncellemesi("1.9.52").is_some());
    }

    /// Yayındaki manifestin depodaki kopyası (`assets/release/manifest.json`, YH D1'in ölçtüğü) ile BU derlemenin kendi sürümü:
    /// launcher açılışta kendini geri indirmez. Kopya yoksa SESSİZ geçmez.
    #[test]
    fn KRITIK_L12_bu_derleme_YAYINDAKI_manifest_kopyasiyla_kendini_GERI_INDIRMEZ() {
        let yol = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../assets/release/manifest.json");
        let raw = std::fs::read_to_string(&yol).unwrap_or_else(|e| panic!("yayındaki manifest kopyası okunamadı {}: {e}", yol.display()));
        let m = Manifest::parse(&raw).unwrap();
        let yayindaki = m.launcher.as_ref().map(|l| l.version.clone()).unwrap_or_default();
        assert!(
            m.launcher_guncellemesi(env!("CARGO_PKG_VERSION")).is_none(),
            "yayındaki launcher {yayindaki} bu derlemeden ({}) YENİ sayıldı → açılışta kendini indirip ezer",
            env!("CARGO_PKG_VERSION")
        );
    }

    /// Sürüm TEK kaynaktan (`tools/version/versions.json` → `sync_versions.ps1`): çalışma alanı (`CARGO_PKG_VERSION`) · `tauri.conf.json` (kurucu adı
    /// ve "Uygulamalar"da görünen) · `Cargo.lock` (iki paket) AYNI. Biri kayarsa kurulan sürüm ile kendini bildiren sürüm ayrışır.
    #[test]
    fn KRITIK_L12_surum_TEK_KAYNAKLA_tutarli() {
        let oku = |r: &str| {
            let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(r);
            std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{} okunamadı: {e}", p.display()))
        };
        let kendi = env!("CARGO_PKG_VERSION");
        let v: serde_json::Value = serde_json::from_str(&oku("../../tools/version/versions.json")).unwrap();
        assert_eq!(v["launcher"].as_str(), Some(kendi), "versions.json launcher ≠ Cargo.toml");
        let c: serde_json::Value = serde_json::from_str(&oku("../app/tauri.conf.json")).unwrap();
        assert_eq!(c["version"].as_str(), Some(kendi), "tauri.conf.json version ≠ Cargo.toml");
        let kilit = oku("../Cargo.lock").replace('\r', "");
        for paket in ["pemf-launcher-core", "pemf-vet-client"] {
            let bas = format!("name = \"{paket}\"\nversion = \"");
            let i = kilit.find(&bas).unwrap_or_else(|| panic!("Cargo.lock'ta {paket} yok")) + bas.len();
            assert_eq!(&kilit[i..i + kilit[i..].find('"').unwrap()], kendi, "Cargo.lock {paket} sürümü ≠ Cargo.toml");
        }
    }

    // ═══ KP-3 C · v1 macOS eşlemesi, boş sürüm, katman digest kapısının anahtarı ═══
    #[test]
    fn kp3_v1_base_mac_mac_arm64_anahtarina_eslenir() {
        let raw = v1_json(&format!(r#", "base_mac": {{"url":"https://x/base-mac.zip","sha256":"{D1}","size":4,"kind":"zip"}}"#));
        let m = Manifest::parse(&raw).unwrap();
        assert_eq!(m.runtimes[platform::MAC_ARM64].url, "https://x/base-mac.zip");
        assert_eq!(m.runtimes.len(), 2, "base (win) + base_mac beklenir");
    }

    /// Boş sürüm (v1 ve v2) → MissingField("version"): sürümsüz manifest'le "güncel mi" kararı verilemez.
    #[test]
    fn kp3_bos_surum_eksik_alan_sayilir_v1_ve_v2() {
        let v2 = r#"{"schema":2,"version":"","runtimes":{},"layers":{},"models":{}}"#;
        assert!(matches!(Manifest::parse(v2).unwrap_err(), ManifestError::MissingField("version")));
        let v1 = v1_json("").replace(r#""version": "1.8.0""#, r#""version": """#);
        assert_ne!(v1, v1_json(""));
        assert!(matches!(Manifest::parse(&v1).unwrap_err(), ManifestError::MissingField("version")));
    }

    /// Katman (deps / app) digest'i İNDİRMEDEN önce doğrulanır; hata anahtarı `<platform>.<katman>` — hangi paketin bozuk olduğu
    /// iletiden okunur.
    #[test]
    fn kp3_katman_digesti_indirmeden_once_dogrulanir_anahtar_platform_ve_katman() {
        let iyi = yalniz_katman_json();
        let plat = platform::current();
        let bozuk_app = iyi.replace(&format!(r#""sha256":"{D2}","size":10"#), r#""sha256":"BOZUK","size":10"#);
        assert_ne!(bozuk_app, iyi);
        match Manifest::parse(&bozuk_app).unwrap_err() {
            ManifestError::BadDigest { key, got } => {
                assert_eq!(key, format!("{plat}.app"));
                assert_eq!(got, "BOZUK");
            }
            e => panic!("{e:?}"),
        }
        let bozuk_deps = iyi.replace(&format!(r#""sha256":"{D1}","size":100"#), r#""sha256":"abc","size":100"#);
        assert_ne!(bozuk_deps, iyi);
        match Manifest::parse(&bozuk_deps).unwrap_err() {
            ManifestError::BadDigest { key, .. } => assert_eq!(key, format!("{plat}.deps")),
            e => panic!("{e:?}"),
        }
    }
}
