# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KK1 (istem 65, sahip Y323 "kalibrasyon kabine ait") — KABİN KALİBRASYON PAKETİ (dışa / içe aktarma) + KABİN KİMLİĞİ.

SÖZLEŞME: paket TEK zip; kalibrasyon dosyaları BAYT BAYT (sıkıştırmasız) + künye (biçim / sürüm / tarih / uygulama sürümü / kabin kimliği
/ her dosyanın ad + boyut + sha256). İçe aktarma hepsi geçmeden diske YAZMAZ: zip yol güvenliği (üst dizin, mutlak yol, klasör, bağ,
boyut, sayı) → künye → boyut + sha256 (tek bayt) → ürünün BUGÜNKÜ okuyucuları (`kalibrasyon_oku`, `sabit_duzlem.yukle`) — PNG'nin
JPEG'e çevrilmesi (YG2 vakası) REDDEDİLİR. Önce yedek, sonra atomik yazım; yarıda kalırsa ESKİ HÂL. İçe aktarılan dosyalar 1.9.53'ün
okuyucusuyla da okunur (geri uyum). Kimlik dört durumlu {aynı, farklı, bilinmiyor, kimliksiz}; farklıda uyarı + açık onay (denetim izi),
onaysız AI Pro alan sürüşü YOK. Sahte EN ALT katta: veri kökü testin geçici dizini, USB numaralandırması `comports` sahtesi, denetim
izi DB çağrı sınırında kaydedici."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import subprocess
import sys
import types
import zipfile
from pathlib import Path

import cv2
import numpy as np
import pytest
import sabit_duzlem_sahne as sh
from fastapi.testclient import TestClient

KOK = Path(__file__).resolve().parents[1]
ORNEK_ALAN = KOK / "tests" / "veri" / "odak_kalibrasyon_ornek.json"
#: Yayındaki 1.9.53'ün kaynağı (dalga-2'nin `production-hardening`e push'u, 25-11).
YAYIN_1953 = "5509697f"
KART_A = {"tur": "stlink-sn", "deger": "066DFF565251887067064422", "vidpid": "0483:374B"}
KART_B = {"tur": "stlink-sn", "deger": "0670FF485550755187123456", "vidpid": "0483:374B"}


def _pk():
    from servers import kabin_kalibrasyon_paketi

    return kabin_kalibrasyon_paketi


def _sd():
    from ai_hub.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _duzlem_yaz(kok: Path, lens=(26.0, 11.5, 36.5), tohum: int = 7) -> dict:
    """Geçerli düzlem kalibrasyonu + referans kare — ürünün KENDİ yazıcısıyla (`sabit_duzlem.kaydet`)."""
    sd = _sd()
    K, D = sh.ic_parametre()
    R, t = sh.poz()
    kal = {
        "tarih": "2026-11-13T14:45:00",
        "kamera": {
            "indeks": 1,
            "genislik": sh.W,
            "yukseklik": sh.H,
            "kimlik": {"ad": "FHD Camera", "vidpid": "1BCF:2C99"},
        },
        "ic_parametre": {
            "npz": sh.NPZ.name,
            "sha256": sd.dosya_sha256(sh.NPZ),
            "K": np.asarray(K).tolist(),
            "D": np.asarray(D).ravel().tolist(),
        },
        "kabin_ext_cm": list(sh.EXT_CM),
        "duzlem_y_mm": -155.0,
        "R": np.asarray(R).tolist(),
        "t_mm": np.asarray(t).ravel().tolist(),
        "izdusum_hatasi_px": 1.2,
        "konumlar": [],
        "olculen_lens_cm": None if lens is None else {"sol": lens[0], "on": lens[1], "taban": lens[2]},
        "referans": {"sahne_denetimi": True, "oznitelik": 400},
    }
    rng = np.random.default_rng(tohum)
    ref = rng.integers(0, 255, size=(120, 160, 3), dtype=np.uint8)
    return sd.kaydet(kok, kal, referans_bgr=ref)


def _alan_yaz(kok: Path) -> bytes:
    k = kok / "kabin_kalibrasyonu"
    k.mkdir(parents=True, exist_ok=True)
    veri = ORNEK_ALAN.read_bytes()
    (k / "alan_kalibrasyonu.json").write_bytes(veri)
    return veri


def _tam(kok: Path) -> dict[str, bytes]:
    _alan_yaz(kok)
    _duzlem_yaz(kok)
    return _pk().mevcut_dosyalar(kok)


def _zip(girdiler, kunye=None, *, kunye_ham: bytes | None = None) -> bytes:
    """Elle zip: girdiler = [(ad, bayt)] ya da [(ZipInfo, bayt)]; künye verilirse önce o."""
    t = io.BytesIO()
    with zipfile.ZipFile(t, "w", compression=zipfile.ZIP_STORED) as z:
        if kunye_ham is not None:
            z.writestr("kunye.json", kunye_ham)
        elif kunye is not None:
            z.writestr("kunye.json", json.dumps(kunye))
        for ad, v in girdiler:
            z.writestr(ad, v)
    return t.getvalue()


def _kunye(_d: dict[str, bytes], **ek) -> dict:
    pk = _pk()
    k = pk.kunye_olustur(_d, kabin_kimligi=ek.pop("kabin", None), uygulama_surumu="1.9.54", zaman="2026-11-27T01:00:00")
    k.update(ek)
    return k


def _hata(ham: bytes) -> str:
    pk = _pk()
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_coz(ham)
    return e.value.kod


# ── ad / biçim tek kaynak ─────────────────────────────────────────────────────────────────────────────────────────────
def test_dosya_adlari_URUNUN_OKUYUCULARINDAN_ve_klasor_tek():
    from ai_hub.odak import alan

    pk, sd = _pk(), _sd()
    assert pk.dosya_adlari() == (alan.KALIBRASYON_DOSYASI, sd.DOSYA_ADI, sd.REFERANS_ADI)
    assert alan.KALIBRASYON_DIZINI == sd.KLASOR == "kabin_kalibrasyonu"
    assert pk.AZAMI_GIRDI == 8 and pk.AZAMI_DOSYA_BAYT == 16 * 1024 * 1024 and pk.AZAMI_PAKET_BAYT == 32 * 1024 * 1024
    assert pk.paket_dosya_adi("2026-11-27T01:02:03") == "PEMF-kabin-kalibrasyonu-2026-11-27.zip"


# ── dışa aktarma: bayt bayt + künye ──────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_paket_BAYT_BAYT_sikistirmasiz_kunye_ve_GIDIS_DONUS(tmp_path):
    from ai_hub.odak import alan

    pk, sd = _pk(), _sd()
    a, b = tmp_path / "a", tmp_path / "b"
    kaynak = _tam(a)
    assert set(kaynak) == {"alan_kalibrasyonu.json", "duzlem_kalibrasyonu.json", "duzlem_referans.png"}
    ham, kunye = pk.paket_olustur(a, kabin_kimligi=KART_A, uygulama_surumu="1.9.54", zaman="2026-11-27T01:00:00")
    z = zipfile.ZipFile(io.BytesIO(ham))
    assert all(i.compress_type == zipfile.ZIP_STORED for i in z.infolist())
    assert sorted(z.namelist()) == [
        "alan_kalibrasyonu.json",
        "duzlem_kalibrasyonu.json",
        "duzlem_referans.png",
        "kunye.json",
    ]
    for ad, v in kaynak.items():
        assert z.read(ad) == v  # BAYT BAYT
    assert json.loads(z.read("kunye.json")) == kunye
    assert kunye["bicim"] == "pemf-kabin-kalibrasyonu" and kunye["surum"] == 1 and kunye["uygulamaSurumu"] == "1.9.54"
    assert kunye["olusturma"] == "2026-11-27T01:00:00" and kunye["kabinKimligi"] == KART_A
    for g in kunye["dosyalar"]:
        assert g["var"] is True and g["boyut"] == len(kaynak[g["ad"]])
        assert g["sha256"] == hashlib.sha256(kaynak[g["ad"]]).hexdigest() and g["degisiklik"]
    _kunye2, dosyalar, ozet = pk.incele(b, ham, KART_A)
    assert ozet["alan"]["var"] and ozet["alan"]["kimlik"] == alan.kalibrasyon_kimligi(
        json.loads(kaynak["alan_kalibrasyonu.json"])
    )
    assert ozet["duzlem"] == {"var": True, "tarih": "2026-11-13T14:45:00", "kamera": "FHD Camera"}
    assert ozet["kimlik"]["durum"] == "ayni" and ozet["onayGerekli"] is False and ozet["degismeyecek"] == []
    assert [d["mevcutVar"] for d in ozet["dosyalar"]] == [False, False, False]
    assert not any(p.name.startswith(".kk-ice-") for p in b.iterdir())  # geçici kafes silindi, hedefe YAZILMADI
    assert not (b / "kabin_kalibrasyonu").exists()
    sonuc = pk.yaz(b, dosyalar, {"surum": 1, "kart": KART_A, "onaylar": []})
    assert sonuc["yedek"] is None and set(sonuc["yazilan"]) == set(kaynak) | {"kabin_kimligi.json"}
    for ad, v in kaynak.items():
        assert (b / "kabin_kalibrasyonu" / ad).read_bytes() == v
    assert alan.kalibrasyon_oku(b)["surum"] == 2
    kal, hata = sd.yukle(b)
    assert hata is None and kal["tarih"] == "2026-11-13T14:45:00"
    assert pk.kimlik_oku(b)["kart"] == KART_A


