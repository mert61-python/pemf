# -*- coding: utf-8 -*-
"""I18N-P1 · 11c — launcher çekirdeği (`launcher/core/src/*.rs`): operatöre giden hata / ilerleme iletileri `crate::dil::t / t_ile`
(katalog `launcher/i18n → rust.*`).

⚠️ TR çıktı ESKİ literallerle BAYT BAYT aynı (beklenen metinler taşıma ÖNCESİ kaynaktan sabitlenmiştir — aşağıdaki tablo); EN katalogda Türkçe harf yok,
yer tutucu kümesi TR ile aynı; her anahtar çekirdekte GERÇEKTEN kullanılıyor; arayüzün metne göre dallanmaları (DNS · yanlış parola · çevrimdışı) iki dilde eşleşiyor.
Güvenlik / akış mantığı DEĞİŞMEDİ (Rust çekirdek testleri 338 yeşil): yalnız iletinin üretildiği yer.
MUTASYON: katalog TR değeri değişirse / çekirdekte t()'yi ham metne döndüren çağrı kalırsa / UI eşleşmesi tek dile dönerse → KIRMIZI.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
CEKIRDEK = KOK / "launcher" / "core" / "src"
HTML = KOK / "launcher" / "app" / "ui" / "index.html"
TR_HARF = re.compile(r"[çğıöşüÇĞİÖŞÜ]")

#: ESKİ literaller (yer tutucular `{{ad}}`; biçim dizgisindeki `{e}` / `{}` / `{0}` → adlı yer tutucu).
#: Bilinçli TR değişikliği (INC-C-15, R243 G5-L2): `rust.kurulum.*` onarım iletilerinde 'Onar' / 'Kurulumu onar' → ‘Ayarlar’ › ‘Kurulumu onar’
#: (UX-062 düğmeyi kapalı "Ayarlar" paneline taşıdı; yol `test_UX062_…` INC_C15 kapısında katalogdaki gerçek adlarla denetlenir) — 9 satır.
#: Bilinçli TR değişikliği (INC-C-25, R243 G5b-6a — R4a2-M5): `rust.kurulum.appGeriAlinamadi` / `guncellemeGeriAlinamadi` Türkçe harfsiz ve
#: teknik dildeydi ("GERI ALINAMADI", "DOGRULANMAMIS/yarim app agaciyla") → düzgün Türkçe (kardeşleri gibi; kapı aşağıda) — 2 satır.
ESKI_TR = {
    "rust.acma.butce": "açılım boyut bütçesi aşıldı",
    "rust.acma.butceSymlink": "açılım boyut bütçesi aşıldı (symlink)",
    "rust.acma.cokGirdi": "çok fazla girdi: {{adet}}",
    "rust.acma.disinaYazma": "GÜVENLİK: arşiv girdisi kurulum dizininin dışına yazmaya çalıştı: {{yol}}",
    "rust.acma.dizinDisinaCikiyor": "{{ad}} -> {{hedef}} (kurulum dizini disina cikiyor)",
    "rust.acma.dosyaSistemi": "dosya sistemi hatası: {{hata}}",
    "rust.acma.iptal": "açma iptal edildi",
    "rust.acma.kaynakLimiti": "GÜVENLİK: arşiv kaynak-limitini aştı (zip-bomb?): {{ayrinti}}",
    "rust.acma.mutlakHedef": "{{ad}} -> {{hedef}} (mutlak hedef)",
    "rust.acma.profilAltinaYazamaz": "{{ad}} (profil paketi '{{profil}}' altına yazamaz — doğrulanmış runtime/durum dosyası)",
    "rust.acma.symlinkDesteklenmiyor": "{{ad}}: bu platformda sembolik link desteklenmiyor",
    "rust.acma.symlinkDisari": "{{ad}} (hedef dizin symlink/junction üzerinden kurulum kökünün DIŞINA çözümlendi)",
    "rust.acma.zipOkunamadi": "zip okunamadı: {{hata}}",
    "rust.ag.acilamadi": "{{yol}} açılamadı: {{hata}}",
    "rust.ag.agDosyaHatasi": "ağ/dosya hatası: {{hata}}",
    "rust.ag.aktarimBasarisiz": "indirme aktarımı başarısız: {{hata}}",
    "rust.ag.aralikVerilmedi": "sunucu istenen aralığı vermedi (beklenen ofset {{beklenen}}, gelen {{gelen}}) — .part sıfırlandı",
    "rust.ag.beklenenRepo": "github.com{{yol}} — beklenen repo {{repo}}",
    "rust.ag.boyutSiniri": "indirme boyut sınırını aştı ({{done}} > {{tavan}} bayt) — iptal edildi",
    "rust.ag.dns": "ağ adı çözümlenemedi (DNS): {{hata}}",
    "rust.ag.duraklatildi": "indirme duraklatıldı",
    "rust.ag.gorevSonlandi": "{{etiket}}: ağ görevi beklenmedik şekilde sonlandı",
    "rust.ag.hostBeklenmeyen": "Host beklenen release sunucusu değil ({{host}}) — indirilmedi (güvenlik)",
    "rust.ag.iptalEdildi": "indirme iptal edildi",
    "rust.ag.manifestAlinamadi": "manifest alınamadı",
    "rust.ag.olusturulamadi": "{{yol}} oluşturulamadı: {{hata}}",
    "rust.ag.politikaSiniri": "indirme politika sınırı: {{ayrinti}}",
    "rust.ag.sureSiniri": "indirme küresel süre sınırını aştı ({{sn}} sn) — iptal edildi",
    "rust.ag.tasinamadi": "{{yol}} taşınamadı: {{hata}}",
    "rust.ag.urlCozumlenemedi": "URL çözümlenemedi: {{url}}",
    "rust.ag.urlHttpsDegil": "URL HTTPS değil — indirilmedi (güvenlik): {{url}}",
    "rust.ag.yanitYok": "{{etiket}}: {{sn}} sn içinde yanıt gelmedi — çevrimdışı sayıldı",
    "rust.ag.yazilamadi": "diske yazılamadı: {{hata}}",
    "rust.ag.yazilamadiFlush": "diske yazılamadı (flush): {{hata}}",
    "rust.ag.yerelDosya": "yerel dosya hatası: {{hata}}",
    "rust.ag.yolNoktaSegmenti": "github.com{{yol}} — yol nokta-segmenti/kodlanmış ayraç içeriyor (pin atlatma)",
    "rust.backend.baslatilamadi": "backend başlatılamadı: {{hata}}",
    "rust.backend.bulunamadi": "backend çalıştırılabiliri bulunamadı: {{yol}}",
    "rust.backend.gunlukBayat": "⚠️ Aşağıdaki satırlar {{dk}} dk ÖNCESİNE ait — bu çalışmaya ait OLMAYABİLİR (backend              günlüğe hiç yazamadan çökmüş olabilir). Günlük: {{yol}}",
    "rust.backend.gunlukIpucu": "Ayrıntı için backend günlüğü: {{yol}}",
    "rust.backend.hazirOlmadi": "backend {{timeout_s}} sn içinde hazır olmadı (port {{port}}). Son çıktı:\n{{tail}}",
    "rust.backend.oturumDevredilemedi": "backend'e oturum devredilemedi (bağlantı yok)",
    "rust.backend.oturumKabulEdilmedi": "backend oturumu kabul etmedi (HTTP {{s}})",
    "rust.backend.oturumSerilestirilemedi": "oturum serileştirilemedi",
    "rust.backend.oturumYalnizYerel": "Oturum yalnız yerel backend'e (127.0.0.1) devredilebilir",
    "rust.backend.portYok": "boş port bulunamadı ({{start}}..{{end}})",
    "rust.backend.sonlandi": "backend başlarken sonlandı (çıkış kodu {{code}}). Son çıktı:\n{{tail}}",
    "rust.dogrulama.dosyaOkunamadi": "dosya okunamadı: {{hata}}",
    "rust.dogrulama.sha256Uyusmadi": "SHA256 UYUŞMADI — dosya bozuk ya da değiştirilmiş. beklenen={{beklenen}} gerçek={{gercek}}",
    "rust.giris.adresDogrulanamadi": "Giriş sunucusu adresi doğrulanamadı — işlem iptal edildi (güvenlik)",
    "rust.giris.cevrimdisi": "İnternet bağlantısı yok — çevrimdışı devam edebilirsiniz",
    "rust.giris.cokDeneme": "Çok fazla deneme yapıldı — birkaç dakika sonra tekrar deneyin",
    "rust.giris.epostaDogrulanmamis": "E-posta adresiniz doğrulanmamış — gelen kutunuzu kontrol edin",
    # TR DEĞİŞTİ (Y211 · S-D67.15, 22-SON): "parola" → "şifre" (TR tabanı aynı commit dizisinde güncellendi)
    "rust.giris.girdiBos": "E-posta ve şifre boş bırakılamaz",
    "rust.giris.kimlikHatali": "E-posta veya şifre hatalı",
    "rust.giris.oturumGecersiz": "Kayıtlı oturum geçersiz — lütfen tekrar giriş yapın",
    "rust.giris.sunucuHatasi": "Giriş sunucusu hata verdi (HTTP {{kod}})",
    "rust.giris.yanitOkunamadi": "Giriş yanıtı okunamadı",
    "rust.kurulum.appGeriAlinamadi": "uygulama güncellemesi GERİ ALINAMADI ({{geri}}) — cihaz doğrulanmamış ya da yarım kurulmuş bir uygulama sürümünde kalmış olabilir; ‘Ayarlar’ › ‘Kurulumu onar’ çalıştırın. (geri almayı tetikleyen adım: {{adim}})",
    # TR DEĞİŞTİ (INC-C-30, R243 G5b-6 — R4a6-MET-5): iç içe girdiği iletiyi tekrarlıyordu; "app" → "uygulama"
    "rust.kurulum.appYedegiYok": "uygulama yedeği bulunamadı",
    # D6.67: ekranda süreç adı "başlatıcı" (METIN-KILAVUZU §1)
    "rust.kurulum.baskaPencere": "Başka bir PEMF Vet başlatıcı penceresi kurulum/güncelleme yapıyor. Onun bitmesini bekleyin ya da diğer pencereyi kapatın. ({{hata}})",
    "rust.kurulum.enAzBirProfil": "En az bir profil kurulu kalmalı — önce başka bir profil kurun, sonra bunu kaldırın.",
    "rust.kurulum.eskiAppYedekleniyor": "eski uygulama sürümü yedekleniyor",
    "rust.kurulum.eskiKurulumAlgilandi": "eski kurulum algılandı ({{adet}} profil)",
    "rust.kurulum.eskiPaketlerTemizlendi": "eski paketler temizlendi ({{boyut}})",
    "rust.kurulum.eskiSurumTemizleniyor": "eski sürüm temizleniyor",
    "rust.kurulum.guncellemeGeriAlinamadi": "güncelleme GERİ ALINAMADI ({{geri}}) — cihaz doğrulanmamış yeni sürümde olabilir; ‘Ayarlar’ › ‘Kurulumu onar’ çalıştırın. (geri almayı tetikleyen adım: {{adim}})",
    "rust.kurulum.kalanOnbellekYok": "Kalan profil '{{profil}}' için önbellekte {{dosya}} yok — ortak dosyalar güvenle hesaplanamaz. ‘Ayarlar’ › ‘Kurulumu onar’ sonrası tekrar deneyin.",
    "rust.kurulum.katmanEksikDonuldu": "yeni uygulama katmanı eksik — eski sürüme dönüldü",
    "rust.kurulum.katmanEksikGeriAlinamadi": "yeni uygulama katmanı eksik ve GERİ ALINAMADI (yedek yok) — cihaz doğrulanmamış sürümde; ‘Ayarlar’ › ‘Kurulumu onar’ ile yeniden kurun",
    # DK (istem 61) madde 3 · TR DEĞİŞTİ (bilinçli, ORTAK §1 b): zip saklama kuralı önbelleği boşaltabildiği için "yeniden İNMEZ" sözü yanıltıcıydı.
    "rust.kurulum.kayitOkunamadi": "Kurulu profil kaydı okunamadı ama diskte model verisi VAR — hangi profillerin onarılacağı bilinmiyor. Profilleri yeniden seçip kurun (önbellekte duran paketler yeniden inmez; önbellek temizlendiyse indirilir — internet gerekir).",
    # DK (istem 61) madde 3: YENİ `thiserror` iletisi (FlowError::IndirmeGerekli) — taşıma literali değil, eylem söyleyen yeni metin.
    "rust.kurulum.indirmeGerekliInternetYok": "{{paket}} paketinin indirilmesi gerekiyor ama indirilemedi ({{hata}}). İnternete bağlanıp yeniden deneyin.",
    "rust.kurulum.onbellekBozuk": "{{profil}} için önbellekteki {{dosya}} bozuk ({{hata}}) — ‘Ayarlar’ › ‘Kurulumu onar’ sonrası tekrar deneyin",
    "rust.kurulum.onbellekOkunamadi": "{{profil}} için önbellekteki {{dosya}} okunamadı ({{hata}}) — ‘Ayarlar’ › ‘Kurulumu onar’ sonrası tekrar deneyin",
    "rust.kurulum.onbellekYok": "{{profil}} için önbellekte {{dosya}} yok — ‘Ayarlar’ › ‘Kurulumu onar’ sonrası tekrar deneyin",
    "rust.kurulum.paketGuvensiz": "{{profil}} paketinde güvensiz girdi ({{sebep}}) — hiçbir dosya silinmedi. Bu profil buradan kaldırılamıyor: paket bozuk görünüyorsa ‘Ayarlar’ › ‘Kurulumu onar’ deneyin; sorun sürerse uygulamayı kaldırıp yalnız istediğiniz profillerle yeniden kurun.",
    "rust.kurulum.profilKurulDegil": "'{{profil}}' kurulu görünmüyor — profil listesini yenileyip tekrar deneyin.",
    "rust.kurulum.profilManifestteYok": "'{{ad}}' profili manifestte yok — ortak dosyalar hesaplanamaz. Manifesti yenileyip tekrar deneyin.",
    "rust.kurulum.profilSecilmedi": "Kaldırılacak profil seçilmedi.",
    "rust.kurulum.silinemedi": "{{yol}} silinemedi ({{hata}}) — uygulama ya da antivirüs dosyayı kilitlemiş olabilir; açık uygulamaları kapatıp ‘Ayarlar’ › ‘Kurulumu onar’ ile tekrar deneyin. Profil kaydı değişmedi.",
    "rust.kurulum.silmeKokDisi": "GÜVENLİK: {{yol}} kurulum kökünün dışına çözümlendi — silme durduruldu.",
    "rust.kurulum.yeniKurulumEksik": "yeni kurulum eksik (exe/web bulunamadı) — takas yapılmadı",
    "rust.kurulum.yetersizDisk": "Yetersiz disk alanı: {{gerek}} gerekiyor, bu diskte {{bos}} boş. Yer açıp tekrar deneyin.",
    "rust.kurulum.yolAiModelsDisi": "ai_models/ disinda girdi: {{ad}}",
    "rust.kurulum.yolGuvensizKarakter": "guvensiz yol karakteri: {{ad}}",
    "rust.kurulum.yolMutlak": "mutlak ya da bos parcali yol: {{ad}}",
    "rust.kurulum.yolSonuNokta": "sonu nokta/bosluk ile biten parca: {{ad}}",
    "rust.kurulum.yolUstDizin": "ust dizine kacis: {{ad}}",
    "rust.manifest.alanYok": "manifest'te '{{alan}}' alanı yok",
    "rust.manifest.ayristirilamadi": "manifest JSON olarak ayrıştırılamadı: {{hata}}",
    "rust.manifest.platformPaketiYok": "Bu platform ({{platform}}) için manifest'te paket YOK. Mevcut anahtarlar: [{{available}}]. Yanlış platformun paketi KURULMAZ — yayın sürecinde bu platformun base paketi eksik.",
    "rust.manifest.profilYok": "'{{profile}}' profili manifest'te yok. Mevcut profiller: [{{available}}]",
    "rust.manifest.sha256Gecersiz": "'{{key}}' kaydının sha256 değeri geçersiz (64 hex bekleniyor, gelen: {{got}})",
    "rust.yedek.ayniSurucu": "Yedek hedefi hasta verisiyle AYNI sürücüde. Disk arızasında ikisi de kaybolur — harici bir disk ya da ağ paylaşımı seçin.",
    "rust.yedek.yazilamiyor": "Bu klasöre yazılamıyor. Sürücü takılı ve yazılabilir olmalı.",
}


def _kat(dil: str) -> dict:
    import json

    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["rust"]


def _duz(d: dict, onek: str = "") -> dict:
    out = {}
    for k, v in d.items():
        if isinstance(v, dict):
            out.update(_duz(v, onek + k + "."))
        else:
            out[onek + k] = v
    return out


def _tr() -> dict:
    return {"rust." + k: v for k, v in _duz(_kat("tr")).items()}


def _en() -> dict:
    return {"rust." + k: v for k, v in _duz(_kat("en")).items()}


def _kaynak() -> str:
    return "\n".join(p.read_text(encoding="utf-8") for p in sorted(CEKIRDEK.glob("*.rs")))


@pytest.mark.parametrize("anahtar", sorted(ESKI_TR))
def test_KRITIK_TR_deger_eski_literalle_bayt_bayt_ayni_EN_dolu_Turkce_harfsiz_ayni_yer_tutucular(anahtar):
    tr, en = _tr(), _en()
    assert tr[anahtar] == ESKI_TR[anahtar], f"TR değer eski literalden FARKLI: {anahtar}"
    assert en.get(anahtar), f"EN boş: {anahtar}"
    assert not TR_HARF.search(en[anahtar]), f"EN'de Türkçe harf: {anahtar}: {en[anahtar]!r}"
    yer = lambda s: sorted(re.findall(r"\{\{(\w+)\}\}", s))  # noqa: E731
    assert yer(tr[anahtar]) == yer(en[anahtar]), f"yer tutucu kümesi ayrışmış: {anahtar}"


def test_KRITIK_her_anahtar_cekirdekte_KULLANILIYOR_ve_eski_Turkce_literal_kalmadi():
    kaynak = _kaynak()
    kullanilmayan = [k for k in ESKI_TR if f'"{k}"' not in kaynak]
    assert not kullanilmayan, f"katalogda var ama çekirdekte çağrılmıyor: {kullanilmayan}"
    # yorum SATIRLARI atılır (eski metin yorumda anılabilir; kod ölçülür)
    kod = "\n".join(s for s in kaynak.splitlines() if not s.lstrip().startswith("//"))
    kalan = [(k, m) for k, m in ESKI_TR.items() if "{{" not in m and f'"{m}"' in kod]
    assert not kalan, f"ESKİ Türkçe literal çekirdekte hâlâ duruyor: {kalan}"


def test_thiserror_hata_nesneleri_Display_katalogdan_ve_anahtar_ilk_satirda():
    """`#[error("{}", crate::dil::t_ile("anahtar", …))]` — anahtar çağrının İLK satırında (K-3 statik denetimi bölünmüş çağrıyı dinamik sayar)."""
    kaynak = _kaynak()
    cagrilar = re.findall(r'#\[error\("\{\}", crate::dil::t(?:_ile)?\("(rust\.[\w.]+)"', kaynak)
    assert len(cagrilar) >= 38, f"thiserror iletileri katalogdan değil: {len(cagrilar)}"
    assert set(cagrilar) <= set(ESKI_TR), sorted(set(cagrilar) - set(ESKI_TR))
    # Türkçe harf taşıyan çıplak `#[error("…")]` kalmamalı (dil-bağımsız teknik iletiler — ör. "HTTP {status} — {url}" — muaf)
    assert not re.findall(r'#\[error\("[^"]*[çğıöşüÇĞİÖŞÜ][^"]*"\)\]', kaynak), "çıplak Türkçe #[error(...)] kalmış"


def test_arayuz_metne_gore_dallanmalari_IKI_dilde_eslesir():
    """Rust iletisi dile göre değişir → arayüzün metne göre dallandığı yer (DNS) EN iletiyle de eşleşmeli; yanlış şifre / çevrimdışı
    Y211 · S-D67.15'ten beri makine-okur KODA göre dallanır (dile bağlı değil)."""
    ham = HTML.read_text(encoding="utf-8")
    m = re.search(r"if \((/[^\n]+/i)\.test\(m\)\) return x\.errDns;", ham)
    assert m, "hataCumlesi DNS koşulu bulunamadı"
    dns = re.compile(m.group(1)[1:-2].replace("\\(", r"\(").replace("\\)", r"\)"), re.I)
    for dil, ileti in (("tr", _tr()["rust.ag.dns"]), ("en", _en()["rust.ag.dns"])):
        assert dns.search(ileti.replace("{{hata}}", "x")), f"{dil}: DNS iletisi arayüz koşuluna uymuyor: {ileti}"
    # Y211 · S-D67.15 (22-SON): `auth_login` hatası `GirisHatasi { kod, mesaj }` taşır; arayüz `kod`a bakar (`AuthError::kod` sözleşmesi).
    assert 'kod === "kimlik_hatali"' in ham and 'kod === "cevrimdisi"' in ham, (
        "giriş dalları makine-okur koda bağlı değil"
    )
    assert 'm.includes("parola hatalı")' not in ham and 'm.includes("İnternet bağlantısı yok")' not in ham, (
        "metne bağlı giriş dalı geri geldi"
    )
    assert re.search(r"incorrect email or password", _en()["rust.giris.kimlikHatali"], re.I)
    assert "İnternet bağlantısı yok" in _tr()["rust.giris.cevrimdisi"]
    assert re.search(r"no internet connection", _en()["rust.giris.cevrimdisi"], re.I)
    # diskte yer yok: arayüz `disk` sözcüğüne bakar — iki dilde de var
    assert "disk" in _tr()["rust.kurulum.yetersizDisk"].lower() and "disk" in _en()["rust.kurulum.yetersizDisk"].lower()


