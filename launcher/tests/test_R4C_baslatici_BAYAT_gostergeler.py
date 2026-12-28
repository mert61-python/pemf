# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""R4-C (2.4.2 bağımsız incelemesi, mercek C — `DENETIM\\ZINCIR\\R242\\r4\\bulgular\\C.md`) — başlatıcıda geç gelen veriyle BAYAT kalan göstergeler.

R4-C.1: manifest gelince başlayan boyut hesabı (GB'lık ağaç) sürerken "Başlat"a basılır (ya da onaylı güncellemeden sonra uygulama kendiliğinden
açılır) → hesap `busy` iken döner, neden satırı "Başka bir işlem … sürüyor" yazılır ve açılış bitince KİMSE yeniden çizmezdi (uygulama çalışırken
kalıcı). Kardeşi: hesap sürerken manifest GELMİŞ olduğu hâlde "Güncel paket listesi alınamadı" duruyordu.

R4-C.4: 6 saatlik tur (`recheckUpdates`) yeni manifesti alınca profil kartı boyutları + "Kur ve Başlat · GB" ESKİ kalıyordu (`sizes` / `baseBytes`
yalnız `bootNetwork`'te atanıyordu) — günlerce açık başlatıcıda "Profilleri değiştir" eski boyutu yazıyordu.

R4-C.2: "Beni hatırla" kaydı yok + internetsiz → "Çevrimdışı başlat" → hazır ekranı; internet gelince rozet kalkıyor ama "İnternet bağlantısı yok"
bildirimi ve depolama satırındaki "Güncel paket listesi alınamadı" KALIYORDU (`agiYenidenDene` oturumsuzken yalnız giriş ekranında temizliyor,
alınan manifesti ATIYORDU). Ortak sıra (SHP-1): temizlik duraklatılmış indirme kartını SİLMEZ (`test_SHP1_…` "ag_oturumsuz").

Düzenek: `tools/testkit/src/pemf_testkit/baslatici_sira_duzenegi.py` (GERÇEK işlevler, sahte DOM ağacı, Rust yanıtlarının sırası senaryoda).
"""

import json
import re

import pytest

from pemf_testkit import baslatici_sira_duzenegi as d
from pemf_testkit import capraz

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_ISLEVLER = [
    "function notice(msg, onRetry)",
    "function clearNotice()",
    "function stopPrefetchPoll()",
    "function agDenemeyiPlanla(hemen)",
    "async function agiYenidenDene()",
    "function depolamaCiz()",
    "function onbellekEngeli()",
    "async function depolamaYenile()",
    "function manifestiAta(raw)",
    "function renderChips()",
    # R4-C.1: Başlat akışı
    "function startKapisiKapaliMi()",
    "function startEtiketi(x)",
    "function setRunningUi(on)",
]
_YENI = [
    "function bgNotYaz(metin)",
    "function bgDuraklatildiYaz()",
    "function agNotunuKaldir()",
    "function duraklatilmisKartCizilebilir()",  # INC-C-6
    "function agNotuYaz(msg, onRetry)",  # INC-C-9
    "function kutuyuDevral()",  # INC-C-14
    "function boyutlariAta(info)",  # INC-C-25 (R4a2-VG-1)
]


def _parcalar() -> list[str]:
    h = d.ham()
    satirlar = [
        "const tf = (k, p) =>",
        "const fmtBytes = (n) =>",
        "let prefetchTimer = null, prefetchSeen = false",
        "let prefetchDuraklatildi = false, prefetchIptalEdildi = false;",
        "let prefetchSonIlerleme = null;",
        "const AG_DENEME_MS = ",
        "let agDenemeTimer = null;",
        "let agDenemeSayac = 0;",
        "let agDeneniyor = false;",
        "let depolamaSon = null;",
        "let depolamaSira = 0;",
    ]
    p = [d.satir(h, s) for s in satirlar]
    p += [d.fonksiyon(h, imza) for imza in _ISLEVLER]
    p.append(d.varsa_satir(h, "let agNotuGorunur = false;"))  # INC-C-9
    p += [d.varsa_islev(h, imza) for imza in _YENI]
    p.append(d.atama(h, '$("btn-offline-start").onclick = async () => {'))
    p.append(d.atama(h, '$("btn-start").onclick = async () => {'))
    return p


_GOZ = r"""
const GB = 1073741824;
// Çekirdeğin gerçek kuralı (`onbellek::depolama_ozeti`): manifest yoksa `silinebilir` YOK.
CEVAP.depolama_ozeti = (a) => (a.manifestRaw ? { uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB } : { uygulama: GB, modeller: GB, onbellek: 5 * GB });
const durum = () => ({ ekran: EKRAN, bildirim: $("notice").hidden ? null : $("notice").textContent, neden: $("st-cache-neden").hidden ? null : $("st-cache-neden").textContent,
  onb: $("st-cache").textContent, manifest: manifestRaw, rozet: netOffline });
"""


def _kos(senaryo: str, tmp_path, dil: str = "tr") -> dict:
    return d.kos(_GOZ + senaryo, _parcalar(), tmp_path, dil=dil, ad="r4c")


def _katalog(dil: str) -> dict:
    js = d.KATALOG.read_text(encoding="utf-8")
    return json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[dil]


# Oturumsuz + internetsiz açılış: giriş ekranı → "Çevrimdışı başlat" → hazır ekranı (bildirim + manifestsiz depolama satırı).
_CEVRIMDISI_BASLAT = """
  authed = false; OTURUM = { logged_in: false }; netOffline = true; EKRAN = "s-login";
  await $("btn-offline-start").onclick(); await bekle(); OUT.once = durum();
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4C2_oturumsuz_cevrimdisi_baslat_AG_GELINCE_bildirim_ve_alinamadi_KALKAR(tmp_path, dil):
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = { raw: '{"m":1}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    o, s = out["once"], out["sonra"]
    assert o["ekran"] == "s-ready" and o["bildirim"] == x["offlineReady"] and o["neden"] == x["cacheNoManifest"], o
    assert s["rozet"] is False, s
    assert s["bildirim"] is None, f"R4-C.2: ağ geldi (rozet kalktı) ama 'İnternet bağlantısı yok' bildirimi KALDI: {s}"
    assert s["manifest"] == '{"m":1}' and s["neden"] is None, (
        f"R4-C.2: alınan manifest atıldı, 'alınamadı' uyarısı KALDI: {s}"
    )
    assert s["onb"] == d_satir(dil), s


def d_satir(dil: str) -> str:
    return {
        "tr": "İndirme önbelleği: 5.00 GB (silinebilir: 3.00 GB)",
        "en": "Download cache: 5.00 GB (can be freed: 3.00 GB)",
    }[dil]


@_node_gerek
def test_R4C2_ag_hala_YOKSA_bildirim_ve_uyari_KALIR(tmp_path):
    """Karşıt kanıt: sunucuya ulaşılamıyorsa (fetch_profiles fırlatır) bildirim ve uyarı DOĞRUDUR, kalır; yeniden deneme planlanır."""
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = new Error("ag yok"); await agiYenidenDene(); await bekle(); OUT.sonra = durum(); OUT.plan = ZAMAN.bekleme.length;
""",
        tmp_path,
    )
    x = _katalog("tr")
    s = out["sonra"]
    assert (
        s["rozet"]
        and s["bildirim"] == x["offlineReady"]
        and s["neden"] == x["cacheNoManifest"]
        and s["manifest"] is None
    ), s
    assert out["plan"] >= 1, out


@_node_gerek
def test_R4C2_giris_ekraninda_da_temizlenir_manifest_atanir(tmp_path):
    """Eski davranışın kapsadığı yol (giriş ekranındayken ağ döner) bozulmaz: bildirim kalkar; manifest artık o yolda da atanır."""
    out = _kos(
        """
  authed = false; OTURUM = { logged_in: false }; netOffline = true; EKRAN = "s-login";
  (typeof agNotuYaz === "function" ? agNotuYaz : notice)(t().offlineLogin); // doLogin / boot'un çevrimdışı kolu
  CEVAP.fetch_profiles = { raw: '{"m":7}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
    )
    s = out["sonra"]
    assert s["ekran"] == "s-login" and s["bildirim"] is None and s["manifest"] == '{"m":7}', s


@_node_gerek
def test_R4C2_ham_manifestsiz_yanitta_bildirim_kalkar_manifest_ATANMAZ(tmp_path):
    """Sunucuya ulaşıldı ama yanıtta ham manifest yok (eski / bozuk yanıt): bildirim kalkar, `manifestRaw` uydurulmaz (uyarı doğru kalır)."""
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = { platform_supported: true, profiles: [] }; await agiYenidenDene(); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
    )
    s = out["sonra"]
    assert s["bildirim"] is None and s["manifest"] is None and s["neden"] == _katalog("tr")["cacheNoManifest"], s


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4C1_hesap_BASLAT_surerken_doner_basa_islem_suruyor_KALMAZ(tmp_path, dil):
    """Sıra: manifest gelir → manifestli hesap BEKLER → Başlat (busy) → hesap döner (neden "başka işlem") → uygulama açılır (busy biter)."""
    out = _kos(
        """
  CEVAP.depolama_ozeti = "ertele"; CEVAP.start_installed = "ertele";
  manifestiAta('{"m":1}'); await bekle();
  const b = $("btn-start").onclick(); await bekle();
  coz("depolama_ozeti", { uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB }); await bekle(); OUT.surerken = durum();
  coz("start_installed", { status: "ok" }); await b; await bekle(); OUT.sonra = durum(); OUT.calisiyor = appRunning;
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    assert out["surerken"]["neden"] == x["cacheBusy"], f"düzenek 'başka işlem' durumunu kuramadı: {out['surerken']}"
    s = out["sonra"]
    assert out["calisiyor"] and s["ekran"] == "s-ready", out
    assert s["neden"] is None and s["onb"] == d_satir(dil), (
        f"R4-C.1: açılış bitti ama 'Başka bir işlem … sürüyor' KALDI (uygulama çalışırken kalıcı): {s}"
    )


@_node_gerek
def test_KRITIK_R4C1_BASLAT_basarisiz_olsa_da_neden_yeniden_cizilir(tmp_path):
    """`start_installed` hata verir (fail) → `finally` yine yeniden çizer; "başka işlem" kalmaz."""
    out = _kos(
        """
  CEVAP.depolama_ozeti = "ertele"; CEVAP.start_installed = "ertele";
  manifestiAta('{"m":1}'); await bekle();
  const b = $("btn-start").onclick(); await bekle();
  coz("depolama_ozeti", { uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB }); await bekle();
  reddet("start_installed", "backend acilamadi"); await b; await bekle(); OUT.sonra = durum(); OUT.hata = KAYIT.hata;
""",
        tmp_path,
    )
    assert out["hata"] and out["sonra"]["neden"] is None, out


@_node_gerek
def test_KRITIK_R4C1_kardes_manifest_GELINCE_eski_alinamadi_HEMEN_kalkar(tmp_path):
    """Manifestsiz hesap döndü (uyarı o an DOĞRU) → manifest gelir, yeni hesap saniyeler sürer: bu arada "alınamadı" DURMAZ."""
    out = _kos(
        """
  CEVAP.depolama_ozeti = "ertele";
  depolamaYenile(); await bekle(); coz("depolama_ozeti", { uygulama: GB, modeller: GB, onbellek: 5 * GB }); await bekle(); OUT.once = durum();
  manifestiAta('{"m":1}'); await bekle(); OUT.bekliyor = durum();
  coz("depolama_ozeti", { uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB }); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["once"]["neden"] == x["cacheNoManifest"], out["once"]
    assert out["bekliyor"]["neden"] is None, (
        f"R4-C.1 kardeşi: manifest geldi, hesap sürerken 'alınamadı' duruyor: {out['bekliyor']}"
    )
    assert out["sonra"]["neden"] is None and out["sonra"]["onb"] == d_satir("tr"), out["sonra"]


_BOYUT = r"""
function renderCards() { KAYIT.kart = (KAYIT.kart || 0) + 1; }
const MAN = (vet, app) => ({ version: "2.4.3", platform: "win-x64", platform_supported: true, profiles: ["vet", "home"],
  raw: JSON.stringify({ models: { vet: { size: vet }, home: { size: 5 } }, model_parts: { vet: [{ size: 1 }] },
    layers: { "win-x64": { app: { size: app }, deps: { size: 100 } } } }) });
const boyut = () => ({ sizes: Object.assign({}, sizes), baseBytes, kart: KAYIT.kart || 0, keys: profileKeys.slice() });
"""


@_node_gerek
def test_KRITIK_R4C4_periyodik_tur_YENI_manifestte_profil_boyutlarini_gunceller(tmp_path):
    """Açılış 2.4.2 manifesti (vet 157 MB) → başlatıcı günlerce açık → 6 saatlik tur yeni yayını (vet 253 MB, uygulama katmanı büyüdü) alır."""
    out = d.kos(
        _GOZ
        + _BOYUT
        + """
  CEVAP.fetch_profiles = MAN(157, 600); await bootNetwork(envCache); await bekle(); OUT.acilis = boyut();
  CEVAP.fetch_profiles = MAN(253, 700); await recheckUpdates(); await bekle(); OUT.tur = boyut();
""",
        _parcalar()
        + [
            d.fonksiyon(d.ham(), "async function bootNetwork(env)"),
            d.fonksiyon(d.ham(), "async function recheckUpdates()"),
            d.varsa_islev(d.ham(), "function boyutlariAta(info)"),
            _BOYUT_SONRA,
        ],
        tmp_path,
        ad="r4c4",
    )
    a, t = out["acilis"], out["tur"]
    assert a["sizes"] == {"vet": 158, "home": 5} and a["baseBytes"] == 700 and a["kart"] == 1, a
    assert t["sizes"] == {"vet": 254, "home": 5} and t["baseBytes"] == 800, (
        f"R4-C.4: 6 saatlik tur yeni manifesti aldı ama profil boyutları ESKİ kaldı: {t}"
    )
    assert t["kart"] == 2, f"kartlar yeni boyutla yeniden çizilmedi: {t}"


@_node_gerek
def test_R4C4_tur_desteklenmeyen_platformda_kartlari_CIZMEZ_ve_mesgulken_karismaz(tmp_path):
    """Karşıt kanıt: periyodik turda `platform_supported:false` → boyut / kart dokunulmaz (açılış o durumda kartları boşaltır);
    kurulum sürerken (busy) tur hiç çalışmaz."""
    out = d.kos(
        _GOZ
        + _BOYUT
        + """
  CEVAP.fetch_profiles = MAN(157, 600); await bootNetwork(envCache); await bekle(); OUT.acilis = boyut();
  CEVAP.fetch_profiles = Object.assign(MAN(999, 999), { platform_supported: false }); await recheckUpdates(); await bekle(); OUT.desteksiz = boyut();
  busy = true; CEVAP.fetch_profiles = MAN(253, 700); await recheckUpdates(); await bekle(); OUT.mesgul = boyut();
""",
        _parcalar()
        + [
            d.fonksiyon(d.ham(), "async function bootNetwork(env)"),
            d.fonksiyon(d.ham(), "async function recheckUpdates()"),
            d.varsa_islev(d.ham(), "function boyutlariAta(info)"),
            _BOYUT_SONRA,
        ],
        tmp_path,
        ad="r4c4b",
    )
    assert out["desteksiz"] == out["acilis"] and out["mesgul"] == out["acilis"], out


# bootNetwork'ün çağırdığı, bu testin ölçmediği yardımcılar (başka testlerin konusu).
_BOYUT_SONRA = "function renderCards() { KAYIT.kart = (KAYIT.kart || 0) + 1; }"


def _kutu_yazicilari() -> list[str]:
    """INC-C-14 (R243 erken inceleme C:G5-L — C-G5L-1 / GY-1 / P3): #notice'e DOĞRUDAN yazan GERÇEK yazıcılar (güvenlik duvarı uyarısı ·
    onay kartı · yedek notu). INC-C-9'un testi `firewallKontrol`'ü `notice()` çağıran bir SAHTEYLE değiştiriyordu; `notice()` ağ notu
    bayrağını kendisi düşürdüğü için test SAHTE YEŞİLDİ — gerçek yazıcı bayrağa dokunmuyor, ağ dönünce uyarı siliniyordu."""
    h = d.ham()
    return _parcalar() + [
        d.satir(h, "let paylasimNotu = false;"),
        d.fonksiyon(h, "async function firewallKontrol(backendCalisti)"),
        d.fonksiyon(h, "function onayKartiGoster(oz)"),
        d.fonksiyon(h, "function onayNotu(oz)"),
        d.fonksiyon(h, "function yedekNotuCiz(d)"),
        # onay kartının satır listesi bu testin konusu değil (GK testleri ölçer)
        "function onaySatirlari() { return ['ONAY-SATIRI']; }",
        # INC-C-21: geç dönen güvenlik duvarı yanıtı bekleyişte gelen notu silmez (eski kaynakta yok → boş; önce-KIRMIZI davranışta düşer)
        d.varsa_satir(h, "let fwBekleyen = null;"),
        d.varsa_islev(h, "function kutuNotu()"),
        d.varsa_islev(h, "function kutuBeklerkenDoldu(onceki)"),
        d.varsa_islev(h, "function fwBekleyeniDene()"),
        # INC-C-23 (G5b-6): yanıtlanacak kart var mı · "İzin ver" başarısı
        d.varsa_islev(h, "function kutudaKart()"),
        d.varsa_islev(h, "function fwUyariKaldir()"),
        # indirme kartının (Devam et / İptal) düğmeleri + "güncellemeden vazgeçildi" sonucu
        d.fonksiyon(h, "function bgButonlariYaz()"),
        d.fonksiyon(h, "function bgDenetimKur(box)"),
        d.fonksiyon(h, "function bgTemizle()"),
        d.fonksiyon(h, "function prefetchSonucIsle(r)"),
    ]


# kol → (kutuya yazan GERÇEK yol, beklenen metnin katalog anahtarları)
_KUTU_KOLLARI = {
    # Başlat → start_installed → firewallKontrol(true): kural yok (Windows izin penceresi onaylanmamış) → uyarı + "İzin ver"
    "guvenlik_duvari_kural_yok": (
        'CEVAP.firewall_durumu = { kural_yok: true }; CEVAP.start_installed = { status: "ok" }; await $("btn-start").onclick();',
        ("fwKuralYok", "fwIzinVer"),
    ),
    "guvenlik_duvari_engelli": (
        'CEVAP.firewall_durumu = { engelli: true }; CEVAP.start_installed = { status: "ok" }; await $("btn-start").onclick();',
        ("fwEngel", "fwIzinVer"),
    ),
    # çevrimdışıyken 6 saatlik tur güncelleme sorusunu çizer
    "onay_karti": ("onayKartiGoster({ toplamBayt: 1 });", ("onayBaslik", "onayGuncelle")),
    "yedek_notu": ("yedekNotuCiz({ yol: null, erisilebilir: false });", ("backupSameDisk", "backupChoose")),
}


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("kol", sorted(_KUTU_KOLLARI))
def test_KRITIK_INC_C14_GERCEK_yazici_kutuyu_devralinca_ag_donusu_onu_SILMEZ(tmp_path, kol, dil):
    """INC-C-9 → INC-C-14: oturumsuz "Çevrimdışı başlat" ("İnternet bağlantısı yok" notu) → kutuyu GERÇEK bir yazıcı devralır → ağ döner:
    yalnız "İnternet yok" notu kalkar, yazıcının notu (güvenlik duvarı uyarısı + "İzin ver" · onay kartı · yedek notu) KALIR. Eskiden
    bayrak yalnız notice() / clearNotice()'te düşüyordu: doğrudan yazan yazıcıdan sonra ağ dönüşü kutuyu siliyordu (oturumsuz kolda
    güvenlik duvarı uyarısını yeniden çizen yol yok — telefonun neden bağlanamadığı ekrandan gidiyordu)."""
    yaz, anahtarlar = _KUTU_KOLLARI[kol]
    out = d.kos(
        _GOZ
        + _CEVRIMDISI_BASLAT
        + f"""
  {yaz} await bekle(); OUT.yazSonra = durum();
  CEVAP.fetch_profiles = {{ raw: '{{"m":1}}', platform_supported: true, profiles: [], version: "2.4.3" }};
  await agiYenidenDene(); await bekle(); OUT.agSonra = durum();
""",
        _kutu_yazicilari(),
        tmp_path,
        dil=dil,
        ad="r4c_c14",
    )
    x = _katalog(dil)
    once = out["yazSonra"]["bildirim"]
    assert once and all(x[k] in once for k in anahtarlar) and x["offlineReady"] not in once, (
        f"{kol}: yazıcı kutuyu devralmadı: {out['yazSonra']}"
    )
    a = out["agSonra"]
    assert a["rozet"] is False and a["manifest"] == '{"m":1}', f"ağ dönüşü gerçekleşmedi: {a}"
    assert a["bildirim"] == once, f"INC-C-14 ({kol}): ağ dönünce kutuyu devralan not da silindi: {a}"


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C9_ag_donunce_internet_yok_notu_KALKAR_kapanis_notu_KALIR(tmp_path, dil):
    """INC-C-9'un iki yanı (sahtesiz): "İnternet yok" notunun kendisi ağ dönünce kalkar; notice() ile yazılan kapanış notu
    ("bilgisayarı kapatmayın") KALIR."""
    out = d.kos(
        _GOZ
        + _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = { raw: '{"m":1}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.agSonra = durum();
  notice(t().kapanisYakmaBekleniyor); netOffline = true; await agiYenidenDene(); await bekle(); OUT.kapanis = durum();
""",
        _kutu_yazicilari(),
        tmp_path,
        dil=dil,
        ad="r4c_c9",
    )
    x = _katalog(dil)
    assert x["offlineReady"] in (out["once"]["bildirim"] or ""), out["once"]
    assert out["agSonra"]["bildirim"] is None, f"'İnternet yok' notu ağ dönünce kalkmadı: {out['agSonra']}"
    assert out["kapanis"]["bildirim"] == x["kapanisYakmaBekleniyor"], out["kapanis"]


def test_KRITIK_INC_C14_kaynak_SOZLESMESI_kutuyu_bastan_yazan_HER_yol_kutuyuDevral_ile():
    """Tamamlayıcı (yeni yazıcı aynı hatayı yapmasın): #notice'i baştan yazan / temizleyen tek yer `kutuyuDevral`; notice / clearNotice /
    firewallKontrol / onayKartiGoster / yedekNotuCiz onu çağırır."""
    h = d.ham()
    assert "function kutuyuDevral()" in h, "INC-C-14: ortak 'kutuyu devral' yardımcısı yok"
    govde = d.fonksiyon(h, "function kutuyuDevral()")
    assert "agNotuGorunur = false" in govde and "yedekNotuDurum = null" in govde, govde
    disarisi = h.replace(govde, "")
    dogrudan = [
        s.strip()
        for s in disarisi.splitlines()
        if re.search(r'\$\("notice"\)', s) and re.search(r'textContent\s*=\s*""', s)
    ]
    dogrudan += [
        m.group(0)
        for m in re.finditer(
            r'const (\w+) = \$\("notice"\);(?:(?!\n      \}).)*?\b\1\.textContent = ""', disarisi, re.S
        )
    ]
    assert not dogrudan, f"kutuyu kutuyuDevral() dışında baştan yazan yol: {dogrudan}"
    for imza in (
        "function notice(msg, onRetry)",
        "function clearNotice()",
        "async function firewallKontrol(backendCalisti)",
        "function onayKartiGoster(oz)",
        "function yedekNotuCiz(d)",
    ):
        assert "kutuyuDevral()" in d.fonksiyon(h, imza), f"{imza} kutuyu kutuyuDevral() ile devralmıyor"


def test_INC_C9_kaynak_SOZLESMESI_cevrimdisi_notlari_agNotuYaz_ile():
    """Tamamlayıcı: "İnternet yok" notlarının HEPSİ `agNotuYaz` ile yazılır (düz `notice` ile yazılırsa ağ dönünce kalkmaz)."""
    h = d.ham()
    for anahtar in ("offlineReady", "offlineLogin", "offlineSelect"):
        assert f"notice(t().{anahtar}" not in h, f"{anahtar} düz notice ile yazılıyor"
        assert f"agNotuYaz(t().{anahtar}" in h, anahtar


def _akis_parcalari() -> list[str]:
    """INC-C-11: GERÇEK tryRuntimeUpdate / doRepair / profilKaldir / doInstall (R4C düzeneğine ek)."""
    h = d.ham()
    return _parcalar() + [
        d.fonksiyon(h, "async function tryRuntimeUpdate()"),
        d.fonksiyon(h, "async function doRepair()"),
        d.fonksiyon(h, "async function profilKaldir(profiller)"),
        d.fonksiyon(h, "async function doInstall(profiles)"),
        d.satir(h, "function onarimYoluSoyler(metin)"),  # INC-C-34 (3): Onar / kurulum hatası da ona bakar
        d.fonksiyon(
            h, "async function durdurulanUygulamayiBaslat(hata)"
        ),  # INC-C-28 (pencere kapalı: davranış test_SHP3_…)
        "let pausedOp = false; async function syncRunningState() {}",
        "let lastProfiles = []; function showPaused() {} function indet() {}",
    ]


# Akış sürerken (busy) manifestli hesap döner → neden "Başka bir işlem … sürüyor"; akış hangi koldan biterse bitsin neden yeniden çizilmeli.
_AKISLAR = {
    "guncelleme_iptal": (
        "apply_runtime_update",
        'coz("apply_runtime_update", { status: "cancelled" })',
        "tryRuntimeUpdate()",
    ),
    "guncelleme_hata": (
        "apply_runtime_update",
        'reddet("apply_runtime_update", "seans sürüyor")',
        "tryRuntimeUpdate()",
    ),
    "onarim_iptal": ("repair", 'coz("repair", { status: "cancelled" })', "doRepair()"),
    "onarim_hata": ("repair", 'reddet("repair", "onarim dustu")', "doRepair()"),
    "kurulum_iptal": ("install_and_launch", 'coz("install_and_launch", { status: "cancelled" })', 'doInstall(["vet"])'),
    "kaldirma_hata": ("remove_profiles", 'reddet("remove_profiles", "kilitli")', 'profilKaldir(["home"])'),
}


@_node_gerek
@pytest.mark.parametrize("akis", sorted(_AKISLAR))
def test_KRITIK_INC_C11_akis_IPTAL_ya_da_HATA_ile_bitse_de_baska_islem_suruyor_KALMAZ(tmp_path, akis):
    """INC-C-11 (R243 erken inceleme C-G3-6 test, DÜŞÜK): R4-C.1 yalnız Başlat'ın `finally`sini düzeltmişti; güncellemenin / onarımın
    iptal ve hata kolları, kurulum / profil kaldırma `finally`leri busy=false'tan sonra depolama satırını yeniden çizmiyordu → hiçbir
    işlem sürmediği hâlde Hazır ekranında "Başka bir işlem … sürüyor" kalıyor, "Önbelleği temizle" engelli görünüyordu."""
    komut, bitir, cagri = _AKISLAR[akis]
    out = d.kos(
        _GOZ
        + f"""
  CEVAP.depolama_ozeti = "ertele"; CEVAP.{komut} = "ertele";
  CEVAP.check_runtime_update = {{ needed: true, cached: true }};
  manifestiAta('{{"m":1}}'); await bekle();
  const akis = {cagri}; await bekle();
  coz("depolama_ozeti", {{ uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB }}); await bekle(); OUT.surerken = durum();
  {bitir}; await akis; await bekle(); OUT.sonra = durum(); OUT.busy = busy;
""",
        _akis_parcalari(),
        tmp_path,
        ad="inc11",
    )
    x = _katalog("tr")
    assert out["surerken"]["neden"] == x["cacheBusy"], f"düzenek 'başka işlem' durumunu kuramadı: {out['surerken']}"
    s = out["sonra"]
    assert out["busy"] is False and s["neden"] is None and s["onb"] == d_satir("tr"), (
        f"INC-C-11 {akis}: akış bitti ama 'Başka bir işlem … sürüyor' KALDI: {s}"
    )


# ── INC-C-15 (R243 erken inceleme C:G5-L — C-G5L-2 / P1) ─────────────────────────────────────────────────────────────────────
def _launcher_katalog(dil: str) -> dict:
    return json.loads((d.KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))


def _rust_geri_alinamadi(dil: str) -> str:
    """Çekirdeğin GERÇEK iletisi (`rust.kurulum.guncellemeGeriAlinamadi`, yer tutucular dolu) — arayüze `apply_runtime_update` hatası olarak gelir."""
    m = _launcher_katalog(dil)["rust"]["kurulum"]["guncellemeGeriAlinamadi"]
    return m.replace("{{geri}}", "erisim engellendi").replace("{{adim}}", "saglik kapisi")


# kol → (apply_runtime_update yanıtı JS, panel açılmalı mı)
_ONARIM_KOLLARI = {
    "geri_alma_tamamlanamadi": ('{ status: "rolled_back", rollback_error: "yeniden adlandirilamadi" }', True),
    "cekirdek_GERI_ALINAMADI": ("new Error(__RUST__)", True),
    "baska_hata": ('new Error("diskte yer kalmadı")', False),
}


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("kol", sorted(_ONARIM_KOLLARI))
def test_KRITIK_INC_C15_onarima_yonlendiren_hata_HAZIR_ekraninda_AYARLAR_panelini_acar(tmp_path, kol, dil):
    """UX-062 "Kurulumu onar"ı kapalı "Ayarlar" paneline taşıdı; güncelleme geri alınamayınca (cihaz DOĞRULANMAMIŞ sürümde kalabilir)
    çıkan hata "Onar"a basın diyordu ama ekranda öyle bir düğme yoktu. Artık hata ‘Ayarlar’ › ‘Kurulumu onar’ yolunu söyler ve Hazır
    ekranında çıkınca panel AÇIK çizilir (aria-expanded true); yolu söylemeyen hata paneli açmaz."""
    yanit, acilmali = _ONARIM_KOLLARI[kol]
    h = d.ham()
    out = d.kos(
        _GOZ
        + f"""
  $("bakim").hidden = true; $("btn-bakim").setAttribute("aria-expanded", "false");
  CEVAP.check_runtime_update = {{ needed: true, cached: true }};
  manifestiAta('{{"m":1}}'); await bekle();
  CEVAP.apply_runtime_update = {yanit.replace("__RUST__", json.dumps(_rust_geri_alinamadi(dil)))};
  await tryRuntimeUpdate(); await bekle();
  OUT.ekran = EKRAN; OUT.hata = $("error").hidden ? null : $("error").textContent;
  OUT.panel = [$("bakim").hidden, $("btn-bakim").getAttribute("aria-expanded")];
  // aynı ileti Hazır DIŞINDA (ör. profil seçimi) paneli açmaz
  $("bakim").hidden = true; EKRAN = "s-select"; fail(t().rtRollbackFail); OUT.secimde = $("bakim").hidden;
""",
        _akis_parcalari()
        + [
            d.fonksiyon(h, "function hataCumlesi(msg)"),
            d.fonksiyon(h, "function fail(msg)"),
            d.varsa_islev(h, "function bakimYoluVarsaAc(metin)"),
            d.varsa_islev(h, "function onarimYoluSoyler(metin)"),
            d.varsa_islev(
                h, "function hataGorunsun(laterLayout)"
            ),  # INC-C-20: fail() hata kutusunu görünür alana getirir
        ],
        tmp_path,
        dil=dil,
        ad="inc15",
    )
    x = _katalog(dil)
    yol = f"‘{x['bakim']}’ › ‘{x['repair']}’"
    assert out["ekran"] == "s-ready" and out["hata"], f"düzenek hata kolunu kuramadı: {out}"
    if acilmali:
        assert yol in out["hata"], f"INC-C-15: kurtarma hatası onarım yolunu söylemiyor: {out['hata']!r}"
        assert out["panel"] == [False, "true"], f"INC-C-15: onarıma yönlendiren hata 'Ayarlar' panelini açmadı: {out}"
    else:
        assert out["panel"] == [True, "false"], f"onarım yolunu söylemeyen hata paneli açtı: {out}"
    assert out["secimde"] is True, f"Hazır dışında panel açıldı: {out}"


# ── INC-C-20 (R243 erken inceleme C:G5-L2 — C-G5L2-UI-1, ORTA, G5-L2 gerilemesi) ─────────────────────────────────────────────────────
# INC-C-15 hata gelince "Ayarlar" panelini açıyor ama kaydırmıyordu; #error DOM'da panelin ALTINDA → 700 × 540 / 911 × 512 (1366 × 768 %150)
# başsız Edge'de "geri alma tamamlanamadı" kutusu 532–597 px, görünür alan 77–497 (880 × 600'de 77–557: ilk satır görünür, alt kenar dışarıda).
# GEÇ GELEN VERİ: kutunun ÜSTÜNE sonradan gelen depolama satırı / bildirim notu / yedek kartı onu yeniden aşağı iter (yedek notu geç gelince
# 660–725 px). Gerçek tarayıcıda yerleşim değişimini ResizeObserver bildirir; düzenekte sahtesi — gözlemci kurulmazsa kayıt boş kalır.
_GOZCU = r"""
globalThis.GOZCULER = [];
globalThis.ResizeObserver = class { constructor(f) { this.f = f; this.izlenen = []; GOZCULER.push(this); } observe(e) { this.izlenen.push(e.id); } };
const yerlesimDegisti = (id) => { for (const g of GOZCULER) if (g.izlenen.includes(id)) g.f([]); };
const kaydirma = () => (globalThis.KAYDIRILAN || []).filter((k) => k[0] === "error");
"""


def _hata_parcalari() -> list[str]:
    h = d.ham()
    return (
        [_GOZCU]
        + _akis_parcalari()
        + [
            d.fonksiyon(h, "function hataCumlesi(msg)"),
            d.fonksiyon(h, "function fail(msg)"),
            d.varsa_islev(h, "function bakimYoluVarsaAc(metin)"),
            d.varsa_islev(h, "function onarimYoluSoyler(metin)"),
            d.varsa_islev(h, "function hataGorunsun(laterLayout)"),
            "let panelAciliyor = false;",
            d.varsa_islev(h, "function panelAcilisiniKoru()"),
            d.varsa_satir(h, "new ResizeObserver("),
            d.atama(h, '$("btn-bakim").onclick = () => {'),
        ]
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C20_hata_paneli_acinca_HATA_KUTUSU_gorunur_alana_gelir_GEC_gelen_yerlesimde_de(tmp_path, dil):
    """Güncellemenin geri alınması tamamlanamadı (cihaz DOĞRULANMAMIŞ sürümde kalabilir) → Hazır + "Ayarlar" paneli açık + hata. Hata kutusu
    en az kaydırmayla görünür alana gelir; depolama satırı (renderChips → depolamaYenile, boyut hesabı saniyeler sürer) ve bildirim notu
    SONRA gelip kutuyu aşağı itince yeniden gelir. Kullanıcı uyarıyı okumadan açık duran "Başlat"a basmasın."""
    out = d.kos(
        _GOZ
        + """
  $("bakim").hidden = true; $("error").hidden = true;
  CEVAP.check_runtime_update = { needed: true, cached: true };
  manifestiAta('{"m":1}'); await bekle();
  CEVAP.depolama_ozeti = "ertele";
  CEVAP.apply_runtime_update = { status: "rolled_back", rollback_error: "yeniden adlandirilamadi" };
  globalThis.KAYDIRILAN = []; await tryRuntimeUpdate(); await bekle();
  OUT.panel = !$("bakim").hidden; OUT.hata = $("error").hidden ? null : $("error").textContent; OUT.hemen = kaydirma();
  // GEÇ GELEN VERİ: depolama satırı panelin içinde (kutunun ÜSTÜNDE) şimdi gelir
  globalThis.KAYDIRILAN = []; while ((BEKLEYEN.depolama_ozeti || []).length) coz("depolama_ozeti", { uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB });
  await bekle(); yerlesimDegisti("s-ready"); OUT.depolama = kaydirma();
  // ... ve refreshEnv zincirinin notu (güvenlik duvarı / yedek) kutunun hemen üstündeki #notice'e düşer
  globalThis.KAYDIRILAN = []; notice("GEC-NOT"); yerlesimDegisti("notice"); OUT.bildirim = kaydirma();
  globalThis.KAYDIRILAN = []; yerlesimDegisti("paylasim"); OUT.paylasim = kaydirma();
  // BG85 (istem 143 DC): YENİ hata seçim ekranında da görünür alana gelir; INC-C-10 ilkesi sürer: orada GEÇ yerleşim kullanıcının yerini kaydırmaz
  EKRAN = "s-select"; globalThis.KAYDIRILAN = []; fail(t().rtRollbackFail); OUT.secimde = kaydirma();
  globalThis.KAYDIRILAN = []; yerlesimDegisti("notice"); OUT.secimdeGec = kaydirma();
  EKRAN = "s-ready"; $("error").hidden = true; globalThis.KAYDIRILAN = []; yerlesimDegisti("s-ready"); OUT.gizli = kaydirma();
""",
        _hata_parcalari(),
        tmp_path,
        dil=dil,
        ad="inc20",
    )
    x = _katalog(dil)
    assert out["panel"] is True and x["rtRollbackFail"] in (out["hata"] or ""), (
        f"düzenek geri alma hatasını kuramadı: {out}"
    )
    nearest = [["error", "nearest"]]
    assert out["hemen"] == nearest, f"INC-C-20: panel açılınca hata kutusu görünür alana getirilmedi: {out}"
    assert out["depolama"] == nearest, (
        f"INC-C-20: GEÇ gelen depolama satırı hata kutusunu görünür alanın dışına itti: {out}"
    )
    assert out["bildirim"] == nearest and out["paylasim"] == nearest, (
        f"INC-C-20: kutunun üstüne GEÇ gelen not / kart hata kutusunu dışarı itti: {out}"
    )
    assert out["secimde"] == nearest, f"BG85: seçim ekranındaki YENİ hata görünür alana getirilmedi: {out}"
    assert out["secimdeGec"] == [] and out["gizli"] == [], (
        f"seçim ekranında geç yerleşimle ya da hata yokken sayfa kaydırıldı: {out}"
    )


def test_INC_C20_kaynak_SOZLESMESI_gozlemci_HATA_kutusunun_USTUNDEKI_kutulari_izler():
    """Tamamlayıcı: gözlemci #error'un ÜSTÜNDEKİ her kutuyu izler (Hazır bölümü — panel / depolama / yedek kartı dahil —, #paylasim, #notice);
    DOM sırası değişirse (ör. #error üste taşınırsa) bu sözleşme yeniden düşünülmeli."""
    h = d.ham()
    satir = d.varsa_satir(h, "new ResizeObserver(")
    assert satir and "hataGorunsun(" in satir, "INC-C-20: hata kutusunu görünür tutan yerleşim gözlemcisi yok"
    for kutu in ("s-ready", "paylasim", "notice"):
        assert f'"{kutu}"' in satir, f"INC-C-20: gözlemci #{kutu}'yi izlemiyor: {satir}"
    sira = [h.index(s) for s in ('<section id="s-ready"', '<div id="paylasim"', '<div id="notice"', '<div id="error"')]
    assert sira == sorted(sira), "DOM sırası değişti: #error artık izlenen kutuların altında değil"


# ── INC-C-21 (R243 erken inceleme C:G5-L2 — C-G5L2-DG-1 / UI-2, ORTA, önceden var): güvenlik duvarı kolu ─────────────────────────────
# `firewall_durumu` ≈2,2–2,4 sn (kabuk.rs; soğuk açılışta daha uzun); fetch_profiles + guncelleme_ozeti çoğu zaman bu sürede biter. Engelli
# durumda firewallKontrol kutuyu koşulsuz devralıp bu arada çizilen onay kartını (Y253) / rtBlocked'ı siliyordu (başsız Edge 880 × 600'de de).
# Artık bekleyişte kutuya YENİ not geldiyse uyarı onu silmez, BEKLER; kutu boşalınca (Hazır'da, akış yokken) durum YENİDEN sorulur.
def _c21_fw_parcalari() -> list[str]:
    return _kutu_yazicilari()  # INC-C-21 yardımcıları ortak düzenekte


_SIFIR = r"""
// clearNotice'in ertelediği yeniden deneme (setTimeout 0) — düzenekte zamanlayıcı senaryonun elinde.
const sifirZaman = async () => { const h = ZAMAN.bekleme.filter((b) => b.ms === 0); ZAMAN.bekleme = ZAMAN.bekleme.filter((b) => b.ms !== 0);
  for (const b of h) await b.f(); await bekle(); };
const fwSorgu = () => KAYIT.cagri.filter((c) => c === "firewall_durumu").length;
"""
_C21_GELEN = {
    # "Şimdi değil" (kart silindiyse — önce-KIRMIZI — kutu yine boşalır; test çökmeden davranışta düşer)
    "onay_karti": (
        "onayKartiGoster({ toplamBayt: 1 });",
        '($("onay-hayir") || { onclick: clearNotice }).onclick();',
        "onayBaslik",
    ),
    # INC-C-23 (C-G5L3-4): duraklatılmış indirme kartı (Devam et / İptal) da korunur; İptal'in sonucu düğmesiz not → uyarı onun ALTINA gelir
    "indirme_karti": (
        "prefetchDuraklatildi = true; bgDuraklatildiYaz();",
        'prefetchDuraklatildi = false; prefetchSonucIsle({ status: "cancelled" });',
        "rtBgPaused",
    ),
}
# Düğmesiz KALICI bilgi notları: kullanıcının kapatacağı düğme, onları kaldıran bir yol yok.
_C23_NOTLAR = {
    "rtBlocked": ("sonBildirim = 'durduruldu'; notice(t().rtBlocked);", "rtBlocked"),
    "luReady": ('notice(tf("luReady", { surum: "9.9.9" }));', "luReady"),
    "rtBgDone": ('prefetchSonucIsle({ status: "prefetched" });', "rtBgDone"),
}


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("gelen", sorted(_C21_GELEN))
def test_KRITIK_INC_C21_guvenlik_duvari_yaniti_GEC_gelince_notu_SILMEZ_kutu_BOSALINCA_yeniden_sorulur(
    tmp_path, gelen, dil
):
    yaz, kapat, anahtar = _C21_GELEN[gelen]
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  CEVAP.firewall_durumu = "ertele";
  const k = firewallKontrol(false); await bekle();          // refreshEnv zinciri: güvenlik duvarı durumu soruldu, yanıt bekleniyor
  __YAZ__ OUT.once = durum();                               // bu arada bootNetwork kutuya yazdı
  coz("firewall_durumu", { engelli: true }); await k; await bekle(); await sifirZaman();
  OUT.sonra = durum(); OUT.onay = !!$("onay-evet");
  CEVAP.firewall_durumu = { engelli: true };
  __KAPAT__ OUT.kapatinca = durum(); await sifirZaman();     // kullanıcı notu kapattı → kutu boş
  OUT.bosalinca = durum(); OUT.sorgu = fwSorgu();
""".replace("__YAZ__", yaz).replace("__KAPAT__", kapat),
        _c21_fw_parcalari(),
        tmp_path,
        dil=dil,
        ad="c21f",
    )
    x = _katalog(dil)
    once = out["once"]["bildirim"]
    assert once and x[anahtar] in once, f"düzenek notu kuramadı: {out}"
    assert out["sonra"]["bildirim"] == once, (
        f"INC-C-21: GEÇ gelen güvenlik duvarı yanıtı bekleyişte yazılan notu ({gelen}) sildi: {out}"
    )
    if gelen == "onay_karti":
        assert out["onay"], f"INC-C-21: güncelleme sorusunun düğmesi kayboldu: {out}"
    b = out["bosalinca"]["bildirim"] or ""
    assert x["fwEngel"] in b and x["fwIzinVer"] in b, (
        f"INC-C-21: kutu boşalınca güvenlik duvarı uyarısı GELMEDİ (kayboldu): {out}"
    )
    assert out["sorgu"] == 2, f"INC-C-21: bekleyen uyarı durumu YENİDEN sormadan çizildi (GEÇ GELEN VERİ): {out}"


# kol → (bekleyişte kutuya ne oldu, beklenen: uyarı kutuyu devralır mı)
_C21_KARSI = {
    "once_duran_not": (
        'notice("ONCEKI-NOT");',
        "",
        True,
    ),  # bekleyişten ÖNCE yazılmış not: tasarlanan öncelik (güvenlik duvarı > bilgi notu)
    "yazildi_temizlendi": ("", 'notice("GECICI"); clearNotice();', True),
    # çürütme eki yalnız Hazır'da BAŞLAYAN denetimi bekletir; başka ekranda başlayan (akış sonu refreshEnv) eskisi gibi çizer
    "secimde_basladi": ('EKRAN = "s-select";', "", True),
    "ag_notu_geldi": (
        "",
        "agNotuYaz(t().offlineReady);",
        True,
    ),  # INC-C-14: "İnternet yok" notu devredilir (rozet kalır)
    "yedek_notu_geldi": (
        "",
        "yedekNotuCiz({ yol: null, erisilebilir: false });",
        True,
    ),  # INC-C-17: yedek notu kendi kartına geçer
}


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_C21_KARSI))
def test_KRITIK_INC_C21_guvenlik_duvari_karsi_kollar_uyari_kutuyu_DEVRALIR(tmp_path, kol):
    """Aşırı düzeltme olmasın: bekleyişten önce duran not, yazılıp temizlenen kutu, devredilebilir notlar (İnternet yok · yedek notu) uyarıyı
    BEKLETMEZ — uyarı hemen çizilir."""
    once, arada, _ = _C21_KARSI[kol]
    out = d.kos(
        _GOZ
        + _SIFIR
        + f"""
  {once}
  CEVAP.firewall_durumu = "ertele";
  const k = firewallKontrol(false); await bekle();
  {arada}
  globalThis.KAYDIRILAN = []; coz("firewall_durumu", {{ engelli: true }}); await k; await bekle();
  OUT.sonra = durum(); OUT.kaydir = (globalThis.KAYDIRILAN || []).filter((k) => k[0] === "notice");
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c21fk",
    )
    x = _katalog("tr")
    assert x["fwEngel"] in (out["sonra"]["bildirim"] or ""), f"INC-C-21 ({kol}): uyarı kutuyu devralmadı: {out}"
    beklenen = [] if kol == "secimde_basladi" else [["notice", "nearest"]]  # INC-C-10: Hazır dışında kaydırılmaz
    assert out["kaydir"] == beklenen, f"uyarının görünür alana getirilmesi ({kol}): {out}"


@_node_gerek
def test_KRITIK_INC_C21_bekleyen_uyari_YALNIZ_hazirda_akis_YOKKEN_ve_kutu_BOSKEN_yeniden_sorulur(tmp_path):
    """Kutu boşaldığı an başka ekrana geçildiyse (Onar / güncelleme `clearNotice` → `show("s-install")`) ya da akış sürüyorsa ya da kutu aynı
    anda yeniden yazıldıysa uyarı çizilmez, BEKLER; sorun bu arada çözüldüyse (yeniden sorgu temiz) hiçbir şey çizilmez. Başlat sonrası
    (backendCalisti) kural-yok uyarısı yeniden sorguda da kural-yok kolunu kullanır."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  const bekletilmis = async (arg, yanit) => { CEVAP.firewall_durumu = "ertele"; const k = firewallKontrol(arg); await bekle();
    onayKartiGoster({ toplamBayt: 1 }); coz("firewall_durumu", yanit); await k; await bekle(); };
  await bekletilmis(false, { engelli: true }); CEVAP.firewall_durumu = { engelli: true }; const n0 = fwSorgu();
  EKRAN = "s-install"; clearNotice(); await sifirZaman(); OUT.baskaEkran = [fwSorgu() - n0, durum().bildirim];
  EKRAN = "s-ready"; busy = true; clearNotice(); await sifirZaman(); OUT.mesgul = [fwSorgu() - n0, durum().bildirim]; busy = false;
  clearNotice(); onayKartiGoster({ toplamBayt: 1 }); await sifirZaman(); OUT.yeniden = [fwSorgu() - n0, !!$("onay-evet")];
  clearNotice(); await sifirZaman(); OUT.sonunda = [fwSorgu() - n0, durum().bildirim];
  // sorun bu arada çözüldü → yeniden sorgu temiz → çizilmez
  clearNotice(); await bekletilmis(false, { engelli: true }); CEVAP.firewall_durumu = { gereksiz: true };
  clearNotice(); await sifirZaman(); OUT.cozuldu = durum().bildirim;
  // Başlat sonrası kural yok (backendCalisti) → yeniden sorgu da kural-yok uyarısını çizer
  await bekletilmis(true, { kural_yok: true }); CEVAP.firewall_durumu = { kural_yok: true };
  clearNotice(); await sifirZaman(); OUT.kuralYok = durum().bildirim;
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c21fz",
    )
    x = _katalog("tr")
    assert out["baskaEkran"] == [0, None] and out["mesgul"] == [0, None], (
        f"uyarı Hazır dışında / akış sürerken çizildi: {out}"
    )
    assert out["yeniden"] == [0, True], f"kutu yeniden güncelleme sorusuna geçmişken uyarı onu sildi: {out}"
    assert out["sonunda"][0] == 1 and x["fwEngel"] in (out["sonunda"][1] or ""), (
        f"INC-C-21: bekleyen uyarı hiç gelmedi: {out}"
    )
    assert out["cozuldu"] is None, f"sorun çözülmüşken BAYAT uyarı çizildi: {out}"
    assert x["fwKuralYok"] in (out["kuralYok"] or ""), (
        f"Başlat sonrası kural-yok uyarısı yeniden sorguda kayboldu: {out}"
    )


@_node_gerek
def test_KRITIK_INC_C21_curutme_ONAY_karti_once_dursa_da_BASLAT_sonrasi_uyari_onu_SILMEZ(tmp_path):
    """Çürütme (G5-L3, DÜŞÜK, önceden var): güncelleme sorusu açıkken "Başlat"a basılır (kart engellemez), backend açılınca kural yok →
    uyarı kutuyu devralıp kartı siliyordu (soru 24 sa sorulmuyordu) — kart bekleyişten ÖNCE de dursa korunur; uyarı bekler, "Şimdi değil"
    ile kutu boşalınca kural-yok koluyla (backendCalisti) gelir. Aynı kol çevrimdışı "İnternet yok" notunda değişmedi (INC-C-14)."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  onayKartiGoster({ toplamBayt: 1 }); CEVAP.firewall_durumu = { kural_yok: true }; CEVAP.start_installed = { status: "ok" };
  await $("btn-start").onclick(); await bekle(); await sifirZaman();
  OUT.baslatSonra = durum(); OUT.onay = !!$("onay-evet"); globalThis.KAYDIRILAN = [];
  ($("onay-hayir") || { onclick: clearNotice }).onclick(); await sifirZaman(); OUT.simdiDegil = durum();
  OUT.kaydir = (globalThis.KAYDIRILAN || []).filter((k) => k[0] === "notice");
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c21fb",
    )
    x = _katalog("tr")
    assert out["onay"] and x["onayBaslik"] in (out["baslatSonra"]["bildirim"] or ""), (
        f"INC-C-21 çürütme: 'Başlat' sonrası güvenlik duvarı uyarısı açık güncelleme sorusunu sildi: {out}"
    )
    assert x["fwKuralYok"] in (out["simdiDegil"]["bildirim"] or ""), f"kart kapanınca kural-yok uyarısı gelmedi: {out}"
    # Başsız Edge 880 × 600 EN: kutu boşalınca kaydırma 0'a iner; sonra çizilen uyarının "İzin ver"i alt çubuğun altında kalıyordu (439–571 > 557)
    assert out["kaydir"] == [["notice", "nearest"]], f"geç çizilen uyarı görünür alana getirilmedi: {out}"


@_node_gerek
def test_KRITIK_INC_C21_curutme_yeniden_sorgu_SURERKEN_ekran_degisirse_uyari_ORAYA_cizilmez(tmp_path):
    """Çürütme (G5-L3, DÜŞÜK): "Şimdi değil" → yeniden sorgu başladı; yanıt gelmeden (≈2,4 sn) "Profilleri değiştir" / "Onar" → yanıt
    gelince kutu boş olduğu için "İzin ver"li uyarı kurulum / seçim ekranına çiziliyordu. Artık BEKLER; Hazır'a dönülüp kutu boşalınca gelir.
    Ayrıca: aynı turda iki clearNotice tek yeniden sorgu üretir · art arda beklemelerde Başlat sonrası (kural-yok) bayrağı korunur."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  const bekletilmis = async (arg, yanit) => { CEVAP.firewall_durumu = "ertele"; const k = firewallKontrol(arg); await bekle();
    onayKartiGoster({ toplamBayt: 1 }); coz("firewall_durumu", yanit); await k; await bekle(); };
  await bekletilmis(false, { engelli: true }); const n0 = fwSorgu();
  CEVAP.firewall_durumu = "ertele"; clearNotice(); await sifirZaman();           // yeniden sorgu başladı, yanıt asılı
  OUT.sorgu1 = fwSorgu() - n0; EKRAN = "s-select";                              // kullanıcı "Profilleri değiştir"e bastı
  coz("firewall_durumu", { engelli: true }); await bekle(); OUT.kurulumda = durum().bildirim;
  // Hazır'a dönüldü; aynı turda iki clearNotice — Rust yanıtı (IPC) zamanlayıcıdan SONRA gelir: tek yeniden sorgu
  EKRAN = "s-ready"; CEVAP.firewall_durumu = "ertele";
  clearNotice(); clearNotice(); await sifirZaman(); OUT.ikiTemizlik = fwSorgu() - n0;
  while ((BEKLEYEN.firewall_durumu || []).length) coz("firewall_durumu", { engelli: true });
  await bekle(); OUT.hazirda = [fwSorgu() - n0, durum().bildirim]; CEVAP.firewall_durumu = { engelli: true };
  // art arda iki bekleme: önce Başlat sonrası (kural yok, backendCalisti), sonra açılış denetimi — bayrak düşmez
  clearNotice(); await bekletilmis(true, { kural_yok: true }); await bekletilmis(false, { engelli: true, kural_yok: true });
  CEVAP.firewall_durumu = { kural_yok: true }; clearNotice(); await sifirZaman(); OUT.kuralYok = durum().bildirim;
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c21fr",
    )
    x = _katalog("tr")
    assert out["sorgu1"] == 1, f"düzenek yeniden sorguyu başlatamadı: {out}"
    assert out["kurulumda"] is None, f"INC-C-21 çürütme: yeniden sorgunun uyarısı SEÇİM ekranına çizildi: {out}"
    assert out["ikiTemizlik"] == 2, f"aynı turdaki iki clearNotice durumu İKİ kez yeniden sordu: {out}"
    h = out["hazirda"]
    assert h[0] == 2 and x["fwEngel"] in (h[1] or ""), f"Hazır'a dönünce bekleyen uyarı gelmedi: {out}"
    assert x["fwKuralYok"] in (out["kuralYok"] or ""), (
        f"art arda beklemede Başlat sonrası (kural-yok) bayrağı düştü: {out}"
    )


# ── INC-C-25 (R4a-2 R4a2-VG-1, GEÇ GELEN VERİ): oturumsuz "Çevrimdışı başlat" → ağ gelince alınan manifestte profil listesi / boyutları da
# atanır (boyutlariAta "manifesti alan HER yerde" — bu kol atlıyordu; "Profilleri değiştir"de yalnız çekirdek kartı çiziliyordu). Eski test
# `profiles: []` ile koştuğu için açığı görmüyordu.
@_node_gerek
def test_KRITIK_INC_C25_VG1_oturumsuz_cevrimdisi_AG_GELINCE_profil_kartlari_ve_boyutlari_ATANIR(tmp_path):
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  let CIZIM = 0; renderCards = () => { CIZIM++; };
  OUT.onceKartlar = profileKeys.slice();
  const raw = JSON.stringify({ models: { vet: { size: 100 }, home: { size: 200 } }, model_parts: { vet: [{ size: 5 }] },
    layers: { windows: { app: { size: 10 }, deps: { size: 7 } } } });
  CEVAP.fetch_profiles = { raw, platform: "windows", platform_supported: true, profiles: ["vet", "home", "../kotu"], version: "2.4.3" };
  await agiYenidenDene(); await bekle();
  OUT.kartlar = profileKeys.slice(); OUT.boyut = Object.assign({}, sizes); OUT.cekirdek = baseBytes; OUT.cizim = CIZIM; OUT.sonra = durum();
""",
        tmp_path,
    )
    assert out["onceKartlar"] == [], out
    assert out["kartlar"] == ["vet", "home"], f"INC-C-25 VG-1: geç gelen manifestte profil kartları atanmadı: {out}"
    assert out["boyut"] == {"vet": 105, "home": 200} and out["cekirdek"] == 17, out
    assert out["cizim"] >= 1, f"kartlar yeniden çizilmedi (açık seçim ekranı bayat kalır): {out}"
    assert json.loads(out["sonra"]["manifest"])["models"]["home"] == {"size": 200}, out[
        "sonra"
    ]  # R4-C.2 ataması da sürüyor
    assert out["sonra"]["bildirim"] is None, out["sonra"]


@_node_gerek
def test_INC_C25_VG1_desteklenmeyen_platformda_kartlar_ATANMAZ(tmp_path):
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = { raw: '{"models":{"vet":{"size":1}}}', platform: "linux", platform_supported: false, profiles: ["vet"] };
  await agiYenidenDene(); await bekle(); OUT.kartlar = profileKeys.slice(); OUT.sonra = durum();
""",
        tmp_path,
    )
    assert out["kartlar"] == [] and out["sonra"]["manifest"] == '{"models":{"vet":{"size":1}}}', out


# ── INC-C-23 (erken inceleme C:G5-L3 — C-G5L3-DG-1 / C-G5L3-1 / UI-1 kısmı + C-G5L3-2): bekleyen güvenlik duvarı uyarısını çözen tek tetik
# clearNotice'ti; Hazır'a DÖNÜŞ ("Profilleri değiştir" → Geri · kurulum sonrası show("s-ready")) tetik vermiyordu — kutu seçim ekranındayken
# boşaldıysa uyarı bir sonraki "Başlat"a erteleniyordu. GERÇEK show + GERÇEK btn-change / btn-sel-cancel / onay-hayir (testler dönüşü
# yapay clearNotice ile canlandırıyordu — C-G5L3-2).
def _c23_parcalari() -> list[str]:
    h = d.ham()
    gercek_show = d.fonksiyon(h, "function show(id)").replace(
        "function show(id) {", "function show(id) { EKRAN = id; KAYIT.ekran.push(id);", 1
    )
    return _kutu_yazicilari() + [
        "const selected = new Set();",
        d.satir(h, "const SCREENS = "),
        gercek_show,
        d.atama(h, '$("btn-change").onclick = () => {'),
        d.satir(h, '$("btn-sel-cancel").onclick = () =>'),
    ]


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C23_bekleyen_uyari_HAZIRA_DONUSTE_gelir_secim_ekraninda_gelmez(tmp_path, dil):
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  show("s-ready");
  CEVAP.firewall_durumu = "ertele"; const k = firewallKontrol(false); await bekle();
  onayKartiGoster({ toplamBayt: 1 }); coz("firewall_durumu", { engelli: true }); await k; await bekle();   // uyarı BEKLER (INC-C-21)
  CEVAP.firewall_durumu = { engelli: true }; const n0 = fwSorgu();
  $("btn-change").onclick(); await bekle();                                            // "Profilleri değiştir"
  $("onay-hayir").onclick(); await sifirZaman(); OUT.secimde = [EKRAN, fwSorgu() - n0, durum().bildirim];
  $("btn-sel-cancel").onclick(); await sifirZaman(); OUT.donuste = [EKRAN, fwSorgu() - n0, durum().bildirim];
""",
        _c23_parcalari(),
        tmp_path,
        dil=dil,
        ad="c23",
    )
    x = _katalog(dil)
    assert out["secimde"] == ["s-select", 0, None], f"uyarı seçim ekranında çizildi / sorgulandı: {out}"
    e, n, b = out["donuste"]
    assert e == "s-ready" and n == 1 and x["fwEngel"] in (b or ""), (
        f"INC-C-23: Hazır'a dönünce bekleyen güvenlik duvarı uyarısı gelmedi (sonraki Başlat'a ertelendi): {out}"
    )


@_node_gerek
def test_INC_C23_hazira_donus_akis_SURERKEN_ya_da_kutu_DOLUYKEN_sorgu_baslatmaz(tmp_path):
    """Aşırı tetik yok: show("s-ready") yeni bir yol açmaz — fwBekleyeniDene'nin koşulları (akış yok · kutu boş · bekleyen var) aynen."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  show("s-ready"); CEVAP.firewall_durumu = { engelli: true }; const n0 = fwSorgu();
  show("s-ready"); await sifirZaman(); OUT.bekleyenYok = fwSorgu() - n0;
  CEVAP.firewall_durumu = "ertele"; const k = firewallKontrol(false); await bekle();
  onayKartiGoster({ toplamBayt: 1 }); coz("firewall_durumu", { engelli: true }); await k; await bekle();
  CEVAP.firewall_durumu = { engelli: true }; const n1 = fwSorgu();
  show("s-ready"); await sifirZaman(); OUT.kutuDolu = [fwSorgu() - n1, !!$("onay-evet")];
  busy = true; clearNotice(); show("s-ready"); await sifirZaman(); OUT.mesgul = fwSorgu() - n1; busy = false;
""",
        _c23_parcalari(),
        tmp_path,
        ad="c23k",
    )
    assert out["bekleyenYok"] == 0 and out["kutuDolu"] == [0, True] and out["mesgul"] == 0, out


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INC_C23_IZIN_VER_UAC_surerken_gelen_karti_basarida_SILMEZ(tmp_path, dil):
    """INC-C-23 (erken inceleme C:G5-L3 — C-G5L3-3, önceden var; INC-C-21'in kardeş yolu, GEÇ GELEN VERİ): "İzin ver" UAC'yi bekler (kullanıcı
    etkileşimi — dakikalar); bu arada güncelleme sorusu (Y253) kutuyu devralırsa UAC başarısında koşulsuz clearNotice() kartı siliyordu
    (soru 24 sa sorulmuyordu). Artık yalnız kutuda HÂLÂ bu uyarı varsa temizlenir; yoksa yalnız kendi satırı (zaten sökülmüş) kaldırılır."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + """
  CEVAP.firewall_durumu = { engelli: true }; await firewallKontrol(false); await bekle(); OUT.uyari = durum();
  const izin = $("notice").querySelectorAll("button").find((b) => b.textContent === t().fwIzinVer);
  CEVAP.firewall_kurali_ekle = "ertele"; izin.onclick(); await bekle();                 // UAC penceresi açık
  onayKartiGoster({ toplamBayt: 1 }); await bekle(); OUT.kartGeldi = !!$("onay-evet");
  coz("firewall_kurali_ekle", null); await bekle(); OUT.uacSonra = [!!$("onay-evet"), durum().bildirim];
  // karşı kol: kutuda hâlâ uyarı varken başarı → kutu boşalır
  clearNotice(); await sifirZaman(); CEVAP.firewall_durumu = { engelli: true }; await firewallKontrol(false); await bekle();
  const izin2 = $("notice").querySelectorAll("button").find((b) => b.textContent === t().fwIzinVer);
  CEVAP.firewall_kurali_ekle = null; await izin2.onclick(); await bekle(); OUT.tekBasina = durum().bildirim;