def test_olmayan_dosya_pakete_GIRMEZ_kunyede_var_false_ve_bos_kok_reddi(tmp_path):
    pk = _pk()
    _alan_yaz(tmp_path)
    ham, kunye = pk.paket_olustur(tmp_path, kabin_kimligi=None, uygulama_surumu="1.9.54")
    assert zipfile.ZipFile(io.BytesIO(ham)).namelist() == ["kunye.json", "alan_kalibrasyonu.json"]
    assert [(g["ad"], g["var"]) for g in kunye["dosyalar"]] == [
        ("alan_kalibrasyonu.json", True),
        ("duzlem_kalibrasyonu.json", False),
        ("duzlem_referans.png", False),
    ]
    assert kunye["kabinKimligi"] is None and kunye["olusturma"]
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_olustur(tmp_path / "bos", kabin_kimligi=None, uygulama_surumu="x")
    assert e.value.kod == "bos"
    assert pk.kunye_olustur({}, kabin_kimligi={"tur": "x"}, uygulama_surumu=None, zaman="z")["kabinKimligi"] is None


# ── zip güvenliği ────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "ad",
    [
        "../alan_kalibrasyonu.json",
        "/alan_kalibrasyonu.json",
        "C:alan_kalibrasyonu.json",
        "kabin_kalibrasyonu/alan_kalibrasyonu.json",
        "..",
        "alan\\kalibrasyonu.json",
        "alan\x01.json",
    ],
)
def test_KRITIK_zip_YOL_KACISI_mutlak_yol_klasor_REDDEDILIR(ad):
    zi = zipfile.ZipInfo(ad)
    assert _hata(_zip([(zi, b"{}")])) == "yol"


def test_KRITIK_zip_klasor_girdisi_tekrar_eden_ad_SEMBOLIK_BAG_sifreli_girdi_REDDEDILIR():
    assert _hata(_zip([(zipfile.ZipInfo("kunye.json/"), b"")])) == "yol"
    t = io.BytesIO()
    with zipfile.ZipFile(t, "w") as z, pytest.warns(UserWarning):
        z.writestr("alan_kalibrasyonu.json", b"1")
        z.writestr("alan_kalibrasyonu.json", b"2")
    assert _hata(t.getvalue()) == "yol"
    bag = zipfile.ZipInfo("alan_kalibrasyonu.json")
    bag.external_attr = 0o120777 << 16  # S_IFLNK
    assert _hata(_zip([(bag, b"../../Windows/win.ini")])) == "bag"
    sifreli = bytearray(_zip([("alan_kalibrasyonu.json", b"x")]))
    i = sifreli.find(b"PK" + bytes([1, 2]))  # merkezi dizin girdisi: genel amaçlı bayrak +8 → bit 0 = şifreli
    sifreli[i + 8] |= 0x01
    assert _hata(bytes(sifreli)) == "zipDegil"


