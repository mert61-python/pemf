# -*- coding: utf-8 -*-
"""2.4.5 #62 / #5 / #19 — sunucunun yazdığı metinler: hayvanın yaşı «2 yaş», ondalık ayracı dile göre, kısa seansın süresi CSV'de doğru.

ÖLÇÜLEN KUSUR: PDF'te yaş «2 yıl» (Y806: «yıl» yalnız süre anlatan yerde) · sunucu iletilerinde ham sayı «7.83» (ekranın geri kalanı
«7,83») · geçmiş CSV'sinde 4 sn'lik elle seans «0», 7 sn'lik AI Pro seansı «0,1» dk."""

from __future__ import annotations

import ast
import json

import pytest

from pemf_testkit import kok
from pemf_testkit.kd_calibration_helper import odak_tahminci  # noqa: F401 — kedi önerisi sahte ODAK kanıtıyla
from pemf_testkit.shared.ai_pro_session_tied_to_patient_closed_E15_E07 import _taze_lokalizasyon, o  # noqa: F401

URUN = kok() / "backend" / "server" / "src" / "pemf_backend"


# ── #62 yaş ──────────────────────────────────────────────────────────────────────────────────────────────────────────


def test_KAPI_62_katalogda_yas_anahtari_YIL_demez():
    yas = json.loads((URUN / "i18n" / "tr.json").read_text(encoding="utf-8"))["pdf"]["yas"]
    assert not [k for k, v in yas.items() if "yıl" in v], yas


# ── #5 ondalık ───────────────────────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_5_metne_giren_ondalik_sayi_dile_gore_yazilir():
    from pemf_backend.common import translate as ceviri

    anahtar = "ai.pro.ipucu.korBolge"
    assert "6,5 cm" in ceviri.t(anahtar, dil="tr", cm=6.5) and "6.5 cm" in ceviri.t(anahtar, dil="en", cm=6.5)
    assert "6 cm" in ceviri.t(anahtar, dil="tr", cm=6), "tam sayıya ondalık eklendi"
    assert "v2.4.5 cm" in ceviri.t(anahtar, dil="tr", cm="v2.4.5"), "metin (sürüm, adres) çevrilmez"


@pytest.mark.parametrize("dil, ayrac", [("tr", ","), ("en", ".")])
def test_KRITIK_5_kabin_kalibrasyonu_nedenleri_dile_gore(dil, ayrac):
    from pemf_backend.cabin import cabin_calibration as kk
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        assert f"4{ayrac}27 px" in kk.neden_metni("izdusum_yuksek", px=4.27)
        assert f"12{ayrac}5 cm" in kk.neden_metni("konum_yayilimi_az", cm=12.5)
        assert "? px" in kk.neden_metni("izdusum_yuksek")
    finally:
        ceviri.istek_dili_var.reset(jeton)


@pytest.mark.parametrize("dil, frek", [("tr", "82,5 Hz"), ("en", "82.5 Hz")])
def test_KRITIK_5_AI_Pro_desteklenmeyen_frekans_reddi_dile_gore(o, dil, frek):  # noqa: F811
    _taze_lokalizasyon(o.air)
    r = o.c.post(
        "/api/ai/pro/propose",
        json={"organ_id": 2, "duration_minutes": 5, "frek_hz": 82.5},
        headers={"X-PEMF-Dil": dil},
    )
    assert r.status_code == 422 and frek in r.json()["detail"] and "76, 100, 107, 147 Hz" in r.json()["detail"], r.text


def _ham_ondalik(kaynak: str) -> list[str]:
    """`ceviri.t(…)` / `neden_metni(…)` çağrısına giden f-metninde `:g` / `:.Nf` (dil bilmez): kaynak satırları."""
    bulunan = []
    for c in ast.walk(ast.parse(kaynak)):
        if isinstance(c, ast.Call) and getattr(c.func, "attr", getattr(c.func, "id", "")) in ("t", "neden_metni"):
            for k in c.keywords:
                for n in ast.walk(k.value):
                    if isinstance(n, ast.FormattedValue) and n.format_spec is not None:
                        bicim = ast.unparse(n.format_spec)
                        if ".0f" not in bicim and ("g" in bicim or "f}" in bicim or bicim.rstrip("'\"").endswith("f")):
                            bulunan.append(ast.unparse(k))
    return bulunan


def test_KAPI_5_hicbir_sunucu_metnine_dil_bilmeyen_ondalik_verilmez():
    dosyalar = [p for p in URUN.rglob("*.py") if "tests" not in p.parts]
    assert len(dosyalar) > 100, "VAKUM"
    kirik = [f"{p.name}: {b}" for p in dosyalar for b in _ham_ondalik(p.read_text(encoding="utf-8"))]
    assert not kirik, f"`ceviri.kisa_sayi_metni` / ham float kullanın: {kirik}"
    assert _ham_ondalik("ceviri.t('a', cm=f'{x:g}')\nceviri.t('a', cm=f'{x:.1f}')\nceviri.t('a', n=f'{x:.0f}')") == [
        "cm=f'{x:g}'",
        "cm=f'{x:.1f}'",
    ], "kendi kontrolü"


# ── #19 kısa seansın süresi ──────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "seans, hucre",
    [
        ({"duration_minutes": 0, "damga_sn": 4.2, "surus_sn": None}, 0.07),  # elle 4 sn — eskiden "0"
        ({"duration_minutes": 0, "damga_sn": 45.0, "surus_sn": None}, 0.75),  # PDF tablosuyla aynı (R4-D.8)
        ({"duration_minutes": 2, "damga_sn": 130.0, "surus_sn": 7.0}, 0.12),  # AI Pro 7 sn sürüş — eskiden "0,1"
        ({"duration_minutes": 9, "damga_sn": 600.0, "surus_sn": 90.0}, 1.5),
        ({"duration_minutes": 5, "damga_sn": 299.0, "surus_sn": None}, 5),
        ({"duration_minutes": 0, "damga_sn": 300.0, "surus_sn": None}, 0),  # INC-D-27: hiç sürülmedi
        ({"duration_minutes": 0, "damga_sn": None, "surus_sn": None}, 0),  # damgasız eski kayıt
        ({"duration_minutes": 0, "damga_sn": -3.0, "surus_sn": None}, 0),  # saat geri alınmış
        ({"duration_minutes": 0, "damga_sn": 0.0, "surus_sn": 0.0}, 0),
        ({}, ""),
    ],
)
def test_KRITIK_19_CSV_suresi_kisa_seansta_gercek_sureden(seans, hucre):
    from pemf_backend.api.history_router import _sure_hucresi

    assert repr(_sure_hucresi(seans)) == repr(hucre)


def test_KRITIK_19_gercek_kayittan_CSV_dort_saniyelik_seans(tmp_path):
    from pemf_backend.api.history_router import _sure_hucresi
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(tmp_path)
    try:
        sid = db.start_session("Manual", patient_name="Mia")
        db.end_session(sid)
        with db._get_connection() as c:
            c.execute("UPDATE treatment_sessions SET started_epoch=1000.0, ended_epoch=1004.0 WHERE id=?", (sid,))
            c.commit()
        (s,) = db.get_session_history(limit=5)
        assert _sure_hucresi(s) == 0.07
    finally:
        db.close()
