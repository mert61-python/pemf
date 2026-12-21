# -*- coding: utf-8 -*-
"""R4-A.1 (istem 120 R2 · 2.4.1 R4 mercek A) — D5 BASİT-POST KAPISI İÇERİK TÜRÜNÜ TAM EŞLER.

KUSUR: D5 / Y204 / S-D5.8 kapıları (`if "application/json" not in (content-type).lower(): 415`) ALT DİZE arıyordu →
`Content-Type: text/plain; x=application/json` (CORS-güvenli öz tür `text/plain`; tarayıcı ÖN-UÇUŞSUZ gönderir) kabul ediliyordu.
Origin / kimlik katmanı ayrıca koruyor (sömürü yok) ama kapının vaadi ("başka sayfanın ön-uçuşsuz isteği kamerayı açamaz, akışı kesemez,
bildirim / hasta silemez …") yalnız o katmana kalıyordu. 2.4.1'de 12 yerde aynı kalıp.
SÖZLEŞME: ortam türü (`;` öncesi, boşluk / büyük-küçük harf serbest) TAM `application/json` olmalı; parametre (`; charset=utf-8`) serbest.
KALICI KAPI: `apps/backend`'de `"…json…" in / not in <…>` ALT DİZE karşılaştırması kalmaz (AST — yorum / belge dizesi sayılmaz).
"""

from __future__ import annotations

import ast
from pathlib import Path

import ai_pro_aparati as ap
import pytest
from fastapi.testclient import TestClient
from test_DI3_ikiz_kamera_sunucu import (  # noqa: F401 — fikstürler (gerçek kabin kamerası modülü + sahte VideoCapture)
    api,
    ik,
    kk,
)

KOK = Path(__file__).resolve().parents[1]
#: Ön-uçuşsuz gönderilebilen (öz türü CORS-güvenli) ya da JSON OLMAYAN, içinde "application/json" geçen türler.
SIZAN_TURLER = (
    "text/plain; x=application/json",
    "text/plain;application/json",
    "multipart/form-data; boundary=application/json",
    "application/x-www-form-urlencoded; a=application/json",
    "application/json-patch+json",
)


def _alt_dize_json_denetimleri() -> list[str]:
    bulunan = []
    for p in sorted((KOK / "apps" / "backend").rglob("*.py")):
        for x in ast.walk(ast.parse(p.read_text(encoding="utf-8"))):
            if (
                isinstance(x, ast.Compare)
                and isinstance(x.left, ast.Constant)
                and isinstance(x.left.value, str)
                and "json" in x.left.value.lower()
                and any(isinstance(o, (ast.In, ast.NotIn)) for o in x.ops)
            ):
                bulunan.append(f"{p.relative_to(KOK).as_posix()}:{x.lineno}")
    return bulunan


def test_KAPI_D5_icerik_turu_ALT_DIZE_ile_denetlenmez():
    bulunan = _alt_dize_json_denetimleri()
    assert not bulunan, (
        "içerik türü ALT DİZE ile denetleniyor (`text/plain; x=application/json` ön-uçuşsuz geçer) — ortam türünü TAM eşleyin "
        f"(`(ct or '').split(';')[0].strip().lower() != 'application/json'`): {bulunan}"
    )


def test_tarama_KARSIT_alt_dize_kalibini_GORUR():
    agac = ast.parse('if "application/json" not in (h.get("content-type") or "").lower():\n    raise X\n')
    karsilastirmalar = [x for x in ast.walk(agac) if isinstance(x, ast.Compare)]
    assert karsilastirmalar and isinstance(karsilastirmalar[0].ops[0], ast.NotIn), "tarama örneği bozuk"