def test_KRITIK_zip_BOYUT_ve_DOSYA_SAYISI_sinirlari(monkeypatch):
    pk = _pk()
    fazla = [(f"x{i}.json", b"{}") for i in range(pk.AZAMI_GIRDI + 1)]
    assert _hata(_zip(fazla)) == "girdiSayisi"
    assert _hata(_zip([("notlar.txt", b"merhaba")], {})) == "beklenmeyenDosya"
    monkeypatch.setattr(pk, "AZAMI_DOSYA_BAYT", 100)
    assert _hata(_zip([("alan_kalibrasyonu.json", b"x" * 101)])) == "boyut"
    deflate = io.BytesIO()
    with zipfile.ZipFile(deflate, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("alan_kalibrasyonu.json", b"0" * 5000)  # sıkıştırma bombası: küçük paket, büyük açılan girdi
    assert len(deflate.getvalue()) < 400 and _hata(deflate.getvalue()) == "boyut"
    monkeypatch.setattr(pk, "AZAMI_PAKET_BAYT", 50)
    assert _hata(b"P" * 51) == "boyut"


def test_zip_olmayan_bozuk_CRC_ve_kunye_kurallari(tmp_path):
    pk = _pk()
    assert _hata(b"bu bir zip degil") == "zipDegil"
    dosyalar = _tam(tmp_path)
    ham, _k = pk.paket_olustur(tmp_path, kabin_kimligi=None, uygulama_surumu="1.9.54")
    bozuk = bytearray(ham)
    i = bozuk.find(dosyalar["alan_kalibrasyonu.json"][:40])
    bozuk[i + 10] ^= 0x01  # zip içinde TEK BAYT — CRC tutmaz
    assert _hata(bytes(bozuk)) == "bozuk"
    alan = {"alan_kalibrasyonu.json": dosyalar["alan_kalibrasyonu.json"]}
    assert _hata(_zip(list(alan.items()))) == "kunyeYok"
    assert _hata(_zip(list(alan.items()), kunye_ham=b"{bozuk")) == "kunyeBicim"
    assert _hata(_zip(list(alan.items()), kunye_ham=bytes([0xFF, 0xFE]) + b"{}")) == "kunyeBicim"
    assert _hata(_zip(list(alan.items()), _kunye(alan, bicim="baska"))) == "kunyeBicim"
    assert _hata(_zip(list(alan.items()), _kunye(alan, dosyalar="x"))) == "kunyeBicim"
    for s in ("1", True, 0, None):
        assert _hata(_zip(list(alan.items()), _kunye(alan, surum=s))) == "kunyeBicim"
    assert _hata(_zip(list(alan.items()), _kunye(alan, surum=2))) == "kunyeSurum"
    assert _hata(_zip(list(alan.items()), _kunye(alan, kabinKimligi={"tur": "stlink-sn"}))) == "kunyeBicim"
    k = _kunye(alan)
    k["dosyalar"].append({"ad": "alan_kalibrasyonu.json", "var": True})
    assert _hata(_zip(list(alan.items()), k)) == "kunyeBicim"  # aynı ad iki kez
    k = _kunye(alan)
    k["dosyalar"][1] = {"ad": "baska.json", "var": False}
    assert _hata(_zip(list(alan.items()), k)) == "kunyeBicim"
    k = _kunye(alan)
    k["dosyalar"][1] = {"ad": "duzlem_kalibrasyonu.json", "var": "evet"}
    assert _hata(_zip(list(alan.items()), k)) == "kunyeBicim"
    k = _kunye(alan)
    k["dosyalar"][0] = "alan"
    assert _hata(_zip(list(alan.items()), k)) == "kunyeBicim"
    assert _hata(_zip([], _kunye(alan))) == "eksikDosya"
    k = _kunye(alan)
    assert _hata(_zip(list(alan.items()) + [("duzlem_referans.png", b"png")], k)) == "fazlaDosya"  # künyede var: false
    k = _kunye(alan)
    k["dosyalar"] = [k["dosyalar"][0]]
    assert _hata(_zip(list(alan.items()) + [("duzlem_referans.png", b"png")], k)) == "fazlaDosya"  # künyede hiç yok
    assert _hata(_zip([], _kunye({}))) == "bos"


def test_KRITIK_SHA_bozulmasi_TEK_BAYT_ve_boyut_uyusmazligi_REDDEDILIR(tmp_path):
    dosyalar = _tam(tmp_path)
    kunye = _kunye(dosyalar)
    for ad in dosyalar:
        degisik = dict(dosyalar)
        b = bytearray(degisik[ad])
        b[len(b) // 2] ^= 0x20  # TEK bayt; künye eski sha'yı taşır (CRC zip'te yeniden hesaplanır → sha yakalar)
        degisik[ad] = bytes(b)
        assert _hata(_zip(list(degisik.items()), kunye)) == "bozuk", ad
    k = _kunye(dosyalar)
    k["dosyalar"][0]["boyut"] += 1
    assert _hata(_zip(list(dosyalar.items()), k)) == "bozuk"


def _jpeg_baytlari(png: bytes) -> bytes:
    g = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_GRAYSCALE)
    ok, j = cv2.imencode(".jpg", g, [cv2.IMWRITE_JPEG_QUALITY, 90])
    assert ok
    return j.tobytes()


def test_KRITIK_YG2_vakasi_referans_PNG_JPEGe_cevrilmis_REDDEDILIR_iki_yoldan(tmp_path):
    """25-11 LattePanda: aktarımda PNG JPEG'e çevrildi → "bozuk". (a) künye eski: sha yakalar · (b) künye de uyduruldu: ÜRÜNÜN
    okuyucusu (`referans_butunluk`) yakalar · (c) uzantısı da değişmiş: beklenmeyen dosya."""
    pk = _pk()
    dosyalar = _tam(tmp_path / "kaynak")
    jpeg = _jpeg_baytlari(dosyalar["duzlem_referans.png"])
    assert jpeg[:2] == b"\xff\xd8" and jpeg != dosyalar["duzlem_referans.png"]
    degisik = dict(dosyalar, **{"duzlem_referans.png": jpeg})
    assert _hata(_zip(list(degisik.items()), _kunye(dosyalar))) == "bozuk"
    ham = _zip(list(degisik.items()), _kunye(degisik))
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(tmp_path / "hedef", ham, None)
    assert (e.value.kod, e.value.neden) == ("duzlemGecersiz", "referans_butunluk")
    assert not (tmp_path / "hedef" / "kabin_kalibrasyonu").exists()
    adli = {k: v for k, v in dosyalar.items() if k != "duzlem_referans.png"} | {"duzlem_referans.jpg": jpeg}
    assert _hata(_zip(list(adli.items()), _kunye(dosyalar))) == "beklenmeyenDosya"


def test_URUN_OKUYUCULARI_gecersiz_icerigi_REDDEDER_kopya_mantik_yok(tmp_path):
    pk, sd = _pk(), _sd()
    dosyalar = _tam(tmp_path / "kaynak")
    K = json.loads(dosyalar["alan_kalibrasyonu.json"])
    K["esleme_dogrulandi"] = False
    alan_bozuk = dict(dosyalar, **{"alan_kalibrasyonu.json": json.dumps(K).encode()})
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(tmp_path / "h1", _zip(list(alan_bozuk.items()), _kunye(alan_bozuk)), None)
    assert (e.value.kod, e.value.neden) == ("alanGecersiz", "eslemeDogrulanmadi")
    d = json.loads(dosyalar["duzlem_kalibrasyonu.json"])
    d["duzlem_y_mm"] = -100.0  # bütünlük (içeriğin düz sha'sı) tutmaz
    duz = dict(dosyalar, **{"duzlem_kalibrasyonu.json": json.dumps(d).encode()})
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(tmp_path / "h2", _zip(list(duz.items()), _kunye(duz)), None)
    assert (e.value.kod, e.value.neden) == ("duzlemGecersiz", "butunluk")
    yalniz_png = {"duzlem_referans.png": dosyalar["duzlem_referans.png"]}
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(tmp_path / "h3", _zip(list(yalniz_png.items()), _kunye(yalniz_png)), None)
    assert (e.value.kod, e.value.neden) == ("eksikDosya", "duzlem_kalibrasyonu.json")
    # referans adı paketin DIŞINA (hedefin kendi PNG'sine) yönlendirilmiş düzlem: okuyucu okur ama paket REDDEDİLİR
    hedef = tmp_path / "h4"
    _duzlem_yaz(hedef)
    hedef_png = (hedef / "kabin_kalibrasyonu" / "duzlem_referans.png").read_bytes()
    d = json.loads(dosyalar["duzlem_kalibrasyonu.json"])
    d["referans"] = dict(
        d["referans"],
        dosya="../../kabin_kalibrasyonu/duzlem_referans.png",
        sha256=hashlib.sha256(hedef_png).hexdigest(),
    )
    d["butunluk"] = sd.butunluk(d)
    kacak = {"duzlem_kalibrasyonu.json": json.dumps(d).encode()}
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(hedef, _zip(list(kacak.items()), _kunye(kacak)), None)
    assert (e.value.kod, e.value.neden) == ("duzlemGecersiz", "referans_adi")
    dosyalar2 = {"duzlem_kalibrasyonu.json": dosyalar["duzlem_kalibrasyonu.json"]}
    with pytest.raises(pk.PaketHatasi) as e:
        pk.incele(tmp_path / "h5", _zip(list(dosyalar2.items()), _kunye(dosyalar2)), None)
    assert (e.value.kod, e.value.neden) == ("duzlemGecersiz", "referans_yok")


# ── yazım: yedek + atomik + yarıda kesilme ───────────────────────────────────────────────────────────────────────────
def test_KRITIK_ice_aktarma_ONCE_YEDEK_sonra_yazim_pakette_olmayana_dokunmaz(tmp_path):
    pk = _pk()
    eski_kok = tmp_path / "hedef"
    _alan_yaz(eski_kok)
    _duzlem_yaz(eski_kok, lens=(30.0, 10.0, 35.0), tohum=8)
    (eski_kok / "kabin_kalibrasyonu" / "sensor_noktalari.json").write_text("{}", encoding="utf-8")
    eski = pk.mevcut_dosyalar(eski_kok)
    assert set(eski) == {
        "alan_kalibrasyonu.json",
        "duzlem_kalibrasyonu.json",
        "duzlem_referans.png",
        "sensor_noktalari.json",
    }
    kaynak = tmp_path / "kaynak"
    _duzlem_yaz(kaynak)
    yeni = pk.mevcut_dosyalar(kaynak)
    ham, _ = pk.paket_olustur(kaynak, kabin_kimligi=None, uygulama_surumu="1.9.54")
    _k, dosyalar, ozet = pk.incele(eski_kok, ham, None)
    assert ozet["degismeyecek"] == ["alan_kalibrasyonu.json", "sensor_noktalari.json"]  # KK1b: plan da paket üyesi
    assert {d["ad"]: (d["mevcutVar"], d["mevcutAyni"]) for d in ozet["dosyalar"]} == {
        "duzlem_kalibrasyonu.json": (True, False),
        "duzlem_referans.png": (True, False),
    }
    sonuc = pk.yaz(eski_kok, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    yedek = Path(sonuc["yedek"])
    assert yedek.parent == eski_kok / "kabin_kalibrasyonu_yedek"
    assert {p.name: p.read_bytes() for p in yedek.iterdir()} == eski  # yedek = ESKİ baytlar
    k = eski_kok / "kabin_kalibrasyonu"
    assert (k / "alan_kalibrasyonu.json").read_bytes() == eski["alan_kalibrasyonu.json"]  # pakette yok → dokunulmadı
    assert (k / "duzlem_kalibrasyonu.json").read_bytes() == yeni["duzlem_kalibrasyonu.json"]
    assert (k / "sensor_noktalari.json").read_text(encoding="utf-8") == "{}"
    assert not list(k.glob("*.tmp"))
    sonuc2 = pk.yaz(eski_kok, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    assert (
        Path(sonuc2["yedek"]) != yedek and Path(sonuc2["yedek"]).is_dir()
    )  # aynı saniyede ikinci yedek ÜZERİNE yazmaz
    assert "kabin_kimligi.json" in {p.name for p in Path(sonuc2["yedek"]).iterdir()}


def test_KRITIK_YARIDA_KESILEN_yazim_ESKI_HALI_geri_getirir(tmp_path, monkeypatch):
    pk = _pk()
    hedef = tmp_path / "hedef"
    _alan_yaz(hedef)
    eski = pk.mevcut_dosyalar(hedef)
    kaynak = tmp_path / "kaynak"
    yeni = _tam(kaynak)
    K = json.loads(yeni["alan_kalibrasyonu.json"])
    K["kaynak"] = "yeni"
    (kaynak / "kabin_kalibrasyonu" / "alan_kalibrasyonu.json").write_text(json.dumps(K), encoding="utf-8")
    ham, _ = pk.paket_olustur(kaynak, kabin_kimligi=None, uygulama_surumu="1.9.54")
    _k, dosyalar, _o = pk.incele(hedef, ham, None)
    gercek = pk._degistir
    sayac = {"n": 0}

    def kesik(a, b):
        sayac["n"] += 1
        if sayac["n"] == 3:  # alan + düzlem yazıldı, referans yazılırken güç gitti / disk doldu
            raise OSError(28, "No space left on device")
        return gercek(a, b)

    monkeypatch.setattr(pk, "_degistir", kesik)
    with pytest.raises(pk.PaketHatasi) as e:
        pk.yaz(hedef, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    assert e.value.kod == "yazilamadi" and sayac["n"] == 3
    k = hedef / "kabin_kalibrasyonu"
    assert pk.mevcut_dosyalar(hedef) == eski  # alan ESKİ baytlarına döndü, yeni düzlem SİLİNDİ, referans hiç gelmedi
    assert not (k / "kabin_kimligi.json").exists()
    assert not list(k.glob(".*.tmp"))


def test_geri_alma_da_yazamazsa_gunluge_duser_ve_yine_HATA_doner(tmp_path, monkeypatch, caplog):
    pk = _pk()
    hedef = tmp_path / "hedef"
    _alan_yaz(hedef)
    kaynak = tmp_path / "kaynak"
    _alan_yaz(kaynak)
    ham, _ = pk.paket_olustur(kaynak, kabin_kimligi=None, uygulama_surumu="1.9.54")
    _k, dosyalar, _o = pk.incele(hedef, ham, None)
    sayac = {"n": 0}
    gercek = pk._degistir

    def kesik(a, b):
        sayac["n"] += 1
        if sayac["n"] == 2:
            raise OSError("kesildi")
        return gercek(a, b)

    yaz_gercek = Path.write_bytes

    def yazamaz(self, veri):
        if self.parent.name == "kabin_kalibrasyonu":
            raise OSError("salt okunur")
        return yaz_gercek(self, veri)

    monkeypatch.setattr(pk, "_degistir", kesik)
    monkeypatch.setattr(Path, "write_bytes", yazamaz)
    with caplog.at_level("ERROR"), pytest.raises(pk.PaketHatasi) as e:
        pk.yaz(hedef, dosyalar, {"surum": 1, "kart": None, "onaylar": []})
    assert e.value.kod == "yazilamadi"
    assert "geri alınamadı" in caplog.text


def test_yedeklenemezse_HICBIR_SEY_degismez(tmp_path, monkeypatch):
    pk = _pk()
    hedef = tmp_path / "hedef"
    eski = _alan_yaz(hedef)
    (hedef / "kabin_kalibrasyonu_yedek").write_text("dosya — klasör açılamaz", encoding="utf-8")
    with pytest.raises(pk.PaketHatasi) as e:
        pk.yaz(hedef, {"alan_kalibrasyonu.json": b"{}"}, {"surum": 1, "kart": None, "onaylar": []})
    assert e.value.kod == "yedeklenemedi"
    assert (hedef / "kabin_kalibrasyonu" / "alan_kalibrasyonu.json").read_bytes() == eski
    (hedef / "kabin_kalibrasyonu_yedek").unlink()
    sayi = iter(range(100))
    monkeypatch.setattr(pk, "_sha", lambda v: f"farkli-{next(sayi)}")  # yedeğin geri okunuşu tutmaz
    with pytest.raises(pk.PaketHatasi) as e:
        pk.yaz(hedef, {"alan_kalibrasyonu.json": b"{}"}, {"surum": 1, "kart": None, "onaylar": []})
    assert e.value.kod == "yedeklenemedi"
    assert (hedef / "kabin_kalibrasyonu" / "alan_kalibrasyonu.json").read_bytes() == eski


# ── 1.9.53 geri uyumu ────────────────────────────────────────────────────────────────────────────────────────────────
def _yayin_modulu(yol: str, ad: str, paket: str):
    try:
        kaynak = subprocess.run(
            ["git", "-C", str(KOK), "show", f"{YAYIN_1953}:{yol}"], capture_output=True, check=True, timeout=60
        ).stdout.decode("utf-8")
    except (OSError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
        pytest.skip(f"{YAYIN_1953} (1.9.53) geçmişi bu klonda yok (sığ klon)")
    m = types.ModuleType(ad)
    m.__package__ = paket
    m.__file__ = str(KOK / yol)
    sys.modules[ad] = m
    try:
        exec(compile(kaynak, f"{YAYIN_1953}:{yol}", "exec"), m.__dict__)
    finally:
        sys.modules.pop(ad, None)
    return m


def test_KRITIK_GERI_UYUM_ice_aktarilan_dosyalari_YAYINDAKI_1953_okuyucusu_okur(tmp_path):
    pk = _pk()
    kaynak = tmp_path / "kaynak"
    _tam(kaynak)
    ham, _ = pk.paket_olustur(kaynak, kabin_kimligi=KART_A, uygulama_surumu="1.9.54")
    hedef = tmp_path / "hedef"
    _k, dosyalar, _o = pk.incele(hedef, ham, KART_A)
    pk.yaz(hedef, dosyalar, {"surum": 1, "kart": KART_A, "onaylar": []})
    alan53 = _yayin_modulu("ai_hub/odak/alan.py", "ai_hub.odak._alan_1953", "ai_hub.odak")
    sd53 = _yayin_modulu("ai_hub/cv_ortak/sabit_duzlem.py", "ai_hub.cv_ortak._sabit_duzlem_1953", "ai_hub.cv_ortak")
    assert alan53.kalibrasyon_oku(hedef)["esleme_dogrulandi"] is True
    kal, hata = sd53.yukle(hedef)
    assert hata is None and kal is not None and "_referans_gri" in kal
    assert sorted(p.name for p in (hedef / "kabin_kalibrasyonu").iterdir()) == [
        "alan_kalibrasyonu.json",
        "duzlem_kalibrasyonu.json",
        "duzlem_referans.png",
        "kabin_kimligi.json",  # yan dosya — 1.9.53 tanımaz, yok sayar (kalibrasyon dosyalarının biçimi DEĞİŞMEDİ)
    ]


# ── kabin kimliği ────────────────────────────────────────────────────────────────────────────────────────────────────
class _Port:
    def __init__(self, device, sn=None, vid=0x0483, pid=0x374B):
        self.device, self.serial_number, self.vid, self.pid = device, sn, vid, pid


def test_kart_kimligi_ST_LINK_SERI_NO_ve_bilinmiyor_kollari():
    from utils import kabin_kimligi as kk

    portlar = [_Port("COM3", "ONBOARD", 0x0483, 0x5740), _Port("COM10", KART_A["deger"])]
    assert kk.kart_kimligi("com10", lambda: portlar) == KART_A
    assert kk.kart_kimligi("COM3", lambda: portlar)["deger"] == "ONBOARD"
    assert kk.kart_kimligi("COM7", lambda: portlar) is None
    assert kk.kart_kimligi("COM10", lambda: [_Port("COM10", "  ")]) is None
    assert kk.kart_kimligi("COM10", lambda: [_Port("COM10", "x" * 129)]) is None
    assert kk.kart_kimligi("COM10", lambda: [_Port("COM10", "SN1", None, None)]) == {
        "tur": "stlink-sn",
        "deger": "SN1",
        "vidpid": None,
    }
    assert kk.kart_kimligi("socket://127.0.0.1:5000", lambda: portlar) is None
    assert kk.kart_kimligi(None, lambda: portlar) is None and kk.kart_kimligi("", lambda: portlar) is None

    def patlar():
        raise OSError("SetupAPI")

    assert kk.kart_kimligi("COM10", patlar) is None
    from serial.tools import list_ports

    gercek = list_ports.comports
    try:
        list_ports.comports = lambda: [_Port("COM44", "GERCEK-YOL")]
        assert kk.kart_kimligi("COM44")["deger"] == "GERCEK-YOL"  # varsayılan numaralandırıcı yolu
    finally:
        list_ports.comports = gercek


@pytest.mark.parametrize(
    "kal, bagli, beklenen",
    [
        (KART_A, KART_A, "ayni"),
        (KART_A, dict(KART_A, deger=KART_A["deger"].lower(), vidpid=None), "ayni"),
        (KART_A, KART_B, "farkli"),
        (KART_A, dict(KART_A, tur="usb-uid"), "farkli"),
        (KART_A, None, "bilinmiyor"),
        (KART_A, {"tur": "stlink-sn", "deger": ""}, "bilinmiyor"),
        (None, KART_A, "kimliksiz"),
        (None, None, "kimliksiz"),
        ({"tur": "stlink-sn"}, KART_A, "kimliksiz"),
        ({"tur": "stlink-sn", "deger": "x", "vidpid": 5}, KART_A, "kimliksiz"),
        ({"tur": " ", "deger": "x"}, KART_A, "kimliksiz"),
        ("066DFF", KART_A, "kimliksiz"),
    ],
)
def test_KRITIK_kimlik_TABLOSU_ayni_farkli_bilinmiyor_kimliksiz(kal, bagli, beklenen):
    from utils import kabin_kimligi as kk

    assert kk.karsilastir(kal, bagli) == beklenen


def test_kimlik_yan_dosyasi_okuma_ve_ENGEL_kollari(tmp_path, monkeypatch):
    pk = _pk()
    assert pk.kimlik_oku(tmp_path) is None
    sorulan = []
    assert pk.kimlik_engeli(tmp_path, None) is None  # kimliksiz → engel yok, DONANIMA SORULMAZ
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: sorulan.append(1) or KART_B)
    assert pk.kimlik_engeli(tmp_path) is None and sorulan == []
    k = tmp_path / "kabin_kalibrasyonu"
    k.mkdir()
    (k / "kabin_kimligi.json").write_text("[1, 2]", encoding="utf-8")
    assert pk.kimlik_oku(tmp_path) is None
    (k / "kabin_kimligi.json").write_text("{bozuk", encoding="utf-8")
    assert pk.kimlik_oku(tmp_path) is None
    (k / "kabin_kimligi.json").write_text(
        json.dumps({"kart": KART_A, "onaylar": [{"kart": KART_B}, {"kart": "bozuk"}, "x"]}), encoding="utf-8"
    )
    assert pk.kimlik_oku(tmp_path)["onaylar"] == [{"kart": KART_B}]
    assert pk.kimlik_engeli(tmp_path, KART_A) is None
    assert pk.kimlik_engeli(tmp_path, KART_B) is None  # bu kart için ONAY var
    (k / "kabin_kimligi.json").write_text(json.dumps({"kart": KART_A, "onaylar": []}), encoding="utf-8")
    assert pk.kimlik_engeli(tmp_path, KART_B) == "kabinKimligiFarkli"
    assert pk.kimlik_engeli(tmp_path) == "kabinKimligiFarkli" and sorulan == [1]  # bağlı kart varsayılan sağlayıcıdan
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: None)
    assert pk.kimlik_engeli(tmp_path) is None  # kart bağlı değil → bilinmiyor → engel yok
    assert pk.kimlik_durumu(tmp_path, None) == {
        "durum": "bilinmiyor",
        "kalibrasyon": KART_A,
        "bagli": None,
        "onaylandi": False,
    }
    monkeypatch.setattr(pk, "kimlik_durumu", lambda *a: (_ for _ in ()).throw(RuntimeError("x")))
    assert pk.kimlik_engeli(tmp_path, KART_B) is None
    (k / "kabin_kimligi.json").write_text(json.dumps({"kart": {"tur": "x"}}), encoding="utf-8")
    assert pk.kimlik_oku(tmp_path)["kart"] is None


def test_bagli_kart_kimligi_ONBELLEK_ve_port_saglayici(monkeypatch):
    from servers import api_server

    pk = _pk()
    pk._kimlik_onbellek.clear()
    sayim = {"n": 0}

    def portlar():
        sayim["n"] += 1
        return [_Port("COM10", "SN-10"), _Port("COM11", "SN-11")]

    assert pk.bagli_kart_kimligi(lambda: "COM10", portlar)["deger"] == "SN-10"
    assert pk.bagli_kart_kimligi(lambda: "COM10", portlar)["deger"] == "SN-10" and sayim["n"] == 1  # önbellekten
    assert pk.bagli_kart_kimligi(lambda: "COM11", portlar)["deger"] == "SN-11" and sayim["n"] == 2
    assert pk.bagli_kart_kimligi(lambda: None, portlar) is None and sayim["n"] == 2
    monkeypatch.setattr(pk, "KIMLIK_ONBELLEK_SN", 0.0)
    pk.bagli_kart_kimligi(lambda: "COM11", portlar)
    assert sayim["n"] == 3
    core = types.SimpleNamespace(bagli_stm_portu=lambda: "COM10")
    monkeypatch.setattr(api_server.state, "hardware", types.SimpleNamespace(core=core), raising=False)
    assert pk.bagli_kart_portu() == "COM10"
    monkeypatch.setattr(api_server.state, "hardware", None, raising=False)
    assert pk.bagli_kart_portu() is None

    def patlar():
        raise RuntimeError("core öldü")

    monkeypatch.setattr(
        api_server.state,
        "hardware",
        types.SimpleNamespace(core=types.SimpleNamespace(bagli_stm_portu=patlar)),
        raising=False,
    )
    assert pk.bagli_kart_portu() is None
    pk._kimlik_onbellek.clear()


def test_HeadlessCore_bagli_stm_portu_YALNIZ_OKUR():
    from headless_core import HeadlessCore, SeriBaglantiDurumu

    sahte = types.SimpleNamespace()
    assert HeadlessCore.bagli_stm_portu(sahte) is None  # bağlantı nesnesi yok
    sahte._seri_baglanti = SeriBaglantiDurumu()
    assert HeadlessCore.bagli_stm_portu(sahte) is None  # bağlı değil
    conn = types.SimpleNamespace(port="COM10", is_open=True)
    sahte._seri_baglanti.yerlestir(conn)
    assert HeadlessCore.bagli_stm_portu(sahte) == "COM10"
    conn.port = ""
    assert HeadlessCore.bagli_stm_portu(sahte) is None
    conn.port, conn.is_open = "COM10", False
    assert HeadlessCore.bagli_stm_portu(sahte) is None
    assert sahte._seri_baglanti.aktif() is conn  # bağlantıya dokunulmadı


# ── uçlar (gerçek uygulama, TestClient) ──────────────────────────────────────────────────────────────────────────────
@pytest.fixture()
def uc(monkeypatch, tmp_path):
    import servers.ai_pro_hedef as hedef
    import servers.ai_router as air
    import servers.api_server as apis

    pk = _pk()
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    kok = tmp_path / "veri"
    kok.mkdir()
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: kok)
    izler: list = []

    class _DB:
        def record_session_event(self, sid, olay, payload=None, severity="info"):
            izler.append((olay, payload))

    monkeypatch.setattr(apis, "_get_treatment_db", lambda: _DB())
    bagli = {"kart": KART_A}
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: bagli["kart"])
    air._ai_loop_active = False
    yield {"c": TestClient(apis.app), "kok": kok, "izler": izler, "bagli": bagli, "air": air, "tmp": tmp_path}
    air._ai_loop_active = False


def _paket_b64(kok: Path, kabin=KART_A) -> str:
    ham, _ = _pk().paket_olustur(kok, kabin_kimligi=kabin, uygulama_surumu="1.9.54")
    return base64.b64encode(ham).decode("ascii")


def test_uc_DISA_AKTAR_yok_404_ve_base64_paket_ve_kimlik_kaynagi(uc):
    c, kok = uc["c"], uc["kok"]
    r = c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={})
    assert r.status_code == 404 and "Dışa aktarılacak kabin kalibrasyonu yok" in r.json()["detail"]
    kaynak = _tam(kok)
    r = c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["filename"].startswith("PEMF-kabin-kalibrasyonu-") and j["filename"].endswith(".zip")
    z = zipfile.ZipFile(io.BytesIO(base64.b64decode(j["data_b64"])))
    assert {a: z.read(a) for a in kaynak} == kaynak and j["kunye"][
        "kabinKimligi"
    ] == KART_A  # yan dosya yok → bağlı kart
    (kok / "kabin_kalibrasyonu" / "kabin_kimligi.json").write_text(json.dumps({"kart": KART_B}), encoding="utf-8")
    assert c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={}).json()["kunye"]["kabinKimligi"] == KART_B
    uc["bagli"]["kart"] = None
    (kok / "kabin_kalibrasyonu" / "kabin_kimligi.json").unlink()
    assert c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={}).json()["kunye"]["kabinKimligi"] is None
    r = c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={"kaydet": True})
    assert r.status_code == 400  # telefon / LAN istemcisi cihazın masaüstüne yazdıramaz
    assert c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", content=b"x").status_code == 422  # yalnız JSON (D5)


