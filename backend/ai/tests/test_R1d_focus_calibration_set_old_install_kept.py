# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""R1d (istem 120 · Y529-1, 2.4.2): ODAK MODEL SETİ KALİBRASYON BAŞINA — ESKİ KURULUM SÜRER, YENİ KALİBRASYONDA YENİ MODELLER.

NEDEN: alan kalibrasyonu (TA2 V13 kazancı) değişince kimlik `5a248f7d6cc34afb → e6b7e5775c1ce306`; ODAK modelleri eğitildikleri kalibrasyonla
eşlenir (`modelEski`, fail-closed). Yeni kalibrasyon kuruluma KK1 paketiyle AYRICA uygulanır (makineye ait, veri kökünde) — 2.4.2 kurulup
paket uygulanmadan önce saha makinesi (LattePanda) SÜRMEYE DEVAM ETMELİ, paket uygulanınca yeni modeller seçilmeli.
SÖZLEŞME: düz `backend/ai/src/pemf_ai/focus/data/model_*` = önceki kalibrasyonun seti (BAYT BAYT aynı) · `data/kal_<kimlik>/` = o kalibrasyonla eğitilmiş TAM
set (aynı 40 model: 5 kip × 4 frekans × çift / tek yönlü; üst veri depoda, ONNX AI model katmanında aynı göreli yolda, manifest + vet /
research model paketi + CI model listesi) · kurulumdaki kalibrasyonun seti VARSA o, yoksa düz set · kimlik denetimi AYNEN (hiçbir sete uymayan
kalibrasyon `modelEski`). EN ALT sahte: veri kökü (geçici klasör) + sürüş kipi isteği; kalibrasyon dosyaları, alan modeli, ONNX GERÇEK."""

from __future__ import annotations

import copy
import json
import os
import shutil
import subprocess

import pytest

from pemf_testkit import kok

KOK = str(kok())
KAL_ESKI = os.path.join(
    KOK, "backend", "server", "tests", "data", "focus_calib_example.json"
)  # 12-11 / 18-11 tezgâh — sahadaki kimlik
KAL_YENI = os.path.join(
    KOK, "backend", "server", "tests", "data", "focus_calib_r1d_v13.json"
)  # 2.4.2 KK1 paketindeki alan_kalibrasyonu.json
ESKI_KIMLIK = "5a248f7d6cc34afb"  # LattePanda + bu PC (2.4.1 sahası)
YENI_KIMLIK = "e6b7e5775c1ce306"
YENI_SET = f"kal_{YENI_KIMLIK}"
KIPLER = ("TUM_PETRI", "KUYUCUK", "FANTOM", "KEDI_TV", "KEDI_ORGAN")
FREKANSLAR = (100.0, 76.0, 107.0, 147.0)
#: model / kalibrasyon EŞLEŞMESİNDEN doğan engeller — eski kurulumda da yeni kalibrasyonda da HİÇ olmamalı
MODEL_ENGELLERI = ("modelEski", "modelYok", "modelKipUyumsuz")
#: fizik denetiminin plan başına engeli (`dozSapmasi`, fail-closed) model kalitesidir — oranı a6 tablosunda (eski ↔ yeni eşdeğer; 147 Hz her
#: iki sette ~%33) izlenir; burada 5 fantom noktası × 4 frekansta engelsiz pay en az %80
ENGELSIZ_EN_AZ = 0.8


def _kal(yol, **degis) -> dict:
    with open(yol, encoding="utf-8") as fh:
        K = json.load(fh)
    K = copy.deepcopy(K)
    K.update(degis)
    return K


def _veri_koku(tmp_path, K) -> str:
    d = tmp_path / "kabin_kalibrasyonu"
    d.mkdir(parents=True, exist_ok=True)
    (d / "alan_kalibrasyonu.json").write_text(json.dumps(K, ensure_ascii=False), encoding="utf-8")
    return str(tmp_path)


@pytest.fixture(autouse=True)
def _onbellek_temiz():
    from pemf_ai.focus import model
    from pemf_ai.focus import recommend as oneri

    model.model_al.cache_clear()
    oneri._SON.clear()
    yield
    model.model_al.cache_clear()
    oneri._SON.clear()


# ── birim: seçim kuralı (geçici üst veri dizini) ────────────────────────────────────────────────────────────────────────────────────
def _sahte_meta(yol, kimlik):
    os.makedirs(os.path.dirname(yol), exist_ok=True)
    meta = {"ozellik_ad": ["hedef_x", "doz_mT"], "kalibrasyon_kimligi": kimlik, "sinir": 1.0}
    with open(yol, "w", encoding="utf-8") as fh:
        json.dump(meta, fh)


def test_KRITIK_R1d_model_al_SET_varsa_SET_yoksa_DUZ_set_dosya_yoksa_DUZ(tmp_path):
    from pemf_ai.focus import model

    d = str(tmp_path)
    _sahte_meta(os.path.join(d, "model_KUYUCUK.json"), "eski")
    _sahte_meta(os.path.join(d, "model_KUYUCUK_76Hz.json"), "eski@76Hz")
    _sahte_meta(os.path.join(d, "kal_yeni", "model_KUYUCUK.json"), "yeni")
    m = model.model_al("KUYUCUK", d, None, False, "yeni")
    assert m.model_seti == "kal_yeni" and m.kalibrasyon_kimligi == "yeni"
    assert os.path.normcase(m._yol) == os.path.normcase(os.path.join(d, "kal_yeni/model_KUYUCUK.onnx"))
    # sete ait dosya yoksa (76 Hz) düz set — eşleşme denetimi sonra `modelEski` der (fail-closed)
    try:
        m76 = model.model_al("KUYUCUK", d, 76.0, False, "yeni")
    except FileNotFoundError as e:  # set seçilip dosyası aranırsa (seçim dosya varlığına bakmıyorsa)
        raise AssertionError(f"sete ait dosya yokken set seçildi: {e}") from None
    assert m76.model_seti is None and m76.kalibrasyon_kimligi == "eski@76Hz"
    for ks in ("baska", None, ""):
        m0 = model.model_al("KUYUCUK", d, None, False, ks)
        assert m0.model_seti is None and m0.kalibrasyon_kimligi == "eski", ks
    assert model.kalibrasyon_seti_var("yeni", d) and not model.kalibrasyon_seti_var("baska", d)
    assert not model.kalibrasyon_seti_var(None, d) and model.set_dizini("") is None


def test_KRITIK_R1d_set_ARGUMANI_yalniz_SET_VARKEN_cagri_imzasi_ESKI_kurulumda_BIREBIR():
    """Set yoksa `model_al` çağrısı 2.4.1'deki imzayla (TY2 / OTB sahteleri bu imzayı sözleşme sayar); set varsa kimlikle."""
    from types import SimpleNamespace

    from pemf_ai.focus import recommend as oneri

    assert oneri._set_argumani(SimpleNamespace(kalibrasyon_seti=ESKI_KIMLIK)) == {}
    assert oneri._set_argumani(SimpleNamespace()) == {}
    assert oneri._set_argumani(SimpleNamespace(kalibrasyon_seti=YENI_KIMLIK)) == {"kalibrasyon_seti": YENI_KIMLIK}