""",
        _c21_fw_parcalari(),
        tmp_path,
        dil=dil,
        ad="c23uac",
    )
    x = _katalog(dil)
    assert x["fwEngel"] in (out["uyari"]["bildirim"] or ""), out
    assert out["kartGeldi"], out
    kart, bildirim = out["uacSonra"]
    assert kart and x["onayBaslik"] in (bildirim or ""), (
        f"INC-C-23: UAC başarısı bu arada gelen güncelleme sorusunu sildi: {out}"
    )
    assert out["tekBasina"] is None, f"uyarı tek başınayken başarıda kutu boşalmadı: {out}"


# ── INC-C-23 (i)–(iii) + C-G5L3-4 (R243 erken inceleme C:G5-L3): düğmesiz bilgi notu kalıcı — onu kaldıran bir yol olmadığı için bekleyen uyarı
# o oturumda gelmiyordu. Not KALIR, uyarı ALTINA eklenir; bekleyen uyarı `notice()` yazımında da denenir; yalnız yanıtlanacak kart (güncelleme
# sorusu · indirme), "İnternet yok" ve yedek notu bekletir.
_C23_KUTU = """
const cocuklar = () => $("notice").children.map((c) => c.className);
const izinDugmesi = () => $("notice").querySelectorAll("button").find((b) => b.textContent === t().fwIzinVer);
const bekletilmis = async (arg, yanit) => { CEVAP.firewall_durumu = "ertele"; const k = firewallKontrol(arg); await bekle();
  onayKartiGoster({ toplamBayt: 1 }); coz("firewall_durumu", yanit); await k; await bekle(); CEVAP.firewall_durumu = yanit; };
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("sira", ["beklerken_gelir", "once_durur"])
@pytest.mark.parametrize("gelen", sorted(_C23_NOTLAR))
def test_KRITIK_INC_C23_dugmesiz_NOT_KALIR_guvenlik_duvari_uyarisi_ALTINA_gelir(tmp_path, gelen, sira, dil):
    yaz, anahtar = _C23_NOTLAR[gelen]
    once, arada = (yaz, "") if sira == "once_durur" else ("", yaz)
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + f"""
  {once}
  CEVAP.firewall_durumu = "ertele"; const k = firewallKontrol(true); await bekle();
  {arada} OUT.not = durum().bildirim;
  globalThis.KAYDIRILAN = []; coz("firewall_durumu", {{ kural_yok: true }}); await k; await bekle(); await sifirZaman();
  OUT.sonra = durum().bildirim; OUT.cocuk = cocuklar(); OUT.sorgu = fwSorgu();
  OUT.kaydir = globalThis.KAYDIRILAN.filter((k) => k[0] === "notice");
  CEVAP.firewall_durumu = {{ kural_yok: true }}; await firewallKontrol(true); await bekle(); OUT.ikinci = cocuklar();   // yeniden çizilir, çoğalmaz
  CEVAP.firewall_kurali_ekle = null; await izinDugmesi().onclick(); await bekle(); await sifirZaman(); OUT.izin = durum().bildirim;
""",
        _c21_fw_parcalari(),
        tmp_path,
        dil=dil,
        ad="c23n",
    )
    x = _katalog(dil)
    parca = x[anahtar].split("{")[0]
    assert parca and parca in (out["not"] or ""), f"düzenek notu kuramadı: {out}"
    s = out["sonra"] or ""
    assert parca in s, f"INC-C-23: güvenlik duvarı uyarısı kalıcı notu ({gelen}) sildi: {out}"
    assert x["fwKuralYok"] in s and x["fwIzinVer"] in s, f"INC-C-23: uyarı o oturumda gelmedi (kutuda {gelen}): {out}"
    assert out["cocuk"] == ["nmsg", "fw-uyari"] and s.index(parca) < s.index(x["fwKuralYok"]), (
        f"uyarı notun ALTINDA değil: {out}"
    )
    assert out["sorgu"] == 1, f"durum gereksiz yere yeniden soruldu: {out}"
    assert out["kaydir"] == [["notice", "nearest"]], f"uyarının düğmesi görünür alana getirilmedi: {out}"
    assert out["ikinci"] == ["nmsg", "fw-uyari"], f"uyarı ikinci kez eklendi: {out}"
    assert out["izin"] == out["not"], f"'İzin ver' başarısında not da silindi / uyarı kaldı: {out}"


