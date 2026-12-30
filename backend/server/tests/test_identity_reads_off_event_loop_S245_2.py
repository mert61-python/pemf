# -*- coding: utf-8 -*-
"""2.4.5 #2 — kimlik kararı veritabanını OLAY DÖNGÜSÜNDE okumaz: kimlik veritabanı kilitliyken ACİL DURDUR'un bobin komutu beklemez.

ÖLÇÜLEN KUSUR: `log_ai_result` ve benzeri `async` uçlar kaydın sahibini (`cozumlenmis_operator` …) döngüde satır içi çözüyordu; kilitli
kimlik veritabanında her okuma döngüyü ~0,7 sn tutar, o sırada gelen ACİL DURDUR isteği sıra bekler. C2-3.1 kapısı toplam süreyi (3 sn)
ölçer; bu dosya NEDENİ ölçer: (1) jetonsuz beyanlı istek hangi uçtan gelirse gelsin kimlik okuması döngü iş parçacığında yapılmaz,
(2) kimlik okuması hiç bitmezken ACİL DURDUR'un STOP paketi donanıma ulaşır, (3) yeni bir `async` uç aynı hatayı geri getiremez (kaynak)."""

from __future__ import annotations

import ast
import asyncio
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok
from pemf_testkit.data_move_rig import PAROLA, cihaz_kur, disa_aktar, doldur, istekler, kapat, uclari_bagla

AYSE = "dr.ayse.s245@klinik.invalid"
BEYAN = "eski.apk.s245@klinik.invalid"  # jetonsuz gövde beyanı (eski telefon uygulaması)
KAYIT = {"email": AYSE, "display_name": "Dr. Ayşe", "pin": "123456"}
URUN = kok() / "backend" / "server" / "src" / "pemf_backend"


def _operatorleri_sil(app) -> None:
    for op in istekler(app, [("GET", "/api/operators", None, None)])[0].json().get("data", []):
        istekler(app, [("POST", "/api/operators/remove", {"email": op["email"]}, None)])


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.security import operator_tokens

    from pemf_testkit import ai_pro_rig
    from pemf_testkit.recorder_hardware import gercek_hc

    o = ai_pro_rig.kur(monkeypatch, tmp_path)
    o.secenek = dict(ai_pro_rig.ISTEMCI_SECENEKLERI)
    operator_tokens.temizle_hepsi()
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(o.api.state, "hardware", hc)
            o.hc = hc
            yield o
    finally:
        _operatorleri_sil(o.api.app)
        o.geri()


@pytest.fixture
def okumalar(monkeypatch):
    """Kimlik veritabanının her KATI okuması: (olay döngüsünde mi, işlev). Kararların hepsi bu okuyucudan geçer (B2B2-1)."""
    from pemf_backend.security.auth_db import AuthDB

    asil, liste = AuthDB._kati_oku, []

    def _say(self, sql, params=()):
        try:
            asyncio.get_running_loop()
            liste.append("DÖNGÜDE")
        except RuntimeError:
            liste.append("iş parçacığında")
        return asil(self, sql, params)

    monkeypatch.setattr(AuthDB, "_kati_oku", _say)
    return liste


def _kaydet(app):
    r = istekler(app, [("POST", "/api/operators/enroll", KAYIT, None)])[0]
    assert r.status_code == 200, r.text[:200]


UCLAR = {
    "log_ai_result": ("POST", "/api/ai/log", {"summary": "s", "operator_email": BEYAN}, 200, 200),
    "review": (
        "POST",
        "/api/ai/log/review",
        {"analysis_id": 1, "status": "approved", "reviewed_by": BEYAN},
        428,
        200,
    ),
    "ayrinti": ("GET", "/api/ai/log/1", None, 428, 200),
    "sil": ("POST", "/api/ai/log/delete", {"id": 1, "operator_email": BEYAN}, 428, 404),
    "secili_sil": (
        "POST",
        "/api/ai/log/delete_bulk",
        {"ids": [1], "confirm": "DELETE_SELECTED", "operator_email": BEYAN},
        428,
        404,
    ),
    "tumunu_sil": ("POST", "/api/ai/log/delete_all", {"confirm": "DELETE_ALL", "operator_email": BEYAN}, 428, 200),
    "seans": (
        "POST",
        "/api/session/start",
        {
            "patient_name": "Mia",
            "coil_ids": [1],
            "frequency": 10,
            "duty": 10,
            "phase": 0,
            "duration_minutes": 1,
            "operator_email": BEYAN,
            "operator_name": "Biri",
        },
        200,
        200,
    ),
}


