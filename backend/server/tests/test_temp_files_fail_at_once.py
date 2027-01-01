# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 yayın öncesi deneme (YT-10, YT-11): veri klasörüne yazılamıyorsa istek hemen biter ve nedenini söyler.

Ölçülen: yazma izni olmayan klasörde «şablonu kaydet» 70 sn'de yanıt vermedi, bir çekirdek doldu (`tempfile` izin hatasında iki milyar kez yeniden
dener); ayar ve hasta kaydı «Sunucu hatası (beklenmeyen)» dedi. Yazma izni burada GERÇEKTEN kaldırılır (Windows erişim listesi)."""

from __future__ import annotations

import ast
import getpass
import os
import sqlite3
import subprocess
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok

SRC = [kok() / "backend" / "server" / "src", kok() / "backend" / "ai" / "src"]
TEXT = {
    "tr": "Veri klasörüne yazılamadı, işlem kaydedilmedi. Programı kapatıp yeniden açın; sürerse klasörün yazma izni kapalı olabilir, destek ekibine yazın.",
    "en": "Could not write to the data folder, so nothing was saved. Close and reopen the program; if this continues, the folder may be write-protected. Contact support.",
}


@pytest.fixture
def locked(tmp_path):
    """Yeni dosya / klasör açılamayan gerçek klasör."""
    folder = tmp_path / "kapali"
    folder.mkdir()
    if os.name != "nt":
        folder.chmod(0o555)
        yield folder
        folder.chmod(0o755)
        return
    who = f"{os.environ.get('USERDOMAIN', '.')}\\{getpass.getuser()}"
    icacls = str(Path(os.environ["SystemRoot"]) / "System32" / "icacls.exe")
    subprocess.run([icacls, str(folder), "/deny", f"{who}:(WD,AD)"], check=True, capture_output=True)
    yield folder
    subprocess.run([icacls, str(folder), "/remove:d", who], check=True, capture_output=True)


def in_time(call, seconds=20.0):
    """`call` bitmezse test sonsuza dek beklemez. Döner: istisna ya da sonuç."""
    box = {}

    def run():
        try:
            box["value"] = call()
        except BaseException as e:  # noqa: BLE001
            box["value"] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    t.join(seconds)
    assert not t.is_alive(), "yazılamayan klasörde işlem bitmiyor"
    return box["value"]


def test_CRITICAL_the_folder_without_permission_is_refused_at_once(locked):
    from pemf_backend.common.temp_files import new_temp_file, new_temp_folder

    assert isinstance(in_time(lambda: new_temp_file(locked)), PermissionError)
    assert isinstance(in_time(lambda: new_temp_folder(locked)), PermissionError)


def test_temp_file_is_open_new_and_named_as_asked(tmp_path):
    from pemf_backend.common.temp_files import new_temp_file, new_temp_folder

    paths = []
    for _ in range(3):
        fd, path = new_temp_file(tmp_path, prefix=".a-", suffix=".x")
        os.write(fd, b"a\nb")  # `fdopen` satır sonunu kendisi korur; ham yazıda bayrak korur
        os.close(fd)
        assert Path(path).read_bytes() == b"a\nb", "satır sonu değişti"
        paths.append(path)
    assert len(set(paths)) == 3 and all(Path(p).name.startswith(".a-") and p.endswith(".x") for p in paths)
    folder = Path(new_temp_folder(tmp_path, prefix="is-"))
    assert folder.is_dir() and folder.parent == tmp_path and folder.name.startswith("is-")


def _writers(monkeypatch, folder):
    from pemf_ai.cv_common import fixed_plane
    from pemf_backend.api import session_plan_router, settings_router
    from pemf_backend.cabin import cabin_camera, camera_id
    from pemf_backend.common import translate
    from pemf_backend.modules import module_registry

    monkeypatch.setattr(session_plan_router, "_dosya", lambda: folder / "seans_sablonlari.json")
    monkeypatch.setattr(settings_router, "_settings_file", str(folder / "system_settings.json"))
    monkeypatch.setattr(
        settings_router,
        "get_production_config",
        lambda: type("C", (), {"set": lambda *a, **k: None, "save": lambda s: None})(),
    )
    monkeypatch.setattr(cabin_camera, "_veri_koku", lambda: folder)
    monkeypatch.setattr(camera_id, "msmf_kameralar", lambda: [])
    monkeypatch.setattr(translate, "_veri_koku", lambda: folder)
    monkeypatch.setattr(module_registry, "_ayar_yolu", lambda: folder / "gelistirici_modulleri.json")
    return {
        "session template": lambda: session_plan_router._yaz([]),
        "settings": lambda: settings_router.save_settings({"clinic_name": "x"}),
        "cabin camera": lambda: cabin_camera.kamera_sec(0),
        "language": lambda: translate.cihaz_dili_yaz("en"),
        "modules": lambda: module_registry.gorunur_yaz(True),
        "calibration": lambda: fixed_plane._atomik_yaz(folder / "kal.json", b"{}"),
    }


NAMES = ["session template", "settings", "cabin camera", "language", "modules", "calibration"]


@pytest.mark.parametrize("name", NAMES)
def test_CRITICAL_no_writer_hangs_on_a_locked_folder(locked, monkeypatch, name):
    result = in_time(_writers(monkeypatch, locked)[name])
    assert isinstance(result, PermissionError) or getattr(result, "status_code", None) == 503, result
    assert list(locked.iterdir()) == []


@pytest.mark.parametrize("name", NAMES)
def test_COUNTER_the_same_writers_work_on_an_open_folder(tmp_path, monkeypatch, name):
    folder = tmp_path / "acik"
    folder.mkdir()
    result = in_time(_writers(monkeypatch, folder)[name])
    assert not isinstance(result, BaseException), result
    assert len(list(folder.iterdir())) == 1, "geçici dosya kaldı ya da dosya yazılmadı"


def test_no_product_code_asks_tempfile_for_a_named_folder():
    """`dir=` verilen `mkstemp` / `mkdtemp` / `NamedTemporaryFile` izinsiz klasörde bitmez → `common/temp_files`."""
    found = []
    for root in SRC:
        for path in root.rglob("*.py"):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if (
                    isinstance(node, ast.Call)
                    and getattr(node.func, "attr", getattr(node.func, "id", ""))
                    in ("mkstemp", "mkdtemp", "NamedTemporaryFile", "TemporaryDirectory")
                    and any(k.arg == "dir" for k in node.keywords)
                ):
                    found.append(f"{path.name}:{node.lineno}")
    assert found == []


# ── nedenini söyler ──────────────────────────────────────────────────────────────────────────────────────────────────
def _denied(path):
    return PermissionError(13, "Permission denied", str(path))


@pytest.fixture
def data_root(monkeypatch, tmp_path):
    from pemf_backend.common import user_errors

    root = tmp_path / "veri"
    root.mkdir()
    monkeypatch.setattr(user_errors, "get_app_data_directory", lambda: root)
    return root


@pytest.mark.parametrize("kind", ["file", "database", "wrapped"])
def test_CRITICAL_an_unexpected_write_failure_names_the_folder(data_root, kind):
    from pemf_backend.api import api_server

    def fail():
        if kind == "database":
            raise sqlite3.OperationalError("attempt to write a readonly database")
        error = _denied(data_root / "alt" / "a.json")
        if kind == "wrapped":
            raise RuntimeError("kaydedilemedi") from error
        raise error

    path = "/api/__yazilamaz"
    api_server.app.add_api_route(path, fail)
    route = api_server.app.router.routes.pop()
    api_server.app.router.routes.insert(0, route)
    try:
        client = TestClient(api_server.app, client=("127.0.0.1", 50997), raise_server_exceptions=False)
        for lang, text in TEXT.items():
            r = client.get(path, headers={"X-PEMF-Dil": lang})
            assert (r.status_code, r.json()["detail"]) == (507, text)
    finally:
        api_server.app.router.routes.remove(route)


def test_a_caught_write_failure_says_the_same(data_root):
    from pemf_backend.common import user_errors

    e = user_errors.http_error(_denied(data_root), "İşlem başarısız")
    assert (e.status_code, e.detail) == (507, TEXT["tr"])


def test_COUNTER_a_permission_fault_elsewhere_is_not_blamed_on_the_data_folder(data_root, tmp_path):
    from pemf_backend.common import user_errors

    others = [
        _denied(tmp_path / "veri2" / "x"),
        PermissionError("yetki yok"),
        sqlite3.OperationalError("database is locked"),
    ]
    assert [user_errors.data_folder_not_writable(e) for e in others] == [False] * 3


def test_CRITICAL_two_language_presses_at_once_are_both_saved(tmp_path, monkeypatch):
    """YE-8: «English»a hızlı iki basış — iki yazma aynı dosyayı aynı anda değiştirince Windows ikincisini reddediyor, istek 503 veriyordu."""
    from concurrent.futures import ThreadPoolExecutor

    from pemf_backend.common import translate

    monkeypatch.setattr(translate, "_veri_koku", lambda: tmp_path)
    with ThreadPoolExecutor(8) as pool:
        written = list(pool.map(translate.cihaz_dili_yaz, ["en", "tr"] * 60))
        read = list(pool.map(lambda _: translate.cihaz_dili_ayarli_mi(), range(60)))
    assert written == ["en", "tr"] * 60 and set(read) <= {"en", "tr"}
    assert list(tmp_path.glob("*.tmp")) == []


@pytest.mark.parametrize("busy_for,saved", [(3, True), (10**9, False)])
def test_a_busy_file_is_waited_for_a_moment_only(tmp_path, monkeypatch, busy_for, saved):
    from pemf_backend.common import temp_files

    (tmp_path / "new").write_text("yeni", encoding="utf-8")
    real, calls = os.replace, []

    def replace(a, b):
        calls.append(a)
        if len(calls) <= busy_for:
            raise PermissionError(13, "Erişim engellendi")
        real(a, b)

    monkeypatch.setattr(temp_files.os, "replace", replace)
    monkeypatch.setattr(temp_files, "REPLACE_WAIT_S", 0.3)
    if saved:
        temp_files.replace_when_free(tmp_path / "new", tmp_path / "old")
        assert (tmp_path / "old").read_text(encoding="utf-8") == "yeni" and len(calls) == 4
    else:
        with pytest.raises(PermissionError):
            temp_files.replace_when_free(tmp_path / "new", tmp_path / "old")
        assert not (tmp_path / "old").exists()