@_node_gerek
def test_KRITIK_INC_C23_bekleyen_uyari_NOT_yazilinca_da_denenir_AG_ve_YEDEK_notu_bekletir(tmp_path):
    """(iii) + (ii): kartın yerine düğmesiz not gelirse (kart `clearNotice`'siz gider) bekleyen uyarı onun altına gelir; "İnternet yok" ve yedek
    notu bekletir (uyarı onları silmez), onlar kalkınca gelir."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  await bekletilmis(false, { engelli: true }); let n = fwSorgu();
  notice(t().rtBlocked); await sifirZaman(); OUT.not = [fwSorgu() - n, durum().bildirim, cocuklar()];
  clearNotice(); await sifirZaman(); clearNotice(); fwBekleyen = null;
  await bekletilmis(false, { engelli: true }); n = fwSorgu();
  agNotuYaz(t().offlineReady); await sifirZaman(); OUT.ag = [fwSorgu() - n, durum().bildirim];
  agNotunuKaldir(); await sifirZaman(); OUT.agSonra = [fwSorgu() - n, durum().bildirim];
  clearNotice(); fwBekleyen = null; await bekletilmis(false, { engelli: true }); n = fwSorgu();
  yedekNotuCiz({ yol: null, erisilebilir: false }); fwBekleyeniDene(); await sifirZaman(); OUT.yedek = [fwSorgu() - n, durum().bildirim];
  clearNotice(); await sifirZaman(); OUT.yedekSonra = [fwSorgu() - n, durum().bildirim];
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c23y",
    )
    x = _katalog("tr")
    n, b, c = out["not"]
    assert n == 1 and b.startswith(x["rtBlocked"]) and x["fwEngel"] in b and c == ["nmsg", "fw-uyari"], (
        f"INC-C-23 (iii): not yazılınca bekleyen uyarı denenmedi: {out}"
    )
    assert out["ag"] == [0, x["offlineReady"]], f"'İnternet yok' notu bekletmedi: {out}"
    assert out["agSonra"][0] == 1 and x["fwEngel"] in (out["agSonra"][1] or ""), f"ağ dönünce uyarı gelmedi: {out}"
    assert out["yedek"][0] == 0 and x["backupSameDisk"] in out["yedek"][1], f"yedek notu bekletmedi: {out}"
    assert out["yedekSonra"][0] == 1 and x["fwEngel"] in (out["yedekSonra"][1] or ""), (
        f"yedek notundan sonra uyarı gelmedi: {out}"
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C23_DURAKLATILMIS_indirme_karti_BASLAT_sonrasi_uyariyla_KAYBOLMAZ(tmp_path, dil):
    """C-G5L3-4 (SHP-1: "Devam et + İptal her zaman görünür"): indirme duraklatılmış, kart kutuda → "Başlat" → kural yok. Uyarı kutuyu devralıp
    kartı söküyordu; duraklatılmışken yoklama durduğu için kart o oturumda geri gelmiyordu. Kart gidince (İptal) uyarı gelir."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  prefetchDuraklatildi = true; bgDuraklatildiYaz();
  CEVAP.firewall_durumu = { kural_yok: true }; CEVAP.start_installed = { status: "ok" };
  await $("btn-start").onclick(); await bekle(); await sifirZaman();
  OUT.baslat = [!!$("bg-pause") && gorunur($("bg-pause")), !!$("bg-cancel") && gorunur($("bg-cancel")), durum().bildirim];
  prefetchDuraklatildi = false; prefetchSonucIsle({ status: "cancelled" }); await sifirZaman(); OUT.iptal = [cocuklar(), durum().bildirim];
