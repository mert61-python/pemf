# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GI3 · GB-B1 (ORTA) KAPISI — AI Pro sunucu-kameralı döngüde kabin kamerası OKUNAMAZSA (USB çekildi / sürücü dondu → `cap.read()`
False ya da İSTİSNA) hedef kaybıyla AYNI güvenli davranış: N (`_AI_LOST_STOP_STREAK`) ardışık hatalı okumada AI'nın sürdüğü bobinlere
STOP; seans bitmez (TE-4 · Y521: kamera dönünce sürüş operatörün Sürdür'üyle sürer); istisna döngü iş parçacığını ÖLDÜRMEZ → döngü bitince teardown koşar.

ÖLÇÜLDÜ (uç 3e4ae26d, önce-KIRMIZI): `if not ret: time.sleep(0.5); continue` dalı kayıp sayacına HİÇ uğramıyordu → kamera 6 sn kare
vermediği hâlde bobinler [1..7] keep-alive'da sürülüyordu; `read()` istisnası iç `try`ın DIŞINDAYDI → döngü iş parçacığı ölüyor,
teardown (STOP, seans kapanışı, `_ai_loop_active=False`) HİÇ koşmuyordu.

GERÇEK `/ai/pro/start` onay akışı + GERÇEK `_ai_pro_loop` + GERÇEK `HardwareController` (kayıtçı donanım). Sahte olan yalnız EN ALT
kat: kamera nesnesi (`cv2.VideoCapture`), lokalizasyon / doz modeli (aparat). `_stop_session_coils` yalnız SAYILIR (davranışı aynı).
"""

from __future__ import annotations

import threading
import time

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap


def _iyi_kare():
    return True, np.zeros((8, 8, 3), dtype=np.uint8)


class _DesenliKamera:
    """`desen` her okuma için "G" (kare), "F" (False, None) ya da "X" (istisna) verir; desen bitince `son` ile sürer."""

    desen = "GGG"
    son = "F"
    acilis = 0

    def __init__(self, *a, **k):
        self.n = 0
        # KA KP4: kopuk kamera döngüde YENİDEN AÇILIR — kamera hâlâ yokken yeniden açılan nesne desensiz (hep `son`) verir
        type(self).acilis += 1
        self.ilk = type(self).acilis == 1

    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        desen = self.desen if self.ilk else ""
        tur = desen[self.n] if self.n < len(desen) else self.son
        self.n += 1
        if tur == "G":
            return _iyi_kare()
        if tur == "X":
            raise OSError("sahte: kamera sürücüsü hata verdi")
        return False, None

    def release(self):
        pass


def _kamera(desen: str, son: str):
    return type("_K", (_DesenliKamera,), {"desen": desen, "son": son, "acilis": 0})


def _dongu_canli() -> bool:
    return any(t.name == ap.DONGU_IP_ADI and t.is_alive() for t in threading.enumerate())


@pytest.fixture
def d(monkeypatch, tmp_path):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    ns.stop_cagrisi = 0
    _orj_stop = ns.api._stop_session_coils

    def _sayan_stop(*a, **k):
        ns.stop_cagrisi += 1
        return _orj_stop(*a, **k)

    monkeypatch.setattr(ns.api, "_stop_session_coils", _sayan_stop)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.air._ai_loop_active = False
        ap.dongu_bitir(ns.air)
        ns.geri()


def _baslat(d, monkeypatch, desen: str, son: str) -> list:
    monkeypatch.setattr(d.air.cv2, "VideoCapture", _kamera(desen, son))
    _pid, r = ap.onayli_baslat(d, sure_dk=5)
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    assert ap.bekle(lambda: bool(ap.calisan(d)), 8), "aparat: döngü bobini sürmedi"
    return sorted(ap.calisan(d))


def _seans_aktif(d) -> bool:
    with d.api._session_lock:
        return bool(d.api._active_session.get("is_active"))


def test_KRITIK_GBB1_kamera_okumasi_DUSUNCE_bobinler_N_okumada_DURUR_seans_SURER(d, monkeypatch):
    """MUTASYON: `not ret` dalındaki `_kamera_kaybi_stopu` çağrısını silmek / eşiği büyütmek / döngüyü `break` ile bitirmek → KIRMIZI."""
    surulen = _baslat(d, monkeypatch, "GGG", "F")
    durdu = ap.bekle(lambda: not ap.calisan(d), 8)
    assert durdu, (
        f"kamera 8 sn'dir kare vermiyor ama AI Pro bobinleri {sorted(ap.calisan(d))} hâlâ SÜRÜLÜYOR (ilk sürülen {surulen}) — "
        "hedef-kaybı STOP'u kamera kopmasında çalışmıyor"
    )
    assert d.stop_cagrisi >= 1
    # i7-F-1 arka kalkanıyla AYNI: kamera yok kaldıkça STOP HER hatalı okumada yinelenir (yalnız `== N` turunda değil).
    # MUTASYON: eşik `>=` → `==` → tek STOP → KIRMIZI.
    assert ap.bekle(lambda: d.stop_cagrisi >= 2, 3), f"kamera hâlâ yokken STOP yinelenmedi ({d.stop_cagrisi} çağrı)"
    # Hedef kaybıyla AYNI: seans BİTMEZ, döngü kamerayı beklemeyi sürdürür (operatör / süre bekçisi bitirir).
    time.sleep(0.6)
    assert _dongu_canli() and d.air._ai_loop_active and _seans_aktif(d), (
        "kamera kaybı seansı bitirmemeli (hedef kaybı kuralı)"
    )
    assert not ap.calisan(d), "STOP'tan sonra kamera hâlâ yokken bobin yeniden sürüldü"


def test_KRITIK_GBB1_kamera_read_ISTISNASI_donguyu_OLDURMEZ_bobinler_DURUR_teardown_KOSAR(d, monkeypatch):
    """MUTASYON: `cap.read()`i saran `try/except`i kaldırmak → iş parçacığı ölür, bobinler sürer → KIRMIZI."""
    surulen = _baslat(d, monkeypatch, "GGG", "X")
    durdu = ap.bekle(lambda: not ap.calisan(d), 8)
    assert durdu and _dongu_canli(), (
        f"kamera read() istisna attı: döngü iş parçacığı canlı={_dongu_canli()}, bobinler {sorted(ap.calisan(d))} "
        f"(ilk sürülen {surulen}), _ai_loop_active={d.air._ai_loop_active}, seans aktif={_seans_aktif(d)} — "
        "teardown / hedef-kaybı STOP'u koşmadı"
    )
    # Döngü bitince (süre dolumu / durdurma ile aynı çıkış) teardown KOŞAR: bayrak iner, kendi seansı kapanır, STM STOP gider.
    stop_all_once = d.hc.stop_all_cagri
    d.air._ai_loop_active = False
    assert ap.bekle(lambda: not _dongu_canli(), 8), "döngü bayrak inince bitmedi"
    assert not _seans_aktif(d), "teardown kendi seansını kapatmadı"
    assert d.hc.stop_all_cagri > stop_all_once, "teardown STM STOP'unu göndermedi"


def test_KARSIT_GBB1_ara_sira_okuma_hatasi_N_ALTINDA_bobinleri_DURDURMAZ(d, monkeypatch):
    """Tek tük okuma hatası (ardışık değil) tedaviyi kesmez — sayaç iyi karede SIFIRLANIR.
    MUTASYON: iyi karede `_okuma_hatasi = 0` satırını silmek → 3. hatada STOP → KIRMIZI."""
    _baslat(d, monkeypatch, "G" + "FG" * 4, "G")
    ap.bekle(lambda: False, 6.5)  # 4 hata + 4 iyi kare ≈ 6 sn
    assert d.stop_cagrisi == 0, f"ardışık OLMAYAN okuma hataları STOP üretti ({d.stop_cagrisi} çağrı)"
    assert sorted(ap.calisan(d)) == list(range(1, 8))


def test_KARSIT_GBB1_kamera_DONUNCE_hemen_yeniden_konumlar_SURMEZ_Surdur_ile_surus_SURER(d, monkeypatch):
    """Kamera dönünce dönen ilk karede YENİDEN konumlanır (eski konum kayıp STOP'undan sonra bayat; panel hedefi görür) ama TE-4
    (Y521, 2.4.2) sürüş KENDİLİĞİNDEN dönmez — operatör Sürdür'e basınca sürer (seans bitmez).
    MUTASYON: `_ai_relocalize = True` satırını silmek → konum ≤ 10 sn'lik lokalizasyon aralığını bekler → KIRMIZI."""
    _baslat(d, monkeypatch, "GG" + "F" * 4, "G")
    assert ap.bekle(lambda: not ap.calisan(d), 8), "aparat: kamera kaybında bobinler durmadı"
    once = ap.paket_sayisi(d)
    yeniden_olcu = ap.bekle(lambda: d.air._ai_organ_cache.get("localized") is True, 3.0)
    ap.bekle(lambda: False, 1.5)  # dönüşten sonra birkaç tur daha
    assert yeniden_olcu, "kamera döndü ama konum 3 sn içinde yeniden ölçülmedi (yeniden konumlama yok)"
    assert not ap.calisan(d) and not ap.surus_paketleri(d, once), (
        "TE-4: kamera dönünce sürüş operatör onayı OLMADAN döndü"
    )
    r = d.c.post("/api/ai/pro/surdur", json={"onay": True})
    assert r.status_code == 200, r.text[:300]
    assert ap.bekle(lambda: bool(ap.calisan(d)), 3.0), "Sürdür'den sonra sürüş 3 sn içinde sürmedi"
    assert _seans_aktif(d)


def test_GBB1_kamera_kaybi_stopu_ASLA_firlatmaz_ve_bildirimi_N_okumada_bir(monkeypatch):
    """Yardımcı birim kolları: kayıp nesli artırılamasa da STOP gider; STOP fırlatsa da döngüye istisna sızmaz; teyitsiz bildirimi
    yalnız N'nin katlarında."""
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_latch

    olay: list = []

    def _nesil_patlar(**k):
        olay.append(("nesil",))
        raise RuntimeError("sahte: nesil")

    monkeypatch.setattr(estop_latch, "kayip_nesli_artir", lambda **k: olay.append(("nesil",)))
    monkeypatch.setattr(api, "_stop_session_coils", lambda ids: olay.append(("stop", list(ids))) or [3])
    monkeypatch.setattr(api, "_bildir_teyitsiz_stop", lambda t, k: olay.append(("bildir", t, k("tr"))))
    monkeypatch.setattr(air._surus_muhasebesi, "durdu", lambda sid, neden: olay.append(("muhasebe", neden)))
    n = air._AI_LOST_STOP_STREAK
    air._kamera_kaybi_stopu(n)
    # Sıra: kayıp nesli STOP'tan ÖNCE (uçuştaki "bulundu" gözlemi STOP'tan sonra süremez), kayıt STOP'tan SONRA.
    assert [o[0] for o in olay] == ["nesil", "stop", "muhasebe", "bildir"]
    assert olay[1][1] == list(range(1, 8)) and olay[2][1] == air._surus_muhasebesi.NEDEN_HEDEF_KAYBI
    assert olay[3][1] == [3] and olay[3][2]
    olay.clear()
    monkeypatch.setattr(estop_latch, "kayip_nesli_artir", _nesil_patlar)
    air._kamera_kaybi_stopu(n + 1)  # nesil artırılamadı → STOP YİNE gider; N'nin katı değil → bildirim YOK
    assert [o[0] for o in olay] == ["nesil", "stop", "muhasebe"]

    def _stop_patlar(ids):
        raise OSError("sahte: STOP")

    monkeypatch.setattr(api, "_stop_session_coils", _stop_patlar)
    air._kamera_kaybi_stopu(n)  # fırlatmaz
