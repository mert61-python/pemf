// Author: mertaygn, cglrgrkn
//! Supabase Auth (REST) — Client giriş ekranının ağ katmanı.
//!
//! NEDEN RUST'TA, NEDEN WEBVIEW'DEN DEĞİL: launcher penceresinin CSP'si `default-src 'self'`
//! (bkz. `app/tauri.conf.json`) ve `connect-src` hiç tanımlı değil → UI'dan Supabase'e `fetch`
//! İMKÂNSIZ; UI yalnız `invoke` kullanabiliyor (izinli tek şey olay dinlemek:
//! `app/capabilities/launcher-window.json`). Bu yüzden giriş bir `#[tauri::command]` üzerinden buradan yapılır.
//!
//! ⚠️ NEDEN AYRI AJAN + AYRI PİN: `net::ALLOWED_HOSTS` listesi `backend/server/src/pemf_backend/update/update_manager.py::
//! _ALLOWED_UPDATE_HOSTS` ile BİREBİR eş tutuluyor ve o liste "imzasız setup.exe indirilebilecek
//! yerler" anlamına geliyor. Supabase'i oraya eklemek, zehirli bir manifest'in Supabase Storage'dan
//! paket indirtmesine kapı açardı. Auth kendi host pinini kendi uygular ve indirme yoluna DOKUNMAZ.
//!
//! GÜVENLİK: `Session`'ın `Debug`'ı ELLE yazılmıştır ve token alanlarını `***` gösterir —
//! yanlışlıkla loglanamaz (sözleşme: "token'lar ne INFO ne DEBUG loglanmaz").

use std::time::Duration;

/// Supabase proje referansı — DERLEME ZAMANI sabiti.
///
/// ⚠️ Bu değer manifest'ten/ağdan GELMEZ. Gelseydi, ele geçmiş bir manifest giriş ekranını
/// saldırganın Supabase projesine yönlendirip veteriner e-posta+parolasını toplayabilirdi
/// (kimlik avı). Mobil/web istemcilerle aynı proje: `frontend/src/services/supabaseAuth.ts`.
pub const PROJECT_REF: &str = "wmsxonunkphjeregpvuj";

/// Publishable ("anon") anahtar — GİZLİ DEĞİLDİR: web ve mobil istemcilerin bundle'ında da
/// düz metindir ve tek başına hiçbir veriye erişim vermez (yetki RLS ile sunucu tarafında).
pub const ANON_KEY: &str = "sb_publishable_D2SaRML_PIhRtr3kqlXxaw_1cS75GKT";

/// Giriş isteği bütçeleri — indirme yolundan (15/60 sn) çok daha kısa: bunlar küçük JSON
/// istekleridir ve kullanıcı giriş düğmesine basmış BEKLİYOR.
const CONNECT_TIMEOUT_S: u64 = 6;
const READ_TIMEOUT_S: u64 = 10;
const TOTAL_TIMEOUT_S: u64 = 10;
/// Duvar saati tavanı (DNS'e deadline uygulanamıyor — bkz. `net::with_wall_budget`).
///
/// ⚠️ Bu değer AÇILIŞ yolunu da bağlıyor: kayıtlı jetonun süresi dolmuşsa client, sessiz
/// yenileme için EN FAZLA bu kadar bekler ve sonra "çevrimdışı, kayıtlı oturumla devam" der.
/// Uzun tutmak, az önce düzeltilen açılış kilidini kimlik katmanında geri getirirdi.
pub const WALL_BUDGET_S: u64 = 12;

/// Beklenen Supabase host'u.
pub fn expected_host() -> String {
    format!("{PROJECT_REF}.supabase.co")
}

/// Auth REST kökü.
pub fn auth_base() -> String {
    format!("https://{}/auth/v1", expected_host())
}

#[derive(Debug, thiserror::Error)]
pub enum AuthError {
    /// Host/şema/yol pini tutmadı — istek HİÇ gönderilmedi.
    #[error("{}", crate::lang::t("rust.giris.adresDogrulanamadi"))]
    UrlPin,
    #[error("{}", crate::lang::t("rust.giris.cevrimdisi"))]
    Offline,
    #[error("{}", crate::lang::t("rust.giris.kimlikHatali"))]
    BadCredentials,
    /// ⚠️ 2026-08-10: BOŞ girdi eskiden `BadCredentials` dönüyordu — yani arayüzde bir hata
    /// (alan okunamadı, otomatik doldurma state'i kaçtı, yanlış id) kullanıcıya "parolanız
    /// yanlış" diye görünüyordu ve HİÇBİR yerde ayırt edilemiyordu. İki durum farklı: biri
    /// kullanıcının, diğeri bizim hatamız. Ayrı tutulunca saha kaydında da ayrışır.
    #[error("{}", crate::lang::t("rust.giris.girdiBos"))]
    MissingInput,
    #[error("{}", crate::lang::t("rust.giris.epostaDogrulanmamis"))]
    EmailNotConfirmed,
    #[error("{}", crate::lang::t("rust.giris.cokDeneme"))]
    RateLimited,
    /// Kayıtlı oturum sunucu tarafında geçersiz (parola değişti / oturum kapatıldı).
    #[error("{}", crate::lang::t("rust.giris.oturumGecersiz"))]
    SessionRevoked,
    /// ⚠️ HTTP gövdesi KASITLI olarak yansıtılmıyor: yanıtta e-posta/token parçaları olabilir
    /// ve UI hata metnini ekrana basıyor (index.html `fail`).
    #[error("{}", crate::lang::t_ile("rust.giris.sunucuHatasi", &[("kod", &(.0).to_string())]))]
    Server(u16),
    #[error("{}", crate::lang::t("rust.giris.yanitOkunamadi"))]
    Malformed,
}

impl AuthError {
    /// Y211 · S-D67.15 (sahip; KURALLAR §4.11): arayüzün DAVRANIŞ kararı (`index.html::doLogin` — kimlik hatasında şifre alanını temizle,
    /// çevrimdışında "Çevrimdışı başlat" çıkış yolu) METNE değil bu makine-okur KODA bakar. Eskiden ileti metni ("parola hatalı",
    /// "İnternet bağlantısı yok") sözleşmeydi ve metin dil / üslup için değiştirilemiyordu. Kodlar SABİT (arayüz onları karşılaştırır).
    pub fn kod(&self) -> &'static str {
        match self {
            AuthError::UrlPin => "adres_dogrulanamadi",
            AuthError::Offline => "cevrimdisi",
            AuthError::BadCredentials => "kimlik_hatali",
            AuthError::MissingInput => "girdi_bos",
            AuthError::EmailNotConfirmed => "eposta_dogrulanmamis",
            AuthError::RateLimited => "cok_deneme",
            AuthError::SessionRevoked => "oturum_gecersiz",
            AuthError::Server(_) => "sunucu_hatasi",
            AuthError::Malformed => "yanit_okunamadi",
        }
    }
}

/// Doğrulanmış oturum. Backend'e devredilen alanlar E-ÖZELLİĞİ SÖZLEŞMESİYLE birebir aynı:
/// `{access_token, refresh_token, email, expires_at}`.
#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Session {
    pub access_token: String,
    pub refresh_token: String,
    pub email: String,
    /// Unix saniye (Supabase `expires_at`). 0 = bilinmiyor.
    #[serde(default)]
    pub expires_at: i64,
}

/// ⚠️ ELLE yazıldı: türetilmiş `Debug` token'ları düz metin basardı ve bir `{:?}` / `unwrap` /
/// panik mesajı onları günlüğe düşürürdü. Sözleşme bunu açıkça yasaklıyor.
impl std::fmt::Debug for Session {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Session")
            .field("email", &self.email)
            .field("access_token", &"***")
            .field("refresh_token", &"***")
            .field("expires_at", &self.expires_at)
            .finish()
    }
}

