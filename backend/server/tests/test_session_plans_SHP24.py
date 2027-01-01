# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-24 (Y554 / Y557 · R243 E:G7a) — seans şablonları ucu `/api/seans-sablonlari` (`api/session_plan_router.py`).

SÖZLEŞME (SURUM-243 SHP-24 + istem 134 taslağı `sablon-shp24`):
  - Kullanıcı Kontrol'deki ayarını KENDİ verdiği adla kaydeder, listeler, yeniden adlandırır / günceller, siler, tek dokunuşla YÜKLER.
  - YÜKLEME ≠ BAŞLATMA: `/yukle` yalnız değerleri döndürür + kullanım sayacını artırır; karta / seansa / donanıma DOKUNMAZ (karta
    yazan şablon ucu YOK — modül sürüş / seans / donanım modülünü içe almaz).
  - ŞABLONDA HASTA ALANI YOK: hasta / sahip / hedef hastalık / not / kip / operatör alanı gönderilirse 422; diske yalnız ayar
    alanları yazılır. Hazır tedavi / tıbbi ad bizden gelmez: sunucu hiçbir hazır şablon üretmez (boş başlar).
  - Frekans / duty SINIRLANMAZ (sahip kararı 2026-09-08 — `therapyLimits.ts`); yalnız sonlu sayı (NaN / ∞ 422).
  - Bozuk dosya SİLİNMEZ (yanına ayrılır), liste boş başlar; yazılamazsa 503; LAN'dan eşleştirmesiz 401 (kimlik muafiyeti YOK).
  - Gövdesiz `/yukle` basit (ön-uçuşsuz) POST'u REDDEDER (415, D5 envanteri).
