# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) D1 — AI Pro "ardışık kayıp → STOP" kararları (`api/ai_router`) mutasyon testinde HAYATTA KALAN gerçek
test açıkları (cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`).

🔴 ÖLÇÜLEN (28-11):
  1. `/frame` D1.E07 kolu (hedef bulundu ama DOZ MODELİ hata verdi → zarf `[0]*7`, sürülmez, kare KAYIP sayılır): `_seri >= N` →
     `<` / `>` / `not`, ve `_frame_hedef_durumu(_muhur, False)` → `True` YAŞADI — önceki doz keep-alive ile sürerken N karede STOP
     geldiğini (ve N'den ÖNCE gelmediğini) hiçbir test ölçmüyordu.
  2. Döngü (`_ai_pro_loop`) kayıp kolunda operatör bildirimi N turda BİR (`_lost_streak % N == 0`, alarm yorgunluğu yok) — `%` → `//`,
     `== 0` → `!= 0` / `== ±1`, `if _bildir` → `if not` YAŞADI. STOP her turda gider; bildirim sırası sınanmıyordu.
  3. Kayıp turunun WS yayını: `D, P, e_field = [0.0] * 7, [0.0] * 7, 0.0` → +1 / eField ±1 YAŞADI — bobinler DURDURULMUŞKEN ekran
     %50 duty / faz / alan gösterirdi (DENETIM P2: "WS perCoil %0" — ekran gerçeği söylemeli).
Eşdeğerler `esdeger.json`'da: −1 duty / faz (`normalize_*` 0'a kırpar) · uzunluk 8 (yalnız ilk 7 okunur) · `_frame_hedef_durumu`
dönüşü ±1 (yalnız `>= N` ile kıyaslanır; bulunduğunda kullanılmaz) · lokalizasyon hatası kolunda `and` → `or` (bu kola yalnız
sahibin karesiyle gelinir; mühür yokken yalnız 500 yanıtının metni değişir).
"""

from __future__ import annotations

import time
import types

import numpy as np
import pytest
from pemf_backend.api import ai_router as air

from pemf_testkit import ai_pro_rig as ap

_GERCEK_LOKALIZE = air._localize_organ
_GERCEK_TAHMIN = air._predict_and_drive


# ── 1) /frame: doz modeli hatası N karede STOP ──────────────────────────────────────────────────────────────────


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.geri()


def test_KRITIK_MT1_D1_frame_DOZ_MODELI_hatasi_N_karede_STOP_oncesinde_DEGIL(o, monkeypatch):
    monkeypatch.setattr(o.air, "_localize_organ", lambda f, oid: (True, 10.0, 20.0, 30.0, 0.9, None, True))
    _pid, r = ap.onayli_baslat(o)
    assert r.status_code == 200, r.text[:200]
    assert ap.kare(o).json().get("driven") is True and ap.calisan(o), "aparat: hedef bulunmuşken sürülmedi"
    monkeypatch.setattr(
        o.air, "_predict_and_drive", lambda *a, **k: ([0.0] * 7, [0.0] * 7, 0.0)
    )  # doz modeli hatası zarfı
    n = o.air._AI_LOST_STOP_STREAK
    for _ in range(n - 1):
        ap.kare(o)
    assert ap.calisan(o), (
        f"{n - 1} doz hatası karesinde STOP geldi — N ({n}) karede gelmeli (tek kare sekmesi durdurmaz)"
    )
    ap.kare(o)
    assert ap.calisan(o) == [], (
        f"{n} ardışık doz hatası karesinden sonra bobinler hâlâ ÇALIŞIYOR (önceki doz keep-alive ile)"
    )


# ── 2-3) döngü: STOP her turda, bildirim N turda bir; kayıp turunun yayını sıfır ───────────────────────────────


class _Kamera:
    def __init__(self, kareler):
        self.kareler = list(kareler)

    def isOpened(self):  # noqa: N802
        return True

    def set(self, *a):
        return True

    def get(self, *a):
        return 0.0

    def read(self):
        kare = self.kareler.pop(0) if self.kareler else None
        return (kare is not None), kare

    def release(self):
        pass


class _DonguDonanimi:
    def update_coil(self, *a, **k):
        return True

    def calisan_bobin_durumu(self):
        return {}

    def stop_all_coils(self):
        return True


@pytest.fixture
def ns(monkeypatch, tmp_path):
    n = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    monkeypatch.setattr(n.air, "_localize_organ", _GERCEK_LOKALIZE)
    monkeypatch.setattr(n.air, "_predict_and_drive", _GERCEK_TAHMIN)
    try:
        yield n
    finally:
        n.air._ai_loop_active = False
        n.geri()
        n.c.close()


def _dongu_kos(ns, monkeypatch, bulundu_sirasi):
    """`_ai_pro_loop`'u sahte kamera + sahte saatle `len(bulundu_sirasi)` tur koştur; tur i'de hedef bulundu mu = sıra[i].
    Dönüş: (olaylar ["stop" | "bildir" | "surus"], ai_vision yayınları)."""
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    turlar = len(bulundu_sirasi)
    olaylar: list = []

    class _HC(_DonguDonanimi):
        def update_coil(self, cid, *a, start=True, **k):
            if start and cid == 1:
                olaylar.append("surus")
            return True

    monkeypatch.setattr(ns.api.state, "hardware", _HC())
    ap.muhurlu_seans_yaz(ns.api, onay_hedefi=2)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "predict", lambda self, *a, **k: ([0.3] * 7, [10.0] * 7, 1.0))
    sira = list(bulundu_sirasi)

    def _lokalize(self, kare, oid):
        if sira.pop(0):
            return True, 10.0, 20.0, 30.0, 0.9, None, True, None
        return False, 0.0, 0.0, 0.0, 0.0, None, True, None

    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "localize", _lokalize)
    monkeypatch.setattr(ns.api, "_stop_session_coils", lambda bobinler: olaylar.append("stop") or [])
    monkeypatch.setattr(ns.api, "_bildir_teyitsiz_stop", lambda *a, **k: olaylar.append("bildir"))
    yayin: list = []
    monkeypatch.setattr(ns.api, "_ws_broadcast_sync", yayin.append)
    monkeypatch.setattr(ns.api, "_mqtt_publish", lambda *a, **k: None)
    kare = np.zeros((48, 64, 3), np.uint8)
    monkeypatch.setattr(air.cv2, "VideoCapture", lambda *a: _Kamera([kare] * turlar))
    uykular: list = []

    def _uyu(s):
        uykular.append(s)
        if len(uykular) >= turlar:
            ns.air._ai_loop_active = False

    monkeypatch.setattr(air, "time", types.SimpleNamespace(time=time.time, monotonic=time.monotonic, sleep=_uyu))
    monkeypatch.setattr(
        ns.air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": 2, "at": 0.0}
    )
    monkeypatch.setattr(ns.air, "_ai_organ_id", 2)
    monkeypatch.setattr(ns.air, "_ai_relocalize", True)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "kedi")
    monkeypatch.setattr(ns.air, "_ai_duration_min", 5)
    monkeypatch.setattr(ns.air, "_ai_started_at", time.monotonic())
    monkeypatch.setattr(ns.air, "_ai_dongu_no", 44)
    monkeypatch.setattr(ns.air, "_ai_loop_active", True)
    muhur = {"nesil": estop_latch.nesil(), "onay": "test-onay", "dongu": 44, "hedef": 2}
    ns.air._ai_pro_loop(muhur)
    assert not sira, f"aparat: {len(sira)} tur koşmadı"
    return olaylar, [m["data"] for m in yayin if m.get("type") == "ai_vision"]


def test_KRITIK_MT1_D1_dongu_kayipta_STOP_HER_turda_bildirim_N_turda_BIR_yayin_SIFIR(ns, monkeypatch):
    olaylar, gorus = _dongu_kos(ns, monkeypatch, [False] * 6)
    assert ns.air._AI_LOST_STOP_STREAK == 3
    # tur 1-2: STOP yok · tur 3: STOP + bildirim · tur 4-5: STOP · tur 6: STOP + bildirim (teardown STOP'ları sonda gelebilir)
    assert olaylar[:6] == ["stop", "bildir", "stop", "stop", "stop", "bildir"], olaylar
    assert olaylar.count("bildir") == 2, f"bildirim N turda BİR olmalı: {olaylar}"
    assert len(gorus) >= 6, f"aparat: kayıp turlarının yayını yok ({len(gorus)})"
    for d in gorus[:6]:
        assert d["detected"] is False
        assert d["eField"] == 0, f"bobinler durdurulmuşken eField {d['eField']} gösteriliyor"
        assert [c["duty"] for c in d["perCoil"]] == [0.0] * 7, f"kayıp turunda perCoil duty sıfır değil: {d['perCoil']}"
        assert [c["phase"] for c in d["perCoil"]] == [0.0] * 7, f"kayıp turunda perCoil faz sıfır değil: {d['perCoil']}"


def test_KRITIK_MT1_D1_dongu_hedef_YENIDEN_bulununca_kayip_sayaci_SIFIRDAN(ns, monkeypatch):
    """kayıp, kayıp, BULUNDU, kayıp, kayıp, kayıp → STOP yalnız 6. turda (bulunma sayacı 0'a çeker; 1 / −1 olsa 5. / hiç)."""
    olaylar, _ = _dongu_kos(ns, monkeypatch, [False, False, True, False, False, False])
    # 3. turda tek sürüş; sonra TAM N (3) kayıp turu → tek STOP + bildirim (6. tur). Sayaç bulunmada 1 kalsa 5. turda da STOP
    # (fazladan "stop"), −1 olsa 6 turda STOP hiç gelmezdi.
    assert olaylar == ["surus", "stop", "bildir"], olaylar


def test_KRITIK_MT1_D1_frame_kayip_sayaci_SEANSA_ait_eski_muhur_DOKUNMAZ(monkeypatch):
    """i7-F-2: `/frame` kayıp sayacı GÜNCEL seansın onayına aittir — yeni seans sayacı SIFIRDAN başlar, eski seansın mührüyle gelen
    kare sayaca dokunmaz ve 0 döner; bulunduğunda sayaç 0."""
    from pemf_backend.api import api_server as api

    monkeypatch.setattr(air, "_frame_kayip", {"onay": None, "seri": 0})
    seans = {"is_active": True, "onay_kimligi": "A"}
    monkeypatch.setattr(api, "_active_session", seans)
    a, b = {"onay": "A"}, {"onay": "B"}
    assert [air._frame_hedef_durumu(a, False) for _ in range(2)] == [1, 2]
    seans["onay_kimligi"] = "B"
    assert air._frame_hedef_durumu(b, False) == 1, "yeni seansın kayıp sayacı eski seansın sayısını DEVRALDI"
    assert air._frame_hedef_durumu(a, False) == 0, "eski mühürlü kare 0 dönmeli (sayaca dokunmaz)"
    assert air._frame_kayip == {"onay": "B", "seri": 1}
    assert air._frame_hedef_durumu(b, False) == 2
    assert air._frame_hedef_durumu(b, True) == 0 and air._frame_kayip["seri"] == 0