/// Şu anki Unix saniye.
pub fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

impl Session {
    /// Erişim jetonu (yakında) doluyor mu? 120 sn emniyet payı — saat kaymasına toleranslı.
    pub fn needs_refresh(&self, now: i64) -> bool {
        self.expires_at > 0 && self.expires_at - 120 <= now
    }

    /// İnternetsizken bu bilgisayarda doğrulanan hesap (2.4.5 #40, `offline_account`): jetonu YOKTUR, yalnız bellekte durur.
    pub fn cevrimdisi(email: &str) -> Self {
        Self { access_token: String::new(), refresh_token: String::new(), email: email.trim().to_string(), expires_at: 0 }
    }

    pub fn cevrimdisi_mi(&self) -> bool {
        self.access_token.is_empty() && self.refresh_token.is_empty()
    }
}

/// Supabase URL pini — istek gönderilmeden ÖNCE çalışır.
///
/// Kurallar: yalnız `https://<PROJECT_REF>.supabase.co` (port YOK, userinfo YOK) ve yol
/// `/auth/v1/` ile başlamalı. Nokta-segmenti / yüzde-kodlu ayraç reddedilir: ureq isteği
/// göndermeden önce yolu RFC 3986 `remove_dot_segments` ile normalize eder, yani ham metin
/// üzerinde `starts_with` yapan bir pin atlatılabilir (aynı hata `net.rs`'te P0 olarak düzeltildi).
pub fn validate_supabase_url(url: &str) -> Result<(), AuthError> {
    let rest = url.strip_prefix("https://").ok_or(AuthError::UrlPin)?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(AuthError::UrlPin);
    }
    // Port bile kabul edilmiyor: meşru Supabase URL'lerinde yok, "github.com:80@evil" sınıfı
    // karışıklıkları kökten keser.
    if !authority.eq_ignore_ascii_case(&expected_host()) {
        return Err(AuthError::UrlPin);
    }
    let path = &rest[authority.len()..];
    let low = path.to_ascii_lowercase();
    if low.contains("%2e") || low.contains("%2f") || low.contains("%5c") || path.contains('\\') {
        return Err(AuthError::UrlPin);
    }
    if path.split(['?', '#']).next().unwrap_or("").split('/').skip(1).any(|s| s == "." || s == ".." || s.is_empty())
    {
        return Err(AuthError::UrlPin);
    }
    if !path.starts_with("/auth/v1/") {
        return Err(AuthError::UrlPin);
    }
    Ok(())
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(CONNECT_TIMEOUT_S))
        .timeout_read(Duration::from_secs(READ_TIMEOUT_S))
        .timeout(Duration::from_secs(TOTAL_TIMEOUT_S))
        .https_only(true)
        .build()
}

/// KP-4 A4: auth POST TAŞIYICISI — YALNIZ isteği yapar (başlıklar + gövde). Supabase URL pini, başlık içerikleri, yanıtın
/// yorumu ve hata sınıflaması çağıranda (`post_json_ile`) kalır. Üretimde ureq ajanı (HTTPS-only, zaman aşımlı — `agent()`);
/// testte sahte taşıyıcı (gerçek sunucu / ağ YOK). Hata ham `ureq::Error` döner (durum kodu gövdesiyle).
trait AuthTasiyici {
    fn post(&self, url: &str, basliklar: &[(&str, &str)], govde: &str) -> Result<Box<dyn crate::net::Yanit>, ureq::Error>;
}

impl AuthTasiyici for ureq::Agent {
    fn post(&self, url: &str, basliklar: &[(&str, &str)], govde: &str) -> Result<Box<dyn crate::net::Yanit>, ureq::Error> {
        let mut req = ureq::Agent::post(self, url);
        for (ad, deger) in basliklar {
            req = req.set(ad, deger);
        }
        Ok(Box::new(req.send_string(govde)?))
    }
}

/// HTTP durum + gövdesinden KULLANICIYA GÖSTERİLECEK hatayı türet (saf → birim-testlenebilir).
///
/// Gövde yalnız SINIFLANDIRMA için okunur, mesaja ASLA konmaz.
pub fn classify_error(status: u16, body: &str) -> AuthError {
    let (kod, msg) = hata_alanlari(body);

    if kod.contains("email_not_confirmed") || msg.contains("email not confirmed") {
        return AuthError::EmailNotConfirmed;
    }
    if status == 429 || kod.contains("rate_limit") || msg.contains("rate limit") {
        return AuthError::RateLimited;
    }
    // `invalid_grant` hem "parola yanlış" hem "refresh token geçersiz" için gelir; ayrımı
    // çağıran yapar (login → BadCredentials, refresh → SessionRevoked).
    if status == 400 || status == 401 || status == 403 {
        return AuthError::BadCredentials;
    }
    AuthError::Server(status)
}

/// GoTrue gövdesinden (hata kodu, ileti) — küçük harf; JSON değilse boş. Yalnız SINIFLANDIRMA içindir.
fn hata_alanlari(body: &str) -> (String, String) {
    let v: Option<serde_json::Value> = serde_json::from_str(body).ok();
    let al = |k: &str| -> String {
        v.as_ref()
            .and_then(|v| v.get(k))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_ascii_lowercase()
    };
    let kod = {
        let a = al("error_code");
        if a.is_empty() { al("error") } else { a }
    };
    let msg = {
        let a = al("msg");
        if a.is_empty() { al("error_description") } else { a }
    };
    (kod, msg)
}

/// GoTrue'nun AÇIK oturum iptali kodları (yenileme yolu). Yalnız bunlar "Beni hatırla" kaydını sildirir.
const IPTAL_KODLARI: &[&str] = &[
    "refresh_token_not_found",
    "refresh_token_already_used",
    "session_not_found",
    "session_expired",
    "user_not_found",
    "user_banned",
];

/// Son yenileme reddinin TANI özeti (`HTTP <durum> <kod>`; jeton / e-posta / gövde İÇERMEZ). Çağıran okur ve günlüğe yazar.
static SON_YENILEME_REDDI: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// Reddin günlüğe yazılabilir özeti — yalnız HTTP durumu + GoTrue hata kodu (yalnız `[a-z0-9_]`, ≤ 48 karakter).
pub fn yenileme_reddi_ozeti(status: u16, body: &str) -> String {
    let (kod, _) = hata_alanlari(body);
    let kod: String = kod.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').take(48).collect();
    if kod.is_empty() { format!("HTTP {status}") } else { format!("HTTP {status} {kod}") }
}

/// Son yenileme reddinin özetini AL (okununca temizlenir).
pub fn son_yenileme_reddi() -> Option<String> {
    SON_YENILEME_REDDI.lock().unwrap_or_else(|e| e.into_inner()).take()
}

/// Yenileme (`grant_type=refresh_token`) yolunda sunucu hatasının KARARI (saf → birim-testlenebilir).
///
/// 🔴 SAHA (2026-10-17): eskiden `classify_error`'ın HER 400/401/403'ü (`BadCredentials`) burada
/// `SessionRevoked`e çevriliyordu → çağıran "Beni hatırla" kaydını SİLİYORDU. Anahtar hatası (401
/// "Invalid API key"), WAF / ağ geçidi 403'ü ya da istek doğrulama 400'ü jetonun iptal edildiği
/// anlamına GELMEZ — kayıt korunur, çevrimdışı devam edilir (OFFLINE KARARI). Yalnız GoTrue'nun
/// AÇIK iptal yanıtı (`IPTAL_KODLARI` ya da eski biçim `invalid_grant` + "refresh token") siler.
pub fn yenileme_hatasi(status: u16, body: &str) -> AuthError {
    let (kod, msg) = hata_alanlari(body);
    if status == 429 || kod.contains("rate_limit") || msg.contains("rate limit") {
        return AuthError::RateLimited;
    }
    let acik_iptal = IPTAL_KODLARI.contains(&kod.as_str()) || (kod == "invalid_grant" && msg.contains("refresh token"));
    if (400..500).contains(&status) && acik_iptal {
        return AuthError::SessionRevoked;
    }
    AuthError::Server(status)
}

