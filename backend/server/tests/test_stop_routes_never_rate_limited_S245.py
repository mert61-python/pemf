# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 — DURDURMA hız sınırına TAKILMAZ (Ö.4-Y8); muafiyet başka bir uca tünel OLMAZ.

ÖLÇÜLEN (b6aa90918): uzak adres (tünel) dakikalık sınırı aşınca yalnız adında "emergency_stop" geçen yol muaftı → aynı adresten
`/api/session/stop`, `/api/ai/pro/stop`, `/api/ai/pro/hazirlik/durdur`, ACİL DURDUR zincirinin 3. adımı (`stop_all_coils`) ve bobin
STOP'u (`/api/coil/…`, `start: false`) 429 alıyordu. Muafiyet alt dizeydi: içinde "emergency_stop" geçen HERHANGİ bir yol sınırsızdı.
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.LE1_LAN_only_paired_device_Y329 import LAN, TUNEL, TUNEL_SOKET, donanim, o  # noqa: F401

SINIR = 2
#: Yol tek başına durdurma: gövdeye bakılmaz.
DURDURMA_YOLLARI = [
    "/api/hardware/emergency_stop",
    "/api/session/stop",
    "/api/ai/pro/stop",
    "/api/ai/pro/hazirlik/durdur",
    "/api/hardware/kapanis_durdur",
    "/api/moduller/durdur",
    "/api/moduller/birak",
]


@pytest.fixture
def uzak(o, donanim, monkeypatch):  # noqa: F811
    """Sınırı DOLMUŞ uzak istemci (tünel): sıradaki sıradan istek 429 alır."""
    monkeypatch.setattr(o.api, "_RL_REMOTE_MAX", SINIR)
    o.api._rl_hits.clear()
    c = o.c(TUNEL_SOKET, headers=TUNEL)
    kodlar = [c.get("/api/system/info").status_code for _ in range(SINIR + 1)]
    assert kodlar[-1] == 429 and 429 not in kodlar[:-1], kodlar
    yield type("U", (), {"c": c, "api": o.api, "auth": o.auth, "hc": donanim})
    o.api._rl_hits.clear()


@pytest.mark.parametrize("onek", ["/api/", "/api/v1/"])
@pytest.mark.parametrize("yol", DURDURMA_YOLLARI)
def test_KRITIK_durdurma_ucu_sinir_ASILMISKEN_429_almaz(uzak, yol, onek):
    r = uzak.c.post(yol.replace("/api/", onek, 1), json={})
    assert r.status_code != 429, f"{yol}: durdurma hız sınırına takıldı"


@pytest.mark.parametrize("yol", ["/api/hardware/emergency_stop", "/api/session/stop"])
def test_KRITIK_sinir_asilmisken_ANAHTARSIZ_durdurma_karta_GIDER(uzak, yol):
    once = uzak.hc.stop_all_cagri
    assert uzak.c.post(yol).status_code == 200
    assert uzak.hc.stop_all_cagri > once, f"{yol}: 200 döndü ama karta STOP gitmedi"


@pytest.mark.parametrize("komut", ["stop_all_coils", "stop_coil"])
def test_KRITIK_zincirin_ucuncu_adimi_sinir_asilmisken_calisir(uzak, komut):
    """`emergencyStop.ts` 3. adımı `/api/hardware/command` gönderir: gövde işleyiciye AYNEN ulaşır, STOP karta gider."""
    once = uzak.hc.stop_all_cagri
    r = uzak.c.post("/api/hardware/command", json={"command": komut, "params": {"coil_id": 1}})
    assert r.status_code == 200, r.text[:200]
    if komut == "stop_all_coils":
        assert uzak.hc.stop_all_cagri > once


@pytest.mark.parametrize(
    "yol,govde",
    [
        ("/api/coil/3/control", {"start": False}),
        ("/api/coil/batch", {"coil_ids": [1, 2], "start": False}),
        ("/api/coil/3/control", {"start": True, "freq": 0}),  # A-05: 0 Hz = STOP (park)
        ("/api/coil/batch", {"coil_ids": [1], "freq": 0.0}),
    ],
)
def test_KRITIK_bobin_STOPu_sinir_asilmisken_429_almaz(uzak, yol, govde):
    r = uzak.c.post(yol, json=govde, headers={"X-API-Key": uzak.auth.get_api_token()})
    assert r.status_code == 200, (yol, govde, r.status_code, r.text[:200])