""",
        _c21_fw_parcalari(),
        tmp_path,
        dil=dil,
        ad="c23d",
    )
    x = _katalog(dil)
    devam, iptal, b = out["baslat"]
    assert devam and iptal and x["rtBgPaused"] in (b or "") and x["fwKuralYok"] not in b, (
        f"C-G5L3-4: güvenlik duvarı uyarısı duraklatılmış indirmenin Devam et / İptal kartını sildi: {out}"
    )
    c, b = out["iptal"]
    assert c == ["nmsg", "fw-uyari"] and x["rtBgCancelled"] in b and x["fwKuralYok"] in b, (
        f"kart gidince uyarı gelmedi: {out}"
    )


@_node_gerek
def test_INC_C23_yuzdesi_GELMEMIS_indirme_de_bekletir_bitince_uyari_gelir(tmp_path):
    """İndirme yeni başladı: not yazıldı, ilk ilerleme (düğmeler) henüz yok — uyarı araya girip çubuğun ÜSTÜNDE kalmaz; bitince gelir."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  notice(t().rtBg); prefetchTimer = 1;                          // startPrefetchPoll'un kurduğu durum
  CEVAP.firewall_durumu = { engelli: true }; await firewallKontrol(false); await sifirZaman(); OUT.surerken = durum().bildirim;
  stopPrefetchPoll(); prefetchSonucIsle({ status: "prefetched" }); await sifirZaman(); OUT.bitince = [cocuklar(), durum().bildirim];
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c23p",
    )
    x = _katalog("tr")
    assert out["surerken"] == x["rtBg"], f"uyarı süren indirmenin kartına karıştı: {out}"
    assert out["bitince"][0] == ["nmsg", "fw-uyari"] and out["bitince"][1].startswith(x["rtBgDone"]), out


