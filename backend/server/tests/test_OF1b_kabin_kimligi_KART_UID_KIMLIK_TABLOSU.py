# Author: mertaygn, cglrgrkn
"""OF1b b (istem 64, sahip Y341-3) — kabin kimliği ST-Link SN + kartın 96 bit UID'i (DDS v2.7 banner'ı).

Sahip kuralı (istem b): künye `stlink_sn` + `kart_uid` ikisini tutar; ORTAK bir anahtar FARKLIYSA uyuşmazlık; ortak anahtar eşitse ya da biri
yoksa AYNI (eski SN'li künye + UID'li aynı kart = sahte uyarı YOK); ikisi de varsa UID belirleyici (ST-Link aparatı değişse de kabin aynı).
GERÇEK zincir: kart satırı (banner / kimlik yanıtı) → `HeadlessCore._handle_stm_line` → `bagli_kart_uid` + USB numaralandırması
(`serial.tools.list_ports.comports` — EN ALT kat sahte) → `kabin_kalibrasyon_paketi.bagli_kart_kimligi` → `kimlik_durumu` / `kimlik_engeli` /
`incele` (paket künyesi) / dışa aktarma künyesi / açılış onayı. Kâhin bu dosyada, sahip kuralından BAĞIMSIZ yazılır (ürün kodundan okunmaz).
⚠️ ACİL DURDUR hiçbir kimlik koşuluna bağlı değildir (Ö.4-Y8): kimlik FARKLI + engel varken de ucun yolu kimliğe HİÇ sormaz.
"""

from __future__ import annotations

import itertools
import json
import types

import pytest

UID0 = "0039002A3436510A33363538"
UID1 = "004100223133510B3738393A"
SN0 = "066DFF565251887067064422"
SN1 = "0670FF485550755187123456"
PORT = "COM7"
B27 = "-> STM_READY: DDS v2.7 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 uid={} Waiting for commands..."
ID27 = "-> STM_ID: DDS v2.7 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 uid={}"
B26 = "-> STM_READY: DDS v2.6 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."
#: KK1 (istem 65) künyesinin kimliği — yalnız ST-Link SN (tezgâh kitleriyle üretilmiş paketler bu biçimde).
ESKI_SN = {"tur": "stlink-sn", "deger": SN0, "vidpid": "0483:374B"}
#: OF1b künyesinin kimliği — UID + ST-Link SN (ürünün ürettiği biçim ayrıca `test_disa_aktarma_kunyesi_...`de ölçülür).
YENI_IKILI = {
    "tur": "stm32-kart",
    "deger": f"UID {UID0} · ST-Link {SN0}",
    "vidpid": "0483:374B",
    "kart_uid": UID0,
    "stlink_sn": SN0,
}


def _kahin(kal_sn, kal_uid, bag_sn, bag_uid) -> str:
    """Sahip kuralı (istem 64 OF1b b), ürün kodundan BAĞIMSIZ."""
    if kal_sn is None and kal_uid is None:
        return "kimliksiz"
    if bag_sn is None and bag_uid is None:
        return "bilinmiyor"
    if kal_uid and bag_uid:
        return "ayni" if kal_uid == bag_uid else "farkli"
    if kal_sn and bag_sn:
        return "ayni" if kal_sn == bag_sn else "farkli"
    return "ayni"


def _pk():
    from pemf_backend.cabin import kabin_kalibrasyon_paketi

    return kabin_kalibrasyon_paketi


class _Port:
    def __init__(self, device, sn=None, vid=0x0483, pid=0x374B):
        self.device, self.serial_number, self.vid, self.pid = device, sn, vid, pid


