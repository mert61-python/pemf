# -*- coding: utf-8 -*-
"""BG58 · BG88 · BG89 (2.4.4): kullanıcının çaresine bakabileceği hata genel iletiyle ÖRTÜLMEZ — model paketi kurulu değil, dosya bozuk ya da
çok büyük, disk dolu. Tek ortak sınıflandırıcı `common/user_errors.py`; bilinmeyen hata yine kısa genel ileti verir (iç ayrıntı sızmaz)."""

from __future__ import annotations

import base64
import contextlib
import errno
import io
import re
import sqlite3
import wave

import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pemf_backend.common import translate as ceviri
from pemf_backend.common import user_errors

from pemf_testkit import cross as capraz

VISION = "landmark segmentation thermal reticulocytes em_petri kidney_ct histopath cat_organ".split()


def _t(key, lang, **v):
    return ceviri.t(key, dil=lang, **v)


def _png() -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.fromarray((np.random.default_rng(1).random((300, 400, 3)) * 255).astype("uint8")).save(out, "PNG")
    return out.getvalue()


@pytest.fixture
def client(monkeypatch):
    from pemf_backend.api import ai_router, api_server

    monkeypatch.setenv("PEMF_AI_DOMAIN_GUARD", "0")
    monkeypatch.setattr(ai_router, "_models", {})
    api_server.app.dependency_overrides[ai_router.require_research] = lambda: None
    try:
        yield TestClient(api_server.app, client=("127.0.0.1", 50999), raise_server_exceptions=False)
    finally:
        api_server.app.dependency_overrides.pop(ai_router.require_research, None)


@pytest.fixture
def no_models(monkeypatch):
    """Model paketi hiç kurulmamış bilgisayar: ne kurulu kökte ne modülün yanında ağırlık var."""
    from pemf_backend.ai import model_downloader as md

    real = md.resource_path
    monkeypatch.setattr(md, "find_installed_model", lambda *a, **k: None)
    monkeypatch.setattr(
        md, "resource_path", lambda p: real(p) + ".none" if re.search(r"\.(onnx|pt|pkl)$", str(p)) else real(p)
    )


# ── BG58: model paketi kurulu değil ──────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("lang", ["tr", "en"])
@pytest.mark.parametrize("name", VISION)
def test_missing_model_package_is_said_with_how_to_install_it(client, no_models, name, lang):
    if name == "cat_organ":  # kedi organ modülü ağırlığını kendi klasöründe arar; aynı hatayı aynı metinle verir
        capraz.paket_yoksa_atla("pemf_ai.inference_cat_organ")
    r = client.post(
        f"/api/ai/vision/{name}", files={"file": ("a.png", _png(), "image/png")}, headers={"X-PEMF-Dil": lang}
    )
    assert (r.status_code, r.json()["detail"]) == (503, _t("ai.hata.modelPaketiYok", lang)), r.text[:300]


def test_the_instruction_uses_the_launchers_own_button_names():
    """Çare, başlatıcıda gerçekten yazan düğmelerle anlatılır (TR + EN)."""
    import json

    from pemf_testkit import kok

    for lang in ("tr", "en"):
        ui = json.dumps(json.loads((kok() / "launcher" / "i18n" / f"{lang}.json").read_text(encoding="utf-8")))
        for key in ("ai.hata.modelPaketiYok", "ai.hata.scratchKurulum"):
            quoted = re.findall(r"'([^']+)'", _t(key, lang))
            assert len(quoted) == 3, (key, lang, quoted)
            for label in quoted:
                assert json.dumps(label)[1:-1] in ui, f"{label!r} başlatıcıda yok"


@pytest.mark.parametrize(
    "error,missing",
    [
        (FileNotFoundError("Model bulunamadı: ai_hub/x/yolo.onnx. Modeller …"), True),
        (FileNotFoundError(errno.ENOENT, "No such file", "C:/x/model.pt"), True),
        (RuntimeError("segmentasyon: YOLO model yok: C:/x/yolov8m-seg.onnx"), True),
        (RuntimeError("pose: detector ONNX yok: C:/x/fasterrcnn.onnx"), True),
        (RuntimeError("[ONNXRuntimeError] : 3 : NO_SUCHFILE : Load model from C:/x/a.onnx failed"), True),
        (FileNotFoundError(errno.ENOENT, "No such file", "C:/x/tablo.csv"), False),
        (RuntimeError("model yok"), False),
        (RuntimeError("C:/x/a.onnx: tensör boyutu uymuyor"), False),
        (KeyError("a.onnx"), False),
    ],
)
def test_only_a_missing_weight_file_counts_as_a_missing_package(error, missing):
    assert user_errors.model_missing(error) is missing
    try:
        try:
            raise error
        except Exception as inner:
            raise RuntimeError("sarılmış") from inner
    except RuntimeError as outer:
        assert user_errors.model_missing(outer) is missing, "zincirdeki neden görülmedi"


