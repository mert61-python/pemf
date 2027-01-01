# -*- coding: utf-8 -*-
"""2.4.5 göz turu 2 (TEL Y4, PC 4) — süren bir işi anlatan zil satırı, iş bitince bunu söyler.

ÖLÇÜLEN KUSUR: (1) Sıfırla'nın dosya yazımı 2 sn'yi aşınca yazılan «Kilit dosyası henüz yazılmadı … yazım sürüyor» satırı, yazım bittikten
dakikalar sonra da kırmızıydı. (2) 1-3 sn'de durdurulan seansın «Seans başladı · bitiş 12:52» satırı aynen duruyor, seans sürüyor sanılıyordu.
Yazımın kendisi, kilit ve durdurma değişmez; yanlış «çözüldü» yazılmaz."""

from __future__ import annotations

import json
import os
import re
import threading
import time
from types import SimpleNamespace

import pytest

from pemf_testkit.shared.stop_warning_rig import o  # noqa: F401

SURUYOR = "⚠️ Kilit dosyası henüz yazılmadı: disk geç yanıt veriyor, yazım sürüyor. "


class _YavasDisk:
    """`estop_latch.os`: `replace` bırakılana dek bekler; `hata` verilirse sonra düşer."""

    def __init__(self, hata: Exception | None = None):
        self.birak, self.hata, self.bekleyen = threading.Event(), hata, 0

    def __getattr__(self, ad):
        return getattr(os, ad)

    def replace(self, *a):
        self.bekleyen += 1
        assert self.birak.wait(30), "aparat: disk bırakılmadı"
        if self.hata:
            raise self.hata
        return os.replace(*a)


def _bekle(kosul, sn=10.0):
    son = time.monotonic() + sn
    while not kosul() and time.monotonic() < son:
        time.sleep(0.01)
    return kosul()


def _satirlar(o):
    return o.ls._live_state["notifications"]


@pytest.fixture
def gec(o, monkeypatch, tmp_path):
    """Kilit kurulu ve diske yazılmış; Sıfırla'nın yazımı yavaş diskte 2 sn'yi aştı → satır zilde, yazım hâlâ sürüyor."""
    from fastapi.testclient import TestClient

    monkeypatch.setattr(o.api, "_get_treatment_db", lambda: SimpleNamespace(record_session_event=lambda *a, **k: 1))
    dosya = tmp_path / "estop.json"
    o.latch.kalicilik_kur(dosya)
    o.latch.mandalla("manual")
    assert o.latch.diske_yaz() is True
    diskler = []

    def _sifirla(hata=None):
        disk = _YavasDisk(hata)
        diskler.append(disk)
        monkeypatch.setattr(o.latch, "os", disk)
        r = TestClient(o.api.app, client=("127.0.0.1", 52359)).post(
            "/api/hardware/estop_mandali/sifirla", json={"onay": True}
        )
        assert r.status_code == 200 and disk.bekleyen == 1, r.text[:200]
        assert [m[: len(SURUYOR)] for m in o.acik()] == [SURUYOR], o.acik()
        return disk

    yield SimpleNamespace(sifirla=_sifirla, dosya=dosya)
    for disk in diskler:
        disk.birak.set()
    _bekle(lambda: not [t for t in threading.enumerate() if t.name == "estop-mandal-sifirla-disk"])
    o.latch.kalicilik_kapat()


def test_KRITIK_gec_biten_yazim_satiri_bittigini_soyler_ve_yeniden_baslatmada_kilit_gelmez(o, gec):
    disk = gec.sifirla()
    o.ls.uyarilari_coz(durdu=True)
    assert len(o.acik()) == 1, "durma kanıtı diskteki yazımı bitirmez"
    disk.birak.set()
    assert _bekle(lambda: o.acik() == []), o.acik()
    satir = next(n for n in _satirlar(o) if n.get("cozuldu"))
    assert satir["mesajlar"] == {"tr": "Kilit dosyası yazıldı.", "en": "The lock file is written."}
    assert (satir["message"], satir["level"], satir["read"]) == ("Kilit dosyası yazıldı.", "error", True)
    assert satir in [y for y in o.yayin if y["type"] == "snapshot"][-1]["data"]["notifications"]
    assert json.loads(gec.dosya.read_text(encoding="utf-8"))["aktif"] is False
    o.latch.kalicilik_kapat()
    o.latch.kalicilik_kur(gec.dosya)  # yeniden başlatma
    assert o.latch.mandalli_mi() is False