@pytest.fixture
def kart(monkeypatch, tmp_path):
    """Bağlı kart: GERÇEK çekirdek (satır işleyici + bağlantı durumu) + sahte USB numaralandırması (EN ALT kat)."""
    from pemf_backend.api import api_server
    from pemf_backend.headless_core import SeriBaglantiDurumu
    from serial.tools import list_ports

    from pemf_testkit.ortak import KP_headless_core_satir_ve_yasam_dongusu as kp

    pk = _pk()
    c = kp._cekirdek(kp._Veriyolu(), tmp_path / "cekirdek")
    c._seri_baglanti = SeriBaglantiDurumu()
    c._seri_baglanti.yerlestir(types.SimpleNamespace(port=PORT, is_open=True))
    monkeypatch.setattr(api_server.state, "hardware", types.SimpleNamespace(core=c), raising=False)
    usb = {"sn": None}
    monkeypatch.setattr(list_ports, "comports", lambda: [_Port("COM3", "ONBOARD"), _Port(PORT, usb["sn"])])
    monkeypatch.setattr(pk, "KIMLIK_ONBELLEK_SN", 0.0)
    pk._kimlik_onbellek.clear()

    def tak(sn, uid, *, resetsiz=False):
        """Kartı (yeniden) bağla: ST-Link SN (None = okunamıyor), banner UID (None = v2.6 kartı)."""
        usb["sn"] = sn
        if resetsiz:  # kart resetlenmeden bağlandı → banner yok, el sıkışmanın kimlik sorgusu yanıtlanır
            c._handle_stm_line(ID27.format(uid) if uid else ID27.replace(" uid={}", "").replace("v2.7", "v2.6"))
        else:
            c._handle_stm_line(B27.format(uid) if uid else B26)
        return pk.bagli_kart_kimligi()

    yield types.SimpleNamespace(c=c, tak=tak, usb=usb, kok=tmp_path / "veri")
    pk._kimlik_onbellek.clear()


def _yan_dosya(kok, kart_kimligi, onaylar=()):
    k = kok / "kabin_kalibrasyonu"
    k.mkdir(parents=True, exist_ok=True)
    (k / "kabin_kimligi.json").write_text(
        json.dumps({"surum": 1, "kart": kart_kimligi, "onaylar": [{"kart": o} for o in onaylar]}), encoding="utf-8"
    )


# ── ayrıştırıcı ──────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_banner_ve_kimlik_yanitindan_kart_uid_AYRISTIRILIR_v2_6_ve_bozukta_YOK():
    from pemf_backend.device.stm32_kimlik import banner_ayristir, kimlik_yaniti_ayristir

    assert getattr(banner_ayristir(B27.format(UID0)), "kart_uid", None) == UID0
    assert getattr(kimlik_yaniti_ayristir(ID27.format(UID1)), "kart_uid", None) == UID1
    assert getattr(banner_ayristir(B27.format(UID0.lower())), "kart_uid", None) == UID0, (
        "küçük harf → BÜYÜK (tek biçim)"
    )
    assert getattr(banner_ayristir(B26), "kart_uid", "YOK-ALAN") is None, "2.6 banner'ında kart_uid None olmalı"
    for bozuk in (UID0[:-1], UID0 + "F", UID0[:-1] + "G", ""):
        k = banner_ayristir(B27.format(bozuk))
        assert k is not None and getattr(k, "kart_uid", "YOK-ALAN") is None, f"bozuk uid {bozuk!r} → {k}"
    k = banner_ayristir(B27.replace(" uid=", " xuid=").format(UID0))
    assert k is not None and getattr(k, "kart_uid", "YOK-ALAN") is None, "alan adı sınırı: xuid= UID değildir"


# ── çekirdek: UID YALNIZ bu bağlantıda görüldüyse ────────────────────────────────────────────────────────────────────
def test_KRITIK_cekirdek_UID_yalniz_BU_BAGLANTIDA_goruldu_ise_kopunca_ve_eski_kartta_YOK(kart):
    c = kart.c
    oku = getattr(c, "bagli_kart_uid", lambda: "YOK-ISLEV")
    c._handle_stm_line(B27.format(UID0))
    assert oku() == UID0
    c._handle_stm_line(B26)
    assert oku() is None, "v2.6 banner'ından sonra ESKİ UID kaldı (kart değişti)"
    c._handle_stm_line(ID27.format(UID1))
    assert oku() == UID1, "resetsiz bağlantı: kimlik yanıtındaki UID okunmadı"
    c._set_stm_connected(True)
    c._set_stm_connected(False)
    assert oku() is None, "bağlantı koptu — UID başka karta yapışabilir (bayat)"
    c._handle_stm_line(B27.format(UID0), baglanti_etkin=lambda: False)
    assert oku() is None, "geçersiz bağlantının okuyucusundan gelen satır UID yazdı"
    c._handle_stm_line(B27.format(UID0))
    c._seri_baglanti.yerlestir(None)
    assert oku() is None, "port kapalıyken UID döndü"