# ── BG89: bozuk, yarım, çok büyük dosya ──────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_half_downloaded_image_is_called_damaged(client, lang):
    half = _png()[:4000]
    r = client.post(
        "/api/ai/vision/landmark", files={"file": ("a.png", half, "image/png")}, headers={"X-PEMF-Dil": lang}
    )
    assert (r.status_code, r.json()["detail"]) == (422, _t("ai.hata.dosyaBozuk", lang)), r.text[:300]


@pytest.mark.parametrize("content", [b"ID3" + bytes(range(256)) * 40, b"kisa"], ids=["bozuk-mp3", "bos-gibi"])
def test_broken_sound_file_is_called_damaged(client, content):
    r = client.post("/api/ai/sound/cat", files={"file": ("a.mp3", content, "audio/mpeg")})
    assert (r.status_code, r.json()["detail"]) == (422, _t("ai.hata.dosyaBozuk", "tr")), r.text[:300]


def test_silent_sound_keeps_its_own_message(client):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(22050), w.writeframes(bytes(2 * 22050))
    r = client.post("/api/ai/sound/cat", files={"file": ("a.wav", out.getvalue(), "audio/wav")})
    assert (r.status_code, r.json()["detail"]) == (422, _t("ai.hata.sesSessiz", "tr"))


def test_too_large_image_and_sound_say_the_limit(client, monkeypatch):
    from pemf_backend.api import ai_router

    png = _png()
    monkeypatch.setattr(ai_router, "_MAX_IMAGE_BYTES", 1024 * 1024)
    big = client.post("/api/ai/vision/landmark", files={"file": ("a.png", png + bytes(1024 * 1024), "image/png")})
    assert (big.status_code, big.json()["detail"]) == (413, _t("ai.hata.dosyaBuyuk", "tr", sinir="1 MB"))
    # kameradan gelen metin (base64): önce uzunluğundan, sınırın hemen üstündeyse çözülünce; ayrı analiz bilgisayarı da aynı sınırı söyler
    for extra in (4096, 60):
        text = base64.b64encode(b"x" * (1024 * 1024 + extra)).decode()
        sent = client.post("/api/ai/vision/landmark", data={"image_base64": text})
        assert (sent.status_code, sent.json()["detail"]) == (413, _t("ai.hata.dosyaBuyuk", "tr", sinir="1 MB")), extra
    with monkeypatch.context() as remote:
        remote.setattr(ai_router, "ai_service_enabled", lambda: True)
        far = client.post("/api/ai/vision/landmark", files={"file": ("a.png", b"x" * (1024 * 1024 + 60), "image/png")})
    assert (far.status_code, far.json()["detail"]) == (413, _t("ai.hata.dosyaBuyuk", "tr", sinir="1 MB"))
    monkeypatch.setattr(ai_router, "_MAX_IMAGE_BYTES", 25 * 1024 * 1024)
    monkeypatch.setattr(ai_router, "_MAX_IMAGE_PIXELS", 50_000)
    wide = client.post("/api/ai/vision/landmark", files={"file": ("a.png", png, "image/png")})
    assert (wide.status_code, wide.json()["detail"]) == (413, _t("ai.hata.dosyaBuyuk", "tr", sinir="0 MP"))
    loud = client.post("/api/ai/sound/cat", files={"file": ("a.wav", bytes(25 * 1024 * 1024 + 1), "audio/wav")})
    assert (loud.status_code, loud.json()["detail"]) == (413, _t("ai.hata.dosyaBuyuk", "tr", sinir="25 MB"))


# ── BG88: disk dolu ──────────────────────────────────────────────────────────────────────────────────────────────────
FULL = sqlite3.OperationalError("database or disk is full")


def _winerror(code):
    e = OSError(errno.EINVAL, "yazma")
    e.winerror = code
    return e


@pytest.mark.parametrize(
    "error,full",
    [
        (OSError(errno.ENOSPC, "No space left on device"), True),
        (_winerror(112), True),
        (_winerror(39), True),
        (FULL, True),
        (sqlite3.OperationalError("database is locked"), False),
        (OSError(errno.EACCES, "Permission denied"), False),
        (RuntimeError("database or disk is full"), False),
    ],
)
def test_disk_full_is_recognised_from_the_real_error(error, full):
    assert user_errors.disk_full(error) is full
    wrapped = RuntimeError("Failed to add patient")
    wrapped.__cause__ = error
    assert user_errors.disk_full(wrapped) is full