def test_KRITIK_dusen_yazimda_satir_KAPANMAZ_hatasi_ayrica_yazar(o, gec):
    gec.sifirla(PermissionError("salt okunur")).birak.set()
    assert _bekle(lambda: len(o.acik()) == 2), o.acik()
    assert o.acik()[0].startswith("⚠️ Kilit dosyası yazılamadı") and o.acik()[1].startswith(SURUYOR)
    assert not [n for n in _satirlar(o) if n.get("cozuldu")]


def test_KRITIK_yazim_bitmeden_yeniden_ACIL_DURDUR_satir_yanlislikla_cozulmez(o, gec):
    disk = gec.sifirla()
    o.latch.mandalla("manual")
    disk.birak.set()
    assert _bekle(lambda: not [t for t in threading.enumerate() if t.name == "estop-mandal-sifirla-disk"])
    assert o.latch.mandalli_mi() and [m[: len(SURUYOR)] for m in o.acik()] == [SURUYOR], o.acik()


def _seans_basladi(o):
    o.api._bildir(
        lambda d: o.ceviri.t("bildirim.alanKaydiBasladi", dil=d, bitis="12:52"),
        "info",
        {"cozum": "seans", "yalniz_zil": True},
    )


def test_KRITIK_biten_seansin_satiri_surmez_numarasini_iki_saati_yazar_telefona_gitmez(o, monkeypatch):
    monkeypatch.setattr(o.api, "_satirdaki_seans_no", 41)
    _seans_basladi(o)
    o.ls.uyarilari_coz(durdu=True)  # kartın sıfır yanıtı seansı bitirmez
    assert _satirlar(o)[0]["message"] == "📄 Seans başladı · bitiş 12:52"
    o.api.update_live_session_state(True, mode="Manuel")
    assert _satirlar(o)[0]["message"] == "📄 Seans başladı · bitiş 12:52", "süren seansın satırı kapandı"
    o.api.update_live_session_state(False)
    satir = _satirlar(o)[0]
    assert re.fullmatch(r"📄 Seans 41 sona erdi · \d\d:\d\d – \d\d:\d\d", satir["message"]), satir
    assert re.fullmatch(r"📄 Session 41 ended · \d\d:\d\d – \d\d:\d\d", satir["mesajlar"]["en"]), satir
    assert not satir.get("cozuldu") and satir["level"] == "info"
    assert not [y for y in o.yayin if y["type"] == "cihaz_bildirimi"]
    yayin = len([y for y in o.yayin if y["type"] == "snapshot"])
    o.api.update_live_session_state(False)
    _seans_basladi(o)  # 2 sn içinde yeniden başlayan seans kapanmış satıra karışmaz
    assert [n["message"][:14] for n in _satirlar(o)] == ["📄 Seans başlad", "📄 Seans 41 son"]
    assert yayin >= 1


def test_KARSIT_satir_kapatilamazsa_durdurma_surer(o, monkeypatch):
    _seans_basladi(o)
    monkeypatch.setattr(o.ls, "satirlari_kapat", lambda *a, **k: 1 / 0)
    o.api.update_live_session_state(True, mode="Manuel")
    assert o.api.update_live_session_state(False) is True
    assert o.ls._live_state["activeTreatment"]["isActive"] is False


def test_seans_numarasi_yoksa_satir_numarasiz_kapanir(o, monkeypatch):
    monkeypatch.setattr(o.api, "_satirdaki_seans_no", None)
    _seans_basladi(o)
    o.api.update_live_session_state(False)
    assert re.fullmatch(r"📄 Seans sona erdi · \d\d:\d\d – \d\d:\d\d", _satirlar(o)[0]["message"]), _satirlar(o)[0]