/// `yenileme_hatasi` + tanı özetini sakla (`post_json_ile`'ye verilen sınıflayıcı).
fn yenileme_hatasi_kaydet(status: u16, body: &str) -> AuthError {
    *SON_YENILEME_REDDI.lock().unwrap_or_else(|e| e.into_inner()) = Some(yenileme_reddi_ozeti(status, body));
    yenileme_hatasi(status, body)
}

/// Auth ucuna JSON POST. `bearer`: kullanıcının access_token'ı (logout için); yoksa anon anahtar.
fn post_json(
    t: &dyn AuthTasiyici,
    url: &str,
    body: &str,
    bearer: Option<&str>,
) -> Result<serde_json::Value, AuthError> {
    post_json_ile(t, url, body, bearer, classify_error)
}

/// `post_json` + çağıranın HTTP hata sınıflayıcısı (yenileme yolu kendi kararını verir).
fn post_json_ile(
    t: &dyn AuthTasiyici,
    url: &str,
    body: &str,
    bearer: Option<&str>,
    sinifla: fn(u16, &str) -> AuthError,
) -> Result<serde_json::Value, AuthError> {
    validate_supabase_url(url)?;
    let yetki = format!("Bearer {}", bearer.unwrap_or(ANON_KEY));
    let basliklar = [("apikey", ANON_KEY), ("Authorization", yetki.as_str()), ("Content-Type", "application/json")];
    // ureq'in `json` özelliği bu projede KAPALI (Cargo.lock'ta serde_json ureq bağımlılığı yok)
    // → gövde elle serileştirilip `send_string` ile gönderilir (taşıyıcı).
    match t.post(url, &basliklar, body) {
        Ok(r) => {
            // 204 (logout) gövdesizdir → boş nesne dön.
            let txt = r.into_string().unwrap_or_default();
            if txt.trim().is_empty() {
                return Ok(serde_json::Value::Object(Default::default()));
            }
            serde_json::from_str(&txt).map_err(|_| AuthError::Malformed)
        }
        Err(ureq::Error::Status(status, r)) => {
            let txt = r.into_string().unwrap_or_default();
            Err(sinifla(status, &txt))
        }
        // Bağlantı kurulamadı/koptu → ÇEVRİMDIŞI. (Ayrıntı mesaja konmaz: ureq hata metni URL
        // ve bazen başlık parçaları içerir.)
        Err(_) => Err(AuthError::Offline),
    }
}

/// Supabase yanıtından `Session` üret. `fallback_email`: yanıt `user.email` vermezse kullanılır.
fn session_from_json(v: &serde_json::Value, fallback_email: &str) -> Result<Session, AuthError> {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let access = s("access_token");
    let refresh = s("refresh_token");
    if access.is_empty() || refresh.is_empty() {
        return Err(AuthError::Malformed);
    }
    let email = v
        .get("user")
        .and_then(|u| u.get("email"))
        .and_then(|e| e.as_str())
        .map(str::to_owned)
        .filter(|e| !e.is_empty())
        .unwrap_or_else(|| fallback_email.to_string());
    let expires_at = v
        .get("expires_at")
        .and_then(|x| x.as_i64())
        .or_else(|| v.get("expires_in").and_then(|x| x.as_i64()).map(|s| now_unix() + s))
        .unwrap_or(0);
    Ok(Session { access_token: access, refresh_token: refresh, email, expires_at })
}

/// Bloklayan bir auth çağrısını DUVAR SAATİNE bağla.
///
/// Neden gerekli: ureq DNS çözümlemesine deadline uygulayamıyor (bkz. `net::with_wall_budget`).
/// Zaman aşımı burada ÇEVRİMDIŞI'ya eşlenir — kullanıcı açısından doğru olan budur: sunucuya
/// ulaşılamadı. İş thread'i arkada kendi zaman aşımıyla biter.
fn with_budget<T, F>(f: F) -> Result<T, AuthError>
where
    F: FnOnce() -> Result<T, AuthError> + Send + 'static,
    T: Send + 'static,
{
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx.recv_timeout(Duration::from_secs(WALL_BUDGET_S))
        .unwrap_or(Err(AuthError::Offline))
}

/// `login` + duvar saati bütçesi (UI'nın çağırması gereken sürüm).
pub fn login_budgeted(email: &str, password: &str) -> Result<Session, AuthError> {
    let (e, p) = (email.to_string(), password.to_string());
    with_budget(move || login(&e, &p))
}

/// Şifrenin baştaki ve sondaki boşluksuz hâli; yazılandan farklı ve dolu değilse `None`. `\u{feff}`: panodan gelen görünmez im (JavaScript'in
/// `trim`i de atar, Rust'ınki atmaz).
fn bosluksuz(sifre: &str) -> Option<&str> {
    let sade = sifre.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
    (sade != sifre && !sade.is_empty()).then_some(sade)
}

/// Şifre önce YAZILDIĞI GİBİ, sunucu reddederse boşluksuz hâliyle denenir (2.4.5 #Z1; programın `supabaseAuth.ts:tryPasswordForms` kuralı): eski
/// sitede boşlukla biten şifre koyulabiliyordu, pano ise doğru şifreye boşluk ekliyor. Dönen ikinci değer: kabul edilen hâl (yoksa yazılan).
pub fn iki_bicimle_gir(sifre: &str, gir: impl Fn(&str) -> Result<Session, AuthError>) -> (Result<Session, AuthError>, &str) {
    let ilk = gir(sifre);
    let (Err(AuthError::BadCredentials), Some(sade)) = (&ilk, bosluksuz(sifre)) else { return (ilk, sifre) };
    let sonuc = gir(sade);
    let kabul = if sonuc.is_ok() { sade } else { sifre };
    (sonuc, kabul)
}

/// `iki_bicimle_gir`in ağsız eşi: iki hâlden biri tutuyor mu (internetsiz açma kaydı).
pub fn iki_bicimden_biri(sifre: &str, tutar: impl Fn(&str) -> bool) -> bool {
    tutar(sifre) || bosluksuz(sifre).is_some_and(tutar)
}

/// `refresh` + duvar saati bütçesi — AÇILIŞ yolunda çalışır, bloklamamalı.
pub fn refresh_budgeted(refresh_token: &str, bilinen_eposta: &str) -> Result<Session, AuthError> {
    let (r, e) = (refresh_token.to_string(), bilinen_eposta.to_string());
    with_budget(move || refresh(&r, &e))
}

/// E-posta + parola ile giriş (`grant_type=password`).
pub fn login(email: &str, password: &str) -> Result<Session, AuthError> {
    login_ile(&agent(), email, password)
}

/// `login`'in gövdesi — taşıyıcı ENJEKTE (KP-4 A4).
fn login_ile(t: &dyn AuthTasiyici, email: &str, password: &str) -> Result<Session, AuthError> {
    let email = email.trim();
    if email.is_empty() || password.is_empty() {
        return Err(AuthError::MissingInput);
    }
    let url = format!("{}/token?grant_type=password", auth_base());
    let body = serde_json::json!({ "email": email, "password": password }).to_string();
    let v = post_json(t, &url, &body, None)?;
    session_from_json(&v, email)
}

