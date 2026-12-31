# -*- coding: utf-8 -*-
"""SHP-15 (R243 D:G2a) — açılıştaki iki AI ısıtması aynı anda ağır paket KURMAZ (A9 sınıfı içe aktarma yarışı).

ÖLÇÜLEN KUSUR (SURUM-243 SHP-15 "deneme ortamında scratch warmup atlandı … albumentations — açılıştaki eşzamanlı import yarışı mı,
bak"; R243 D:G2a ölçüsü): istem 135 DY düzeneğinin GERÇEK backend günlüklerinde yara modeli ısıtması 9 açılışın 6'sında
`scratch warmup atlandı (model/cell hazır değil): 'sklearn.decomposition._dict_learning'` · `'huggingface_hub.utils._telemetry'` ·
`'albumentations.augmentations.text.transforms'` · `'albucore.functions'` … ile DÜŞTÜ (modül adı koşudan koşuya değişiyor — A9'un
`sys.modules.pop` yarış imzası; `dy1/kanit/backend_service.log`, `dy2/kanit/acilis_0935_149sn.log`). Neden: `backend_service`
ses ısıtması (`ai-warmup`) modülü A9 kilidiyle alıyor ama `audio_to_mel_image`'ı kilit DIŞINDA çağırıyordu — librosa ilk çağrıda
sklearn / scipy … TEMBEL içe aktarır (DY'de 75 sn sürdü); aynı anda yara modeli ısıtması (`scratch-warmup`) kilit altında
celldetection → albumentations / huggingface_hub kuruyordu. Kilitsiz taraf A9'u deliyordu: ısıtma düşer (ilk yara analizi ~33 sn) ve
yarım kalan modül süreç boyunca öteki AI uçlarını zehirleyebilir (A9: tek koşumda 38 × 500).
İSTENEN: ön-işleme çağrısı da süreç-geneli kilit (`pemf_backend.ai.heavy_import._KILIT`, RLock) altında; kilit `_KILIT_BEKLEME_SN` içinde
alınamazsa agir_import ile AYNI kural (kilitsiz + UYARI — donmak 500'den kötü).
"""

from __future__ import annotations

import logging
import threading
import types

import pemf_backend.backend_service as bs
import pytest

from pemf_testkit.shared.KP_backend_service_startup_helpers import _gunlukcu, _SatirIciThread
from pemf_testkit.time_limit import DUZENEK_SN

_GercekThread = (
    threading.Thread
)  # fikstür `threading.Thread`'i satır içine çevirir; kilit tutan yardımcılar GERÇEK iş parçacığında


@pytest.fixture
def ses(monkeypatch):
    import pemf_backend.ai.heavy_import as ai

    monkeypatch.delenv("PEMF_AI_WARMUP", raising=False)
    monkeypatch.setattr(threading, "Thread", _SatirIciThread)
    kayit = {"kilitte": []}

    def _mel(yol):
        kayit["kilitte"].append(ai._KILIT._is_owned())
        return "mel"

    monkeypatch.setattr(ai, "agir_import", lambda ad: types.SimpleNamespace(audio_to_mel_image=_mel))
    return kayit


def test_KRITIK_ses_on_islemesi_A9_KILIDI_altinda_cagrilir(ses):
    lg, h = _gunlukcu("shp15_kilit")
    bs._start_ai_warmup_safe(lg)
    assert ses["kilitte"] == [True], (
        "audio_to_mel_image kilit DIŞINDA çağrıldı — yara ısıtmasıyla eşzamanlı içe aktarma (A9)"
    )
    assert any(m.startswith("AI ısıtma tamam (ses ön-işleme):") for m in h.metinler(logging.INFO))


def test_KRITIK_ses_isitmasi_bitince_kilit_BIRAKILIR(ses):
    import pemf_backend.ai.heavy_import as ai

    lg, _h = _gunlukcu("shp15_birakir")
    bs._start_ai_warmup_safe(lg)
    alindi = []

    def _dene():
        ok = ai._KILIT.acquire(timeout=DUZENEK_SN)
        alindi.append(ok)
        if ok:
            ai._KILIT.release()

    t = _GercekThread(target=_dene, daemon=True)
    t.start()
    t.join(DUZENEK_SN)
    assert alindi == [True], "ısıtma kilidi bırakmadı (öteki AI içe aktarmaları 120 sn bekler)"


def test_kilit_ALINAMAZSA_kilitsiz_cagrilir_UYARI(ses, monkeypatch):
    import pemf_backend.ai.heavy_import as ai

    monkeypatch.setattr(ai, "_KILIT_BEKLEME_SN", 0.05)
    tutuldu, birak = threading.Event(), threading.Event()

    def _tut():
        with ai._KILIT:
            tutuldu.set()
            birak.wait(DUZENEK_SN)

    t = _GercekThread(target=_tut, daemon=True)
    t.start()
    assert tutuldu.wait(DUZENEK_SN)
    try:
        lg, h = _gunlukcu("shp15_kilitsiz")
        bs._start_ai_warmup_safe(lg)
        assert ses["kilitte"] == [False]
        assert any("KİLİTSİZ" in m for m in h.metinler(logging.WARNING)), h.metinler(logging.WARNING)
        assert any(m.startswith("AI ısıtma tamam") for m in h.metinler(logging.INFO))
    finally:
        birak.set()
        t.join(DUZENEK_SN)