@pytest.mark.parametrize("kayitli", [True, False], ids=["kayitli_operatorlu", "operatorsuz"])
@pytest.mark.parametrize("ad", list(UCLAR))
def test_KRITIK_kimlik_karari_veritabanini_OLAY_DONGUSUNDE_OKUMAZ(o, okumalar, ad, kayitli):
    yontem, yol, govde, kayitli_kod, serbest_kod = UCLAR[ad]
    if kayitli:
        _kaydet(o.api.app)
    o.db.add_ai_analysis(module_id="m", patient_name="Mia", result_summary="ozet", operator_email=AYSE)
    okumalar.clear()
    (r,) = istekler(o.api.app, [(yontem, yol, govde, None)])
    assert r.status_code == (kayitli_kod if kayitli else serbest_kod), (ad, r.status_code, r.text[:300])
    assert okumalar, f"VAKUM: {ad} kimlik veritabanını hiç okumadı"
    assert "DÖNGÜDE" not in okumalar, (
        f"{ad}: kimlik veritabanı olay döngüsünde okundu → ACİL DURDUR bekler ({okumalar})"
    )


def test_KRITIK_yedek_alma_ve_geri_yukleme_kimligi_dongude_OKUMAZ(tmp_path, monkeypatch, okumalar):
    from pemf_backend.api import api_server as api
    from pemf_backend.security import operator_tokens

    ta, ha = cihaz_kur(monkeypatch, tmp_path / "A")
    uclari_bagla(monkeypatch, ta, ha)
    doldur(ta, ha, ["Mia"], seans_basi=1)
    paket = disa_aktar(api.app)
    operator_tokens.temizle_hepsi()
    try:
        _kaydet(api.app)
        for yol, govde in (
            ("/api/data/export", {"passphrase": PAROLA}),
            ("/api/data/import", {"passphrase": PAROLA, "blob_b64": paket["data_b64"], "confirm": "REPLACE_ALL"}),
        ):
            okumalar.clear()
            (r,) = istekler(api.app, [("POST", yol, govde, None)])
            assert r.status_code == 428, (yol, r.status_code, r.text[:200])
            assert okumalar and "DÖNGÜDE" not in okumalar, f"{yol}: {okumalar}"
    finally:
        _operatorleri_sil(api.app)
        operator_tokens.temizle_hepsi()
        kapat(ta, ha)


def test_KRITIK_kimlik_okumasi_BITMEZKEN_ACIL_DURDUR_bobin_komutu_HEMEN_gider(o, monkeypatch):
    """Kimlik veritabanı yanıt vermiyor (okuma elle bırakılana dek sürer): AI kaydı bekler, STOP beklemez."""
    from anyio.from_thread import start_blocking_portal
    from pemf_backend.security.auth_db import AuthDB

    girdi, birak = threading.Event(), threading.Event()

    def _takili(self, sql, params=()):
        girdi.set()
        birak.wait(20)
        return []

    monkeypatch.setattr(AuthDB, "_kati_oku", _takili)
    kuyruk = o.hc.core._hw_send_queue if hasattr(o.hc, "core") else o.hc._core._hw_send_queue
    yanit = {}
    with start_blocking_portal(backend="asyncio", backend_options=o.secenek) as portal:
        c = TestClient(o.api.app, client=("127.0.0.1", 52245))
        c.portal = portal  # tek olay döngüsü — üretimdeki uvicorn gibi
        yaz = threading.Thread(
            target=lambda: yanit.update(ai=c.post("/api/ai/log", json=UCLAR["log_ai_result"][2])), daemon=True
        )
        dur = threading.Thread(target=lambda: yanit.update(dur=c.post("/api/hardware/emergency_stop")), daemon=True)
        try:
            yaz.start()
            assert girdi.wait(10), "VAKUM: AI kaydı kimlik okumasına hiç gelmedi"
            once, t0 = len(kuyruk.paketler), time.monotonic()
            dur.start()
            while len(kuyruk.paketler) == once and time.monotonic() - t0 < 5:
                time.sleep(0.005)
            sure = time.monotonic() - t0
            assert not birak.is_set() and "ai" not in yanit, "VAKUM: kimlik okuması ölçümden önce bitti"
        finally:
            birak.set()
            yaz.join(30)
            dur.join(30)
    assert sure < 1.0, f"kimlik veritabanı takılıyken ACİL DURDUR'un STOP paketi {sure:.1f} sn sonra gitti"
    assert yanit["dur"].status_code == 200 and yanit["ai"].status_code == 200


