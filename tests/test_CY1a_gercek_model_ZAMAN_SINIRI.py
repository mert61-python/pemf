# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CY1 a (istem 70 · Y345-2) — gerçek-model testinin AYRI ZAMAN SINIRI: asılan iş SÜİTİ değil YALNIZ o testi kırmızı yapar.

ÖLÇÜLEN (istem 66 CT3, GitHub run 46104950664): `test_scratch_gercek_model.py::test_KRITIK_gercek_model_referans_TOLERANSLI`
gw1'de 05:17:09'da başladı, 36 dk bitmedi (önceki turlar 112–113 sn) → backend işi 120 dk sınırında İPTAL, junit / kapsam YOK, biten
13 001 testin sonucu da kayboldu. Yeni bağımlılık yok (pytest-timeout kurulu değil): iş bir iş parçacığında koşar, `join(sınır)`;
süre aşılırsa test `pytest.fail` ile KIRMIZI ve iletide TÜM iş parçacıklarının yığını + bellek + ağır-import kilidinin sahibi
(sonraki asılmada kök neden günlükte görünsün). Test ATLANMAZ, beklenen değer gevşemez, iş süresi değişmez.
"""

from __future__ import annotations

import ast
import threading
import time
from pathlib import Path

import pytest
import sure_siniri

KOK = Path(__file__).resolve().parents[1]
GERCEK_MODEL_TESTI = KOK / "tests" / "test_scratch_gercek_model.py"


def _bekleyen_is(ev: threading.Event):
    def _asili_kalan_is_CY1a():
        ev.wait(30)  # mutant (join'de sınır yok) 30 sn sonra döner → test yine KIRMIZI (süre denetimi)
        return "bitti"

    return _asili_kalan_is_CY1a


def test_KRITIK_sure_asilinca_YALNIZ_o_test_KIRMIZI_ve_yigin_basilir():
    ev = threading.Event()
    bas = time.monotonic()
    try:
        with pytest.raises(pytest.fail.Exception) as hata:
            sure_siniri.sure_sinirli(_bekleyen_is(ev), sinir_sn=0.5, ad="CY1a-sinama")
        gecen = time.monotonic() - bas
    finally:
        ev.set()
    ileti = str(hata.value)
    assert gecen < 10, f"süre sınırı uygulanmadı: {gecen:.1f} sn beklendi (sınır 0,5 sn)"
    assert "CY1a-sinama" in ileti and "0.5" in ileti, ileti[:400]
    # yığın dökümü: asılan işin KENDİ çerçevesi iletide (kök neden görünür olmalı)
    assert "_asili_kalan_is_CY1a" in ileti, f"asılan iş parçacığının yığını iletide yok:\n{ileti[:1500]}"
    assert "agir_import" in ileti and "bellek" in ileti, f"kilit / bellek tanısı iletide yok:\n{ileti[:1500]}"
    # CH3 (S-CH2.2): asılan iş dönüyor mu / kilitli mi — OS iş parçacığı CPU penceresi iletide
    assert "iş parçacığı CPU" in ileti and "dönen" in ileti, f"iş parçacığı CPU tanısı iletide yok:\n{ileti[:1500]}"


def test_KRITIK_tani_DONEN_is_parcacigini_gosterir_BEKLEYENI_gostermez():
    """CH3 (istem 99 · S-CH2.2): CPU yakan (meşgul bekleme / hesap) iş parçacığı "dönen" listesinde, olayda bekleyen YOK — asılmanın
    türü (yerli havuzda dönme ↔ kilitlenme) günlükten okunur."""
    import re

    dur, bekle = threading.Event(), threading.Event()
    kimlik: dict = {}

    def _donen():
        kimlik["donen"] = threading.get_native_id()
        while not dur.is_set():
            pass

    def _bekleyen():
        kimlik["bekleyen"] = threading.get_native_id()
        bekle.wait(30)

    iplikler = [threading.Thread(target=_donen, daemon=True), threading.Thread(target=_bekleyen, daemon=True)]
    try:
        for t in iplikler:
            t.start()
        while len(kimlik) < 2:
            time.sleep(0.01)
        satir = sure_siniri._is_parcacigi_cpu(pencere=1.0)
    finally:
        dur.set()
        bekle.set()
        for t in iplikler:
            t.join(5)
    donen = {int(k) for k, _d in re.findall(r"\((\d+), ([\d.]+)\)", satir)}
    assert kimlik["donen"] in donen, f"CPU yakan iş parçacığı 'dönen' listesinde yok: {satir}"
    assert kimlik["bekleyen"] not in donen, f"bekleyen iş parçacığı 'dönen' sayıldı: {satir}"


def test_KARSIT_zamaninda_biten_isin_DEGERI_doner_ve_HATASI_aynen_yukselir():
    assert sure_siniri.sure_sinirli(lambda: 41 + 1, sinir_sn=30, ad="hizli") == 42

    class _Ozgun(RuntimeError):
        pass

    def _patlayan():
        raise _Ozgun("model yüklenemedi")

    with pytest.raises(_Ozgun, match="model yüklenemedi"):
        sure_siniri.sure_sinirli(_patlayan, sinir_sn=30, ad="patlayan")


def test_YAPISAL_gercek_model_fiksturu_ZAMAN_SINIRINDAN_gecer_ve_sinir_ISIN_SURESINE_sigar():
    agac = ast.parse(GERCEK_MODEL_TESTI.read_text(encoding="utf-8"))
    fikstur = next(n for n in ast.walk(agac) if isinstance(n, ast.FunctionDef) and n.name == "sonuclar")
    donusler = [n for n in ast.walk(fikstur) if isinstance(n, ast.Return)]
    ust_donus = [n for n in fikstur.body if isinstance(n, ast.Return)]
    assert (
        len(ust_donus) == 1
        and isinstance(ust_donus[0].value, ast.Call)
        and ast.unparse(ust_donus[0].value.func) == "sure_siniri.sure_sinirli"
    ), "gerçek-model fikstürü SONUCU sure_siniri.sure_sinirli'den almıyor — asılırsa backend işi 120 dk'da İPTAL olur"
    is_adi = ust_donus[0].value.args[0].id
    ic = next(n for n in fikstur.body if isinstance(n, ast.FunctionDef) and n.name == is_adi)
    govde = ast.unparse(ic)
    assert "m.isit()" in govde and "m.scratch_analiz(" in govde, (
        f"sınırlı iş ({is_adi}) model yüklemesini + analizi içermiyor"
    )
    assert len(donusler) == 2, "fikstürde sınırı atlayan ek bir return var"
    # model yükleme + iki görüntü fikstürün GÖVDESİNDE değil, sınırlı işin içinde (yoksa sınır kör)
    dogrudan = [
        n
        for n in fikstur.body
        if not isinstance(n, ast.FunctionDef)
        and ("scratch_analiz" in ast.unparse(n) or "isit()" in ast.unparse(n))
        and "sure_sinirli" not in ast.unparse(n)
    ]
    assert not dogrudan, f"model işi sınırın DIŞINDA çağrılıyor: {[ast.unparse(n)[:80] for n in dogrudan]}"
    sinir = next(
        n.value.value
        for n in ast.walk(agac)
        if isinstance(n, ast.Assign) and any(getattr(t, "id", "") == "GERCEK_MODEL_SURE_SINIRI_SN" for t in n.targets)
    )
    # GitHub'da normal 112–113 sn (CT3) · yerel 42–60 sn (CY1). Sınır ≥ 4× normal (yavaş koşucuda sahte kırmızı yok) ve
    # ≤ 15 dk (asılınca backend işi tam kipte ~73 dk test + ~10 dk kurulum + sınır < 120 dk iş süresi).
    assert 450 <= sinir <= 900, f"süre sınırı {sinir} sn — 450…900 aralığında olmalı"