@_node_gerek
def test_KRITIK_INC_C23_EKRANDAKI_uyariyi_kaldiran_kart_ya_da_nottan_sonra_uyari_KAYBOLMAZ(tmp_path):
    """Ters sıra (GEÇ GELEN VERİ): uyarı ÖNCE çizildi, güncelleme sorusu / bilgi notu SONRA geldi → uyarı yeniden bekler (kural-yok bayrağıyla)
    ve kart kapanınca / notun altına gelir; "İzin ver"den sonra bekleyen kalmaz."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  CEVAP.firewall_durumu = { kural_yok: true }; await firewallKontrol(true); await bekle(); OUT.uyari = durum().bildirim;
  await firewallKontrol(true); await bekle(); const m0 = fwSorgu(); fwBekleyeniDene(); await sifirZaman(); OUT.cizildi = fwSorgu() - m0;
  onayKartiGoster({ toplamBayt: 1 }); await sifirZaman(); OUT.kart = !!$("onay-evet");
  $("onay-hayir").onclick(); await sifirZaman(); OUT.kapaninca = durum().bildirim;
  notice(t().rtBgDone); await sifirZaman(); OUT.not = cocuklar();
  // "İzin ver" sürerken kart gelir, sonra başarı: kural eklendi → bekleyen uyarı da düşer
  CEVAP.firewall_kurali_ekle = "ertele"; izinDugmesi().onclick(); await bekle();
  onayKartiGoster({ toplamBayt: 1 }); coz("firewall_kurali_ekle", null); await bekle(); const n = fwSorgu();
  $("onay-hayir").onclick(); await sifirZaman(); OUT.izinli = [fwSorgu() - n, durum().bildirim];
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c23t",
    )
    x = _katalog("tr")
    assert x["fwKuralYok"] in (out["uyari"] or "") and out["kart"], out
    assert out["cizildi"] == 0, f"uyarı EKRANDAYKEN bekleyen sayılıp durum yeniden soruldu: {out}"
    assert x["fwKuralYok"] in (out["kapaninca"] or ""), f"INC-C-23: kart kapanınca önce duran uyarı geri gelmedi: {out}"
    assert out["not"] == ["nmsg", "fw-uyari"], f"INC-C-23: bilgi notu ekrandaki uyarıyı yuttu: {out}"
    assert out["izinli"] == [0, None], f"kural eklendikten sonra uyarı yeniden soruldu: {out}"


@_node_gerek
def test_KRITIK_INC_C29_P3_UAC_surerken_YENIDEN_cizilen_uyari_da_basarida_KALKAR(tmp_path):
    """G5b6a-P3 (INC-C-23 gerilemesi): UAC açıkken arka plan akışı uyarıyı yeniden çizerse (yeni düğüm) başarı yalnız kopmuş düğümü kaldırıyor,
    kural eklenmişken "İzin ver"li bayat uyarı kalıyordu."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  CEVAP.firewall_durumu = { engelli: true }; await firewallKontrol(false); await bekle();
  CEVAP.firewall_kurali_ekle = "ertele"; izinDugmesi().onclick(); await bekle();
  await firewallKontrol(true); await bekle(); OUT.yeniden = durum().bildirim;
  coz("firewall_kurali_ekle", null); await bekle(); await sifirZaman(); OUT.sonra = [durum().bildirim, $("notice").hidden];
  // UAC reddi: ileti kalır, düğme yeniden basılabilir
  await firewallKontrol(true); await bekle(); const b = izinDugmesi(); CEVAP.firewall_kurali_ekle = "ertele"; b.onclick(); await bekle();
  OUT.basili = b.disabled; reddet("firewall_kurali_ekle", "UAC reddedildi"); await bekle(); OUT.ret = [b.disabled, durum().bildirim];