def test_uc_DISA_AKTAR_masaustune_YAZAR_ve_dogrular(uc, monkeypatch):
    import servers.api_server as apis
    import servers.auth as auth
    import servers.seans_alan_kaydi as sak

    c, kok = uc["c"], uc["kok"]
    kaynak = _tam(kok)
    masa = uc["tmp"] / "Masaustu"
    masa.mkdir()
    monkeypatch.setattr(auth, "cihazin_kendisinden_mi", lambda r: True)
    monkeypatch.setattr(sak, "masaustu_dizini", lambda: (masa, "test"))
    r = c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={"kaydet": True})
    assert r.status_code == 200, r.text
    j = r.json()
    assert Path(j["yol"]).parent == masa and j["bayt"] == Path(j["yol"]).stat().st_size and "data_b64" not in j
    z = zipfile.ZipFile(j["yol"])
    assert {a: z.read(a) for a in kaynak} == kaynak

    def patlar(*a, **k):
        raise RuntimeError("masaüstü yok")

    monkeypatch.setattr(apis, "_yedegi_masaustune_yaz", patlar)
    r = c.post("/api/ai/pro/kalibrasyon/paket/disa-aktar", json={"kaydet": True})
    assert r.status_code == 500 and "masaüstüne kaydedilemedi (RuntimeError)" in r.json()["detail"]