@pytest.mark.parametrize("tur", SIZAN_TURLER)
def test_KRITIK_ikiz_kamerasi_sizan_icerik_turuyle_ACILMAZ_akis_KESILMEZ(api, kk, ik, tur):
    c = TestClient(api.app, client=("127.0.0.1", 51454))
    r = c.post("/api/ikiz/kamera/baslat", content=b"{}", headers={"Content-Type": tur})
    assert r.status_code == 415 and r.json()["detail"] == {"kod": "jsonGerekli", "alan": ""}, (
        f"{tur}: {r.status_code} {r.text}"
    )
    assert kk.kam.acilan == [] and not kk.canli_acik(), f"{tur}: basit POST kamerayı açtı"
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "tamam"
    r = c.post("/api/ikiz/kamera/durdur", content=b"{}", headers={"Content-Type": tur})
    assert r.status_code == 415 and kk.canli_acik(), f"{tur}: basit POST ikiz akışını kesti"
    assert c.post("/api/ikiz/kamera/durdur", json={}).json()["durum"] == "kapali"


def test_KARSIT_parametreli_ve_buyuk_harfli_JSON_kabul(api, kk, ik):
    c = TestClient(api.app, client=("127.0.0.1", 51454))
    for tur in ("application/json; charset=utf-8", " Application/JSON ;charset=UTF-8"):
        r = c.post("/api/ikiz/kamera/baslat", content=b"{}", headers={"Content-Type": tur})
        assert r.status_code == 200 and r.json()["durum"] == "tamam", f"{tur}: {r.status_code} {r.text}"
        assert (
            c.post("/api/ikiz/kamera/durdur", content=b"{}", headers={"Content-Type": tur}).json()["durum"] == "kapali"
        )


def test_KRITIK_kapanis_durdurmasi_sizan_icerik_turuyle_YURUTULMEZ(monkeypatch, tmp_path):
    from utils import estop_mandali

    o = ap.kur(monkeypatch, tmp_path)
    try:
        cagri = []
        monkeypatch.setattr(o.api, "_emergency_stop_all", lambda *a, **k: cagri.append(a) or {"success": True})
        c = TestClient(o.api.app, client=("127.0.0.1", 51455))
        r = c.post("/api/hardware/kapanis_durdur", content=b'{"onay": true}', headers={"Content-Type": SIZAN_TURLER[0]})
        assert r.status_code == 415 and cagri == [], (
            f"sızan içerik türüyle kapanış durdurması yürütüldü: {r.status_code}"
        )
        r = c.post(
            "/api/hardware/kapanis_durdur",
            content=b'{"onay": true}',
            headers={"Content-Type": "application/json; charset=utf-8"},
        )
        assert r.status_code == 200 and len(cagri) == 1, f"JSON kapanış durdurması reddedildi: {r.status_code} {r.text}"
    finally:
        estop_mandali.sifirla()
        o.geri()
        o.c.close()


def test_KRITIK_ESTOP_SIFIRLA_sizan_icerik_turuyle_KALKMAZ_parametreli_JSON_ile_kalkar(monkeypatch, tmp_path):
    """Acil durdurma mandalını kaldıran uç (1-C inceleme i3-F-6): ortam türü `;` ÖNCESİDİR. MUTASYON (R242 R3 kapısı A2):
    `split(";")[-1]` hayatta kalıyordu → `text/plain;application/json` (ön-uçuşsuz) mandalı kaldırır, `application/json; charset=utf-8`
    reddedilirdi."""
    from utils import estop_mandali

    o = ap.kur(monkeypatch, tmp_path)
    try:
        c = TestClient(o.api.app, client=("127.0.0.1", 51456))
        estop_mandali.mandalla("test")
        for tur in SIZAN_TURLER:
            r = c.post("/api/hardware/estop_mandali/sifirla", content=b'{"onay": true}', headers={"Content-Type": tur})
            assert r.status_code == 415, f"{tur}: {r.status_code} {r.text}"
            assert estop_mandali.mandalli_mi(), f"{tur}: basit POST acil durdurma mandalını KALDIRDI"
        r = c.post(
            "/api/hardware/estop_mandali/sifirla",
            content=b'{"onay": true}',
            headers={"Content-Type": "application/json; charset=utf-8"},
        )
        assert r.status_code == 200, f"parametreli JSON Sıfırla reddedildi: {r.status_code} {r.text}"
        assert not estop_mandali.mandalli_mi()
    finally:
        estop_mandali.sifirla()
        o.geri()
        o.c.close()