def test_kart_kimligi_SN_li_kimlik_KK1_bicimiyle_BIREBIR_UIDli_kimlik_iki_anahtar(kart):
    assert kart.tak(SN0, None) == ESKI_SN, "v2.6 kartın kimliği KK1 biçiminden saptı (eski künyelerle uyum)"
    assert kart.tak(SN0, UID0) == YENI_IKILI
    k = kart.tak(None, UID1)
    assert (
        k is not None and k.get("kart_uid") == UID1 and k.get("stlink_sn") is None and k.get("tur") == "stm32-kart"
    ), k
    assert k.get("deger") == f"UID {UID1}"
    assert kart.tak(None, None) is None


# ── uçtan uca kimlik TABLOSU ─────────────────────────────────────────────────────────────────────────────────────────
KUNYELER = {"kimliksiz": (None, None, None), "eski_SNli": (ESKI_SN, SN0, None), "yeni_ikili": (YENI_IKILI, SN0, UID0)}
BAGLI_SN = {"SN_ayni": SN0, "SN_farkli": SN1, "SN_yok": None}
BAGLI_UID = {"UID_ayni": UID0, "UID_farkli": UID1, "UID_yok": None}
HUCRELER = list(itertools.product(KUNYELER, BAGLI_SN, BAGLI_UID, (False, True)))


@pytest.mark.parametrize("kunye,sn,uid,resetsiz", HUCRELER, ids=["-".join(map(str, h)) for h in HUCRELER])
def test_KRITIK_KIMLIK_TABLOSU_kunye_x_SN_x_UID_uctan_uca(kart, kunye, sn, uid, resetsiz):
    pk = _pk()
    kimlik, kal_sn, kal_uid = KUNYELER[kunye]
    beklenen = _kahin(kal_sn, kal_uid, BAGLI_SN[sn], BAGLI_UID[uid])
    bagli = kart.tak(BAGLI_SN[sn], BAGLI_UID[uid], resetsiz=resetsiz)
    if kimlik is not None:
        _yan_dosya(kart.kok, kimlik)
    d = pk.kimlik_durumu(kart.kok, bagli)
    assert d["durum"] == beklenen, f"yan dosya {kunye} · bağlı {sn}/{uid}: {d['durum']} ≠ {beklenen} (bağlı {bagli})"
    engel = pk.kimlik_engeli(kart.kok)  # bağlı kart VARSAYILAN sağlayıcıdan (çekirdek + USB)
    assert engel == ("kabinKimligiFarkli" if beklenen == "farkli" else None), (kunye, sn, uid, engel)
    if kimlik is None:
        return
    # paket künyesi aynı kuralla (içe aktarma incelemesi; diske yazmaz)
    from pemf_testkit.ortak import KK1_kabin_kalibrasyon_PAKETI_ve_KIMLIK as kk1

    kaynak = kart.kok.parent / "kaynak"
    kk1._tam(kaynak)
    ham, _ = pk.paket_olustur(kaynak, kabin_kimligi=kimlik, uygulama_surumu="1.9.54")
    _k, _d, ozet = pk.incele(kart.kok, ham, bagli)
    assert ozet["kimlik"]["durum"] == beklenen and ozet["onayGerekli"] is (beklenen == "farkli"), ozet["kimlik"]
    assert (ozet["kimlik"]["uyari"] is not None) is (beklenen == "farkli")
    if beklenen == "farkli":  # ekran (`deger`) iki kartı AYIRT eder — uyarı metni aynı iki değeri yan yana gösterir
        assert kimlik["deger"] != bagli["deger"], (kimlik, bagli)


# ── açılış onayı: UID'li onay ST-Link değişse de geçerli; ortak anahtarsız onay SAYILMAZ ─────────────────────────────
def test_KRITIK_onay_UID_ile_eslesir_ST_Link_degisse_de_gecerli(kart):
    pk = _pk()
    _yan_dosya(kart.kok, YENI_IKILI)
    bagli = kart.tak(SN0, UID1)  # aynı ST-Link aparatı BAŞKA karta takılmış → UID farklı
    assert pk.kimlik_durumu(kart.kok, bagli)["durum"] == "farkli"
    _yan_dosya(kart.kok, YENI_IKILI, onaylar=[bagli])
    assert pk.kimlik_engeli(kart.kok) is None
    bagli2 = kart.tak(SN1, UID1)  # aynı (onaylı) karta ST-Link aparatı değişti
    d = pk.kimlik_durumu(kart.kok, bagli2)
    assert d["durum"] == "farkli" and d["onaylandi"] is True, d
    assert pk.kimlik_engeli(kart.kok) is None