""",
        _c21_fw_parcalari(),
        tmp_path,
        ad="c29p3",
    )
    x = _katalog("tr")
    assert x["fwEngel"] in (out["yeniden"] or ""), out
    assert out["sonra"] == [None, True], f"P3: kural eklendi ama 'İzin ver'li bayat uyarı kaldı: {out}"
    assert out["basili"] is True and out["ret"][0] is False and "UAC reddedildi" in out["ret"][1], out


# ── INC-C-23 yazar (b): kullanıcı "Ayarlar"ı KENDİSİ açınca panel görünür alana kaydırılır; panelin büyüttüğü yerleşim gözlemciyi tetikleyip hatayı
# yeniden alta hizalıyordu (Onar / Kaldır satırı üstten kesiliyordu).
@_node_gerek
def test_KRITIK_INC_C23_AYARLAR_acilirken_gozlemci_HATAYI_iki_kare_hizalamaz_sonra_yine_hizalar(tmp_path):
    out = d.kos(
        _GOZ
        + """
  const KARE = []; globalThis.requestAnimationFrame = (f) => { KARE.push(f); return KARE.length; };
  const kare = () => { for (const f of KARE.splice(0)) f(); };
  const k = () => { const r = (globalThis.KAYDIRILAN || []).map((x) => x[0]); globalThis.KAYDIRILAN = []; return r; };
  $("bakim").hidden = true; $("error").hidden = true; fail("HATA"); OUT.fail = k();
  $("btn-bakim").onclick(); OUT.ac = k();
  yerlesimDegisti("s-ready"); OUT.ayniKare = k();                       // panel yerleşimi büyüttü
  kare(); yerlesimDegisti("s-ready"); OUT.birinciKare = k();
  kare(); yerlesimDegisti("s-ready"); OUT.sonra = k();                 // GEÇ gelen satır / kart yine hizalatır
  $("btn-bakim").onclick(); OUT.kapa = [$("bakim").hidden, KARE.length, k()]; yerlesimDegisti("s-ready"); OUT.kapaninca = k();
  $("btn-bakim").onclick(); k(); fail("YENI-HATA"); OUT.yeniHata = k();  // panel açılırken YENİ hata gelirse yine görünür alana getirilir