def test_KRITIK_R1d_alan_modeli_KALIBRASYON_SETI_kip_ve_frekanstan_BAGIMSIZ():
    from pemf_ai.focus.field import AlanModeli, kalibrasyon_kimligi

    for yol, kim in ((KAL_ESKI, ESKI_KIMLIK), (KAL_YENI, YENI_KIMLIK)):
        K = _kal(yol)
        assert kalibrasyon_kimligi(K) == kim
        for f in (100.0, 147.0):
            assert AlanModeli(K, f_hz=f).kalibrasyon_seti == kim
    At = AlanModeli(_kal(KAL_YENI), f_hz=76.0, bipolar=[False] * 7)
    assert (
        At.kalibrasyon_seti == YENI_KIMLIK and At.kalibrasyon_kimlik.split("@")[0] != YENI_KIMLIK
    )  # tek yönlü kimlik ayrı


# ── bütünleşik: gerçek kalibrasyonlar + gerçek modeller ────────────────────────────────────────────────────────────────────────────
def _tum_modeller(K):
    """(kip, f, tek) → seçilen model (oneri'nin seçimiyle) + sürüşteki alan modeli."""
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import AlanModeli
    from pemf_ai.focus.model import model_al

    for tek in (False, True):
        for f in FREKANSLAR:
            A = AlanModeli(K, f_hz=f, bipolar=[False] * 7 if tek else None)
            for kip in KIPLER:
                yield kip, f, tek, A, model_al(kip, f_hz=A.f_hz, tek=tek, **oneri._set_argumani(A))