@pytest.mark.parametrize(
    "yol,govde",
    [
        ("/api/coil/3/control", {"start": True, "freq": 50}),
        ("/api/coil/batch", {"coil_ids": [1]}),  # `start` yoksa BAŞLATMA
        ("/api/hardware/command", {"command": "start_coil", "params": {"coil_id": 1}}),
        ("/api/hardware/command", {"command": "set_duty", "start": False}),  # `start` bu ucun alanı değil
        ("/api/coil/surus_kipi", {"unipolar": [True] * 7, "start": False}),
        ("/api/session/start", {"start": False}),
        ("/api/coil/3/control", ["start", False]),
    ],
)
def test_KARSIT_durdurma_OLMAYAN_govde_sinirda_429(uzak, yol, govde):
    assert uzak.c.post(yol, json=govde).status_code == 429, (yol, govde)


@pytest.mark.parametrize(
    "yontem,yol",
    [
        ("GET", "/api/patients/emergency_stop"),
        ("GET", "/emergency_stop"),
        ("POST", "/api/hardware/emergency_stop/x"),
        ("GET", "/api/hardware/emergency_stop"),  # yalnız POST durdurur
        ("GET", "/api/healthz"),
        ("GET", "/api/discoveryx"),
    ],
)
def test_KRITIK_muafiyet_ALT_DIZE_degil_benzer_yol_sinirda_429(uzak, yontem, yol):
    assert uzak.c.request(yontem, yol).status_code == 429, f"{yontem} {yol} sınırı atladı"


@pytest.mark.parametrize("yol", ["/api/health", "/api/discovery"])
def test_KARSIT_saglik_ve_kesif_sinirda_acik(uzak, yol):
    assert uzak.c.get(yol).status_code == 200


def test_KRITIK_buyuk_govde_OKUNMAZ_429(uzak):
    """Kötüye kullanım: sınırı aşan adres "STOP" diye megabaytlar okutamaz (üst sınır `_DURDURMA_GOVDE_AZAMI`)."""
    tam = uzak.auth._DURDURMA_GOVDE_AZAMI
    bas = {"X-API-Key": uzak.auth.get_api_token(), "content-type": "application/json"}

    def govde(boy):
        g = b'{"start": false}'
        return g + b" " * (boy - len(g))

    assert uzak.c.post("/api/coil/3/control", content=govde(tam), headers=bas).status_code == 200
    assert uzak.c.post("/api/coil/3/control", content=govde(tam + 1), headers=bas).status_code == 429


@pytest.mark.parametrize("govde", [b"", b"{bozuk", b"[" * 4000])
def test_KARSIT_okunamayan_govde_429_sunucu_hatasi_DEGIL(uzak, govde):
    r = uzak.c.post("/api/coil/3/control", content=govde, headers={"content-type": "application/json"})
    assert r.status_code == 429


def test_KARSIT_boyu_bildirilmeyen_govde_429(uzak):
    def parcali():
        yield b'{"start": false}'

    assert uzak.c.post("/api/coil/3/control", content=parcali()).status_code == 429


def test_durdurma_istekleri_sayaci_TUKETMEZ(o, donanim, monkeypatch):  # noqa: F811
    """Tekrarlanan STOP, aynı adresin öteki isteklerini (canlı durum, teyit) kilitlemez."""
    monkeypatch.setattr(o.api, "_RL_REMOTE_MAX", SINIR)
    o.api._rl_hits.clear()
    c = o.c(TUNEL_SOKET, headers=TUNEL)
    assert {c.post("/api/session/stop").status_code for _ in range(SINIR + 2)} == {200}
    assert c.get("/api/system/info").status_code != 429


@pytest.mark.parametrize(
    "yontem,yol,acik",
    [
        ("POST", "/api/hardware/emergency_stop", True),
        ("POST", "/api/session/stop", True),
        ("POST", "/api/ai/pro/stop", True),
        ("POST", "/api/ai/pro/hazirlik/durdur", True),
        ("GET", "/api/health", True),
        ("GET", "/api/discovery", True),
        ("GET", "/api/patients/emergency_stop", False),
        ("GET", "/api/patients/health", False),
        ("GET", "/api/hardware/simulator", False),
        ("POST", "/api/session/start", False),
    ],
)
def test_KRITIK_kimlik_katmani_COKTUGUNDE_yalniz_durdurma_ve_saglik_acik(
    o,
    donanim,
    monkeypatch,
    yontem,
    yol,
    acik,  # noqa: F811
):
    """Yedek kol da tam yola bakar: AI Pro durdurma 503 almaz; adında "health" / "emergency_stop" geçen başka yol açılmaz."""

    def patla(yol):
        raise RuntimeError("kimlik katmanı bozuk")

    monkeypatch.setattr(o.auth, "is_exempt", patla)
    kod = o.c(LAN).request(yontem, yol).status_code
    assert (kod != 503) is acik, (yontem, yol, kod)