""",
        _hata_parcalari(),
        tmp_path,
        ad="c23b",
    )
    assert out["fail"] == ["error"], out
    assert out["ac"] == ["bakim"], f"açılan panel görünür alana getirilmedi: {out}"
    assert out["ayniKare"] == [] and out["birinciKare"] == [], (
        f"INC-C-23: panel açılırken hata yeniden hizalandı: {out}"
    )
    assert out["sonra"] == ["error"], f"bastırma kalıcı oldu (INC-C-20 geri açıldı): {out}"
    assert out["kapa"] == [True, 0, []] and out["kapaninca"] == ["error"], f"panel KAPANIRKEN bastırma kuruldu: {out}"
    assert out["yeniHata"] == ["error"], out


def test_INC_C22_UI3_AYARLAR_dugmesi_acik_kapali_durumu_GORUNUR_aria_expanded_tek_kaynak():
    """Hata gelince panel kendiliğinden açılıyor; düğme aynı göründüğü için kullanıcı "Ayarlar"a basıp onu KAPATIYORDU. Ok (ekran okuyucuya
    kapalı) aria-expanded'e bağlı döner — ikinci bir durum bayrağı yok. Görünüm başsız Edge'de ölçüldü (rapor)."""
    h = d.ham()
    dugme = h[h.index('<button class="link" id="btn-bakim"') :]
    dugme = dugme[: dugme.index("</button>")]
    ok = re.search(r'<svg class="icon acilir"[^>]*>', dugme)
    assert ok and 'aria-hidden="true"' in ok.group(0), f"'Ayarlar' düğmesinde açılır oku yok: {dugme}"
    stil = h[: h.index("</style>")]
    acik = re.findall(r'#btn-bakim\[aria-expanded="true"\]([^{]*)\{([^}]*)\}', stil)
    assert any(".acilir" in s and "rotate(180deg)" in g for s, g in acik), acik
    assert any(not s.strip() and "color:" in g for s, g in acik), acik
    assert "prefers-reduced-motion" in stil[stil.index("#btn-bakim .acilir") :][:900], (
        "ok dönüşü hareket azaltmaya uymuyor"
    )


@_node_gerek
@pytest.mark.parametrize("kart", ["onay", "indirme"])
def test_KRITIK_INC_C29_P1_secim_ekranindayken_cizilen_KART_hazira_DONUNCE_gorunur_alana_gelir(tmp_path, kart):
    """C-G5b6a-P1 (GEÇ GELEN VERİ): 6 saatlik tur güncelleme sorusunu "Profilleri değiştir"deyken çizer — kaydırılmaz (INC-C-10). "Geri" ile
    Hazır'a dönünce depolama satırı yeniden çizilmediğinden kimse kaydırmıyor, "Güncelle" / "Devam et" alt çubuğun arkasında kalıyordu."""
    ciz = {
        "onay": "onayKartiGoster({ toplamBayt: 1 });",
        "indirme": "prefetchDuraklatildi = true; bgDuraklatildiYaz();",
    }[kart]
    out = d.kos(
        _GOZ
        + _SIFIR
        + f"""
  const k = () => {{ const r = (globalThis.KAYDIRILAN || []).filter((x) => x[0] === "notice"); globalThis.KAYDIRILAN = []; return r; }};
  show("s-ready"); k(); $("btn-change").onclick(); await bekle();
  {ciz} OUT.secimde = [EKRAN, k()];
  $("btn-sel-cancel").onclick(); await bekle(); OUT.donuste = [EKRAN, k()];
  clearNotice(); k(); show("s-select"); show("s-ready"); OUT.kartYok = k();
""",
        _c23_parcalari() + [d.fonksiyon(d.ham(), "function eylemKartiGorunsun()")],
        tmp_path,
        ad="c29p1",
    )
    assert out["secimde"] == ["s-select", []], f"INC-C-10: seçim ekranında sayfa kaydırıldı: {out}"
    assert out["donuste"] == ["s-ready", [["notice", "nearest"]]], (
        f"C-P1: dönüşte kartın düğmeleri görünür alana gelmedi: {out}"
    )
    assert out["kartYok"] == [], f"kart yokken sayfa kaydırıldı: {out}"


