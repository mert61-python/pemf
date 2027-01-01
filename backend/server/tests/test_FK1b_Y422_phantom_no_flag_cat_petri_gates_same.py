# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""FK1b · Y422 (sahip 05-12) — FANTOM AI Pro sürüşü üründe AÇIK: araştırma bayrağı GEREKMEZ (eski `PEMF_ARASTIRMA_AIPRO_FANTOM` backend'de
OKUNMAZ — launcher hâlâ "0" taşısa da). AYNEN KALAN: KEDİ'nin kendi bayrağı (Y764: varsayılan AÇIK; "0" iken onay / başlatma / sürüş anı 409) ·
PETRİ genel araştırma bayrağına bağlı (Y145) · sabit düzlem kalibrasyon kapısı (Y259; bu dosyada `kd_calibration_helper` ile geçti).
Kilidi gösteren TR + EN metinler (`fantomErtelendi`, `fantomSurusKapali`, `ai.pro.model.fantomKapali` / `fantomDozOnaylanamaz`) KALKTI;
genel bayrak kapalıyken arayüz notu yalnız petriyi söyler (`ai.pro.model.petriDozOnaylanamaz`).
Eski `test_Tf_FANTOM_aipro_AYRI_bayrak_varsayilan_KAPALI.py`'nin yerine. Sağlayıcı sahte (yalnız CV boru hattı yerine); kapılar GERÇEK uçlarda.
"""

from __future__ import annotations

import ast
import json
import time

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok
from pemf_testkit.kd_calibration_helper import (
    kd_gecerli_kalibrasyon,  # noqa: F401  KD · Y259: kalibrasyon ön koşulu sağlanmış (bu dosya başka kuralı ölçer)
)

KOK = kok()
BAYRAKLAR = ("PEMF_PETRI_AIPRO_SURUS", "PEMF_ARASTIRMA_AIPRO_FANTOM", "PEMF_KEDI_AIPRO_SURUS")


def _sag(ad: str):
    class _Sag:
        title = f"Sahte {ad}"
        subject_label = "sahte özne"
        achieved_B = 0.001
        duty_sum = 2.4
        join_timeout_s = 6.0
        varsayilan_hedef = 0

        def hedef_idleri(self):
            return frozenset({0, 1})

        def yukle(self):
            return None

        def localize(self, frame_bgr, hedef_id):
            return (True, 1.0, 2.0, 3.0, 0.9, None, True, None)

        def predict(self, x, y, z, hedef_id):
            return [0.2] * 7, [0.0] * 7, 0.3

        def hedef_adi(self, hedef_id):
            return f"{ad} {hedef_id}"

        def ipucu(self, ozne_var, hedef_adi):
            return "sahte ipucu"

        def xai_sensitivity(self, *a, **k):
            return None

    s = _Sag()
    s.ad = ad
    return s


@pytest.fixture()
def env(monkeypatch):
    import pemf_backend.ai.ai_pro_target as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    monkeypatch.setitem(hedef.SAGLAYICILAR, "fantom", _sag("fantom"))
    monkeypatch.setitem(hedef.SAGLAYICILAR, "petri", _sag("petri"))
    for ad in BAYRAKLAR:
        monkeypatch.delenv(ad, raising=False)
    monkeypatch.setenv(
        "PEMF_PETRI_AIPRO_SURUS", "0"
    )  # petri KAPALI kol (Y805: ürün varsayılanı açık) — fantom ona bağlı olmamalı

    snap_cache = dict(air._ai_organ_cache)
    snap = (air._ai_hedef_modeli, air._ai_organ_id, air._ai_owner_client)
    with apis._session_lock:
        sess_snap = dict(apis._active_session)
    air._ai_loop_active = False
    air._ai_hazirlik_active = False
    air._ai_owner_client = ""
    monkeypatch.setattr(apis, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(apis, "update_live_session_state", lambda *a, **k: None)
    monkeypatch.setattr(apis, "_mqtt_publish", lambda *a, **k: True)
    monkeypatch.setattr(air, "_drive_coils_ai_pro", lambda D, P: None)
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update({"is_active": False, "mode": "Sistem Hazır"})

    def taze(model: str, hedef_id: int = 1):
        air._ai_hedef_modeli = model
        air._ai_organ_id = hedef_id
        with air._ai_cache_lock:
            air._ai_organ_cache.update(
                {
                    "x_mm": 1.0,
                    "y_mm": 2.0,
                    "z_mm": 3.0,
                    "reliability": 0.9,
                    "localized": True,
                    "overlay_bgr": None,
                    "at": time.time(),
                    "organ_id": hedef_id,
                    "kedi_var": True,
                    "guven_dokumu": None,
                    "model": model,
                }
            )

    yield air, apis, TestClient(apis.app), taze, monkeypatch

    air._ai_loop_active = False
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap_cache)
    air._ai_hedef_modeli, air._ai_organ_id, air._ai_owner_client = snap
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update(sess_snap)


def _oner(client, model: str):
    return client.post("/api/ai/pro/propose", json={"organ_id": 1, "duration_minutes": 5, "model": model})


@pytest.mark.parametrize("eski_bayrak", [None, "0", ""])
def test_KRITIK_fantom_oneri_ONAY_ve_SURUS_ANI_bayraksiz_ACIK(env, eski_bayrak):
    """Launcher eski fantom bayrağını hâlâ "0" taşıyor (install.rs) — backend onu OKUMAZ."""
    air, apis, client, taze, mp = env
    if eski_bayrak is not None:
        mp.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", eski_bayrak)
    taze("fantom")
    r = _oner(client, "fantom")
    assert r.status_code == 200 and r.json()["specs"]["model"] == "fantom", r.text[:200]
    pid = r.json()["proposalId"]
    assert client.post("/api/ai/pro/approve", json={"proposal_id": pid, "operator_email": "t@t"}).status_code == 200
    air._arastirma_aipro_kapisi(air.ai_pro_hedef.SAGLAYICILAR["fantom"])  # /start kapısı: 409 YOK
    assert air._muhur_surulebilir_mi({"model": "fantom", "hedef": 1}) is True


def test_KRITIK_KEDI_kapatma_bayragini_FANTOM_ve_PETRI_bayraklari_ACMAZ(env):
    air, apis, client, taze, mp = env
    assert air._kedi_aipro_surus_kapisi("kedi") is None  # Y764: bayrak yokken üründe açık
    assert client.get("/api/ai/pro/status").json().get("kediAiProSurusAcik") is True
    mp.setenv("PEMF_KEDI_AIPRO_SURUS", "0")
    with pytest.raises(air.HTTPException) as e:
        air._kedi_aipro_surus_kapisi("kedi")
    assert e.value.status_code == 409 and e.value.detail == air.kedi_aipro_surus_kapali_mesaji()
    air._ai_hedef_modeli = "kedi"
    assert air._muhur_surulebilir_mi({"model": "kedi", "hedef": 0}) is False
    assert client.get("/api/ai/pro/status").json().get("kediAiProSurusAcik") is False
    mp.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", "1")  # eski fantom bayrağı kediyi AÇMAZ
    mp.setenv("PEMF_PETRI_AIPRO_SURUS", "1")  # petri bayrağı kediyi AÇMAZ
    assert air._muhur_surulebilir_mi({"model": "kedi", "hedef": 0}) is False


def test_KARSIT_PETRI_genel_bayraga_BAGLI_kalir(env):
    air, apis, client, taze, mp = env
    taze("petri")
    r = _oner(client, "petri")
    assert r.status_code == 409 and "bu cihazda kapalı" in r.json()["detail"], r.text[:200]
    mp.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", "1")
    assert _oner(client, "petri").status_code == 409, "eski fantom bayrağı petri sürüşünü açtı"
    mp.setenv("PEMF_PETRI_AIPRO_SURUS", "1")
    r = _oner(client, "petri")
    assert r.status_code == 200 and r.json()["specs"]["model"] == "petri", r.text[:200]


def test_KRITIK_durum_uclari_fantomu_ACIK_bildirir_petri_bayragi_KAPALIYKEN(env):
    air, apis, client, taze, mp = env
    st = client.get("/api/ai/pro/status").json()
    assert st.get("arastirmaAiProAcik") is False and st.get("arastirmaAiProFantomAcik") is True, st
    blok = client.get("/api/ai/hazirlik").json().get("arastirmaAiPro") or {}
    assert blok.get("fantomAcik") is True and "fantomBayrak" not in blok, blok
    assert "antom" not in blok.get("neden", "") and "bu cihazda kapalı" in blok.get("neden", ""), blok


def test_YAPISAL_eski_fantom_bayragi_backendde_OKUNMAZ_device_env_TASIMAZ_petri_KAPALI_kedi_ACIK():
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    assert not hasattr(ai_pro_hedef, "FANTOM_ODAK_ERTELENDI")
    kod = (KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "ai_router.py").read_text(encoding="utf-8")
    sabitler = {n.value for n in ast.walk(ast.parse(kod)) if isinstance(n, ast.Constant) and isinstance(n.value, str)}
    assert not any(
        "PEMF_ARASTIRMA_AIPRO_FANTOM" in s or "fantomSurusKapali" in s for s in sabitler
    )  # yorumlar sayılmaz
    satirlar = (KOK / "infra" / "deploy" / "device.env").read_text(encoding="utf-8").splitlines()
    atamalar = [s.strip() for s in satirlar if s.strip() and not s.lstrip().startswith("#")]
    assert not any(s.startswith("PEMF_ARASTIRMA_AIPRO_FANTOM=") for s in atamalar), atamalar
    # Y764 / Y805: kedi ve petri varsayılanı sunucuda (açık) — profil ikisine de değer yazmaz
    assert not any(s.startswith(("PEMF_PETRI_AIPRO_SURUS=", "PEMF_KEDI_AIPRO_SURUS=")) for s in atamalar), atamalar


def _json(*parca):
    return json.loads((KOK.joinpath(*parca)).read_text(encoding="utf-8"))


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_kilit_metinleri_KALKTI_petri_notu_IKI_DILDE(dil):
    sunucu = _json("backend", "server", "src", "pemf_backend", "i18n", f"{dil}.json")
    pro = sunucu["ai"]["pro"]
    assert "fantomSurusKapali" not in pro["hata"] and "fantomErtelendi" not in pro["odak"]["engel"]
    model = _json("frontend", "ui", "src", "i18n", dil, "ai.json")["pro"][
        "model"
    ]  # dizin düzeni: ai.json = `ai.` ad alanı
    assert "fantomKapali" not in model and "fantomDozOnaylanamaz" not in model, sorted(model)
    petri = model["petriDozOnaylanamaz"]
    assert {"tr": "petri", "en": "well plate"}[dil] in petri.lower() and "antom" not in petri, petri


def test_YAPISAL_dinamik_ve_kritik_listeler_GUNCEL():
    dinamik = _json("tools", "i18n", "dynamic-keys.json")
    tum = json.dumps(dinamik, ensure_ascii=False)
    assert "fantomErtelendi" not in tum
    kritik = {a["anahtar"] for a in _json("tools", "i18n", "critical-keys.json")["anahtarlar"]}
    assert "ai.pro.odak.engel.fantomErtelendi" not in kritik
    assert {"ai.pro.model.dozOnaylanamaz", "ai.pro.model.petriDozOnaylanamaz"} <= kritik