/// Kayıtlı `refresh_token` ile SESSİZ yenileme ("beni hatırla" açılış yolu).
pub fn refresh(refresh_token: &str, bilinen_eposta: &str) -> Result<Session, AuthError> {
    refresh_ile(&agent(), refresh_token, bilinen_eposta)
}

/// `refresh`'in gövdesi — taşıyıcı ENJEKTE (KP-4 A4).
fn refresh_ile(t: &dyn AuthTasiyici, refresh_token: &str, bilinen_eposta: &str) -> Result<Session, AuthError> {
    if refresh_token.trim().is_empty() {
        return Err(AuthError::SessionRevoked);
    }
    let url = format!("{}/token?grant_type=refresh_token", auth_base());
    let body = serde_json::json!({ "refresh_token": refresh_token }).to_string();
    // Yenileme yolunda sunucu hatasının kararı `yenileme_hatasi`nda (çağıran `SessionRevoked`te kaydı siler);
    // reddin özeti `son_yenileme_reddi()` ile okunur (önceki koşunun özeti burada temizlenir).
    let _ = son_yenileme_reddi();
    let v = post_json_ile(t, &url, &body, None, yenileme_hatasi_kaydet)?;
    session_from_json(&v, bilinen_eposta)
}

/// Sunucu tarafında oturumu kapat. BEST-EFFORT: ağ yoksa yerel temizlik yine yapılır
/// (çağıran hatayı yutabilir) — kullanıcı çevrimdışıyken "çıkış yapamıyorum" durumuna düşmemeli.
///
/// ⚠️ KAPSAM `local` (denetim 2026-08-18): GoTrue `/logout` çağrısında kapsam VERİLMEZSE
/// varsayılan `global`dir ve kullanıcının TÜM refresh token'larını iptal eder. Üç istemci de AYNI
/// Supabase projesini kullanıyor (masaüstü burası, mobil `pf/src/services/supabaseAuth.ts`, web
/// `pemf-vet-web/src/lib/supabase.ts`), dolayısıyla klinikte "Çıkış"a basmak veteriner hekimin
/// TELEFONUNDAKİ oturumu da düşürüyordu — ve tersi. Yerel çıkış yeterli: bu cihazın jetonu zaten
/// `secret_store`dan siliniyor. (Cihaz devri/kaldırma gibi "her yerden at" senaryosu AYRI bir
/// akıştır; oraya karışmaz.)
pub const LOGOUT_SCOPE: &str = "local";

/// `logout`un GERÇEKTEN çağırdığı URL. AYRI fonksiyon çünkü test edilebilir olması gerekiyor:
/// URL'i testte yeniden kurmak TOTOLOJİK bir kapı olurdu (kapsamı `logout` gövdesinden silen bir
/// mutasyon sessizce geçerdi — ölçüldü).
fn logout_url() -> String {
    format!("{}/logout?scope={}", auth_base(), LOGOUT_SCOPE)
}

pub fn logout(access_token: &str) -> Result<(), AuthError> {
    logout_ile(&agent(), access_token)
}

