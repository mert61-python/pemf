# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""IK1 (istem 87 · Y386, sahip 03-12: "ODAK modellerinin amacı hedefte en yüksek mT olmalı değil miydi?" → "iki kip olsun").

SÖZLEŞME:
  · `oneri.oner(amac=...)`: "odakli" VARSAYILAN ve bugünkü davranış (amaç verilmeyen çağrı = "odakli"; yön modelden, "en çok" modelin
    ulaşabildiği). "en_yuksek" = 128 işaret deseninin hedef kümesinin EN ZAYIF noktasında en güçlüsü (`tavan_td` ile AYNI tanım), duty 0,5 +
    Y280 hizası; doz verilmezse tavan (TAM GÜÇ); tavanın altındaki doz AYNI yönle genlik ölçeklenerek (duty ≤ 0,5; tavanın %0,5 yakını tam
    güç); tavanı %10'a kadar aşan doz tam güçle (sapma denetimi aynen), daha fazlası `dozTavanUstu`. Model yön SEÇMEZ; kapısı (modelEski)
    aynen. Bilinmeyen amaç → ValueError (backend `odak_amaci` önce süzer).
  · `karsilastir`: onay penceresi için iki amacın özeti yan yana (`kipler`, sıra odaklı → en yüksek; öbür amaç varsayılan dozuyla); engelli
    planda yok.
  · TÜM PETRİ "en yüksek" = en zayıf kuyunun en büyüğü.
  · Backend: `odak_amaci` (boş / bilinmeyen → odaklı) · öneri ucu `odak_amac` → plana ve MÜHÜRE (`amac`, `kipler`) · `/start` ayara
    (`odak_ayari.amac`; eski mühür → odaklı) ve SEANS KAYDINA (`odak_amac` parametresi) · döngü mühürdeki amaçla yeniden hesaplar.