def test_uc_INCELE_diske_yazmaz_ve_hata_EYLEM_soyler_iki_dilde(uc):
    c, kok = uc["c"], uc["kok"]
    kaynak = uc["tmp"] / "kaynak"
    _tam(kaynak)
    b64 = _paket_b64(kaynak, kabin=KART_B)
    r = c.post("/api/ai/pro/kalibrasyon/paket/incele", json={"paketB64": b64})
    assert r.status_code == 200, r.text
    oz = r.json()["ozet"]
    assert oz["kimlik"] == {
        "durum": "farkli",
        "paket": KART_B,
        "bagli": KART_A,
        "uyari": "Bu kalibrasyon başka bir kabine ait olabilir — bobin / kart değiştiyse yeniden kalibre edin.",
    }
    assert oz["onayGerekli"] is True and oz["paket"]["uygulamaSurumu"] == "1.9.54"
    assert not (kok / "kabin_kalibrasyonu").exists()
    r = c.post("/api/ai/pro/kalibrasyon/paket/incele", json={"paketB64": "!!bu base64 degil!!"})
    assert r.status_code == 422 and r.json()["detail"]["kod"] == "zipDegil"
    bozuk = bytearray(base64.b64decode(b64))
    bozuk[bozuk.find(b'"esleme_dogrulandi"') + 3] ^= 1  # alan dosyasının içinde TEK bayt → CRC tutmaz
    for dil, metin in (
        ("tr", "kalibrasyonu alınan bilgisayardan yeniden dışa aktarın"),
        ("en", "export again from the computer"),
    ):
        r = c.post(
            "/api/ai/pro/kalibrasyon/paket/incele",
            json={"paketB64": base64.b64encode(bytes(bozuk)).decode()},
            headers={"X-PEMF-Dil": dil},
        )
        assert r.status_code == 422 and metin in r.json()["detail"]["mesaj"], r.text
    r = c.post("/api/ai/pro/kalibrasyon/paket/incele", json={"paketB64": "A" * ((32 * 1024 * 1024 * 4) // 3 + 9)})
    assert r.status_code == 422  # gövde sınırı (pydantic)


def test_KRITIK_uc_ICE_AKTAR_onay_KIMLIK_onayi_yedek_denetim_izi(uc):
    from ai_hub.odak import alan

    c, kok, izler = uc["c"], uc["kok"], uc["izler"]
    _alan_yaz(kok)
    eski = _pk().mevcut_dosyalar(kok)
    kaynak = uc["tmp"] / "kaynak"
    yeni = _tam(kaynak)
    b64 = _paket_b64(kaynak, kabin=KART_B)
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64})
    assert r.status_code == 409 and "onaylanmadı" in r.json()["detail"]["mesaj"] and r.json()["detail"]["ozet"]
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64, "onay": True})
    assert r.status_code == 409 and "uyarıyı açıkça onaylayın" in r.json()["detail"]["mesaj"]
    assert _pk().mevcut_dosyalar(kok) == eski and izler == []  # onaysız HİÇBİR ŞEY yazılmadı
    r = c.post(
        "/api/ai/pro/kalibrasyon/paket/ice-aktar",
        json={"paketB64": b64, "onay": True, "kimlikUyusmazliginiOnayla": True},
    )
    assert r.status_code == 200, r.text
    j = r.json()
    assert (
        _pk().mevcut_dosyalar(kok) == yeni
        and Path(j["yedek"]).joinpath("alan_kalibrasyonu.json").read_bytes() == eski["alan_kalibrasyonu.json"]
    )
    kayit = _pk().kimlik_oku(kok)
    assert (
        kayit["kart"] == KART_B
        and kayit["kaynak"] == "iceAktarim"
        and [o["kart"] for o in kayit["onaylar"]] == [KART_A]
    )
    ((olay, yuk),) = izler
    assert olay == "kabin_kalibrasyonu_ice_aktarildi" and yuk["kimlikUyusmazligiOnaylandi"] is True
    assert yuk["kimlik"] == {"durum": "farkli", "paket": KART_B, "bagli": KART_A} and len(yuk["dosyalar"]) == 3
    d = j["durum"]
    assert d["gecerli"] is True and d["kabinKimligi"]["durum"] == "farkli" and d["kabinKimligi"]["onaylandi"] is True
    assert d["alanKalibrasyonu"]["gecerli"] is True and d["alanKalibrasyonu"]["kimlik"] == alan.kalibrasyon_kimligi(
        alan.kalibrasyon_oku(kok)
    )
    uc["bagli"]["kart"] = KART_B
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64, "onay": True})
    assert r.status_code == 200 and _pk().kimlik_oku(kok)["onaylar"] == []  # aynı kart → ayrı onay İSTENMEZ