#: INC-C-25 (R4a-2 R4a2-M5): kullanıcıya ham giden (hataCumlesi tanımaz → #error'a aynen) kurtarma iletileri Türkçe harfsiz (ASCII) ve
#: teknik dille kalmıştı ("GERI ALINAMADI", "DOGRULANMAMIS/yarim app agaciyla", "calistirin") — kardeşleri (appYedegiYok,
#: katmanEksikGeriAlinamadi) düzgün Türkçe. ‘Ayarlar’ › ‘Kurulumu onar’ yolunu söyleyen `rust.kurulum.*` TR iletilerinde ASCII'ye
#: indirgenmiş Türkçe sözcük KALMAZ.
_ASCII_TURKCE = re.compile(
    r"\b(GERI|DOGRULANMAMIS|dogrulanmamis|calistirin|guncelleme(?:si)?|surum(?:de|u)?|yarim|agac\w*|kalmis|almayi|adim)\b"
)


def test_KRITIK_INC_C25_onarim_yolu_soyleyen_kurulum_iletileri_TURKCE_harfli():
    tr = {k: v for k, v in _tr().items() if k.startswith("rust.kurulum.") and "‘Kurulumu onar’" in v}
    assert len(tr) >= 9, sorted(tr)
    yalin = {k: re.sub(r"\{\{\w+\}\}", "", v) for k, v in tr.items()}  # yer tutucu adları ({{adim}}) metin değil
    ascii_kalan = {k: _ASCII_TURKCE.findall(v) for k, v in yalin.items() if _ASCII_TURKCE.search(v)}
    assert not ascii_kalan, f"INC-C-25: onarım iletisinde Türkçe harfsiz sözcük: {ascii_kalan}"
    for k in ("rust.kurulum.appGeriAlinamadi", "rust.kurulum.guncellemeGeriAlinamadi"):
        assert "GERİ ALINAMADI" in tr[k] and "doğrulanmamış" in tr[k], tr[
            k
        ]  # Rust testleri (flow.rs / upgrade_drill.rs) bu çapayı arar