def _surus(tmp_path, monkeypatch, K, maske):
    """AI Pro'nun ODAK yolu (`ai_pro_hedef.odak_plani`) — fantom hedefi, doz verilmez (modelin tavanının %80'i)."""
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    kok = _veri_koku(tmp_path, K)
    monkeypatch.setattr(ai_pro_hedef, "duzlem_veri_koku", lambda: kok)
    monkeypatch.setattr(ai_pro_hedef, "surus_kipi_maskesi", lambda: maske)

    class _Fantom:
        ad = "fantom"

    out = []
    for f in FREKANSLAR:
        for x, z in ((28.5, 2.3), (-29.8, 1.1), (0.3, -23.5), (10.0, 10.0), (-15.0, -10.0)):
            out.append(
                (
                    f,
                    x,
                    z,
                    ai_pro_hedef.odak_plani(_Fantom(), {"x_mm": x, "y_mm": -148.0, "z_mm": z}, 1, None, frek_hz=f),
                )
            )
    return out


def _surer(planlar, etiket):
    """Model kaynaklı engel YOK · engelsiz plan sıfır olmayan duty taşır · engelsiz pay ≥ ENGELSIZ_EN_AZ."""
    for f, x, z, p in planlar:
        assert p["engel"] not in MODEL_ENGELLERI, (etiket, f, x, z, p["engel"])
        if p["engel"] is None:
            assert max(p["duty"]) > 0, (etiket, f, x, z)
        else:
            assert max(p["duty"]) == 0 and p["engel"] == "dozSapmasi", (etiket, f, x, z, p["engel"], p.get("engel_ek"))
    pay = sum(p["engel"] is None for *_k, p in planlar) / len(planlar)
    assert pay >= ENGELSIZ_EN_AZ, (etiket, pay, [(f, x, z, p["engel"]) for f, x, z, p in planlar if p["engel"]])


def test_KRITIK_R1d_ESKI_kimlikli_kurulum_ESKI_setle_SURER_LattePanda(tmp_path, monkeypatch):
    """2.4.2 kurulur, KK1 paketi henüz uygulanmamış (veri kökünde 5a248f7d): her kip × frekans × kip yönü için DÜZ set seçilir, kimlik tutar;
    AI Pro (fantom, 5 nokta × 4 frekans) model kaynaklı engelsiz sürer (`_surer`)."""
    K = _kal(KAL_ESKI)
    assert K["kazanc"] != _kal(KAL_YENI)["kazanc"]
    # tek yönlü: sahada TY1 eğrisi olan kurulum (TY3 15-12) — eski tek yönlü modeller de (e6b815a9) düz setten, kimlik tutar
    for kip, f, tek, A, m in _tum_modeller(
        _kal(KAL_ESKI, duty_egrisi_olcum_tek=_kal(KAL_YENI)["duty_egrisi_olcum_tek"])
    ):
        assert m.model_seti is None, (kip, f, tek)
        assert m.kalibrasyon_kimligi == A.kalibrasyon_kimlik, (kip, f, tek, m.kalibrasyon_kimligi, A.kalibrasyon_kimlik)
    _surer(_surus(tmp_path / "cift", monkeypatch, K, 0x60), "eski çift")
    Kt = _kal(KAL_ESKI, duty_egrisi_olcum_tek=_kal(KAL_YENI)["duty_egrisi_olcum_tek"])
    _surer(_surus(tmp_path / "tek", monkeypatch, Kt, 0x7F), "eski tek")