def test_uc_ICE_AKTAR_seans_suruyor_kilit_ve_yazim_hatasi(uc, monkeypatch):
    pk = _pk()
    c, kok = uc["c"], uc["kok"]
    kaynak = uc["tmp"] / "kaynak"
    _tam(kaynak)
    b64 = _paket_b64(kaynak)
    uc["air"]._ai_loop_active = True
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64, "onay": True})
    assert r.status_code == 409 and not (kok / "kabin_kalibrasyonu").exists()
    uc["air"]._ai_loop_active = False
    assert pk._ice_aktarma_kilidi.acquire(blocking=False)
    try:
        r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64, "onay": True})
        assert r.status_code == 409 and "içe aktarması sürüyor" in r.json()["detail"]
    finally:
        pk._ice_aktarma_kilidi.release()
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": "QUJD", "onay": True})
    assert r.status_code == 422 and r.json()["detail"]["kod"] == "zipDegil"
    assert pk._ice_aktarma_kilidi.acquire(blocking=False)  # hata yolunda da kilit BIRAKILDI
    pk._ice_aktarma_kilidi.release()
    monkeypatch.setattr(pk, "yaz", lambda *a: (_ for _ in ()).throw(pk.PaketHatasi("yazilamadi", "OSError")))
    r = c.post("/api/ai/pro/kalibrasyon/paket/ice-aktar", json={"paketB64": b64, "onay": True})
    assert r.status_code == 500 and "önceki kalibrasyon yerinde bırakıldı" in r.json()["detail"]["mesaj"]