/// `logout`'un gövdesi — taşıyıcı ENJEKTE (KP-4 A4).
fn logout_ile(t: &dyn AuthTasiyici, access_token: &str) -> Result<(), AuthError> {
    if access_token.trim().is_empty() {
        return Ok(());
    }
    post_json(t, &logout_url(), "{}", Some(access_token)).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// ÇIKIŞ KAPSAMI: `/logout` kapsamsız çağrılırsa GoTrue varsayılanı `global`dir ve aynı
    /// hesabın MOBİL + WEB oturumlarını da iptal eder (üçü aynı Supabase projesi). Klinikteki
    /// çıkış, hekimin telefonunu düşürmemeli.
    #[test]
    fn cikis_yalniz_bu_cihazi_kapatir() {
        // ⚠️ `logout_url()` ÇAĞRILIR — URL testte yeniden KURULMAZ. Yeniden kurmak, kapsamı
        // `logout` gövdesinden silen mutasyonu kaçıran totolojik bir kapı olurdu.
        let url = logout_url();
        assert!(url.contains("scope=local"), "cikis kapsami 'local' degil -> mobil/web oturumu duser: {url}");
        // KARŞIT-KANIT: yol hâlâ /logout olmalı (kapsamı daraltmak, çıkışı kaldırmak değildir).
        assert!(url.contains("/logout?"), "logout yolu bozuldu: {url}");
        assert!(url.starts_with(&auth_base()), "logout baska bir host'a gidiyor: {url}");
    }

    // ═══════════════════════════════════════════════════════════════════════════════════════
    // BOŞ GİRDİ ≠ YANLIŞ PAROLA (2026-08-10 saha hatası)
    //
    // Kullanıcı doğru parolayı yazdı, "E-posta veya parola hatalı" aldı; parola alanını silip
    // AYNI şeyi tekrar yazınca giriş yaptı. Yani ilk istekte gönderilen parola, yazdığı şey
    // değildi. Bu ihtimali kovalarken görüldü ki BOŞ girdi de aynı mesajı üretiyordu — yani
    // arayüz tarafındaki bir hata (alan okunamadı / otomatik doldurma state'i kaçtı) tam olarak
    // "parolanız yanlış" gibi görünüyor ve HİÇBİR kayıtta ayırt edilemiyordu.
    // ═══════════════════════════════════════════════════════════════════════════════════════

    #[test]
    fn KRITIK_bos_girdi_YANLIS_PAROLA_gibi_raporlanmaz() {
        for (e, p) in [("", "sifre"), ("a@b.com", ""), ("", ""), ("   ", "sifre")] {
            match login(e, p) {
                Err(AuthError::MissingInput) => {}
                other => panic!(
                    "bos girdi ({e:?},{p:?}) icin MissingInput bekleniyordu, gelen: {other:?} — \
                     arayuz hatasi kullaniciya 'parolaniz yanlis' diye gorunur"
                ),
            }
        }
    }

    #[test]
    fn bos_girdi_ag_a_CIKMAZ() {
        // Doğrulama isteği HİÇ gönderilmemeli: aksi hâlde boş parolayla Supabase'in oran
        // sınırlayıcısı tüketilir ve gerçek deneme "çok fazla deneme" ile reddedilir.
        // (Ağ yoksa bile hızlı dönmesi bunun kanıtı: `Offline` değil `MissingInput` geliyor.)
        assert!(matches!(login("a@b.com", ""), Err(AuthError::MissingInput)));
    }

    #[test]
    fn bos_girdi_mesaji_yanlis_parola_mesajindan_FARKLI() {
        let bos = AuthError::MissingInput.to_string();
        let yanlis = AuthError::BadCredentials.to_string();
        assert_ne!(bos, yanlis, "iki durum ayni metni veriyorsa ayirmanin anlami yok");
        // UI `doLogin` yalnız `kimlik_hatali` KODUNDA alanı temizler (Y211 · S-D67.15); boş girdi o kodu TAŞIMAMALI.
        assert_ne!(AuthError::MissingInput.kod(), AuthError::BadCredentials.kod(), "bos-girdi UI temizleme koduna takiliyor");
    }

    #[test]
    fn gercek_kimlik_hatasi_HALA_BadCredentials() {
        // Regresyon: ayrım yaparken sunucunun 400/401/403'ü yanlışlıkla MissingInput'a kaymamalı.
        for s in [400u16, 401, 403] {
            assert!(matches!(classify_error(s, "{}"), AuthError::BadCredentials), "HTTP {s}");
        }
    }

    /// GÜVENLİK: Supabase pini yalnız DERLEME-ZAMANI proje referansını kabul etmeli.
    /// Kaçırılırsa: kimlik avı — veteriner e-posta+parolası saldırgana gider.
    #[test]
    fn supabase_url_pini_yalniz_kendi_projesini_kabul_eder() {
        // Gerçek uçlar GEÇMELİ.
        for u in [
            "https://wmsxonunkphjeregpvuj.supabase.co/auth/v1/token?grant_type=password",
            "https://wmsxonunkphjeregpvuj.supabase.co/auth/v1/token?grant_type=refresh_token",
            "https://wmsxonunkphjeregpvuj.supabase.co/auth/v1/logout",
        ] {
            assert!(validate_supabase_url(u).is_ok(), "gercek uc reddedildi: {u}");
        }
        // BAŞKA proje / host / şema / userinfo / benzer-isim / port / traversal → REDDET.
        for u in [
            "https://saldirgan.supabase.co/auth/v1/token?grant_type=password",
            "https://wmsxonunkphjeregpvuj.supabase.co.evil.example/auth/v1/token",
            "https://evil.example/auth/v1/token",
            "http://wmsxonunkphjeregpvuj.supabase.co/auth/v1/token",
            "https://evil.example@wmsxonunkphjeregpvuj.supabase.co/auth/v1/token",
            "https://wmsxonunkphjeregpvuj.supabase.co@evil.example/auth/v1/token",
            "https://wmsxonunkphjeregpvuj.supabase.co:8443/auth/v1/token",
            "https://wmsxonunkphjeregpvuj.supabase.co/auth/v1/../../evil",
            "https://wmsxonunkphjeregpvuj.supabase.co/auth/v1/%2e%2e/evil",
            "https://wmsxonunkphjeregpvuj.supabase.co/rest/v1/patients",
            "",
        ] {
            assert!(
                matches!(validate_supabase_url(u), Err(AuthError::UrlPin)),
                "PIN ATLATILDI (kimlik avi riski): {u}"
            );
        }
    }

    /// Ağ hiç kurulmadan da pin uygulanmalı — istek GÖNDERİLMEMELİ.
    #[test]
    fn pin_disi_urlye_istek_gonderilmez() {
        let t = std::time::Instant::now();
        let r = post_json(&agent(), "https://evil.example/auth/v1/token", "{}", None);
        assert!(matches!(r, Err(AuthError::UrlPin)));
        assert!(t.elapsed() < Duration::from_secs(2), "pin disi URL icin ag beklendi");
    }

    /// ⚠️ SÖZLEŞME: "token'lar ASLA loglanmaz". Türetilmiş `Debug` bunu ihlal ederdi.
    #[test]
    fn session_debug_ciktisinda_token_gecmez() {
        let s = Session {
            access_token: "eyJHASSAS-ACCESS".into(),
            refresh_token: "GIZLI-REFRESH".into(),
            email: "vet@ornek.com".into(),
            expires_at: 1_800_000_000,
        };
        let d = format!("{s:?}");
        assert!(!d.contains("eyJHASSAS-ACCESS"), "access_token Debug'a sizdi: {d}");
        assert!(!d.contains("GIZLI-REFRESH"), "refresh_token Debug'a sizdi: {d}");
        assert!(d.contains("***"));
        assert!(d.contains("vet@ornek.com"), "e-posta gorunmeli (kullanici kimligi, sir degil)");
    }

    /// Hata sınıflandırması kullanıcıya DOĞRU Türkçe mesajı vermeli ve HTTP gövdesini
    /// YANSITMAMALI (gövdede e-posta/jeton parçası olabilir; UI hatayı ekrana basıyor).
    #[test]
    fn hata_siniflandirmasi_govdeyi_yansitmaz() {
        let e = classify_error(400, r#"{"error":"invalid_grant","error_description":"Invalid login credentials"}"#);
        assert!(matches!(e, AuthError::BadCredentials));

        let e = classify_error(400, r#"{"code":400,"error_code":"email_not_confirmed","msg":"Email not confirmed"}"#);
        assert!(matches!(e, AuthError::EmailNotConfirmed));

        let e = classify_error(429, r#"{"error_code":"over_request_rate_limit","msg":"..."}"#);
        assert!(matches!(e, AuthError::RateLimited));

        let e = classify_error(503, "gateway down");
        assert!(matches!(e, AuthError::Server(503)));

        // Gövdedeki hassas metin mesaja SIZMAMALI.
        let e = classify_error(400, r#"{"error":"invalid_grant","error_description":"user vet@klinik.com token eyJABC"}"#);
        let m = e.to_string();
        assert!(!m.contains("vet@klinik.com") && !m.contains("eyJABC"), "govde mesaja sizdi: {m}");
    }

    /// Yanıt ayrıştırma: `expires_at` yoksa `expires_in`'den türetilmeli, eksik jeton = Malformed.
    #[test]
    fn oturum_yanitindan_dogru_ayristirilir() {
        let v: serde_json::Value = serde_json::from_str(
            r#"{"access_token":"A","refresh_token":"R","expires_in":3600,"user":{"email":"a@b.com"}}"#,
        )
        .unwrap();
        let s = session_from_json(&v, "yedek@b.com").unwrap();
        assert_eq!(s.email, "a@b.com");
        assert!(s.expires_at > now_unix() + 3000, "expires_in'den expires_at turetilmedi");

        // user.email yoksa girilen e-posta kullanılır.
        let v: serde_json::Value =
            serde_json::from_str(r#"{"access_token":"A","refresh_token":"R","expires_at":123}"#).unwrap();
        assert_eq!(session_from_json(&v, "yedek@b.com").unwrap().email, "yedek@b.com");

        // Jeton eksik → Malformed (yarım oturumu ASLA geçerli sayma).
        let v: serde_json::Value = serde_json::from_str(r#"{"access_token":"A"}"#).unwrap();
        assert!(matches!(session_from_json(&v, "x"), Err(AuthError::Malformed)));
    }

    /// ⚠️ UI SÖZLEŞMESİ: `index.html::doLogin` çevrimdışı dalını (internetsiz klinikte kurulu cihazın "Çevrimdışı başlat" çıkış yolu)
    /// Y211 · S-D67.15'ten beri METNE değil `cevrimdisi` KODUNA bakarak açar — kod burada kilitli.
    #[test]
    fn cevrimdisi_mesaji_ui_sozlesmesini_korur() {
        assert_eq!(AuthError::Offline.kod(), "cevrimdisi", "UI'nin baktigi kod degisti — 'Cevrimdisi baslat' cikis yolu kaybolur");
    }

    /// ⚠️ UI SÖZLEŞMESİ #2 (2026-08-10 saha hatası): `index.html::doLogin` kimlik hatasında şifre alanını temizleyip odaklar —
    /// Y211 · S-D67.15'ten beri METNE ("parola hatalı") değil `kimlik_hatali` KODUNA bakarak. Kod değişirse temizleme sessizce kaybolur
    /// ve hata yeniden ortaya çıkar: kullanıcı görünmeyen bir kalıntının üstüne yazmaya devam eder. Kodlar birbirinden AYRI olmalı.
    #[test]
    fn KRITIK_kimlik_hatasi_mesaji_UI_temizleme_sozlesmesini_korur() {
        assert_eq!(AuthError::BadCredentials.kod(), "kimlik_hatali", "UI'nin baktigi kod degisti — hatali giriste sifre alani TEMIZLENMEZ");
        let tum = [
            AuthError::UrlPin, AuthError::Offline, AuthError::BadCredentials, AuthError::MissingInput, AuthError::EmailNotConfirmed,
            AuthError::RateLimited, AuthError::SessionRevoked, AuthError::Server(500), AuthError::Malformed,
        ];
        let kodlar: std::collections::BTreeSet<&str> = tum.iter().map(|e| e.kod()).collect();
        assert_eq!(kodlar.len(), tum.len(), "iki hata AYNI kodu tasiyor — arayuz ayiramaz");
    }

    /// Y211 · S-D67.15: `doLogin` DAVRANIŞI koda bakar (`e.kod`), metne bakan karşılaştırma ("parola hatalı" / "İnternet bağlantısı
    /// yok" / İngilizce eşleri) kalmadı — ileti artık dil / üslup için serbestçe değişebilir. Kaynak-metin kapısı (UI'nin koşucusu yok).
    #[test]
    fn KRITIK_Y211_doLogin_KODA_bakar_METNE_bakmaz() {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/../app/ui/index.html");
        let s = std::fs::read_to_string(p).expect("index.html okunamadi").replace("\r\n", "\n");
        let i = s.find("async function doLogin()").expect("doLogin yok");
        let g = &s[i..i + s[i..].find("\n      }\n").expect("doLogin govde sonu yok")];
        for parca in [r#"kod === "kimlik_hatali""#, r#"kod === "cevrimdisi""#] {
            assert!(g.contains(parca), "doLogin {parca} ile dallanmiyor");
        }
        for yasak in ["parola hatal", "incorrect email or password", "İnternet bağlantısı yok", "no internet connection"] {
            assert!(!g.to_lowercase().contains(&yasak.to_lowercase()), "doLogin hala METNE bakiyor: {yasak}");
        }
    }

    /// UI dosyası gerçekten bu davranışları taşıyor mu? (kaynak-metin kapısı — düzeltme
    /// silinirse burada patlar; UI'nin kendi test koşucusu yok.)
    #[test]
    fn ui_giris_ekrani_duzeltmeleri_YERINDE() {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/../app/ui/index.html");
        let s = std::fs::read_to_string(p).expect("index.html okunamadi");
        for (parca, neden) in [
            // ⚠️ ID'yi ATTRIBUTE olarak ara. İlk yazımda yalnız `"btn-pw-toggle"` dizesi
            // aranıyordu; JS tarafındaki `$("btn-pw-toggle")` çağrısı bunu tek başına
            // karşılıyordu → HTML'den düğme SİLİNSE bile kapı yeşil kalıyordu (mutasyon
            // turunda ölçüldü). Düğmenin GERÇEKTEN var olduğunu id niteliği kanıtlar.
            (r#"id="btn-pw-toggle""#, "parola goster/gizle DUGMESI yok — maskeli alanda hata gorunmez kalir"),
            ("function parolaUyarisi", "gorunmez karakter/bosluk uyarisi fonksiyonu YOK"),
        ] {
            assert!(s.contains(parca), "{neden} ({parca})");
        }
        // I18N-P1 · 11a: arayuz sozlukleri index.html'den katalogdan (launcher/i18n/{tr,en}.json -> ui.*) tasindi; iki uyari metni IKI dilde de tanimli olmali.
        for dil in ["tr", "en"] {
            let kp = format!("{}/../i18n/{dil}.json", env!("CARGO_MANIFEST_DIR"));
            let kat = std::fs::read_to_string(&kp).expect("katalog okunamadi");
            for (parca, neden) in [
                (r#""loginPwSpace":"#, "bosluk uyari metni (katalogda) YOK"),
                (r#""loginPwInvisible":"#, "gorunmez-karakter uyari metni (katalogda) YOK"),
            ] {
                assert!(kat.contains(parca), "{dil}: {neden} ({parca})");
            }
        }
        // Düğmenin bir İŞİ de olmalı: tıklanınca alanın tipini değiştirmeli.
        assert!(
            s.contains(r#"$("btn-pw-toggle").onclick"#) && s.contains(r#"$("login-pass").type"#),
            "goster/gizle dugmesi var ama parola alaninin tipini DEGISTIRMIYOR (olu dugme)"
        );
    }

    /// PROFİLLER BAĞIMSIZ SEÇİLİR (2026-08-10 sahip kararı).
    ///
    /// Eskiden `vet: ["home"]` idi → "Veteriner" seçilince "Ev Sahibi" ZORLA ekleniyordu ve
    /// yalnız Veteriner + Araştırma kurmak isteyen kullanıcı bunu yapamıyor, gereksiz 503 MB
    /// indiriyordu. Zorunluluk kaldırıldı; işlevsel bağ (AI Pro organ lokalizasyonu home'daki
    /// `inference_cat_organ` modellerini kullanır — uzak zip dizininden doğrulandı) ENGELLEMEYEN
    /// bir bilgi notuna dönüştü.
    #[test]
    fn KRITIK_profiller_BAGIMSIZ_secilebilir() {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/../app/ui/index.html");
        let s = std::fs::read_to_string(p).expect("index.html okunamadi");

        let sat = s
            .lines()
            .find(|l| l.contains("const PROFILE_DEPS"))
            .expect("PROFILE_DEPS bulunamadi");
        // Hiçbir profilin ZORUNLU bağımlılığı olmamalı: `{ home: [], vet: [], research: [] }`
        assert!(
            !sat.contains("[\""),
            "bir profil ZORUNLU bagimlilik tasiyor -> kullanici istemedigi profili kurmaya zorlanir: {sat}"
        );
        // ✅ 2026-08-10: İŞLEVSEL bağ da KALKTI. `vet → home` bağı, AI Pro'nun organ
        // lokalizasyonunu çalıştıran `inference_cat_organ` modellerinin `home.zip` içinde
        // olmasından geliyordu; o ortak model ÇEKİRDEĞE alındı (make_base_zip::CORE_MODELS).
        // Artık profiller arasında HİÇBİR bağ yok — ne zorunlu ne işlevsel.
        let soft = s
            .lines()
            .find(|l| l.contains("const PROFILE_SOFT_DEPS"))
            .expect("PROFILE_SOFT_DEPS bulunamadi");
        assert!(
            !soft.contains(":"),
            "profiller arasi ISLEVSEL bag geri gelmis: {soft} — ortak model cekirdege alinmali, \
             kullanici istemedigi profili kurmaya ZORLANMAMALI"
        );
        // Mekanizma DURMALI: ileride yeni bir ortak model çıkarsa zorlamak yerine BİLGİ verilir.
        assert!(
            s.contains("function depNotice"),
            "bilgi-notu mekanizmasi silinmis — sonraki ortak bagimlilik SESSIZCE bozar"
        );
        // `installed` bir DİZİdir; `.has()` TypeError atar (yazarken yakalandı).
        assert!(
            !s.contains("installed.has("),
            "`installed` DIZI — `.has()` calisma aninda TypeError atar"
        );
        // Hatalı girişte alan TEMİZLENMELİ.
        //
        // ⚠️ İlk yazımda dosyadaki İLK `} catch (e) {` aranıyordu — o BAŞKA bir fonksiyonun
        // catch'i çıktı ve test yanlış sebeple kırıldı. Kaynak-metin iddiası neyi incelediğini
        // kesin bilmeli: `doLogin`in GÖVDESİNE sabitle, sonra onun catch'ine bak.
        let bas = s.find("async function doLogin()").expect("doLogin bulunamadi");
        let govde = &s[bas..];
        let son = govde.find("\n      }\n").map(|i| bas + i).unwrap_or(s.len());
        let dologin = &s[bas..son];
        let catch_ = dologin.find("} catch (e) {").expect("doLogin icinde catch yok");
        let hata_dali = &dologin[catch_..];
        assert!(
            hata_dali.contains(r#"$("login-pass").value = """#),
            "hatali giriste parola alani TEMIZLENMIYOR — kullanici gorunmeyen kalintinin ustune yazar"
        );
        assert!(
            hata_dali.contains("parolaUyarisi("),
            "hata dalinda gorunmez-karakter uyarisi cagrilmiyor"
        );
    }

    #[test]
    fn yenileme_esigi_emniyet_payiyla_calisir() {
        let now = 1_000_000i64;
        let mk = |exp| Session {
            access_token: "a".into(),
            refresh_token: "r".into(),
            email: "e".into(),
            expires_at: exp,
        };
        assert!(mk(now - 10).needs_refresh(now), "SURESI DOLMUS jeton yenilenmiyor");
        assert!(mk(now + 60).needs_refresh(now), "60 sn kalmis jeton yenilenmiyor (emniyet payi)");
        assert!(!mk(now + 3600).needs_refresh(now), "taze jeton bosuna yenileniyor");
        // expires_at bilinmiyorsa (0) yenilemeye ZORLAMA — çevrimdışı kullanıcıyı kilitler.
        assert!(!mk(0).needs_refresh(now));
    }

    /// 🔴 SAHA (2026-10-17, auth_session.bin kaybı): yenileme yolunda HER 400/401/403 "oturum iptal"
    /// sayılıyor ve çağıran "Beni hatırla" kaydını SİLİYORDU. Yalnız GoTrue'nun AÇIK iptal yanıtı
    /// kaydı silmeli; anahtar / WAF / doğrulama gibi başka bir 4xx kaydı KORUMALI (çevrimdışı devam).
    #[test]
    fn yenileme_IPTAL_olmayan_4xx_kaydi_SILDIRMEZ() {
        for (s, govde) in [
            (401u16, r#"{"message":"Invalid API key","hint":"Double check your Supabase anon or service_role API key."}"#),
            (403, "{}"),
            (403, "<html>forbidden</html>"),
            (400, r#"{"code":400,"error_code":"validation_failed","msg":"Unsupported grant type"}"#),
            (400, r#"{"error":"invalid_request","error_description":"bad body"}"#),
        ] {
            assert!(
                !matches!(yenileme_hatasi(s, govde), AuthError::SessionRevoked),
                "HTTP {s} {govde}: iptal OLMAYAN yanit kaydi sildiriyor"
            );
        }
    }

    #[test]
    fn yenileme_ACIK_iptal_kodlari_kaydi_siler() {
        for govde in [
            r#"{"code":400,"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token: Refresh Token Not Found"}"#,
            r#"{"code":400,"error_code":"refresh_token_already_used","msg":"Invalid Refresh Token: Already Used"}"#,
            r#"{"code":403,"error_code":"session_not_found","msg":"Session from session_id claim in JWT does not exist"}"#,
            r#"{"code":400,"error_code":"session_expired","msg":"Session expired"}"#,
            r#"{"code":400,"error_code":"user_banned","msg":"User is banned"}"#,
            r#"{"code":403,"error_code":"user_not_found","msg":"User not found"}"#,
            // Eski GoTrue biçimi (error_code yok):
            r#"{"error":"invalid_grant","error_description":"Invalid Refresh Token: Refresh Token Not Found"}"#,
        ] {
            assert!(matches!(yenileme_hatasi(400, govde), AuthError::SessionRevoked), "iptal tanınmadı: {govde}");
        }
        assert!(matches!(yenileme_hatasi(429, "{}"), AuthError::RateLimited));
        assert!(matches!(yenileme_hatasi(503, "down"), AuthError::Server(503)));
    }

    /// Tanı özeti günlüğe gider: yalnız HTTP durumu + GoTrue hata kodu; gövdedeki e-posta / jeton SIZMAZ.
    #[test]
    fn yenileme_reddi_ozeti_yalniz_durum_ve_kod() {
        let o = yenileme_reddi_ozeti(
            400,
            r#"{"error_code":"refresh_token_not_found","msg":"vet@klinik.com token eyJABCDEF"}"#,
        );
        assert_eq!(o, "HTTP 400 refresh_token_not_found");
        assert_eq!(yenileme_reddi_ozeti(401, r#"{"message":"Invalid API key"}"#), "HTTP 401");
        assert_eq!(yenileme_reddi_ozeti(403, "<html>"), "HTTP 403");
        let o = yenileme_reddi_ozeti(400, r#"{"error_code":"a@b.com eyJ\n<x>"}"#);
        assert!(!o.contains('@') && !o.contains('\n') && !o.contains('<'), "kod temizlenmedi: {o}");
    }

    // ═══ KP-3 C · ağa ÇIKMAYAN kollar: duvar saati bütçesinin geçişi, boş girdiler, boş jetonla çıkış, yenileme reddi özeti ═══
    /// Bütçeli sarmalayıcılar sonucu AYNEN taşır: boş e-posta / parola → MissingInput; boş yenileme jetonu → SessionRevoked
    /// (sunucuya sorulacak bir şey yok). Hiçbiri ağa çıkmaz.
    #[test]
    fn kp3_butceli_sarmalayicilar_agsiz_kararlari_aynen_tasir() {
        assert!(matches!(login_budgeted("  ", "parola"), Err(AuthError::MissingInput)));
        assert!(matches!(login_budgeted("vet@ornek.test", ""), Err(AuthError::MissingInput)));
        assert!(matches!(refresh_budgeted("   ", "vet@ornek.test"), Err(AuthError::SessionRevoked)));
    }

    /// Boş erişim jetonuyla çıkış ağa ÇIKMADAN başarılı (yerel temizlik yine yapılır; "çıkış yapamıyorum" yok).
    #[test]
    fn kp3_bos_jetonla_cikis_agsiz_tamam() {
        assert!(logout("  ").is_ok());
    }

    /// Yenileme reddi: karar `yenileme_hatasi` ile AYNI; özet (HTTP durumu + temizlenmiş kod) saklanır, okununca TEMİZLENİR.
    #[test]
    fn kp3_yenileme_reddi_ozeti_saklanir_okununca_temizlenir() {
        let _sira = KURESEL_OZET_SIRASI.lock().unwrap_or_else(|e| e.into_inner()); // KP-4: küresel özete yazan testler sıralı
        let govde = r#"{"error_code":"session_not_found","msg":"Session from session_id claim in JWT does not exist"}"#;
        assert!(matches!(yenileme_hatasi_kaydet(403, govde), AuthError::SessionRevoked));
        assert_eq!(son_yenileme_reddi().as_deref(), Some("HTTP 403 session_not_found"));
        assert_eq!(son_yenileme_reddi(), None, "özet okununca temizlenmedi");
        assert!(matches!(yenileme_hatasi_kaydet(503, "<html>"), AuthError::Server(503)));
        assert_eq!(son_yenileme_reddi().as_deref(), Some("HTTP 503"));
    }

    /// KP-4: `SON_YENILEME_REDDI` süreç-geneli — ona yazan / onu okuyan testler paralel koşuda birbirinin özetini görmesin.
    static KURESEL_OZET_SIRASI: std::sync::Mutex<()> = std::sync::Mutex::new(());

    // ═══ KP-4 A4 · auth AĞ kolları — SAHTE taşıyıcıyla (gerçek Supabase / ağ YOK): başlıklar, URL, gövde, yanıt yorumu ═══
    struct AuthYanit {
        govde: Vec<u8>,
    }
    impl crate::net::Yanit for AuthYanit {
        fn status(&self) -> u16 {
            200
        }
        fn get_url(&self) -> &str {
            ""
        }
        fn header(&self, _ad: &str) -> Option<&str> {
            None
        }
        fn into_reader(self: Box<Self>) -> Box<dyn std::io::Read + Send + Sync + 'static> {
            Box::new(std::io::Cursor::new(self.govde))
        }
        fn into_string(self: Box<Self>) -> std::io::Result<String> {
            String::from_utf8(self.govde).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
        }
    }

    /// Sıradaki yanıt: `Ok(gövde)` (2xx) · `Err(Some((durum, gövde)))` (HTTP hata) · `Err(None)` (bağlantı yok).
    type AuthCevap = Result<&'static [u8], Option<(u16, &'static str)>>;
    struct SahteAuth {
        cevap: std::sync::Mutex<Vec<AuthCevap>>,
        istek: std::sync::Mutex<Vec<(String, Vec<(String, String)>, String)>>,
    }
    impl SahteAuth {
        fn ile(mut c: Vec<AuthCevap>) -> Self {
            c.reverse();
            SahteAuth { cevap: std::sync::Mutex::new(c), istek: std::sync::Mutex::new(vec![]) }
        }
        fn baslik(&self, i: usize, ad: &str) -> String {
            self.istek.lock().unwrap()[i].1.iter().find(|(a, _)| a == ad).map(|(_, d)| d.clone()).unwrap_or_default()
        }
    }
    impl AuthTasiyici for SahteAuth {
        fn post(&self, url: &str, basliklar: &[(&str, &str)], govde: &str) -> Result<Box<dyn crate::net::Yanit>, ureq::Error> {
            let b = basliklar.iter().map(|(a, d)| (a.to_string(), d.to_string())).collect();
            self.istek.lock().unwrap().push((url.to_string(), b, govde.to_string()));
            match self.cevap.lock().unwrap().pop().expect("beklenmeyen ek istek") {
                Ok(g) => Ok(Box::new(AuthYanit { govde: g.to_vec() })),
                Err(Some((durum, g))) => Err(ureq::Error::Status(durum, ureq::Response::new(durum, "x", g).unwrap())),
                Err(None) => Err(ureq::Error::from(std::io::Error::new(std::io::ErrorKind::ConnectionRefused, "baglanti yok"))),
            }
        }
    }
    const OTURUM: &[u8] = br#"{"access_token":"A1","refresh_token":"R1","expires_at":42,"user":{"email":"vet@klinik.tr"}}"#;

    #[test]
    fn KRITIK_KP4_A4_giris_ISTEGI_dogru_uc_basliklar_ve_gövde_oturum_cozulur() {
        let t = SahteAuth::ile(vec![Ok(OTURUM)]);
        let s = login_ile(&t, "  vet@klinik.tr ", "parola").unwrap();
        assert_eq!((s.access_token.as_str(), s.refresh_token.as_str(), s.email.as_str(), s.expires_at), ("A1", "R1", "vet@klinik.tr", 42));
        let (url, _, govde) = t.istek.lock().unwrap()[0].clone();
        assert_eq!(url, format!("{}/token?grant_type=password", auth_base()));
        let g: serde_json::Value = serde_json::from_str(&govde).unwrap();
        assert_eq!((g["email"].as_str(), g["password"].as_str()), (Some("vet@klinik.tr"), Some("parola")), "e-posta kırpılmadı / gövde yanlış");
        assert_eq!(t.baslik(0, "apikey"), ANON_KEY);
        assert_eq!(t.baslik(0, "Authorization"), format!("Bearer {ANON_KEY}"), "girişte anon anahtar taşınmıyor");
        assert_eq!(t.baslik(0, "Content-Type"), "application/json");
    }

    #[test]
    fn KRITIK_KP4_A4_giris_HATALARI_kullanici_iletisine_siniflanir() {
        let t = SahteAuth::ile(vec![
            Err(Some((400, r#"{"error_code":"invalid_credentials"}"#))),
            Err(Some((429, "{}"))),
            Err(Some((400, r#"{"error_code":"email_not_confirmed"}"#))),
            Err(Some((503, "kapali"))),
            Err(None),
            Ok(b"bu json degil"),
            Ok(b""),
        ]);
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::BadCredentials)));
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::RateLimited)));
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::EmailNotConfirmed)));
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::Server(503))));
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::Offline)), "bağlantı yok çevrimdışı sayılmadı");
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::Malformed)), "bozuk JSON kabul edildi");
        assert!(matches!(login_ile(&t, "a@b.tr", "p"), Err(AuthError::Malformed)), "boş (204) gövde oturum sayıldı");
        assert!(matches!(login_ile(&t, " ", "p"), Err(AuthError::MissingInput)));
        assert_eq!(t.istek.lock().unwrap().len(), 7, "boş girdi için istek yapıldı");
    }

    #[test]
    fn KRITIK_KP4_A4_yenileme_YALNIZ_acik_iptalde_SessionRevoked_digerinde_kayit_korunur() {
        let _sira = KURESEL_OZET_SIRASI.lock().unwrap_or_else(|e| e.into_inner());
        let t = SahteAuth::ile(vec![
            Ok(OTURUM),
            Err(Some((400, r#"{"error_code":"refresh_token_not_found"}"#))),
            Err(Some((401, r#"{"message":"Invalid API key"}"#))),
            Err(None),
        ]);
        let s = refresh_ile(&t, "R0", "eski@klinik.tr").unwrap();
        assert_eq!(s.refresh_token, "R1");
        assert_eq!(t.istek.lock().unwrap()[0].0, format!("{}/token?grant_type=refresh_token", auth_base()));
        assert!(t.istek.lock().unwrap()[0].2.contains("\"refresh_token\":\"R0\""));
        assert!(matches!(refresh_ile(&t, "R0", "e"), Err(AuthError::SessionRevoked)), "açık iptal kaydı silmiyor");
        assert!(matches!(refresh_ile(&t, "R0", "e"), Err(AuthError::Server(401))), "anahtar hatası iptal sayıldı (kayıt silinirdi)");
        assert!(matches!(refresh_ile(&t, "R0", "e"), Err(AuthError::Offline)));
        assert!(matches!(refresh_ile(&t, " ", "e"), Err(AuthError::SessionRevoked)));
        assert_eq!(t.istek.lock().unwrap().len(), 4, "boş jeton için istek yapıldı");
    }

    #[test]
    fn KRITIK_KP4_A4_cikis_KULLANICI_jetonuyla_YEREL_kapsamda_bos_jetonda_istek_YOK() {
        let t = SahteAuth::ile(vec![Ok(b""), Err(None)]);
        assert!(logout_ile(&t, "ERISIM").is_ok());
        assert_eq!(t.istek.lock().unwrap()[0].0, logout_url());
        assert!(logout_url().ends_with("scope=local"), "çıkış global kapsamda (telefondaki oturum da düşer)");
        assert_eq!(t.baslik(0, "Authorization"), "Bearer ERISIM", "çıkış kullanıcının jetonunu taşımıyor");
        assert!(matches!(logout_ile(&t, "ERISIM"), Err(AuthError::Offline)));
        assert!(logout_ile(&t, "  ").is_ok());
        assert_eq!(t.istek.lock().unwrap().len(), 2);
    }

    #[test]
    fn KRITIK_KP4_A4_pinsiz_URLde_istek_YAPILMAZ_ve_uretim_sarmalayicilari_aga_CIKMAZ() {
        let t = SahteAuth::ile(vec![]);
        assert!(matches!(post_json(&t, "https://evil.example/auth/v1/token", "{}", None), Err(AuthError::UrlPin)));
        assert!(t.istek.lock().unwrap().is_empty());
        // Üretim sarmalayıcıları gerçek ajanı kurar; boş girdi / boş jeton ağdan ÖNCE döner.
        assert!(matches!(login("", "p"), Err(AuthError::MissingInput)));
        assert!(matches!(refresh("", "e"), Err(AuthError::SessionRevoked)));
        assert!(logout("").is_ok());
    }

    /// Üretim taşıyıcısının kendisi (ureq) — AĞA ÇIKMADAN: ayrıştırılamayan URL istek gönderilmeden düşer, başlıklar kurulur.
    #[test]
    fn KRITIK_KP4_A4_uretim_tasiyicisi_agsiz() {
        let e = AuthTasiyici::post(&agent(), "https://", &[("apikey", "x")], "{}").err().expect("ayrıştırılamayan URL kabul edildi");
        assert!(!matches!(e, ureq::Error::Status(..)), "{e}");
    }
}