def test_KRITIK_R1d_YENI_kalibrasyon_YENI_setle_SURER_cift_ve_TEK_yonlu(tmp_path, monkeypatch):
    """KK1 paketi uygulandı (veri kökünde e6b7e577 + TY1 tek yönlü eğrisi): 40 modelin HEPSİ yeni setten, kimlik tutar; AI Pro fantomda
    çift ve tek yönlü kipte model kaynaklı engelsiz sürer (`_surer`)."""
    from pemf_ai.focus.field import TEK_YONLU_MASKE

    K = _kal(KAL_YENI)
    n = 0
    for kip, f, tek, A, m in _tum_modeller(K):
        assert m.model_seti == YENI_SET, (kip, f, tek)
        assert m.kalibrasyon_kimligi == A.kalibrasyon_kimlik, (kip, f, tek, m.kalibrasyon_kimligi, A.kalibrasyon_kimlik)
        assert m.kip_maskesi == A.kip_maskesi
        n += 1
    assert n == 40
    for maske in (0x60, TEK_YONLU_MASKE):
        _surer(_surus(tmp_path / f"m{maske}", monkeypatch, K, maske), f"yeni {maske:#x}")


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KRITIK_R1d_YENI_set_FK1_kapisi_GERCEK_fantom_tumorlerinde_engelsiz_DOZ_tutar(f):
    """FK1 kapısı (`test_FK1_phantom_focus_tumor_height_real_phantom` — düz set + eski kalibrasyon) YENİ set + yeni kalibrasyonla: FK0 P2
    yerleşiminin üç tümörü, tavanın %60'ı → plan engelsiz, beklenen doz istenene ±%10 (model kalitesi eski kapıyla gerilemez)."""
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import AlanModeli
    from pemf_ai.focus.model import model_al

    Af = AlanModeli(_kal(KAL_YENI), f_hz=f)
    m = model_al("FANTOM", f_hz=f, **oneri._set_argumani(Af))
    assert m.model_seti == YENI_SET and "tumor_y" in m.ozellik_ad
    merkez = [0.0, Af.taban_y + 30.0, -6.7]
    for x, z in ((28.5, 2.3), (-29.8, 1.1), (0.3, -23.5)):
        T = [x, Af.taban_y + 27.0, z]
        tv = oneri.hedef_tavani("FANTOM", Af, hedef_P=T, fantom={"merkez_P": merkez, "theta": 0.0})["tavan_mT"]
        p = oneri.oner("FANTOM", Af, round(0.6 * tv, 3), model=m, hedef_P=T, fantom={"merkez_P": merkez, "theta": 0.0})
        assert p["engel"] is None, (f, x, z, p["engel"], p.get("engel_ek"))
        assert abs(p["beklenen_mT"] / p["doz_mT"] - 1.0) <= 0.10, (f, x, z, p["beklenen_mT"], p["doz_mT"])


def test_KRITIK_R1d_petri_onay_TAVANLARI_eski_ve_yeni_kalibrasyonda_KENDI_setiyle():
    """OTB T-1 onay penceresinin "Doz (en çok X)"i (`petri_tavanlari`) da kurulumun setiyle — iki kalibrasyonda da TÜM PETRİ + kuyu tavanları."""
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import AlanModeli

    from pemf_testkit.shared.ODK_focus_field_rec import _plaka

    kuyular = _plaka()
    for yol in (KAL_ESKI, KAL_YENI):
        tv = oneri.petri_tavanlari(AlanModeli(_kal(yol)), kuyular)
        assert tv.get("TUM_PETRI") and len(tv["KUYUCUK"]) >= 20, (os.path.basename(yol), tv)


def test_KRITIK_R1d_UCUNCU_kalibrasyon_hicbir_sete_UYMAZ_modelEski_SURMEZ(tmp_path, monkeypatch):
    K = _kal(KAL_YENI, kazanc=[v * 1.01 for v in _kal(KAL_YENI)["kazanc"]])
    for f, x, z, p in _surus(tmp_path, monkeypatch, K, 0x60):
        assert p["engel"] == "modelEski" and max(p["duty"]) == 0, (f, x, z, p["engel"])


# ── dağıtım: set TAM, manifest / model paketi / CI listesi / git ─────────────────────────────────────────────────────────────────────
def _set_kokleri():
    from pemf_ai.focus.model import model_koku

    return sorted(model_koku(k, f, t) for k in KIPLER for f in FREKANSLAR for t in (False, True))