EN ALT sahte: ODAK modeli (`_DogruModel`, fizikle tutan); alan modeli + kalibrasyon GERÇEK (örnek dosya). Uç testlerinde plan sahtesi (fizik
yukarıda), seans kaydında tedavi DB'si kayıtçısı.
"""

from __future__ import annotations

import time

import numpy as np
import pytest

from pemf_testkit.shared.KP_api_server_ai_session_others import _ai_baslat, _Db, ortam  # noqa: F401  aynı düzenek
from pemf_testkit.shared.ODK_focus_field_rec import A, K, _DogruModel, _plaka  # noqa: F401  aynı düzenek

SIFIR = [0.0] * 7
TAM = [0.5] * 7


def _kuyucuk(A, etiket="B3"):
    kuyular = _plaka()
    hedef = next(k for k in kuyular if k["etiket"] == etiket)
    return kuyular, _DogruModel(A, [hedef["P"]]), hedef


def _oner(A, m, kuyular, doz=None, **k):
    from pemf_ai.focus import recommend as oneri

    return oneri.oner("KUYUCUK", A, doz, model=m, kuyular=kuyular, hedef_etiket="B3", **k)


def _isaretler(plan) -> np.ndarray:
    """Planın duty + Y280 fazından bobin işaretleri: faz = (d_maks − d) · 360 (+180 ters), mod 360."""
    d, f = np.asarray(plan["duty"], float), np.asarray(plan["faz"], float)
    taban = np.mod((d.max() - d) * 360.0, 360.0)
    return np.where(np.abs(np.mod(f - taban, 360.0) - 180.0) < 1.0, -1.0, 1.0)


# ── pemf_ai.focus.recommend ───────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_IK1_VARSAYILAN_odakli_amacsiz_cagri_AYNI_plan_yon_MODELDEN(A):
    from pemf_ai.focus import recommend as oneri

    kuyular, m, hedef = _kuyucuk(A)
    assert oneri.VARSAYILAN_AMAC == "odakli" and oneri.AMACLAR == ("odakli", "en_yuksek")
    p0 = _oner(A, m, kuyular)
    p1 = _oner(A, m, kuyular, amac="odakli")
    assert p0 == p1 and p0["amac"] == "odakli" and p0["engel"] is None and "kipler" not in p0, p0
    # odaklı: "en çok" MODELİN ulaşabildiği, doz verilmezse onun %80'i (OTB T-2 — değişmedi)
    MT = A.alan(np.array([hedef["P"]]))
    assert p0["tavan_mT"] == pytest.approx(oneri.ulasilabilir_tavan(A, MT, m.u * A.a_azami), abs=5e-3)
    assert p0["doz_mT"] == pytest.approx(round(0.8 * p0["tavan_mT"], 2))
    # yön modelden: bir bobini sıfırlayan model → odaklı planda o bobin SÜRÜLMEZ (en yüksek kipte sürülür)
    m0 = _DogruModel(A, [hedef["P"]])
    m0.u = m0.u.astype(float).copy()
    m0.u[2] = 0.0
    po = _oner(A, m0, kuyular)
    assert po["engel"] is None and po["duty"][2] == 0.0, po
    assert _oner(A, m0, kuyular, amac="en_yuksek")["duty"] == TAM


def test_KRITIK_IK1_EN_YUKSEK_hedefte_EN_GUCLU_desen_HEPSI_yarim_TAM_GUC(A):
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import ISARETLER, tavan_td

    kuyular, m, hedef = _kuyucuk(A)
    MT = A.alan(np.array([hedef["P"]]))
    tepeler = [float(A.td_tepe(MT, 0.5 * s).min()) for s in ISARETLER]  # bağımsız kaba kuvvet
    s_bek = ISARETLER[int(np.argmax(tepeler))]
    s, tepe = oneri.en_guclu_desen(A, MT)
    assert np.array_equal(s, s_bek) and tepe == pytest.approx(max(tepeler)) and tepe == pytest.approx(tavan_td(A, MT))
    p = _oner(A, m, kuyular, amac="en_yuksek")
    assert p["engel"] is None and p["amac"] == "en_yuksek", p
    assert p["duty"] == TAM, f"en yüksek kip tam güç değil: {p['duty']}"
    assert np.array_equal(_isaretler(p), s_bek), (p["faz"], s_bek)
    assert p["tavan_mT"] == pytest.approx(tepe, abs=5e-4) and p["fizik_tavan_mT"] == p["tavan_mT"]
    assert p["doz_mT"] == p["tavan_mT"] and p["beklenen_mT"] == pytest.approx(tepe, abs=5e-4)
    assert p["cevre_mT"] > 0 and p["oran"] > 0 and abs(p["sapma_yuzde"]) < 0.1
    # odaklı plan hedefte en yüksek kipi geçemez (fizik tavanı)
    assert _oner(A, m, kuyular)["beklenen_mT"] <= p["beklenen_mT"] + 1e-6


def test_KRITIK_IK1_EN_YUKSEK_DUSUK_doz_AYNI_yonle_olceklenir_duty_yarimin_ALTINDA(A):
    from pemf_ai.focus import recommend as oneri

    kuyular, m, _ = _kuyucuk(A)
    tam = _oner(A, m, kuyular, amac="en_yuksek")
    D = round(0.6 * tam["tavan_mT"], 2)
    p = _oner(A, m, kuyular, D, amac="en_yuksek")
    assert p["engel"] is None and p["doz_mT"] == D, p
    assert abs(p["beklenen_mT"] / D - 1.0) <= oneri.DOZ_SAPMA_SINIRI
    assert 0 < min(p["duty"]) and max(p["duty"]) < 0.5, p["duty"]
    assert np.array_equal(_isaretler(p), _isaretler(tam)), "ölçeklenen plan yön değiştirdi"
    # aynı yön = her bobinde genlik / azami AYNI oran (genlik ölçeklenir, yön değişmez)
    oran = A.genlik(np.asarray(p["duty"])) / A.a_azami
    assert np.allclose(oran, oran[0], rtol=3e-3), oran


def test_KRITIK_IK1_EN_YUKSEK_tavan_YAKINI_tam_guc_USTU_yuzde10_tam_guc_OTESI_ENGEL(A):
    from pemf_ai.focus import recommend as oneri

    kuyular, m, _ = _kuyucuk(A)
    tv = _oner(A, m, kuyular, amac="en_yuksek")["tavan_mT"]
    assert oneri.EN_YUKSEK_TAM_PAYI == 0.005
    # tavanın %0,5 içinde → tam güç (gösterimdeki 2 basamaklı doz tam gücü bozmaz)
    assert _oner(A, m, kuyular, tv * (1 - 0.004), amac="en_yuksek")["duty"] == TAM
    # payın dışında → ölçeklenir
    assert max(_oner(A, m, kuyular, tv * 0.99, amac="en_yuksek")["duty"]) < 0.5
    # tavanı ≤ %10 aşan doz → tam güç, sapma negatif, engel YOK (döngüde hedef kayınca tavan biraz düşebilir)
    p = _oner(A, m, kuyular, tv * 1.05, amac="en_yuksek")
    assert p["engel"] is None and p["duty"] == TAM, p
    assert p["sapma_yuzde"] == pytest.approx(100.0 * (1 / 1.05 - 1), abs=0.2)
    # %10'dan çok → "en çok X" engeli, duty 0
    p = _oner(A, m, kuyular, tv * 1.12, amac="en_yuksek")
    assert p["engel"] == "dozTavanUstu" and p["engel_ek"]["tavan"] == tv and p["duty"] == SIFIR, p
    # odaklı: tavan aşım payı YOK (bugünkü katılık)
    to = _oner(A, m, kuyular)["tavan_mT"]
    assert _oner(A, m, kuyular, to * 1.01)["engel"] == "dozTavanUstu"


def test_KRITIK_IK1_TUM_PETRI_en_yuksek_EN_ZAYIF_kuyunun_EN_BUYUGU(A):
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import tavan_td

    kuyular = _plaka(px=False)
    m = _DogruModel(A, [k["P"] for k in kuyular])
    MT = A.alan(np.array([k["P"] for k in kuyular]))
    p = oneri.oner("TUM_PETRI", A, None, model=m, amac="en_yuksek", kuyular=kuyular)
    assert p["engel"] is None and p["duty"] == TAM, p
    assert p["tavan_mT"] == pytest.approx(tavan_td(A, MT), abs=5e-4)
    mts = [k["mT"] for k in p["kuyular"]]
    assert min(mts) == pytest.approx(p["beklenen_mT"], abs=1e-3) and max(mts) > min(mts)
    assert p["cevre_mT"] is None and 0 < p["oran"] <= 1.0


@pytest.mark.parametrize("kip", ["FANTOM", "KEDI_TV", "KEDI_ORGAN"])
def test_IK1_EN_YUKSEK_diger_kiplerde_de_duty_YARIM_ustu_YOK(A, kip):
    from pemf_ai.focus import recommend as oneri

    T = [20.0, -155.0, 10.0] if kip == "FANTOM" else [0.0, -120.0, 0.0]
    ek = {"fantom": {"merkez_P": [0.0, -150.0, 0.0], "theta": 0.4}} if kip == "FANTOM" else {"kedi": {"theta": 0.2}}
    g = oneri.kip_girdisi(kip, A, hedef_P=T, **ek)
    p = oneri.oner(kip, A, None, model=_DogruModel(A, g["T"]), amac="en_yuksek", hedef_P=T, **ek)
    assert p["engel"] is None and p["duty"] == TAM and p["beklenen_mT"] == pytest.approx(p["tavan_mT"], abs=5e-4), p


def test_KRITIK_IK1_KARSILASTIRMA_iki_amac_YAN_YANA_ve_engelde_YOK(A):
    from pemf_ai.focus import recommend as oneri

    kuyular, m, _ = _kuyucuk(A)
    alan = oneri.KIP_OZETI_ALANLARI
    assert alan == ("doz_mT", "beklenen_mT", "tavan_mT", "cevre_mT", "oran", "engel")
    to = _oner(A, m, kuyular)["tavan_mT"]
    for amac, diger, doz in (("odakli", "en_yuksek", round(0.5 * to, 2)), ("en_yuksek", "odakli", round(0.5 * to, 2))):
        p = _oner(A, m, kuyular, doz, amac=amac, karsilastir=True)
        assert p["engel"] is None and list(p["kipler"]) == ["odakli", "en_yuksek"], p
        assert p["kipler"][amac] == {k: p[k] for k in alan} and p["kipler"][amac]["doz_mT"] == doz
        q = _oner(A, m, kuyular, amac=diger)  # öbür amaç VARSAYILAN dozuyla
        assert p["kipler"][diger] == {k: q[k] for k in alan}, (p["kipler"][diger], q)
    k = _oner(A, m, kuyular, karsilastir=True)["kipler"]  # pencerenin ilk görünümü: iki amaç kendi varsayılan dozuyla
    assert (
        k["en_yuksek"]["beklenen_mT"] > k["odakli"]["beklenen_mT"]
        and k["en_yuksek"]["doz_mT"] == k["en_yuksek"]["tavan_mT"]
    )
    # engelli plan ya da karşılaştırma istenmedi → yok
    pe = _oner(A, m, kuyular, 99.0, karsilastir=True)
    assert pe["engel"] == "dozTavanUstu" and "kipler" not in pe
    assert "kipler" not in _oner(A, m, kuyular, amac="en_yuksek")


def test_KRITIK_IK1_amac_GECERSIZ_ValueError_ve_MODEL_KAPISI_en_yuksekte_de(A):
    kuyular, m, hedef = _kuyucuk(A)
    for kotu in ("EN_YUKSEK", "", "maks"):
        with pytest.raises(ValueError):
            _oner(A, m, kuyular, amac=kotu)
    p = _oner(A, _DogruModel(A, [hedef["P"]], kimlik="baska-kabin"), kuyular, amac="en_yuksek")
    assert p["engel"] == "modelEski" and p["duty"] == SIFIR, p


# ── backend: ai_pro_hedef ───────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "girdi,beklenen",
    [
        ("", "odakli"),
        (None, "odakli"),
        ("odakli", "odakli"),
        (" EN_YUKSEK ", "en_yuksek"),
        ("en_yuksek", "en_yuksek"),
        ("maks", "odakli"),
    ],
)
def test_KRITIK_IK1_odak_amaci_BOS_ve_BILINMEYEN_odakli(girdi, beklenen):
    import pemf_backend.ai.ai_pro_target as hedef

    assert hedef.odak_amaci(girdi) == beklenen
    assert hedef.odak_amaci() == "odakli"


def test_KRITIK_IK1_odak_plani_AMACI_ve_KARSILASTIRMAYI_onerye_gecirir(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_target as hedef
    from pemf_ai.focus import recommend as oneri

    from pemf_testkit.shared.ODK_ai_pro_integration import _kok_kur

    kok = _kok_kur(str(tmp_path))
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: kok)
    A_ = oneri.alan_modeli(kok)
    kuyular = _plaka()
    hedefP = next(k["P"] for k in kuyular if k["etiket"] == "B3")
    monkeypatch.setattr(oneri, "model_al", lambda kip, **_k: _DogruModel(A_, [hedefP]))

    class _Petri:
        ad, hedef_etiketi = "petri", "Kuyu"

        def son_lokalizasyon_meta(self):
            return {"odak_adaylar": kuyular}

    konum = {"target_label": "Kuyu B3"}
    p = hedef.odak_plani(_Petri(), konum, 5, None, "KUYUCUK", amac="EN_YUKSEK", karsilastir=True)
    assert p["engel"] is None and p["amac"] == "en_yuksek" and p["duty"] == TAM, p
    assert list(p["kipler"]) == ["odakli", "en_yuksek"]
    p2 = hedef.odak_plani(_Petri(), konum, 5, None, "KUYUCUK")
    assert p2["amac"] == "odakli" and "kipler" not in p2 and p2["duty"] != TAM
    assert hedef.odak_plani(_Petri(), konum, 5, None, "KUYUCUK", amac="maks")["amac"] == "odakli"


def test_KRITIK_IK1_MUHUR_amaci_AYARA_ve_DONGU_planina_gecer_eski_muhur_ODAKLI(monkeypatch):
    import pemf_backend.ai.ai_pro_target as hedef

    class _S:
        ad = "petri"
        odak_ayari = None
        son_odak_e = son_odak_engel = None

    s = _S()
    hedef.odak_ayarla(s, {"doz_mT": 1.2, "kip": "TUM_PETRI", "amac": "en_yuksek"}, "Tüm petri")
    assert s.odak_ayari["amac"] == "en_yuksek"
    hedef.odak_ayarla(s, {"doz_mT": 1.2, "kip": "KUYUCUK"})  # amaçsız ESKİ mühür
    assert s.odak_ayari["amac"] == "odakli"
    cagri = []
    monkeypatch.setattr(
        hedef, "odak_plani", lambda *a, **k: cagri.append((a, k)) or {"duty": TAM, "faz": SIFIR, "engel": None}
    )
    hedef.odak_ayarla(s, {"doz_mT": 1.2, "kip": "TUM_PETRI", "amac": "en_yuksek"})
    D, P, _e = hedef._odak_predict(s, 1.0, 2.0, 3.0, 0)
    assert D == TAM and cagri[-1][1]["amac"] == "en_yuksek" and cagri[-1][0][3] == pytest.approx(1.2), cagri


# ── uçlar: öneri → mühür → /start → seans kaydı ──────────────────────────────────────────────────────────────────────────
B3 = {"id": 9, "label": "Kuyu B3", "x": 10.0, "y": -150.0, "z": 20.0, "reliability": 0.95, "pxn": [0.3, 0.5]}


@pytest.fixture()
def uc(monkeypatch):
    import pemf_backend.ai.ai_pro_target as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis
    from fastapi.testclient import TestClient

    monkeypatch.setenv("PEMF_PETRI_AIPRO_SURUS", "1")
    monkeypatch.setattr(hedef, "duzlem_surus_engeli", lambda _s: None)
    planlar = []

    def _plan(sag, konum, hedef_id, doz, kip="", frek=None, **k):
        planlar.append(k)
        amac = hedef.odak_amaci(k.get("amac"))
        return {
            "kip": kip or "KUYUCUK",
            "amac": amac,
            "doz_mT": float(doz or 1.4),
            "tavan_mT": 1.42,
            "duty": TAM if amac == "en_yuksek" else [0.2] * 7,
            "faz": SIFIR,
            "frek_hz": 100.0,
            **(
                {"kipler": {"odakli": {"beklenen_mT": 0.84}, "en_yuksek": {"beklenen_mT": 1.42}}}
                if k.get("karsilastir")
                else {}
            ),
        }

    monkeypatch.setattr(hedef, "odak_plani", _plan)
    snap = dict(air._ai_organ_cache)
    air._ai_organ_cache.update(
        {
            "localized": True,
            "organ_id": 9,
            "model": "petri",
            "at": time.time(),
            "x_mm": B3["x"],
            "y_mm": B3["y"],
            "z_mm": B3["z"],
            "reliability": 0.95,
            "kosulsuz": False,
            "targets": [B3],
            "secili_id": 9,
            "target_label": "Kuyu B3",
        }
    )
    petri = hedef.SAGLAYICILAR["petri"]
    eski_ayar = petri.odak_ayari
    yield TestClient(apis.app), planlar
    petri.odak_ayari = eski_ayar
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap)


def _propose(c, **ek):
    return c.post("/api/ai/pro/propose", json={"organ_id": 9, "model": "petri", "duration_minutes": 5, **ek})


def test_KRITIK_IK1_ONERI_ucu_odak_amac_PLANA_ve_MUHURE_karsilastirma_ile(uc):
    c, planlar = uc
    r = _propose(c, odak_kip="KUYUCUK", odak_amac="en_yuksek")
    assert r.status_code == 200, r.text
    od = r.json()["specs"]["odak"]
    assert planlar[-1] == {"amac": "en_yuksek", "karsilastir": True}, planlar[-1]
    assert od["amac"] == "en_yuksek" and set(od["kipler"]) == {"odakli", "en_yuksek"}, od
    assert r.json()["specs"]["D"] == TAM
    # alan verilmeyen (eski) istemci → amaç boş gider, plan odaklı
    r = _propose(c, odak_kip="KUYUCUK", doz_mT=0.6)
    assert r.status_code == 200 and planlar[-1]["amac"] == "" and r.json()["specs"]["odak"]["amac"] == "odakli"


def test_KRITIK_IK1_BASLAT_amac_AYARA_ve_SEANS_KAYDINA(uc, monkeypatch):
    import pemf_backend.ai.ai_pro_target as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis
    from pemf_backend.ai import ai_approval
    from pemf_backend.cabin import cabin_camera

    c, _ = uc
    pid = _propose(c, odak_kip="KUYUCUK", odak_amac="en_yuksek").json()["proposalId"]
    ai_approval.approve(pid, "arastirmaci@test.local")
    for ad in (
        "_ai_hedef_modeli",
        "_ai_organ_id",
        "_ai_owner_client",
        "_ai_duration_min",
        "_ai_started_at",
        "_ai_relocalize",
        "_ai_pro_frek_hz",
        "_ai_dongu_no",
        "_ai_thread",
        "_ai_loop_active",
    ):
        monkeypatch.setattr(air, ad, getattr(air, ad))
    monkeypatch.setattr(hedef.SAGLAYICILAR["petri"], "kosulsuz", hedef.SAGLAYICILAR["petri"].kosulsuz)
    kayitlar = []
    monkeypatch.setattr(cabin_camera, "secili_kamera", lambda: 0)
    monkeypatch.setattr(apis, "_kayit_db_hazir", lambda: (True, ""))
    monkeypatch.setattr(apis, "start_ai_session", lambda *a, **k: kayitlar.append(k))
    monkeypatch.setattr(air, "_ai_hazirlik_durdur_ic", lambda: None)
    monkeypatch.setattr(air, "_ai_pro_loop", lambda muhur: None)
    try:
        s = c.post("/api/ai/pro/start", json={"proposal_id": pid})
        assert s.status_code == 200, s.text
        assert kayitlar[-1]["kayit"]["amac"] == "en_yuksek", kayitlar
        assert hedef.SAGLAYICILAR["petri"].odak_ayari["amac"] == "en_yuksek"
        air._ai_thread.join(timeout=5)
    finally:
        with air._ai_loop_lock:
            air._ai_loop_active = False
        hedef.odak_ayarla(hedef.SAGLAYICILAR["petri"], None)


@pytest.mark.parametrize("amac,yazilir", [("en_yuksek", True), ("odakli", True), (None, False)])
def test_KRITIK_IK1_SEANS_KAYDI_odak_amac_PARAMETRESI(ortam, monkeypatch, amac, yazilir):  # noqa: F811
    a = ortam.a
    db = _Db()
    monkeypatch.setattr(a, "_get_treatment_db", lambda: db)
    with a._session_lock:
        a._active_session["is_active"] = False
    _ai_baslat(a, kayit={"hedef": "Kuyu B3", "frek_hz": 100.0, "doz_mT": 1.42, "amac": amac})
    yazilan = [x for x in db.cagri if x[0] == "set_session_parameter" and x[2] == "odak_amac"]
    assert yazilan == ([("set_session_parameter", 501, "odak_amac", amac)] if yazilir else []), db.cagri