Diske yazım `tmp_path` altında (ürün veri kökü ASLA): `get_app_data_directory` yamalanır.
"""

from __future__ import annotations

import ast
import json
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

KOK = "/api/seans-sablonlari"
_DOSYA_ADI = "seans_sablonlari.json"


def _ayar(**k):
    a = {
        "frequency": 15.0,
        "duty": 50.0,
        "phase": 0.0,
        "duration_minutes": 20,
        "coil_ids": [1, 2, 3, 4, 5, 6, 7],
        "bobin_parametreleri": [],
        "unipolar": [False] * 7,
        "baslatma_turu": "toplu",
    }
    a.update(k)
    return a


@pytest.fixture()
def ortam(tmp_path, monkeypatch):
    from pemf_backend.api import session_plan_router as m

    veri = (
        tmp_path / "veri"
    )  # conftest tmp_path'e kendi yalıtım dizinlerini koyar — şablon dosyası ayrı dizinde sayılır
    veri.mkdir()
    monkeypatch.setattr(m, "get_app_data_directory", lambda: veri)
    from pemf_backend.api import api_server

    # Sunucu çöküşü 500 yanıtı olarak görülsün (istisna testten fırlamasın — durum kodu assert'iyle ölçülür)
    c = TestClient(api_server.app, client=("127.0.0.1", 51290), raise_server_exceptions=False)
    return c, veri, m


# INC-E-4: örnek adlar hayvan / hasta adı İÇERMEZ (güvence alan düzeyinde; `ad` serbest metin — belge ve arayüz bunu söyler).
def _kaydet(c, ad="Diz — 15 Hz", **ayar):
    r = c.post(KOK, json={"ad": ad, "ayar": _ayar(**ayar)})
    assert r.status_code == 201, r.text
    return r.json()["sablon"]


def _liste(c):
    r = c.get(KOK)
    assert r.status_code == 200, f"liste ucu {r.status_code}: {r.text[:200]}"
    return r.json()["sablonlar"]


def _disk(tmp_path):
    return json.loads((tmp_path / _DOSYA_ADI).read_text(encoding="utf-8"))


# ── kaydet → listele → yükle ────────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_SHP24_kaydet_listele_YUKLE_degerler_aynen_doner(ortam):
    c, tmp_path, _ = ortam
    bos = c.get(KOK)
    assert bos.status_code == 200 and bos.json()["sablonlar"] == [], (
        "sunucu hazır şablon ÜRETMEMELİ (tıbbi ad bizden gelmez)"
    )
    assert bos.json()["azami"] == 50
    s = _kaydet(
        c,
        ad="  Diz — 15 Hz  ",
        bobin_parametreleri=[{"coil_id": 2, "frequency": 8, "duty": 30, "phase": 90, "duration_minutes": 10}],
    )
    assert s["ad"] == "Diz — 15 Hz", "ad kırpılmadı"
    assert len(s["kimlik"]) == 12 and int(s["kimlik"], 16) >= 0
    assert s["kullanim_sayisi"] == 0 and s["son_kullanim"] is None and s["olusturma"].endswith("+00:00")
    beklenen = _ayar(
        bobin_parametreleri=[{"coil_id": 2, "frequency": 8.0, "duty": 30.0, "phase": 90.0, "duration_minutes": 10}]
    )
    assert s["ayar"] == beklenen
    liste = _liste(c)
    assert [x["kimlik"] for x in liste] == [s["kimlik"]] and liste[0]["ayar"] == beklenen
    y = c.post(f"{KOK}/{s['kimlik']}/yukle", json={})
    assert y.status_code == 200, y.text
    ys = y.json()["sablon"]
    assert ys["ayar"] == beklenen and ys["kullanim_sayisi"] == 1 and ys["son_kullanim"].endswith("+00:00")
    y2 = c.post(f"{KOK}/{s['kimlik']}/yukle", json={}).json()["sablon"]
    assert y2["kullanim_sayisi"] == 2, "kullanım sayacı her yüklemede artmalı"
    d = _disk(tmp_path)
    assert d["surum"] == 1 and d["sablonlar"][0]["kullanim_sayisi"] == 2, "sayaç diske yazılmadı"


@pytest.mark.parametrize("alan", ["frequency", "duty"])
@pytest.mark.parametrize("deger", [-1.0, 0.0, 0.01, 0.5, 99.5, 100.0, 150.0, 1e6])
def test_KRITIK_INCE5_frekans_duty_seans_baslatmayla_ESLIK_iki_ucta_da_sinir_YOK(ortam, alan, deger):
    """G7a-4: sahip kuralı testi yalnız ÜST ucu (5000 Hz / %99,5) ölçüyordu → alt sınırın (eski 1–100 Hz / 1–50 % klempinin alt yarısı)
    ya da yüksek bir üst sınırın geri eklenmesi kaçıyordu. Eşlik: `/api/session/start` gövdesinin (`SessionStartPayload`) kabul ettiği
    değeri şablon da kabul eder (ve tersi) — bobin satırı (`BobinParametresi`) dahil."""
    from pemf_backend.api.api_server import BobinParametresi, SessionStartPayload
    from pydantic import ValidationError

    c, _, _ = ortam
    try:
        SessionStartPayload.model_validate({alan: deger})
        BobinParametresi.model_validate({"coil_id": 1, "frequency": 10.0, "duty": 10.0, alan: deger})
        seans_kabul = True
    except ValidationError:
        seans_kabul = False
    satir = {"coil_id": 1, "frequency": 10.0, "duty": 10.0, alan: deger}
    r = c.post(KOK, json={"ad": f"{alan} {deger}", "ayar": _ayar(**{alan: deger}, bobin_parametreleri=[satir])})
    assert (r.status_code == 201) == seans_kabul, (alan, deger, r.status_code, seans_kabul)
    assert seans_kabul, "sahip kararı: frekans / duty SINIRLANMAZ (seans başlatmada sınır geri gelmiş)"


def test_KRITIK_SHP24_frekans_duty_SINIRLANMAZ_sahip_karari(ortam):
    """Sahip kararı 2026-09-08: frekans / duty arayüzde ve sunucuda SINIRLANMAZ — şablon ucu sınır GERİ EKLEMEZ."""
    c, _, _ = ortam
    s = _kaydet(c, ad="uç değer", frequency=5000.0, duty=99.5, phase=359.0, duration_minutes=600)
    assert (s["ayar"]["frequency"], s["ayar"]["duty"], s["ayar"]["duration_minutes"]) == (5000.0, 99.5, 600)


def test_SHP24_liste_SON_KULLANILAN_once_sonra_yeni_olusturulan(ortam, monkeypatch):
    c, tmp_path, m = ortam
    saat = iter(f"2026-12-22T10:00:0{i}+00:00" for i in range(9))
    monkeypatch.setattr(m, "_simdi", lambda: next(saat))
    a = _kaydet(c, ad="a")
    b = _kaydet(c, ad="b")
    _kaydet(c, ad="d")
    assert [x["ad"] for x in _liste(c)] == ["d", "b", "a"], "kullanılmamışlar yeni oluşturulan önce"
    c.post(f"{KOK}/{a['kimlik']}/yukle", json={})
    c.post(f"{KOK}/{b['kimlik']}/yukle", json={})
    liste = _liste(c)
    assert [x["ad"] for x in liste] == ["b", "a", "d"], "son kullanılan EN ÜSTTE olmalı"
    # INC-E-5 (G7a-2): sayaç SUNUCUDAKİ güncel durumdan ölçülür (eskiden oluşturma yanıtının 0'ı — totoloji): yalnız yüklenen artar.
    assert {x["ad"]: x["kullanim_sayisi"] for x in liste} == {"a": 1, "b": 1, "d": 0}
    assert {x["ad"]: x["kullanim_sayisi"] for x in _disk(tmp_path)["sablonlar"]} == {"a": 1, "b": 1, "d": 0}


def test_KRITIK_INCE5_ayni_ANDA_olusturma_ve_yukleme_sirayi_BOZMAZ(ortam, monkeypatch):
    """G7a-6: saat çözünürlüğünde EŞİT damga (aynı saniye / aynı saat tıkı) → eskiden dosya sırası (ESKİ öne) kazanıyordu."""
    c, _, m = ortam
    monkeypatch.setattr(m, "_simdi", lambda: "2026-12-22T10:00:00+00:00")  # duran saat
    a = _kaydet(c, ad="a")
    b = _kaydet(c, ad="b")
    _kaydet(c, ad="d")
    assert [x["ad"] for x in _liste(c)] == ["d", "b", "a"], "aynı anda oluşturulanlarda YENİ olan önce olmalı"
    c.post(f"{KOK}/{b['kimlik']}/yukle", json={})
    c.post(f"{KOK}/{a['kimlik']}/yukle", json={})
    assert [x["ad"] for x in _liste(c)] == ["a", "b", "d"], "aynı anda yüklenenlerde SON yüklenen önce olmalı"


@pytest.mark.parametrize(
    ("deger", "beklenen"),
    [
        (None, "2026-12-22T10:00:00.000000+00:00"),
        ("bozuk", "2026-12-22T10:00:00.000000+00:00"),
        ("2026-12-22T10:00:00", "2026-12-22T10:00:00.000001+00:00"),
    ],
    ids=["yok", "bicimsiz", "saat_dilimsiz_esit"],
)
def test_INCE5_sonraki_an_bicimsiz_ve_saat_dilimsiz_damgada_DUSMEZ(ortam, monkeypatch, deger, beklenen):
    _, _, m = ortam
    monkeypatch.setattr(m, "_simdi", lambda: "2026-12-22T10:00:00+00:00")
    kayit = type("K", (), {"son_kullanim": deger})()
    assert m._sonraki_an([kayit], "son_kullanim") == beklenen


# ── hasta verisi taşımaz ────────────────────────────────────────────────────────────────────────────────────────────

_HASTA_ALANLARI = (
    "patient_id",
    "patient_name",
    "hasta",
    "owner_name",
    "target_condition",
    "notes",
    "mode",
    "operator_email",
    "intensity",
)


@pytest.mark.parametrize("alan", _HASTA_ALANLARI)
@pytest.mark.parametrize("yer", ["ust", "ayar"])
def test_KRITIK_SHP24_sablon_HASTA_VERISI_TASIMAZ_422_ve_diske_YAZILMAZ(ortam, alan, yer):
    c, tmp_path, _ = ortam
    govde = {"ad": "x", "ayar": _ayar()}
    (govde if yer == "ust" else govde["ayar"])[alan] = "Pamuk" if alan != "intensity" else 1.0
    r = c.post(KOK, json=govde)
    assert r.status_code == 422, f"{alan} ({yer}) kabul edildi: {r.text}"
    assert not (tmp_path / _DOSYA_ADI).exists(), "reddedilen istek diske yazdı"


@pytest.mark.parametrize("alan", ["patient_id", "target_condition"])
def test_KRITIK_SHP24_bobin_satirinda_ve_guncellemede_de_HASTA_VERISI_YOK(ortam, alan):
    c, _, _ = ortam
    r = c.post(
        KOK,
        json={"ad": "x", "ayar": _ayar(bobin_parametreleri=[{"coil_id": 1, "frequency": 1, "duty": 1, alan: "Pamuk"}])},
    )
    assert r.status_code == 422, r.text
    s = _kaydet(c, ad="y")
    assert c.put(f"{KOK}/{s['kimlik']}", json={"ad": "z", alan: "Pamuk"}).status_code == 422


def test_KRITIK_SHP24_diske_YALNIZ_ayar_alanlari_yazilir(ortam):
    c, tmp_path, m = ortam
    _kaydet(c, ad="a")
    kayit = _disk(tmp_path)["sablonlar"][0]
    assert set(kayit) == {"kimlik", "ad", "ayar", "olusturma", "son_kullanim", "kullanim_sayisi"}
    assert set(kayit["ayar"]) == {
        "frequency",
        "duty",
        "phase",
        "duration_minutes",
        "coil_ids",
        "bobin_parametreleri",
        "unipolar",
        "baslatma_turu",
    }
    metin = (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8")
    for yasak in ("patient", "hasta", "owner", "target_condition", "notes", "operator"):
        assert yasak not in metin, f"diskte '{yasak}' geçiyor"


def test_KRITIK_SHP24_elle_eklenmis_hasta_alani_DISKTEN_okunmaz_ve_yeniden_yazilmaz(ortam):
    """Dosyaya dışarıdan hasta alanı girse bile (elle düzenleme / eski sürüm) yanıta ve sonraki yazıma GEÇMEZ."""
    c, tmp_path, _ = ortam
    s = _kaydet(c, ad="a", bobin_parametreleri=[{"coil_id": 3, "frequency": 5, "duty": 10}])
    d = _disk(tmp_path)
    d["sablonlar"][0]["patient_name"] = "Pamuk"
    d["sablonlar"][0]["ayar"]["patient_id"] = "42"
    d["sablonlar"][0]["ayar"]["bobin_parametreleri"][0]["owner_name"] = "Pamuk"
    (tmp_path / _DOSYA_ADI).write_text(json.dumps(d), encoding="utf-8")
    g = _liste(c)
    assert [x["kimlik"] for x in g] == [s["kimlik"]] and "patient_name" not in g[0] and "patient_id" not in g[0]["ayar"]
    assert g[0]["ayar"] == s["ayar"], "bilinmeyen alan ayıklanmalı, değerler AYNEN kalmalı"
    c.post(f"{KOK}/{s['kimlik']}/yukle", json={})
    assert "Pamuk" not in (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8") and '"42"' not in (
        tmp_path / _DOSYA_ADI
    ).read_text(encoding="utf-8")


# ── yükleme ≠ başlatma ──────────────────────────────────────────────────────────────────────────────────────────────


class _Kaydedici:
    """Herhangi bir öznitelik erişimini kaydeder (donanım / seans nesnesi yerine)."""

    def __init__(self):
        object.__setattr__(self, "erisim", [])

    def __getattr__(self, ad):
        self.erisim.append(ad)
        return lambda *a, **k: None

    def __setattr__(self, ad, deger):
        self.erisim.append(f"set:{ad}")


def test_KRITIK_SHP24_YUKLEME_BASLATMAZ_karta_ve_seansa_DOKUNMAZ(ortam, monkeypatch):
    c, _, _ = ortam
    from pemf_backend.api import api_server

    kayit = _Kaydedici()
    monkeypatch.setattr(api_server.state, "hardware", kayit)
    once = dict(api_server._active_session)
    s = _kaydet(c, ad="a")
    r = c.post(f"{KOK}/{s['kimlik']}/yukle", json={})
    assert r.status_code == 200
    c.put(f"{KOK}/{s['kimlik']}", json={"ad": "b"})
    c.delete(f"{KOK}/{s['kimlik']}")
    assert kayit.erisim == [], f"şablon ucu donanıma dokundu: {kayit.erisim}"
    assert dict(api_server._active_session) == once, "şablon ucu seans durumunu değiştirdi"
    assert set(r.json()) == {"sablon"}, "yükleme yanıtı seans / sürüş alanı taşımamalı"


def test_KRITIK_SHP24_router_SURUS_SEANS_DONANIM_modulu_ICE_ALMAZ_ve_YALNIZ_kendi_kokunde():
    """Karta yazan şablon ucu YOK: modül sürüş / seans / donanım katmanını içe almaz; bütün yolları `/api/seans-sablonlari` altında."""
    from pemf_backend.api import session_plan_router as m

    agac = ast.parse(Path(m.__file__).read_text(encoding="utf-8"))
    alinan = set()
    for d in ast.walk(agac):
        if isinstance(d, ast.Import):
            alinan |= {a.name for a in d.names}
        elif isinstance(d, ast.ImportFrom):
            alinan.add(d.module or "")
    # INC-E-5 (G7a-3): YASAK listesi (alt dize) `pemf_backend.api.module_router` gibi bobin süren yolu kaçırıyordu → İZİN listesi: yalnız standart
    # kitaplık + çerçeve + veri kökü. Yeni içe alma bilinçli olarak buraya eklenir (incelemede görünür).
    izinli = {
        "__future__",
        "json",
        "logging",
        "os",
        "secrets",
        "shutil",
        "pemf_backend.common.temp_files",  # yaprak: geçici dosya adı ve yer değiştirme
        "threading",
        "time",  # DS-14: bir anlık dosya kilidinde kısa yeniden deneme
        "unicodedata",
        "datetime",
        "typing",
        "fastapi",
        "pydantic",
        "pemf_backend.common.path_utils",
    }
    sizan = sorted(alinan - izinli)
    assert not sizan, (
        f"şablon modülü izin listesi dışında modül içe alıyor (sürüş / seans / donanım yolu olabilir): {sizan}"
    )
    dinamik = sorted(
        {
            d.id
            for d in ast.walk(agac)
            if isinstance(d, ast.Name) and d.id in {"__import__", "importlib", "exec", "eval"}
        }
        | {d.attr for d in ast.walk(agac) if isinstance(d, ast.Attribute) and d.attr in {"import_module", "__import__"}}
    )
    assert not dinamik, f"şablon modülü dinamik içe alma / kod çalıştırma kullanıyor (izin listesini atlar): {dinamik}"
    yollar = {(r.path, ",".join(sorted(r.methods))) for r in m.router.routes}
    assert yollar == {
        (KOK, "GET"),
        (KOK, "POST"),
        (KOK + "/{kimlik}", "PUT"),
        (KOK + "/{kimlik}", "DELETE"),
        (KOK + "/{kimlik}/yukle", "POST"),
    }, yollar


def test_KRITIK_SHP24_api_server_routeri_BAGLAR_ve_LAN_eslesmesiz_401(monkeypatch):
    from pemf_backend.api import api_server

    yollar = {getattr(r, "path", "") for r in api_server.app.routes}
    assert KOK in yollar and KOK + "/{kimlik}/yukle" in yollar, "include_router satırı yok"
    import pemf_backend.security.auth as auth

    monkeypatch.setattr(auth, "_require", True)  # üretim profili (PEMF_REQUIRE_AUTH=1)
    anahtar = {"gecerli": False}
    monkeypatch.setattr(auth, "check_token", lambda verilen: anahtar["gecerli"])
    lan = TestClient(api_server.app, client=("192.168.1.50", 50123))
    assert lan.get(KOK).status_code == 401, "şablon ucu kimlik muafiyetine düştü"
    assert lan.post(f"{KOK}/0123456789ab/yukle", json={}).status_code == 401
    anahtar["gecerli"] = True  # KARŞIT: eşleştirilmiş cihaz geçer — 401 kimlik katmanından
    assert lan.get(KOK).status_code == 200


def test_KRITIK_SHP24_yukle_GOVDESIZ_basit_POSTu_REDDEDER_415(ortam):
    c, _, _ = ortam
    s = _kaydet(c, ad="a")
    r = c.post(f"{KOK}/{s['kimlik']}/yukle")
    assert r.status_code == 415 and r.json()["detail"] == {"kod": "jsonGerekli", "alan": ""}, r.text
    r2 = c.post(f"{KOK}/{s['kimlik']}/yukle", content=b"{}", headers={"Content-Type": "text/plain"})
    assert r2.status_code == 415
    assert (
        c.post(
            f"{KOK}/{s['kimlik']}/yukle", content=b"{}", headers={"Content-Type": "application/json; charset=utf-8"}
        ).status_code
        == 200
    )
    assert _liste(c)[0]["kullanim_sayisi"] == 1, "reddedilen yükleme sayacı artırdı"


# ── doğrulama ───────────────────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("ad", ["", "   ", "a" * 61, "satır\nkırığı", "sekme\tad", "\x7f"])
def test_SHP24_gecersiz_ad_422(ortam, ad):
    c, _, _ = ortam
    assert c.post(KOK, json={"ad": ad, "ayar": _ayar()}).status_code == 422


def test_SHP24_ad_60_karakter_kabul(ortam):
    c, _, _ = ortam
    assert _kaydet(c, ad="ş" * 60)["ad"] == "ş" * 60


@pytest.mark.parametrize(
    "degisiklik",
    [
        {"coil_ids": [0]},
        {"coil_ids": [9]},
        {"coil_ids": [1, 1]},
        {"coil_ids": list(range(1, 9)) + [1]},
        {"duration_minutes": 0},
        {"baslatma_turu": "ai"},
        {"unipolar": [True] * 9},
        {"bobin_parametreleri": [{"coil_id": 1, "frequency": 1, "duty": 1}, {"coil_id": 1, "frequency": 2, "duty": 2}]},
        {"bobin_parametreleri": [{"coil_id": 9, "frequency": 1, "duty": 1}]},
        {"bobin_parametreleri": [{"coil_id": 1, "frequency": 1, "duty": 1, "duration_minutes": 0}]},
    ],
    ids=[
        "bobin0",
        "bobin9",
        "bobin_yinelenen",
        "bobin9_adet",
        "sure0",
        "tur",
        "unipolar9",
        "satir_yinelenen",
        "satir_bobin9",
        "satir_sure0",
    ],
)
def test_SHP24_gecersiz_ayar_422(ortam, degisiklik):
    c, tmp_path, _ = ortam
    assert c.post(KOK, json={"ad": "x", "ayar": _ayar(**degisiklik)}).status_code == 422
    assert not (tmp_path / _DOSYA_ADI).exists()


@pytest.mark.parametrize("deger", ["NaN", "Infinity", "-Infinity"])
@pytest.mark.parametrize("alan", ["frequency", "duty", "phase"])
def test_SHP24_sonlu_olmayan_sayi_422(ortam, alan, deger):
    c, tmp_path, _ = ortam
    govde = json.dumps({"ad": "x", "ayar": _ayar()}).replace(
        f'"{alan}": ' + json.dumps(_ayar()[alan]), f'"{alan}": {deger}'
    )
    assert deger in govde
    r = c.post(KOK, content=govde.encode(), headers={"Content-Type": "application/json"})
    assert r.status_code == 422, r.text
    assert not (tmp_path / _DOSYA_ADI).exists(), "sonlu olmayan değer diske yazıldı"


def test_SHP24_bos_bobin_listesi_ve_varsayilanlar_kabul(ortam):
    """`coil_ids` boş = seansın kendi anlamı (bütün bobinler — `SessionStartPayload`); isteğe bağlı alanlar varsayılanla."""
    c, _, _ = ortam
    r = c.post(KOK, json={"ad": "x", "ayar": {"frequency": 10, "duty": 20, "duration_minutes": 5}})
    assert r.status_code == 201, r.text
    a = r.json()["sablon"]["ayar"]
    assert a == {
        "frequency": 10.0,
        "duty": 20.0,
        "phase": 0.0,
        "duration_minutes": 5,
        "coil_ids": [],
        "bobin_parametreleri": [],
        "unipolar": None,
        "baslatma_turu": "",
    }


def test_SHP24_ayni_ad_ikinci_kez_409_buyuk_kucuk_harf_ve_bosluk_duyarsiz(ortam):
    c, _, _ = ortam
    _kaydet(c, ad="Kısa seans 10 dk")
    r = c.post(KOK, json={"ad": "  KISA  SEANS 10 DK ", "ayar": _ayar()})
    assert r.status_code == 409 and r.json()["detail"] == {"kod": "adKullaniliyor", "alan": "ad"}, r.text
    _kaydet(c, ad="İç kulak")
    for ad in (
        "iç kulak",
        "IÇ KULAK",
        "ıç kulak",
    ):  # Türkçe ı / İ: casefold tek başına "KISA" ile "Kısa"yı AYIRIR (collation tuzağı)
        assert c.post(KOK, json={"ad": ad, "ayar": _ayar()}).status_code == 409, ad
    assert c.post(KOK, json={"ad": "Kısa seans 15 dk", "ayar": _ayar()}).status_code == 201


def test_SHP24_azami_sayi_dolunca_409(ortam, monkeypatch):
    c, _, m = ortam
    monkeypatch.setattr(m, "AZAMI_SABLON", 2)
    _kaydet(c, ad="a")
    _kaydet(c, ad="b")
    r = c.post(KOK, json={"ad": "c", "ayar": _ayar()})
    assert r.status_code == 409 and r.json()["detail"] == {"kod": "sinirDolu", "alan": ""}, r.text
    assert len(_liste(c)) == 2


# ── güncelle / sil ──────────────────────────────────────────────────────────────────────────────────────────────────


def test_SHP24_guncelle_AD_ve_AYAR_sayac_korunur(ortam):
    c, tmp_path, _ = ortam
    s = _kaydet(c, ad="a")
    c.post(f"{KOK}/{s['kimlik']}/yukle", json={})
    r = c.put(f"{KOK}/{s['kimlik']}", json={"ad": " A "})
    assert r.status_code == 200 and r.json()["sablon"]["ad"] == "A", r.text
    assert r.json()["sablon"]["ayar"] == s["ayar"], "yalnız ad gönderilince ayar değişmemeli"
    r2 = c.put(f"{KOK}/{s['kimlik']}", json={"ayar": _ayar(frequency=40.0, coil_ids=[1, 3, 5])})
    g = r2.json()["sablon"]
    assert g["ad"] == "A" and g["ayar"]["frequency"] == 40.0 and g["ayar"]["coil_ids"] == [1, 3, 5]
    assert g["kullanim_sayisi"] == 1 and g["olusturma"] == s["olusturma"] and g["kimlik"] == s["kimlik"]
    assert _disk(tmp_path)["sablonlar"][0]["ayar"]["frequency"] == 40.0


def test_SHP24_guncelle_bos_govde_422_ve_baska_sablonun_adi_409(ortam):
    c, _, _ = ortam
    a = _kaydet(c, ad="a")
    _kaydet(c, ad="b")
    assert c.put(f"{KOK}/{a['kimlik']}", json={}).status_code == 422
    r = c.put(f"{KOK}/{a['kimlik']}", json={"ad": "B"})
    assert r.status_code == 409 and r.json()["detail"]["kod"] == "adKullaniliyor"
    assert c.put(f"{KOK}/{a['kimlik']}", json={"ad": "a"}).status_code == 200, (
        "kendi adını yeniden vermek çakışma değil"
    )


def test_SHP24_sil_sonra_404(ortam):
    c, tmp_path, _ = ortam
    s = _kaydet(c, ad="a")
    b = _kaydet(c, ad="b")
    r = c.delete(f"{KOK}/{s['kimlik']}")
    assert r.status_code == 200 and r.json() == {"silindi": s["kimlik"]}
    assert [x["kimlik"] for x in _liste(c)] == [b["kimlik"]]
    assert [x["kimlik"] for x in _disk(tmp_path)["sablonlar"]] == [b["kimlik"]]
    yok = {"kod": "sablonYok", "alan": ""}
    for r in (
        c.delete(f"{KOK}/{s['kimlik']}"),
        c.put(f"{KOK}/{s['kimlik']}", json={"ad": "z"}),
        c.post(f"{KOK}/{s['kimlik']}/yukle", json={}),
    ):
        assert r.status_code == 404 and r.json()["detail"] == yok, r.text


@pytest.mark.parametrize("kimlik", ["ABCDEF123456", "abc", "0123456789abc", "01234567890g"])
def test_SHP24_bicimsiz_kimlik_422(ortam, kimlik):
    """Kimlik biçimi (12 küçük onaltılık) yol düzeyinde reddedilir — dosyaya bakılmadan."""
    c, _, _ = ortam
    assert c.post(f"{KOK}/{kimlik}/yukle", json={}).status_code == 422
    assert c.delete(f"{KOK}/{kimlik}").status_code == 422
    assert c.put(f"{KOK}/{kimlik}", json={"ad": "x"}).status_code == 422


def test_SHP24_yol_gezinme_denemesi_basarisiz(ortam):
    c, _, _ = ortam
    assert c.post(f"{KOK}/..%2f..%2fx/yukle", json={}).status_code in (404, 405, 422)
    assert c.delete(f"{KOK}/..%2f..%2fx").status_code in (404, 405, 422)


# ── dosya dayanıklılığı ─────────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "icerik",
    ["{bozuk", "[]", '{"surum": 1, "sablonlar": {}}', '"metin"'],
    ids=["json", "liste", "sablonlar_sozluk", "metin"],
)
def test_KRITIK_SHP24_bozuk_dosya_SILINMEZ_yanina_ayrilir_liste_bos_baslar(ortam, icerik):
    c, tmp_path, _ = ortam
    (tmp_path / _DOSYA_ADI).write_text(icerik, encoding="utf-8")
    r = c.get(KOK)
    assert r.status_code == 200 and r.json()["sablonlar"] == []
    ayrilan = sorted(tmp_path.glob("seans_sablonlari.bozuk-*.json"))
    assert len(ayrilan) == 1 and ayrilan[0].read_text(encoding="utf-8") == icerik, "bozuk dosya KAYBOLDU"
    s = _kaydet(c, ad="yeni")
    assert [x["kimlik"] for x in _disk(tmp_path)["sablonlar"]] == [s["kimlik"]]
    assert len(sorted(tmp_path.glob("seans_sablonlari.bozuk-*.json"))) == 1


def test_SHP24_gecersiz_KAYIT_atlanir_gecerliler_kalir(ortam):
    c, tmp_path, _ = ortam
    s = _kaydet(c, ad="iyi")
    d = _disk(tmp_path)
    d["sablonlar"].append({"kimlik": "zzz", "ad": "kötü"})
    d["sablonlar"].append("metin")
    kotu_satir = json.loads(json.dumps(d["sablonlar"][0]))
    kotu_satir["kimlik"], kotu_satir["ayar"]["bobin_parametreleri"] = "0" * 12, ["metin"]
    d["sablonlar"].append(kotu_satir)
    ayarsiz = json.loads(json.dumps(d["sablonlar"][0]))
    ayarsiz["kimlik"], ayarsiz["ayar"] = "1" * 12, "metin"
    d["sablonlar"].append(ayarsiz)
    eski = json.loads(
        json.dumps(d["sablonlar"][0])
    )  # isteğe bağlı alanları hiç yazmamış (eski / elle) kayıt GEÇERLİ kalır
    eski["kimlik"], eski["ad"], eski["olusturma"] = "2" * 12, "eski", "2026-01-01T00:00:00+00:00"
    for alan in ("bobin_parametreleri", "unipolar", "baslatma_turu", "phase", "coil_ids"):
        del eski["ayar"][alan]
    d["sablonlar"].append(eski)
    (tmp_path / _DOSYA_ADI).write_text(json.dumps(d), encoding="utf-8")
    g = _liste(c)
    assert [x["kimlik"] for x in g] == [s["kimlik"], "2" * 12]
    assert g[1]["ayar"] == {
        "frequency": 15.0,
        "duty": 50.0,
        "phase": 0.0,
        "duration_minutes": 20,
        "coil_ids": [],
        "bobin_parametreleri": [],
        "unipolar": None,
        "baslatma_turu": "",
    }
    assert not list(tmp_path.glob("seans_sablonlari.bozuk-*.json")), "tek kötü kayıt bütün dosyayı ayırmamalı"


def test_SHP24_yazilamazsa_503_gecici_dosya_kalmaz_eski_dosya_saglam(ortam, monkeypatch):
    c, tmp_path, m = ortam
    s = _kaydet(c, ad="a")
    once = (tmp_path / _DOSYA_ADI).read_bytes()

    def _patla(*a, **k):
        raise OSError("disk dolu")

    monkeypatch.setattr(m.os, "replace", _patla)
    r = c.post(KOK, json={"ad": "b", "ayar": _ayar()})
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "yazilamadi", "alan": ""}, r.text
    assert (tmp_path / _DOSYA_ADI).read_bytes() == once
    assert sorted(p.name for p in tmp_path.iterdir()) == [_DOSYA_ADI], "geçici dosya kaldı"
    assert c.post(f"{KOK}/{s['kimlik']}/yukle", json={}).status_code == 503


def test_SHP24_ayirma_da_basarisizsa_liste_yine_bos_doner(ortam, monkeypatch):
    c, tmp_path, m = ortam
    (tmp_path / _DOSYA_ADI).write_text("{bozuk", encoding="utf-8")

    def _patla(*a, **k):
        raise OSError("kilitli")

    monkeypatch.setattr(m.os, "replace", _patla)
    r = c.get(KOK)
    assert r.status_code == 200 and r.json()["sablonlar"] == []
    assert (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8") == "{bozuk", "ayrılamayan bozuk dosyaya DOKUNULMAMALI"


def test_SHP24_dosya_UTF8_ve_atomik_yazim_gecici_adla(ortam, monkeypatch):
    c, tmp_path, m = ortam
    gorulen = []
    gercek = os.replace

    def _izle(kaynak, hedef):
        gorulen.append((Path(kaynak).parent, Path(kaynak).suffix, Path(hedef).name))
        return gercek(kaynak, hedef)

    monkeypatch.setattr(m.os, "replace", _izle)
    _kaydet(c, ad="Işık — ğüşöç")
    assert gorulen == [(tmp_path, ".tmp", _DOSYA_ADI)], gorulen
    assert "Işık — ğüşöç" in (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8"), "UTF-8 / ensure_ascii=False değil"


# ── INC-E-1 (E:G7a erken incelemesi G7a-1 + GY-1): okumada atlanan kayıt / ileri sürüm sonraki YAZIMDA yedeksiz kaybolmaz ─────────────


def _yedekler(tmp_path):
    return sorted(tmp_path.glob("seans_sablonlari.yedek-*.json"))


def _kotu_kayitli_dosya(c, tmp_path):
    s = _kaydet(c, ad="iyi")
    d = _disk(tmp_path)
    kotu = json.loads(json.dumps(d["sablonlar"][0]))
    kotu["kimlik"], kotu["ad"] = (
        "a" * 12,
        "x" * 61,
    )  # elle düzenleme / ileri sürümün genişlettiği kural: bu sürümde GEÇERSİZ
    d["sablonlar"].append(kotu)
    (tmp_path / _DOSYA_ADI).write_text(json.dumps(d), encoding="utf-8")
    return s, (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8")


@pytest.mark.parametrize("yazim", ["yukle", "kaydet", "guncelle", "sil"])
def test_KRITIK_INCE1_atlanan_kayit_ilk_YAZIMDAN_once_yedeklenir_ikinci_yazimda_yeni_yedek_YOK(ortam, yazim):
    c, tmp_path, _ = ortam
    s, ham = _kotu_kayitli_dosya(c, tmp_path)
    assert [x["kimlik"] for x in _liste(c)] == [s["kimlik"]]  # okuma: kötü kayıt atlanır (G7a davranışı)
    assert _yedekler(tmp_path) == [], "salt okuma yedek almamalı"
    istek = {
        "yukle": lambda: c.post(f"{KOK}/{s['kimlik']}/yukle", json={}),
        "kaydet": lambda: c.post(KOK, json={"ad": "yeni", "ayar": _ayar()}),
        "guncelle": lambda: c.put(f"{KOK}/{s['kimlik']}", json={"ad": "iyi2"}),
        "sil": lambda: c.delete(f"{KOK}/{s['kimlik']}"),
    }[yazim]
    assert istek().status_code in (200, 201)
    yedek = _yedekler(tmp_path)
    assert len(yedek) == 1, "geçersiz kayıt yeniden yazımda YEDEKSİZ kayboldu"
    assert yedek[0].read_text(encoding="utf-8") == ham, "yedek, yazımdan önceki dosyanın birebir kopyası değil"
    assert "a" * 12 not in (tmp_path / _DOSYA_ADI).read_text(
        encoding="utf-8"
    )  # ana dosyada yalnız geçerliler (davranış AYNEN)
    c.post(KOK, json={"ad": "baska", "ayar": _ayar()})
    assert len(_yedekler(tmp_path)) == 1, "kayıp riski kalmadığı hâlde her yazımda yeni yedek alınıyor"


def test_KRITIK_INCE1_ileri_SURUM_dosyasi_yazimdan_once_yedeklenir(ortam):
    c, tmp_path, _ = ortam
    s = _kaydet(c, ad="iyi")
    d = _disk(tmp_path)
    d["surum"] = 2  # ileri sürümün yazdığı dosya (geçerli kayıtlarla bile: bilinmeyen alanları _suz düşürür)
    (tmp_path / _DOSYA_ADI).write_text(json.dumps(d), encoding="utf-8")
    assert c.post(f"{KOK}/{s['kimlik']}/yukle", json={}).status_code == 200
    yedek = _yedekler(tmp_path)
    assert len(yedek) == 1 and json.loads(yedek[0].read_text(encoding="utf-8"))["surum"] == 2


@pytest.mark.parametrize("surum", [1, 0, "2", True, None])
def test_KARSIT_INCE1_gecerli_dosya_ve_bu_surum_YEDEK_almaz(ortam, surum):
    c, tmp_path, _ = ortam
    s = _kaydet(c, ad="iyi")
    d = _disk(tmp_path)
    d["surum"] = surum
    (tmp_path / _DOSYA_ADI).write_text(json.dumps(d), encoding="utf-8")
    assert c.post(f"{KOK}/{s['kimlik']}/yukle", json={}).status_code == 200
    assert _yedekler(tmp_path) == []


def test_KRITIK_INCE1_yedek_ALINAMAZSA_yazilmaz_503_dosya_aynen_kalir(ortam, monkeypatch):
    c, tmp_path, m = ortam
    s, ham = _kotu_kayitli_dosya(c, tmp_path)

    def _patla(*a, **k):
        raise OSError("disk dolu")

    monkeypatch.setattr(m.shutil, "copy2", _patla)
    r = c.post(f"{KOK}/{s['kimlik']}/yukle", json={})
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "yazilamadi", "alan": ""}, r.text
    assert (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8") == ham, "yedeksiz yazıldı"


# ── INC-E-2 (E:G7a erken incelemesi G7a-2 + test G7a-5): depo hataları `{kod}` gövdeli 503 (genel 500 değil) ─────────────────────────


def _patla(*a, **k):
    raise PermissionError(13, "erişim reddedildi")


def test_KRITIK_INCE2_gecici_dosya_OLUSTURULAMAZSA_503_yazilamadi(ortam, monkeypatch):
    c, tmp_path, m = ortam
    _kaydet(c, ad="a")
    once = (tmp_path / _DOSYA_ADI).read_bytes()
    monkeypatch.setattr(m, "new_temp_file", _patla)
    r = c.post(KOK, json={"ad": "b", "ayar": _ayar()})
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "yazilamadi", "alan": ""}, r.text
    assert (tmp_path / _DOSYA_ADI).read_bytes() == once


def test_KRITIK_INCE2_gecici_dosya_SILINEMEZSE_de_503_yazilamadi(ortam, monkeypatch, caplog):
    c, tmp_path, m = ortam
    _kaydet(c, ad="a")
    monkeypatch.setattr(m.os, "replace", _patla)
    monkeypatch.setattr(m.os, "unlink", _patla)
    with caplog.at_level("WARNING", logger="SeansSablonu"):
        r = c.post(KOK, json={"ad": "b", "ayar": _ayar()})
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "yazilamadi", "alan": ""}, r.text
    assert any("geçici dosya silinemedi" in x.getMessage() for x in caplog.records)


@pytest.mark.parametrize("islem", ["read_bytes", "exists"])
@pytest.mark.parametrize("istek", ["liste", "kaydet", "yukle"])
def test_KRITIK_INCE2_dosya_OKUNAMAZSA_503_okunamadi_ve_dosya_AYRILMAZ(ortam, monkeypatch, islem, istek):
    c, tmp_path, m = ortam
    s = _kaydet(c, ad="a")
    once = (tmp_path / _DOSYA_ADI).read_bytes()
    gercek = getattr(Path, islem)

    def _kilitli(self, *a, **k):
        if self.name == _DOSYA_ADI:
            raise PermissionError(13, "paylaşım ihlali")
        return gercek(self, *a, **k)

    monkeypatch.setattr(Path, islem, _kilitli)
    r = {
        "liste": lambda: c.get(KOK),
        "kaydet": lambda: c.post(KOK, json={"ad": "b", "ayar": _ayar()}),
        "yukle": lambda: c.post(f"{KOK}/{s['kimlik']}/yukle", json={}),
    }[istek]()
    monkeypatch.setattr(Path, islem, gercek)
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "okunamadi", "alan": ""}, r.text
    assert (tmp_path / _DOSYA_ADI).read_bytes() == once
    assert not list(tmp_path.glob("seans_sablonlari.bozuk-*.json")), "kilitli dosya BOZUK sayılıp ayrıldı"


def test_KARSIT_INCE2_UTF8_olmayan_dosya_yine_BOZUK_sayilir_ayrilir(ortam):
    c, tmp_path, _ = ortam
    (tmp_path / _DOSYA_ADI).write_bytes(b'{"surum": 1, "sablonlar": ["\xff"]}')
    r = c.get(KOK)
    assert r.status_code == 200 and r.json()["sablonlar"] == []
    assert len(list(tmp_path.glob("seans_sablonlari.bozuk-*.json"))) == 1


# ── INC-E-3 (E:G7a erken incelemesi G7a-3 + PU-1): ad karakter sınıfları + NFC'li yinelenen ad denetimi ──────────────────────────────


@pytest.mark.parametrize(
    "ad",
    ["a\u0085b", "a\u0090b", "a\u2028b", "a\u2029b", "a\u200bb", "a\u202eb", "a\u00adb", "a\ufeffb"],
    ids=["C1_NEL", "C1_DCS", "Zl", "Zp", "Cf_ZWSP", "Cf_bidi", "Cf_yumusak_tire", "Cf_BOM"],
)
def test_KRITIK_INCE3_denetim_bicim_satir_ayirici_karakterli_ad_422(ortam, ad):
    c, tmp_path, _ = ortam
    r = c.post(KOK, json={"ad": ad, "ayar": _ayar()})
    assert r.status_code == 422, (ad.encode("unicode_escape"), r.status_code)
    s = _kaydet(c, ad="iyi")
    assert c.put(f"{KOK}/{s['kimlik']}", json={"ad": ad}).status_code == 422  # yeniden adlandırmada da


@pytest.mark.parametrize("ad", ["Işık — ğüşöç", "Kısa\u00a0seans", "Diz 😀 10 dk", "Ön-ısıtma (2)"])
def test_KARSIT_INCE3_turkce_emoji_ve_bosluk_turleri_KABUL(ortam, ad):
    c, _, _ = ortam
    assert _kaydet(c, ad=ad)["ad"] == ad.strip()


@pytest.mark.parametrize(
    ("ilk", "ikinci"),
    [("İlaç", "I\u0307lac\u0327"), ("I\u0307lac\u0327", "ilaç"), ("Çay", "C\u0327ay")],
    ids=["NFC_sonra_NFD", "NFD_sonra_NFC", "c_cedilla"],
)
def test_KRITIK_INCE3_yinelenen_ad_NFC_esdegeri_409(ortam, ilk, ikinci):
    c, _, _ = ortam
    _kaydet(c, ad=ilk)
    r = c.post(KOK, json={"ad": ikinci, "ayar": _ayar()})
    assert r.status_code == 409 and r.json()["detail"] == {"kod": "adKullaniliyor", "alan": "ad"}, (ikinci, r.text)


# ── INC-E-16 (E:G4b erken incelemesi E-G4b-4 / E-G4b-5 · Y619 · R243 E:G5-H): ZWJ'li emoji adı · ayrılamayan bozuk dosyanın yedeği ──────


@pytest.mark.parametrize(
    "ad",
    [
        "\U0001f408\u200d\u2b1b diz 15 Hz",
        "\U0001f469\u200d\u2695\ufe0f kontrol",
        "\U0001f468\u200d\U0001f469\u200d\U0001f467 aile",
        "\U0001f3f3\ufe0f\u200d\U0001f308 bayrak",
        "\U0001f469\U0001f3fd\u200d\u2695\ufe0f ten rengi",
    ],
    ids=["kara_kedi", "saglikci_VS16", "aile_iki_ZWJ", "VS16_ZWJ_dan_once", "ten_rengi_ZWJ_dan_once"],
)
def test_KARSIT_INCE16_ZWJ_li_emoji_dizisi_adda_KABUL_ve_okuma_yolu_da_gecirir(ortam, ad):
    # E-G4b-4: INC-E-3'ün Cf yasağı emoji dizilerindeki sıfır genişlikli birleştiriciyi (U+200D) de reddediyordu → "🐈‍⬛ diz" 422.
    c, _, _ = ortam
    assert _kaydet(c, ad=ad)["ad"] == ad
    assert [s["ad"] for s in _liste(c)] == [ad]  # okuma yolu aynı `_Ad` modelinden geçer — kayıt düşmez


@pytest.mark.parametrize(
    "ad",
    [
        "a\u200db",
        "\u200d\U0001f408 kedi",
        "\U0001f408\u200d",
        "\U0001f408\u200d\u200d\u2b1b",
        "a\u200d\u2b1b",
        "\U0001f408\u200da",
    ],
    ids=["harf_arasi", "basta", "sonda", "cift_ZWJ", "harften_sonra", "harften_once"],
)
def test_KRITIK_INCE16_emoji_ARASI_olmayan_ZWJ_hala_422(ortam, ad):
    c, _, _ = ortam
    r = c.post(KOK, json={"ad": ad, "ayar": _ayar()})
    assert r.status_code == 422, (ad.encode("unicode_escape"), r.status_code)


def _bozuk_ayrilamaz(m, monkeypatch) -> None:
    gercek = os.replace

    def _bozuga_patla(kaynak, hedef):
        if ".bozuk-" in str(hedef):
            raise OSError("kilitli")
        return gercek(kaynak, hedef)

    monkeypatch.setattr(m.os, "replace", _bozuga_patla)


def test_KRITIK_INCE16_ayrilamayan_bozuk_dosya_yeniden_yazimdan_ONCE_yedeklenir(ortam, monkeypatch):
    # E-G4b-5: `_oku` bozuk dosyayı ayıramayınca (AV / yedekleme kilidi) dosya yerinde kalıyor, ilk kayıt onu YEDEKSİZ eziyordu.
    c, tmp_path, m = ortam
    (tmp_path / _DOSYA_ADI).write_text("{bozuk", encoding="utf-8")
    _bozuk_ayrilamaz(m, monkeypatch)
    _kaydet(c, ad="yeni")
    yedekler = sorted(tmp_path.glob("seans_sablonlari.yedek-*.json"))
    assert [y.read_text(encoding="utf-8") for y in yedekler] == ["{bozuk"], sorted(p.name for p in tmp_path.iterdir())
    assert [s["ad"] for s in _liste(c)] == ["yeni"]


def test_KRITIK_INCE16_bozuk_dosyanin_yedegi_ALINAMAZSA_yazilmaz_503(ortam, monkeypatch):
    c, tmp_path, m = ortam
    (tmp_path / _DOSYA_ADI).write_text("{bozuk", encoding="utf-8")
    _bozuk_ayrilamaz(m, monkeypatch)

    def _kopyalanamaz(*a, **k):
        raise OSError("disk dolu")

    monkeypatch.setattr(m.shutil, "copy2", _kopyalanamaz)
    r = c.post(KOK, json={"ad": "yeni", "ayar": _ayar()})
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "yazilamadi", "alan": ""}, r.text
    assert (tmp_path / _DOSYA_ADI).read_text(encoding="utf-8") == "{bozuk"


def test_KARSIT_INCE16_dosya_YOKKEN_ilk_kayit_yedek_ALMAZ(ortam):
    c, tmp_path, _ = ortam
    _kaydet(c, ad="ilk")
    assert sorted(p.name for p in tmp_path.iterdir()) == [_DOSYA_ADI]


# ── INC-E-21 (R4 artımlı R4a-4 VG-1 · Y634): BOM'lu UTF-8 şablon dosyası BOZUK sayılmaz ──────────────────────────────────────────


def test_KRITIK_INCE21_BOMlu_dosya_OKUNUR_ayrilmaz_yeniden_yazimda_kayit_DUSMEZ(ortam):
    c, tmp_path, _ = ortam
    _kaydet(c, ad="ilk")
    yol = tmp_path / _DOSYA_ADI
    yol.write_bytes(
        b"\xef\xbb\xbf" + yol.read_bytes()
    )  # elle düzenleme (PS 5.1 Set-Content -Encoding UTF8 / eski Notepad)
    assert [s["ad"] for s in _liste(c)] == ["ilk"]
    assert not list(tmp_path.glob("seans_sablonlari.bozuk-*.json")), "geçerli BOM'lu dosya BOZUK sayılıp ayrıldı"
    _kaydet(c, ad="ikinci")
    assert sorted(s["ad"] for s in _liste(c)) == ["ikinci", "ilk"]
    assert not list(tmp_path.glob("seans_sablonlari.yedek-*.json")), "geçerli dosya için gereksiz yedek alındı"


# ── INC-E-25 (6) (Y647, E-G5H-3 / E-G5H-R5 · R243 E:G5b-5): ZWJ / VS16 yalnız "görünmez" ayrım → çakışma anahtarında AYIKLANIR ──────────


@pytest.mark.parametrize(
    ("ilk", "ikinci"),
    [
        ("Kedi \U0001f600\U0001f600", "Kedi \U0001f600\u200d\U0001f600"),
        ("\U0001f408\u2b1b diz", "\U0001f408\u200d\u2b1b diz"),
        ("\u2b50\u2b50 yıldız", "\u2b50\u200d\u2b50 yıldız"),
        ("\u2764 kalp", "\u2764\ufe0f kalp"),
    ],
    ids=["birlesik_olmayan_ZWJ", "kara_kedi_ZWJsiz_esi", "yildiz_ZWJ", "VS16"],
)
def test_KRITIK_INCE25_ZWJ_ya_da_VS16_ile_ayrilan_AYNI_gorunen_ad_409(ortam, ilk, ikinci):
    # E-G5H-3 / R5: `_zwj_emoji_arasinda` ZWJ'yi iki emoji arasında kabul ediyor (INC-E-16) ama çakışma anahtarı ZWJ / VS16'yı ATMIYORDU →
    # aynı görünen iki "Kayıtlı ayarım" (farklı frekans / duty) kaydedilebiliyordu. Ad AYNEN saklanır; yalnız anahtar ayıklar.
    c, _, _ = ortam
    _kaydet(c, ad=ilk)
    r = c.post(KOK, json={"ad": ikinci, "ayar": _ayar()})
    assert r.status_code == 409 and r.json()["detail"] == {"kod": "adKullaniliyor", "alan": "ad"}, (ikinci, r.text)


def test_KARSIT_INCE25_ZWJ_li_ad_AYNEN_saklanir_farkli_emoji_ayri_ad(ortam):
    c, _, _ = ortam
    kara = "\U0001f408\u200d\u2b1b diz"
    assert _kaydet(c, ad=kara)["ad"] == kara  # anahtar ayıklar, kayıt DEĞİŞMEZ
    assert _kaydet(c, ad="\U0001f408 diz")["ad"] == "\U0001f408 diz"  # görünür biçimde farklı ad — çakışma YOK