def test_KRITIK_R1d_YENI_SET_TAM_ust_veri_KIMLIK_tablo_ve_DUZ_setle_AYNI_modeller():
    from pemf_ai.focus.field import VERI_DIZINI, AlanModeli, alan_tablosu

    kokler = _set_kokleri()
    assert sorted(f[:-5] for f in os.listdir(os.path.join(VERI_DIZINI, YENI_SET)) if f.endswith(".json")) == kokler
    assert all(os.path.isfile(os.path.join(VERI_DIZINI, f"{k}.json")) for k in kokler), "düz (önceki) set eksik"
    K = _kal(KAL_YENI)
    taban = alan_tablosu()["kimlik"]
    for k in kokler:
        with open(os.path.join(VERI_DIZINI, YENI_SET, f"{k}.json"), encoding="utf-8") as fh:
            meta = json.load(fh)
        tek = "_tek" in k
        f = float(meta["frek_hz"])
        A = AlanModeli(K, f_hz=f, bipolar=[False] * 7 if tek else None)
        assert meta["kalibrasyon_kimligi"] == A.kalibrasyon_kimlik, (k, meta["kalibrasyon_kimligi"])
        assert int(meta.get("kip_maskesi", 0x60)) == A.kip_maskesi, k
        # FT1: 100 Hz tablosuyla eğitildi → 100 Hz modelinde tablo kimliği (yalnız o tabloyla), diğer frekanslarda YOK (100 Hz × RL — FT1 kuralı)
        if f == 100.0:
            assert meta.get("tablo_kimligi") == taban, k
        else:
            assert "tablo_kimligi" not in meta, k
        assert "R1d" in meta["kaynak"] and meta["n_egitim"] >= 5000 and meta.get("onnx_sklearn_esit_oran", 0) >= 0.99, (
            k,
            meta,
        )
        with open(os.path.join(VERI_DIZINI, f"{k}.json"), encoding="utf-8") as fh:
            eski = json.load(fh)
        assert meta["ozellik_ad"] == eski["ozellik_ad"], k  # aynı yöntem / öznitelikler


def test_KRITIK_R1d_YENI_SET_ONNX_manifest_MODEL_PAKETI_CI_listesi_ve_DEPODA_YOK():
    from pemf_ai.focus.field import model_katmani_yolu
    from pemf_backend.ai import model_downloader as md

    from pemf_testkit.shared.each_model_weight_in_one_package_D427 import _mmz

    man = json.load(open(os.path.join(KOK, "assets", "models", "ai_models_sha256.json"), encoding="utf-8"))["dosyalar"]
    ci = {
        d["yol"]: d
        for d in json.load(open(os.path.join(KOK, "tools", "ci", "ci_models_list.json"), encoding="utf-8"))["dosyalar"]
    }
    mmz = _mmz()
    for k in _set_kokleri():
        rel = f"ai_hub/odak/veri/{YENI_SET}/{k}.onnx"
        assert rel in man, rel
        yol = model_katmani_yolu(f"{YENI_SET}/{k}.onnx")
        assert os.path.getsize(yol) == man[rel]["bayt"] and md._dosya_ozeti(md.Path(yol)) == man[rel]["sha256"], rel
        assert rel in mmz.PROFILLER["research"] and (rel in mmz.PROFILLER["vet"]) == ("KEDI" in k), rel  # Y791
        c = ci.get(f"modeller/{rel}")
        assert c and c["sha256"] == man[rel]["sha256"] and c["bayt"] == man[rel]["bayt"], rel
        r = subprocess.run(
            ["git", "-C", KOK, "check-ignore", "-q", "--no-index", f"assets/models/ai_models/{rel}"],
            capture_output=True,
        )
        assert r.returncode == 0, f"{rel} .gitignore'da değil"
    izli = subprocess.run(
        ["git", "-C", KOK, "ls-files", "backend/ai/src/pemf_ai/focus/data", "assets/models/ai_models/ai_hub/odak"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    ).stdout.split()
    assert not [f for f in izli if f.endswith((".onnx", ".npz"))], "ODAK ağırlığı depoda izleniyor (Y282)"
    assert shutil.which("git")