# ── INC-C-34 (4) (R243 erken inceleme C:G5b-6 — DG-1 / G5b6-GY-3 / PUI-3): onaylı güncelleme seansın bitmesini beklerken 30 sn'de bir AYNI not yeniden
# yazılıyor, her yazım "İzin ver" uyarısını söküp güvenlik duvarını (≈2,3 sn PowerShell taraması) yeniden sorduruyordu; sorgu düşerse uyarı
# oturumda kalıcı kayboluyordu (`fwBekleyen` sorgudan ÖNCE düşüyordu).
def _c34_parcalari() -> list[str]:
    h = d.ham()
    return _c21_fw_parcalari() + [
        d.satir(h, "const ENGEL_YOKLAMA_MS ="),
        d.fonksiyon(h, "async function seansBitenekadarBekle()"),
    ]


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C34_seans_beklenirken_IZIN_VER_uyarisi_SOKULMEZ_sorgu_yinelenmez(tmp_path, dil):
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  const tur = async () => { const b = ZAMAN.bekleme.filter((x) => x.ms === ENGEL_YOKLAMA_MS); ZAMAN.bekleme = ZAMAN.bekleme.filter((x) => x.ms !== ENGEL_YOKLAMA_MS);
    for (const x of b) x.f(); await bekle(); await sifirZaman(); };
  CEVAP.firewall_durumu = { kural_yok: true }; await firewallKontrol(true); await bekle();
  let mesaj = "SEANS-SURUYOR"; CEVAP.guncelleme_engeli = () => (mesaj ? { engel: true, mesaj } : { engel: false });
  let bitti = false; const k = seansBitenekadarBekle().then(() => { bitti = true; }); await bekle(); await sifirZaman();
  OUT.ilk = [cocuklar(), durum().bildirim]; const uyari = $("notice").querySelector(".fw-uyari"), n = fwSorgu();
  for (let i = 0; i < 3; i++) await tur();
  OUT.ayniDugum = !!uyari && $("notice").querySelector(".fw-uyari") === uyari; OUT.sorgu = fwSorgu() - n;
  mesaj = "YAZILIM-YUKLENIYOR"; await tur(); OUT.degisti = [cocuklar(), durum().bildirim];   // engelin nedeni değişti → not yenilenir, uyarı yine altında
  clearNotice(); await sifirZaman(); await tur(); OUT.silinince = durum().bildirim;           // not başka yolla kalktıysa yeniden yazılır
  mesaj = null; await tur(); await k; OUT.bitti = bitti;
""",
        _c34_parcalari(),
        tmp_path,
        dil=dil,
        ad="c34u",
    )
    x = _katalog(dil)
    assert out["ilk"][0] == ["nmsg", "fw-uyari"] and x["fwKuralYok"] in out["ilk"][1], f"düzenek kuramadı: {out}"
    assert out["ayniDugum"], (
        f"INC-C-34 (4): seans beklenirken 'İzin ver' uyarısı söküldü (odak / düğme kayboluyor): {out}"
    )
    assert out["sorgu"] == 0, f"INC-C-34 (4): 30 sn'de bir güvenlik duvarı yeniden sorgulandı: {out}"
    assert out["degisti"][0] == ["nmsg", "fw-uyari"] and out["degisti"][1].startswith("YAZILIM-YUKLENIYOR"), (
        f"engelin nedeni değişince not yenilenmedi: {out}"
    )
    assert "YAZILIM-YUKLENIYOR" in (out["silinince"] or ""), f"kalkan bekleme notu geri yazılmadı: {out}"
    assert out["bitti"] is True, out


@_node_gerek
@pytest.mark.parametrize("dusus", ["hata", "bos", "paylasim"])
def test_KRITIK_INC_C34_bekleyen_uyari_sorgu_SONUCLANINCA_duser_sorgu_DUSERSE_beklemeyi_surdurur(tmp_path, dusus):
    """Yeniden sorgu yanıtsız biterse (komut hatası · boş yanıt · paylaşım kartı araya girdi) uyarı kaybolmaz; sonraki fırsatta yine denenir.
    Yanıt alınınca — sorun yoksa da — bekleyen düşer."""
    bozuk = {
        "hata": 'CEVAP.firewall_durumu = new Error("PowerShell yok");',
        "bos": "CEVAP.firewall_durumu = null;",
        "paylasim": "paylasimNotu = true;",
    }[dusus]
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + f"""
  await bekletilmis(false, {{ engelli: true }}); {bozuk}
  clearNotice(); await sifirZaman(); OUT.dusunce = durum().bildirim;
  paylasimNotu = false; CEVAP.firewall_durumu = {{ engelli: true }};
  clearNotice(); await sifirZaman(); OUT.sonra = durum().bildirim;
  clearNotice(); CEVAP.firewall_durumu = {{ gereksiz: true }}; await sifirZaman(); const n = fwSorgu(); OUT.cozuldu = durum().bildirim;
  clearNotice(); await sifirZaman(); OUT.fazla = fwSorgu() - n;
""",
        _c34_parcalari(),
        tmp_path,
        ad="c34d",
    )
    x = _katalog("tr")
    assert out["dusunce"] is None, out
    assert x["fwEngel"] in (out["sonra"] or ""), (
        f"INC-C-34 (4) {dusus}: yanıtsız sorgudan sonra uyarı kalıcı kayboldu: {out}"
    )
    assert out["cozuldu"] is None and out["fazla"] == 0, f"yanıt alındıktan sonra da yeniden soruluyor: {out}"


@_node_gerek
def test_KRITIK_INC_C34_sorgu_SURERKEN_ikinci_sorgu_acilmaz_araya_giren_KART_sonrasi_uyari_gelir(tmp_path):
    """GEÇ GELEN VERİ: sorgu ≈2,3 sn sürer. Bu arada kutu yeniden yazılır / boşalırsa ikinci PowerShell açılmaz; güncelleme sorusu geldiyse uyarı onu
    silmez, kart kapanınca gelir."""
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + """
  await bekletilmis(false, { engelli: true }); CEVAP.firewall_durumu = "ertele"; const n = fwSorgu();
  clearNotice(); await sifirZaman(); clearNotice(); await sifirZaman(); notice(t().rtBgDone); await sifirZaman(); OUT.surerken = fwSorgu() - n;
  onayKartiGoster({ toplamBayt: 1 }); coz("firewall_durumu", { engelli: true }); await bekle(); await sifirZaman();
  OUT.kart = [!!$("onay-evet"), fwSorgu() - n];
  $("onay-hayir").onclick(); await sifirZaman(); OUT.kapaninca = fwSorgu() - n;
  coz("firewall_durumu", { engelli: true }); await bekle(); OUT.sonunda = durum().bildirim;
""",
        _c34_parcalari(),
        tmp_path,
        ad="c34s",
    )
    assert out["surerken"] == 1, f"INC-C-34 (4): sorgu sürerken ikincisi açıldı: {out}"
    assert out["kart"] == [True, 1], f"güncelleme sorusu silindi / kart dururken soruldu: {out}"
    assert out["kapaninca"] == 2 and _katalog("tr")["fwEngel"] in (out["sonunda"] or ""), (
        f"kart kapanınca bekleyen uyarı gelmedi: {out}"
    )


# ── INC-C-34 (7) (PUI-4): dil oturum ortasında değişince kalıcı not eski dilde kalıyor, altına eklenen güvenlik duvarı uyarısı yeni dilde
# geliyordu → aynı kutuda iki dil. (8) (PUI-5): kalan süre birimleri koda Türkçe yazılmıştı ("~5 dk left").
@_node_gerek
@pytest.mark.parametrize(("once", "sonra"), [("tr", "en"), ("en", "tr")])
def test_KRITIK_INC_C34_dil_DEGISINCE_kutudaki_not_ve_uyari_YENI_dilde(tmp_path, once, sonra):
    out = d.kos(
        _GOZ
        + _SIFIR
        + _C23_KUTU
        + f"""
  const dil = (k) => $("lang-" + k).onclick(); // INC-C-35 (8) TD-6: GERÇEK düğme → GERÇEK applyLang
  CEVAP.firewall_durumu = {{ kural_yok: true }};
  notice(t().rtBlocked); await firewallKontrol(true); await bekle(); dil("{sonra}"); OUT.sabit = $("notice").children.map((c) => c.textContent);
  dil("{once}"); clearNotice(); fwBekleyen = null; notice(tf("luReady", {{ surum: "9.9.9 (a+b)" }})); dil("{sonra}"); OUT.yerTutucu = durum().bildirim;
  dil("{once}"); agNotuYaz(t().offlineReady, () => {{}}); dil("{sonra}"); OUT.ag = $("notice").children.map((c) => c.textContent);
  dil("{once}"); notice("Rust iletisi: katalogda yok"); dil("{sonra}"); OUT.yabanci = durum().bildirim;
  // UAC reddi iletisi (Rust) silinmez, düğmesi çevrilir
  dil("{once}"); clearNotice(); fwBekleyen = null; await firewallKontrol(true); await bekle(); CEVAP.firewall_kurali_ekle = new Error("UAC reddedildi");
  await izinDugmesi().onclick(); await bekle(); dil("{sonra}"); OUT.uac = $("notice").querySelector(".fw-uyari").children.map((c) => c.textContent);
""",
        _c21_fw_parcalari() + d.dil_parcalari(),
        tmp_path,
        dil=once,
        ad="c34dil",
    )
    y = _katalog(sonra)
    assert out["sabit"] == [y["rtBlocked"], y["fwKuralYok"] + y["fwIzinVer"]], f"INC-C-34 (7): iki dilli kutu: {out}"
    assert out["yerTutucu"] == y["luReady"].replace("{{surum}}", "9.9.9 (a+b)"), f"yer tutuculu not çevrilmedi: {out}"
    assert out["ag"] == [y["offlineReady"], y["retry"]], f"not / düğme eski dilde: {out}"
    assert out["yabanci"] == "Rust iletisi: katalogda yok", out
    assert "UAC reddedildi" in out["uac"][0] and out["uac"][1] == y["fwIzinVer"], out


@_node_gerek
@pytest.mark.parametrize(
    ("dil", "beklenen"),
    [("tr", ["hesaplanıyor", "~40 sn", "~5 dk", "~1.5 sa"]), ("en", ["calculating", "~40 s", "~5 min", "~1.5 h"])],
)
def test_KRITIK_INC_C34_kalan_SURE_birimi_secili_dilde(tmp_path, dil, beklenen):
    out = d.kos(
        "OUT.s = [0, 39.2, 299, 5400].map(fmtEta);",
        [d.atama(d.ham(), "const fmtEta = (sec) => {")],
        tmp_path,
        dil=dil,
        ad="c34e",
    )
    assert out["s"] == beklenen, f"INC-C-34 (8): kalan süre birimi {dil} arayüzde yanlış dilde: {out}"