def test_KRITIK_uc_KIMLIK_ONAYLA_acilista_farkli_kart(uc, monkeypatch):
    pk, sd = _pk(), _sd()
    c, kok, izler = uc["c"], uc["kok"], uc["izler"]
    r = c.post("/api/ai/pro/kalibrasyon/kimlik-onayla", json={})
    assert r.status_code == 409  # kimliksiz → onaylanacak bir şey yok
    _tam(kok)
    (kok / "kabin_kalibrasyonu" / "kabin_kimligi.json").write_text(
        json.dumps({"kart": KART_B, "onaylar": []}), encoding="utf-8"
    )
    d = c.get("/api/ai/pro/kalibrasyon").json()["kabinKimligi"]
    assert d == {
        "durum": "farkli",
        "kalibrasyon": KART_B["deger"],
        "bagli": KART_A["deger"],
        "onaylandi": False,
        "uyari": "Bu kalibrasyon başka bir kabine ait olabilir — bobin / kart değiştiyse yeniden kalibre edin.",
    }
    assert pk.kimlik_engeli(kok) == "kabinKimligiFarkli"
    uc["air"]._ai_loop_active = True
    assert c.post("/api/ai/pro/kalibrasyon/kimlik-onayla", json={}).status_code == 409
    uc["air"]._ai_loop_active = False
    r = c.post("/api/ai/pro/kalibrasyon/kimlik-onayla", json={})
    assert r.status_code == 200, r.text
    assert r.json()["durum"]["kabinKimligi"]["onaylandi"] is True and pk.kimlik_engeli(kok) is None
    assert izler[-1][0] == "kabin_kimligi_uyusmazligi_onaylandi" and izler[-1][1]["bagli"] == KART_A
    assert [o["kaynak"] for o in pk.kimlik_oku(kok)["onaylar"]] == ["acilis"]
    uc["bagli"]["kart"] = {"tur": "stlink-sn", "deger": "UCUNCU"}
    monkeypatch.setattr(sd, "_atomik_yaz", lambda *a: (_ for _ in ()).throw(OSError("disk")))
    r = c.post("/api/ai/pro/kalibrasyon/kimlik-onayla", json={})
    assert r.status_code == 500 and "OSError" in r.json()["detail"]


def test_uc_DURUM_alan_kalibrasyonu_kimlik_ve_LENS_alanlari(uc, monkeypatch):
    pk = _pk()
    c, kok = uc["c"], uc["kok"]
    d = c.get("/api/ai/pro/kalibrasyon").json()
    assert d["gecerli"] is False and d["alanKalibrasyonu"] == {"var": False, "gecerli": False, "hata": "kalibrasyonYok"}
    assert d["kabinKimligi"]["durum"] == "kimliksiz" and d["kabinKimligi"]["bagli"] == KART_A["deger"]
    assert d["kabinKimligi"]["uyari"] is None
    k = kok / "kabin_kalibrasyonu"
    k.mkdir()
    (k / "alan_kalibrasyonu.json").write_text("{bozuk", encoding="utf-8")
    assert c.get("/api/ai/pro/kalibrasyon").json()["alanKalibrasyonu"] == {
        "var": True,
        "gecerli": False,
        "hata": "kalibrasyonBozuk",
    }
    _alan_yaz(kok)
    _duzlem_yaz(kok)
    d = c.get("/api/ai/pro/kalibrasyon").json()
    assert d["olculenLensCm"] == {"sol": 26.0, "on": 11.5, "taban": 36.5} and d["olculenLensTabanCm"] == 36.5
    assert d["alanKalibrasyonu"]["gecerli"] is True and len(d["alanKalibrasyonu"]["kimlik"]) == 16
    _duzlem_yaz(kok, lens=None)
    assert c.get("/api/ai/pro/kalibrasyon").json()["olculenLensCm"] is None
    monkeypatch.setattr(pk, "kimlik_durumu", lambda *a: (_ for _ in ()).throw(RuntimeError("x")))
    assert c.get("/api/ai/pro/kalibrasyon").json()["kabinKimligi"]["durum"] == "bilinmiyor"


def test_KRITIK_ODAK_plani_kimlik_FARKLI_onaysiz_SURMEZ_kalibrasyon_kilidi_ONCE(tmp_path, monkeypatch):
    from servers import ai_pro_hedef as hedef
    from utils import ceviri

    from ai_hub.odak import alan as odak_alan
    from ai_hub.odak import oneri as odak_oneri

    pk = _pk()

    class _Kedi:
        ad = "kedi"

        def son_lokalizasyon_meta(self):
            return {}

        def odak_kedi_girdisi(self):
            return None

    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    konum = {"x_mm": 0.0, "y_mm": 0.0, "z_mm": 0.0}
    # kalibrasyon yok → bugünkü KalibrasyonHatasi yolu AYNEN (kimlik kapısına gelmeden)
    p = hedef.odak_plani(_Kedi(), konum, 0, 0.4)
    assert p["engel"] == "kalibrasyonYok" and p["duty"] == [0.0] * 7
    monkeypatch.setattr(odak_oneri, "alan_modeli", lambda kok, f=None: object())
    k = tmp_path / "kabin_kalibrasyonu"
    k.mkdir()
    (k / "kabin_kimligi.json").write_text(json.dumps({"kart": KART_B, "onaylar": []}), encoding="utf-8")
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: KART_A)
    p = hedef.odak_plani(_Kedi(), konum, 0, 0.4)
    assert p["engel"] == "kabinKimligiFarkli" and p["duty"] == [0.0] * 7 and p["kip"] == "KEDI_TV"
    tr, en = (ceviri.t("ai.pro.odak.engel.kabinKimligiFarkli", dil=d) for d in ("tr", "en"))
    assert "sürülmedi" in tr and "uyarıyı onaylayın" in tr and "not driven" in en and "confirm the warning" in en
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: KART_B)
    assert hedef.odak_plani(_Kedi(), konum, 0, 0.4)["engel"] == "kediGovdeYok"  # aynı kart → kapı geçer, akış sürer
    monkeypatch.setattr(pk, "bagli_kart_kimligi", lambda: None)
    assert hedef.odak_plani(_Kedi(), konum, 0, 0.4)["engel"] == "kediGovdeYok"  # bilinmiyor → engel yok
    assert odak_alan.KALIBRASYON_DOSYASI == "alan_kalibrasyonu.json"


def test_B10_yaniltici_MLX_metni_KALKTI_ice_aktarma_eylemi_iki_dilde():
    from utils import ceviri

    for anahtar in ("ai.pro.odak.engel.kalibrasyonYok", "ai.pro.odak.engel.kalibrasyonBozuk"):
        tr, en = ceviri.t(anahtar, dil="tr"), ceviri.t(anahtar, dil="en")
        # INC-D-60 (Y687): düğmeler Kabin kalibrasyonu › Servis penceresinde — tırnak içi yol TAM (kapı: test_INCB25_paket_yolu_…)
        assert "MLX" not in tr and "tezgâh" not in tr and "› İçe aktar'" in tr and "› Dışa aktar'" in tr, tr
        assert "MLX" not in en and "› Import'" in en and "› Export'" in en, en
    for kod in ("bozuk", "yol", "bag", "boyut", "zipDegil", "kunyeSurum", "duzlemGecersiz", "yazilamadi"):
        for dil in ("tr", "en"):
            m = ceviri.t(f"ai.kalibrasyon.paket.hata.{kod}", dil=dil, neden="X")
            assert m and "ai.kalibrasyon" not in m and " — " in m, (kod, dil, m)


# ── KK1 e: klinik veri yedeği (.pemfbak) kabin kalibrasyonunu KAPSAR ─────────────────────────────────────────────────
PAROLA = "kk1-yedek-kapisi-2026"