def test_KRITIK_onay_ORTAK_ANAHTARSIZ_eslesmez_engel_SURER(kart):
    pk = _pk()
    _yan_dosya(kart.kok, YENI_IKILI, onaylar=[{"tur": "stlink-sn", "deger": SN1, "vidpid": None}])
    bagli = kart.tak(None, UID1)  # SN okunamıyor, UID farklı → farklı; eldeki onay yalnız SN'li (ortak anahtar YOK)
    d = pk.kimlik_durumu(kart.kok, bagli)
    assert d["durum"] == "farkli" and d["onaylandi"] is False, d
    assert pk.kimlik_engeli(kart.kok) == "kabinKimligiFarkli"


# ── dışa aktarma künyesi: DOĞRULANMIŞ aynı kartta iki anahtar birleşir ────────────────────────────────────────────────
@pytest.mark.parametrize(
    "yan,sn,uid,beklenen",
    [
        (ESKI_SN, SN0, UID0, YENI_IKILI),  # eski SN'li yan dosya + aynı SN'li UID'li kart → künye iki anahtarı tutar
        (ESKI_SN, SN1, UID0, ESKI_SN),  # SN farklı → kalibrasyonun kimliği AYNEN (bağlı kart künyeye girmez)
        (ESKI_SN, None, UID0, ESKI_SN),  # ortak anahtar yok → doğrulanmamış bağ KURULMAZ
        (None, SN0, UID0, YENI_IKILI),  # yan dosya yok → bağlı kartın kimliği
        (None, SN0, None, ESKI_SN),  # v2.6 kart → KK1 biçimi
        (
            YENI_IKILI,
            SN1,
            UID0,
            dict(YENI_IKILI),
        ),  # UID aynı, ST-Link değişti → kalibrasyonun kimliği (UID belirleyici)
    ],
)
def test_disa_aktarma_kunyesi_dogrulanmis_ayni_kartta_IKI_ANAHTAR(kart, monkeypatch, yan, sn, uid, beklenen):
    from pemf_testkit.ortak import KK1_kabin_kalibrasyon_PAKETI_ve_KIMLIK as kk1

    pk = _pk()
    kk1._tam(kart.kok)
    if yan is not None:
        _yan_dosya(kart.kok, yan)
    kart.tak(sn, uid)
    monkeypatch.setattr(pk, "_veri_koku", lambda: kart.kok)
    kunye = pk.kalibrasyon_paketi_disa_aktar(pk.DisaAktarGirdisi(), None)["kunye"]
    assert kunye["kabinKimligi"] == beklenen, kunye["kabinKimligi"]


# ── ACİL DURDUR kimliğe SORMAZ ───────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_ACIL_DURDUR_kimlik_FARKLI_ve_engel_VARKEN_kimlige_HIC_sormaz(kart, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as apis
    from pemf_backend.cabin import kabin_kimligi as kk

    pk = _pk()
    _yan_dosya(kart.kok, YENI_IKILI)
    kart.tak(SN1, UID1)
    monkeypatch.setattr(pk, "_veri_koku", lambda: kart.kok)
    assert pk.kimlik_engeli() == "kabinKimligiFarkli", "aparat: engel kurulmalıydı"
    durduran: list = []
    monkeypatch.setattr(apis, "_emergency_stop_all", lambda *a, **k: durduran.append(a) or {"status": "success"})

    def _sorma(*_a, **_k):
        raise AssertionError("ACİL DURDUR yolu kabin kimliğine sordu (Ö.4-Y8)")

    for ad in ("kimlik_engeli", "kimlik_durumu", "bagli_kart_kimligi", "kimlik_oku"):
        monkeypatch.setattr(pk, ad, _sorma)
    for ad in ("karsilastir", "kart_kimligi"):
        monkeypatch.setattr(kk, ad, _sorma)
    r = TestClient(apis.app).post("/api/hardware/emergency_stop")
    assert r.status_code == 200 and durduran == [("manual",)], (r.status_code, r.text[:200], durduran)