def test_KARSIT_okuma_arizasi_is_parcacigindan_da_ARIZA_iletisi_verir(o, monkeypatch):
    """Y113: iş parçacığında görülen arıza işareti isteğe geri taşınır — ret «operatör seçin» değil arıza + çare der, ikinci okuma yapmaz."""
    from pemf_backend.security.auth import kimlik_db_okunamiyor_metni
    from pemf_backend.security.auth_db import AuthDB

    sayi = []

    def _bozuk(self, sql, params=()):
        sayi.append(sql)
        raise OSError("kimlik veritabanı yok")

    o.db.add_ai_analysis(module_id="m", patient_name="Mia", result_summary="ozet")
    monkeypatch.setattr(AuthDB, "_kati_oku", _bozuk)
    (r,) = istekler(o.api.app, [("GET", "/api/ai/log/1", None, None)])
    assert r.status_code == 428 and r.json()["detail"] == kimlik_db_okunamiyor_metni()
    assert len(sayi) == 1, f"arıza bilindiği hâlde veritabanı yeniden okundu: {len(sayi)}"


def test_beyan_karari_istek_boyunca_AYNI_ve_bir_kez_okunur(monkeypatch):
    """Ret izi kimliği yeniden sorar (`kimlikli_yaz`): sonuç istek kapsamından gelir, başka beyanla karışmaz, kapsamsız istekte saklanmaz."""
    from types import SimpleNamespace

    from pemf_backend.security import auth

    sorulan = []
    monkeypatch.setattr(auth, "_operator_jetonu", lambda r: "")
    monkeypatch.setattr(auth, "_kayitli_operator_mu", lambda e: sorulan.append(e) or e == AYSE)
    monkeypatch.setattr(auth, "kayitli_operator_var", lambda: False)
    r = SimpleNamespace(scope={})
    assert [auth.cozumlenmis_operator(r, b) for b in (BEYAN, BEYAN.upper(), AYSE, AYSE, BEYAN)] == [
        BEYAN,
        BEYAN,
        "",
        "",
        BEYAN,
    ]
    assert sorulan == [BEYAN, AYSE]
    kapsamsiz = SimpleNamespace()
    assert auth.cozumlenmis_operator(kapsamsiz, BEYAN) == auth.cozumlenmis_operator(kapsamsiz, BEYAN) == BEYAN
    assert sorulan == [BEYAN, AYSE, BEYAN, BEYAN]


#: Kimlik veritabanını okuyan kararlar. `kimliksiz_detayi` işaret varken okumaz (yukarıdaki ölçüm) ve ret kolundadır → listede değil.
OKUYANLAR = {
    "_kayitli_operator_mu",
    "kayitli_operator_var",
    "kayitli_operator_epostalari",
    "cozumlenmis_operator",
    "cozumlenmis_operator_adi",
    "kimlik_db_okunamiyor",
}
#: Beyansız çağrı: yalnız bellekteki jeton okunur (veritabanı YOK).
JETONLA = {("api_server.py", "estop_mandalini_sifirla", "cozumlenmis_operator")}


def _dongude_cagrilanlar(kaynak: str):
    """`async def` gövdesinde DOĞRUDAN (iç işlev / lambda dışında) yapılan `OKUYANLAR` çağrıları: (işlev, çağrı)."""

    def _yuru(n):
        for ch in ast.iter_child_nodes(n):
            if not isinstance(ch, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
                yield ch
                yield from _yuru(ch)

    for f in ast.walk(ast.parse(kaynak)):
        if isinstance(f, ast.AsyncFunctionDef):
            for c in _yuru(f):
                ad = getattr(c.func, "id", getattr(c.func, "attr", "")) if isinstance(c, ast.Call) else ""
                if ad in OKUYANLAR:
                    yield f.name, ad


def test_KAPI_hicbir_async_uc_kimlik_kararini_dongude_VERMEZ():
    dosyalar = [p for p in URUN.rglob("*.py") if "tests" not in p.parts]
    assert len(dosyalar) > 100, f"VAKUM: {len(dosyalar)} dosya"
    bulunan = {(p.name, *b) for p in dosyalar for b in _dongude_cagrilanlar(p.read_text(encoding="utf-8"))}
    assert bulunan == JETONLA, f"olay döngüsünde kimlik okuması: {sorted(bulunan - JETONLA)}"


def test_KAPI_KENDI_KONTROLU_dogrudan_cagriyi_yakalar_ic_islevi_yakalamaz():
    ornek = (
        "async def kotu():\n    return cozumlenmis_operator(r, 'x')\n"
        "async def kotu2():\n    if auth.kayitli_operator_var(): pass\n"
        "async def iyi():\n    def _k():\n        return kayitli_operator_var()\n    return await kimlik_is_parcaciginda(_k)\n"
    )
    assert list(_dongude_cagrilanlar(ornek)) == [("kotu", "cozumlenmis_operator"), ("kotu2", "kayitli_operator_var")]
    assert Path(URUN / "api" / "api_server.py").is_file()