@pytest.fixture()
def yedek(monkeypatch, tmp_path):
    from servers import api_server

    pk = _pk()
    kok = {"yol": tmp_path / "a"}
    kok["yol"].mkdir()
    monkeypatch.setattr(pk, "_veri_koku", lambda: kok["yol"])
    monkeypatch.setattr(
        pk, "bagli_kart_kimligi", lambda: (_ for _ in ()).throw(AssertionError("yedekte donanıma SORULMAZ"))
    )
    return {"c": TestClient(api_server.app, client=("127.0.0.1", 51236)), "kok": kok, "tmp": tmp_path}


def _yedek_al(c) -> dict:
    r = c.post("/api/data/export", json={"passphrase": PAROLA})
    assert r.status_code == 200, r.text[:300]
    return r.json()


def _yedek_ac(j) -> dict:
    from utils.data_export import decrypt_bundle

    return decrypt_bundle(base64.b64decode(j["data_b64"]), PAROLA)


def _geri_yukle(c, j) -> dict:
    r = c.post("/api/data/import", json={"passphrase": PAROLA, "blob_b64": j["data_b64"], "confirm": "REPLACE_ALL"})
    assert r.status_code == 200, r.text[:300]
    return r.json()


def test_KRITIK_veri_yedegi_kabin_kalibrasyonunu_KAPSAR_bos_bilgisayara_BAYT_BAYT_geri_yukler(yedek):
    pk = _pk()
    c, kok = yedek["c"], yedek["kok"]
    kaynak = _tam(kok["yol"])
    (kok["yol"] / "kabin_kalibrasyonu" / "kabin_kimligi.json").write_text(
        json.dumps({"kart": KART_A}), encoding="utf-8"
    )
    j = _yedek_al(c)
    assert j["counts"]["kabin_kalibrasyonu"] == 3
    b = _yedek_ac(j)["kabin_kalibrasyonu"]
    assert b["bicim"] == "pemf-kabin-kalibrasyonu" and b["dosyaSayisi"] == 3
    z = zipfile.ZipFile(io.BytesIO(base64.b64decode(b["paketB64"])))
    assert {a: z.read(a) for a in kaynak} == kaynak and json.loads(z.read("kunye.json"))["kabinKimligi"] == KART_A
    kok["yol"] = yedek["tmp"] / "yeni-bilgisayar"
    kok["yol"].mkdir()
    g = _geri_yukle(c, j)
    assert g["kabinKalibrasyonu"] == "yuklendi"
    assert "Yedekteki kabin kalibrasyonu da yüklendi" in g["uyari"]
    assert pk.mevcut_dosyalar(kok["yol"]) == kaynak
    kayit = pk.kimlik_oku(kok["yol"])
    assert kayit["kart"] == KART_A and kayit["kaynak"] == "veriYedegi" and kayit["onaylar"] == []
    # ikinci geri yükleme: bu bilgisayarda artık kalibrasyon VAR → DOKUNULMAZ (başka kabininkini sessizce ezmez)
    (kok["yol"] / "kabin_kalibrasyonu" / "alan_kalibrasyonu.json").write_bytes(b'{"yerel": true}')
    g = _geri_yukle(c, j)
    assert (
        g["kabinKalibrasyonu"] == "atlandi" and "'Kabin kalibrasyonu › Servis › İçe aktar'" in g["uyari"]
    )  # INC-B-25 XS-2: paket Servis penceresinde
    assert (kok["yol"] / "kabin_kalibrasyonu" / "alan_kalibrasyonu.json").read_bytes() == b'{"yerel": true}'


def test_kalibrasyonsuz_yedek_BUGUNKUYLE_BIREBIR_ve_hata_kollari_yedegi_DURDURMAZ(yedek, monkeypatch):
    import utils.data_export as de

    pk = _pk()
    c = yedek["c"]
    j = _yedek_al(c)
    assert j["counts"]["kabin_kalibrasyonu"] == 0 and "kabin_kalibrasyonu" not in _yedek_ac(j)
    g = _geri_yukle(c, j)
    assert g["kabinKalibrasyonu"] == "yok" and "kabin" not in (g["uyari"] or "")
    _tam(yedek["kok"]["yol"])
    monkeypatch.setattr(pk, "yedek_bolumu", lambda kok: (_ for _ in ()).throw(OSError("disk")))
    j = _yedek_al(c)  # kalibrasyon okunamadı → hasta yedeği YİNE alınır
    assert "kabin_kalibrasyonu" not in _yedek_ac(j)
    monkeypatch.setattr(pk, "yedekten_yukle", lambda *a: (_ for _ in ()).throw(RuntimeError("x")))
    assert _geri_yukle(c, j)["kabinKalibrasyonu"] == "hata"
    monkeypatch.undo()
    monkeypatch.setattr(pk, "_veri_koku", lambda: yedek["kok"]["yol"])
    gercek = de.decrypt_bundle

    def eksik(blob, parola):
        d = gercek(blob, parola)
        d.pop("kabin_kalibrasyonu", None)
        return d

    monkeypatch.setattr(de, "decrypt_bundle", eksik)
    r = c.post("/api/data/export", json={"passphrase": PAROLA})
    assert r.status_code == 500  # gidiş-dönüş doğrulaması kabin bölümünü de denetler


def test_yedekten_yukle_GECERSIZ_bolum_eylem_metni_ve_yok_kollari(tmp_path):
    pk = _pk()
    assert pk.yedekten_yukle(tmp_path, None) == {"durum": "yok", "mesaj": None}
    assert pk.yedekten_yukle(tmp_path, {"paketB64": 5})["durum"] == "yok"
    assert pk.yedek_bolumu(tmp_path) is None
    s = pk.yedekten_yukle(tmp_path, {"paketB64": "!!bozuk!!"})
    assert s["durum"] == "gecersiz" and s["mesaj"].startswith("Yedekteki kabin kalibrasyonu yüklenmedi: Seçilen dosya")
    kaynak = tmp_path / "k"
    dosyalar = _tam(kaynak)
    bozuk = dict(dosyalar)
    bozuk["duzlem_referans.png"] = _jpeg_baytlari(dosyalar["duzlem_referans.png"])
    b64 = base64.b64encode(_zip(list(bozuk.items()), _kunye(bozuk))).decode()
    s = pk.yedekten_yukle(tmp_path / "h", {"paketB64": b64})
    assert s["durum"] == "gecersiz" and "referans_butunluk" in s["mesaj"]
    assert not (tmp_path / "h" / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").exists()


@pytest.mark.parametrize(
    ("dil", "neden"),
    [
        ("tr", "dosya yarım kalmış ya da zip yapısı bozuk"),
        ("en", "the file is incomplete or its zip structure is damaged"),
    ],
)
def test_R241_KIRPIK_paket_reddi_NEDENI_soyler_bos_tire_YOK(uc, dil, neden):
    """İstem 110 R1 (tezgâh 09-12 KI2 `KI2-BOZUK-kirpik.zip`): kırpık paketin reddinde neden alanı "(—)" BOŞ kalıyordu (zip okunamayınca
    `PaketHatasi("zipDegil")` ayrıntısızdı). Artık neden katalogdan, seçili dilde; base64 bozuksa ayrı neden."""
    c = uc["c"]
    kaynak = uc["tmp"] / "kaynak"
    _tam(kaynak)
    ham = base64.b64decode(_paket_b64(kaynak))
    kirpik = base64.b64encode(ham[: len(ham) // 2]).decode()
    r = c.post("/api/ai/pro/kalibrasyon/paket/incele", json={"paketB64": kirpik}, headers={"X-PEMF-Dil": dil})
    assert r.status_code == 422 and r.json()["detail"]["kod"] == "zipDegil", r.text
    mesaj = r.json()["detail"]["mesaj"]
    assert f"({neden})" in mesaj and "(—)" not in mesaj, mesaj
    r = c.post(
        "/api/ai/pro/kalibrasyon/paket/incele", json={"paketB64": "!!bu base64 degil!!"}, headers={"X-PEMF-Dil": dil}
    )
    assert r.status_code == 422 and "(—)" not in r.json()["detail"]["mesaj"], r.text


def test_R241_KARSIT_ayrintili_ret_nedeni_AYNEN_ve_neden_yoksa_tire(tmp_path):
    pk = _pk()
    e = pk.PaketHatasi("yol", "../x.json")
    assert pk._neden_metni(e) == "../x.json"
    assert pk._neden_metni(pk.PaketHatasi("boyut")) == "—"