def test_a_cause_that_points_to_itself_does_not_loop():
    a, b = RuntimeError("a"), RuntimeError("b")
    a.__context__, b.__context__ = b, a
    assert [str(x) for x in user_errors.causes(a)] == ["a", "b"]


def test_the_treatment_database_guard_counts_as_disk_full(monkeypatch):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB.__new__(TreatmentHistoryDB)
    monkeypatch.setattr(db, "get_disk_space_status", lambda: {"critical": True, "free_mb": 3, "threshold_mb": 200})
    with pytest.raises(RuntimeError, match="critical: 3MB < 200MB") as e:
        db._ensure_write_guardrail()
    assert user_errors.disk_full(e.value)


@pytest.fixture
def patients(tmp_path, monkeypatch):
    from pemf_backend.api import patient_router as pr
    from pemf_backend.database.patient_database import PatientDatabase

    db = PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr(pr, "get_patient_database", lambda: db)
    return db


@pytest.mark.parametrize("lang", ["tr", "en"])
@pytest.mark.parametrize("update", [False, True], ids=["yeni", "guncelle"])
def test_saving_a_patient_on_a_full_disk_says_so(client, patients, monkeypatch, update, lang):
    """GERÇEK "database or disk is full": veritabanının büyümesi durdurulur (`max_page_count`)."""
    pid = patients.add_patient({"name": "Boncuk"})
    real = patients._get_connection

    @contextlib.contextmanager
    def no_room():
        with real() as conn:
            conn.execute(f"PRAGMA max_page_count = {conn.execute('PRAGMA page_count').fetchone()[0]}")
            yield conn

    monkeypatch.setattr(patients, "_get_connection", no_room)
    body = {"name": "Boncuk", "breed": "x" * 200_000} | ({"id": pid} if update else {})
    r = client.post("/api/patients", json=body, headers={"X-PEMF-Dil": lang})
    assert (r.status_code, r.json()["detail"]) == (507, _t("hata.diskDolu", lang)), r.text[:300]
    monkeypatch.setattr(patients, "_get_connection", real)
    assert [p["breed"] for p in patients.search_patients("")] == [""], "yarım kayıt kaldı"


def test_updating_a_patient_still_reports_other_database_errors_as_before(client, patients, monkeypatch):
    def locked():
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(patients, "_get_connection", locked)
    r = client.post("/api/patients", json={"id": "P-1", "name": "Boncuk"})
    assert (r.status_code, r.json()["status"]) == (200, "error")


@pytest.mark.parametrize(
    "path",
    [
        "/api/history/export_pdf",
        "/api/history/export_csv",
        "/api/history/export_patient_pdf",
        "/api/history/7/coil_runs.csv",
    ],
)
def test_exports_on_a_full_disk_say_so(client, monkeypatch, path):
    from pemf_backend.api import api_server, history_router

    def full(*a, **k):
        raise OSError(errno.ENOSPC, "No space left on device")

    class Db:
        def __getattr__(self, name):
            return full

    monkeypatch.setitem(api_server.app.dependency_overrides, history_router.get_db, lambda: Db())
    monkeypatch.setattr(history_router, "_diske_kaydet", full)
    monkeypatch.setattr(history_router, "get_pdf_generator", full, raising=False)
    r = client.get(path, params={"session_ids": "1", "patient_name": "x", "kaydet": 1})
    assert (r.status_code, r.json()["detail"]) == (507, _t("hata.diskDolu", "tr")), r.text[:300]


def test_unknown_errors_stay_short_and_leak_nothing():
    from pemf_backend.api import ai_router

    secret = RuntimeError("C:/gizli/yol")
    assert user_errors.as_http(secret) is None
    generic = user_errors.http_error(secret, "İşlem başarısız")
    assert (generic.status_code, generic.detail) == (500, "İşlem başarısız")
    own = HTTPException(status_code=404, detail="yok")
    assert user_errors.http_error(own, "x") is own
    e = ai_router._ai_fail("Etiket", secret)
    assert (e.status_code, e.detail) == (500, "Etiket")


def test_unhandled_disk_full_anywhere_gives_the_same_message(monkeypatch):
    import asyncio
    import json

    from pemf_backend.api import api_server
    from starlette.requests import Request

    scope = {"type": "http", "method": "POST", "path": "/x", "headers": [(b"x-pemf-dil", b"en")], "query_string": b""}
    r = asyncio.run(api_server._unhandled_exception_handler(Request(scope), FULL))
    body = json.loads(r.body)
    assert (r.status_code, body["detail"]) == (507, _t("hata.diskDolu", "en")) and body["error_id"]
    r = asyncio.run(api_server._unhandled_exception_handler(Request(scope), RuntimeError("x")))
    assert (r.status_code, json.loads(r.body)["detail"]) == (500, _t("hata.beklenmeyen", "en"))