def test_KRITIK_INC_C30_geri_alinamadi_iletisi_IC_ICE_girince_tekrarsiz_ve_SADE():
    """INC-C-30 (R4a-6 MET-5): app yedeği yokken `appYedegiYok`, `guncellemeGeriAlinamadi` / `appGeriAlinamadi` içindeki {{geri}} yerine girer →
    "… GERİ ALINAMADI (app yedeği bulunamadı — geri alma YAPILAMADI (cihaz doğrulanmamış sürümde)) — cihaz doğrulanmamış …": aynı şey iki kez, İngilizce
    "app"; EN "half-written app tree" mühendis dili."""
    for kat, durum, olmaz in (
        (_tr(), "doğrulanmamış", re.compile(r"\bapp\b|YAPILAMADI", re.I)),
        (_en(), "unverified", re.compile(r"tree|half-written|COULD NOT BE DONE")),
    ):
        neden = kat["rust.kurulum.appYedegiYok"]
        for k in ("rust.kurulum.guncellemeGeriAlinamadi", "rust.kurulum.appGeriAlinamadi"):
            tam = kat[k].replace("{{geri}}", neden).replace("{{adim}}", "x")
            assert tam.count(durum) == 1, f"INC-C-30: aynı bilgi iki kez: {tam}"
            assert not olmaz.search(tam), f"INC-C-30: teknik / İngilizce söz kaldı: {tam}"