# ── saf kollar: biçim doğrulaması · tanınmayan tür · önbellek anahtarı · sağlayıcı hatası ─────────────────────────────
def test_kimlik_BICIM_dogrulamasi_ve_TANINMAYAN_tur_KK1_kurali():
    from pemf_backend.cabin import kabin_kimligi as kk

    assert (
        kk.uid_normal(f" {UID0.lower()} ") == UID0 and kk.uid_normal(UID0[:-1]) is None and kk.uid_normal(None) is None
    )
    assert kk.kimlik_gecerli_mi(YENI_IKILI) and kk.kimlik_gecerli_mi(dict(YENI_IKILI, stlink_sn=None))
    for bozuk in (
        dict(YENI_IKILI, kart_uid=UID0[:-1]),  # UID'li türde UID geçersiz
        dict(YENI_IKILI, kart_uid=None),
        dict(YENI_IKILI, stlink_sn=""),  # SN varsa boş olamaz
        dict(YENI_IKILI, stlink_sn="x" * 129),
        dict(YENI_IKILI, deger="x" * 201),
        dict(ESKI_SN, deger="x" * 129),
    ):
        assert not kk.kimlik_gecerli_mi(bozuk), bozuk
    assert kk.anahtarlar(dict(YENI_IKILI, stlink_sn=None)) == {"kart_uid": UID0}
    yabanci = {"tur": "usb-uid", "deger": "ABC", "vidpid": None}
    assert kk.anahtarlar(yabanci) is None
    assert kk.karsilastir(yabanci, dict(yabanci, deger="abc")) == "ayni"
    assert kk.karsilastir(yabanci, YENI_IKILI) == "farkli" and kk.karsilastir(ESKI_SN, yabanci) == "farkli"
    assert kk.birlestir(yabanci, dict(yabanci, deger="abc")) is yabanci, "tanınmayan türde birleştirilecek anahtar yok"
    assert kk.birlestir(None, None) is None and kk.birlestir(None, {"tur": "x"}) is None
    assert kk.birlestir(None, ESKI_SN) == ESKI_SN


def test_kart_kimligi_UID_varken_SN_YOKSA_uzak_kopru_ve_numaralandirma_hatasi():
    from pemf_backend.cabin import kabin_kimligi as kk

    def patlar():
        raise OSError("SetupAPI")

    for port, comports in (
        ("socket://127.0.0.1:5000", lambda: pytest.fail("uzak köprüde USB numaralandırılmaz")),
        (PORT, patlar),
    ):
        k = kk.kart_kimligi(port, comports, kart_uid=UID0)
        assert k == {
            "tur": "stm32-kart",
            "deger": f"UID {UID0}",
            "vidpid": None,
            "kart_uid": UID0,
            "stlink_sn": None,
        }, k
        assert kk.kart_kimligi(port, comports) is None
    assert kk.kart_kimligi(None, lambda: [], kart_uid=UID0) is None, "port yok → kart bağlı değil (UID bayat olabilir)"
    assert kk.kart_kimligi(PORT, lambda: [_Port(PORT, SN0)], kart_uid="bozuk") == ESKI_SN, "geçersiz UID yok sayılır"


def test_bagli_kart_kimligi_ONBELLEK_anahtari_PORT_ve_UID_saglayici_hatasi(monkeypatch):
    from pemf_backend.api import api_server

    pk = _pk()
    pk._kimlik_onbellek.clear()
    sayim = {"n": 0}

    def portlar():
        sayim["n"] += 1
        return [_Port(PORT, SN0)]

    uid = {"v": None}
    assert pk.bagli_kart_kimligi(lambda: PORT, portlar, lambda: uid["v"]) == ESKI_SN and sayim["n"] == 1
    assert pk.bagli_kart_kimligi(lambda: PORT, portlar, lambda: uid["v"]) == ESKI_SN and sayim["n"] == 1  # önbellek
    uid["v"] = UID0  # aynı port, kart yeniden yakıldı (v2.7) → önbellek KULLANILMAZ
    assert pk.bagli_kart_kimligi(lambda: PORT, portlar, lambda: uid["v"]) == YENI_IKILI and sayim["n"] == 2

    def patlar():
        raise RuntimeError("core öldü")

    monkeypatch.setattr(
        api_server.state,
        "hardware",
        types.SimpleNamespace(core=types.SimpleNamespace(bagli_kart_uid=patlar)),
        raising=False,
    )
    assert pk.bagli_kart_uid() is None
    monkeypatch.setattr(api_server.state, "hardware", None, raising=False)
    assert pk.bagli_kart_uid() is None
    pk._kimlik_onbellek.clear()
