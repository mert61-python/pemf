# Author: mertaygn, cglrgrkn
"""Y812 (2.4.5): Elmer'in inmesi, kurulması, kaldırılması (`simulation/elmer_package.py`).

Ağ yok: `opener` sahte (bayt bayt sunar, `Range` ile sürdürür, istenen yerde kopar). Paket sabitleri (`ARCHIVE_SIZE`, `ARCHIVE_SHA256`,
`FILES`) testin küçük paketininkiyle değiştirilir; dosya sistemi ve özet denetimi gerçek.
"""

from __future__ import annotations

import errno
import hashlib
import io
import re
import threading
import time
import types
import urllib.error
import zipfile

import pytest
from pemf_backend.simulation import elmer_package as ep

CONTENT = {
    "bin/ElmerSolver.exe": b"MZ" + bytes(range(256)) * 40,
    "share/elmersolver/lib/elements.def": b"tanim\n" * 300,
    "NOTICE.txt": b"GPL",
}


def _zip(content: dict) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_STORED) as archive:
        for name, data in content.items():
            archive.writestr(name, data)
    return buffer.getvalue()


class _Server:
    """`opener(url, timeout, headers)`: `data`yı sunar; `cut` baytta bağlantıyı koparır (bir kez); `ranges=False` ise Range'i yok sayar."""

    def __init__(self, data: bytes):
        self.data, self.cut, self.ranges, self.error, self.gate = data, None, True, None, None
        self.requests: list[dict] = []
        self.reads = 0

    def __call__(self, url, timeout, headers):
        assert url == ep.URL
        self.requests.append(headers)
        if self.error is not None:
            raise self.error
        offset = 0
        if self.ranges and "Range" in headers:
            offset = int(re.fullmatch(r"bytes=(\d+)-", headers["Range"])[1])
        return _Response(self, offset, 206 if offset else 200)


class _Response:
    def __init__(self, server, offset, status):
        self.server, self.position, self.status = server, offset, status
        self.headers = {"Content-Range": f"bytes {offset}-{len(server.data) - 1}/{len(server.data)}"} if offset else {}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self, size):
        server = self.server
        server.reads += 1
        if server.gate is not None:
            server.gate.wait(10)
        if server.cut is not None and self.position >= server.cut:
            server.cut = None
            raise ConnectionResetError("koptu")
        end = min(self.position + size, len(server.data), *([server.cut] if server.cut is not None else []))
        block = server.data[self.position : end]
        self.position = end
        return block


@pytest.fixture
def kit(monkeypatch, tmp_path):
    """Küçük paket + sahte sunucu + boş kurulum kökü."""

    def use(data: bytes, content: dict = CONTENT):
        monkeypatch.setattr(ep, "ARCHIVE_SIZE", len(data))
        monkeypatch.setattr(ep, "ARCHIVE_SHA256", hashlib.sha256(data).hexdigest())
        monkeypatch.setattr(ep, "FILES", {n: (len(b), hashlib.sha256(b).hexdigest()) for n, b in content.items()})
        return _Server(data)

    monkeypatch.setattr(ep, "supported", lambda: True)
    monkeypatch.setattr(ep, "CHUNK", 1000)
    server = use(_zip(CONTENT))
    package = ep.ElmerPackage(tmp_path / "elmer", server)
    return types.SimpleNamespace(package=package, server=server, use=use, root=tmp_path / "elmer")


def _finish(package) -> dict:
    package._thread.join(20)
    assert not package._thread.is_alive()
    return package.status()


def test_download_verifies_unpacks_and_leaves_no_leftovers(kit):
    before = kit.package.status()
    assert (before["durum"], before["yarim"], before["neden"]) == ("yok", 0, "")
    assert before["boyut"] == len(kit.server.data) and before["kurulu_boyut"] == sum(map(len, CONTENT.values()))
    assert kit.package.start() is True
    assert _finish(kit.package)["durum"] == "hazir"
    for name, data in CONTENT.items():
        assert (kit.package.folder / name).read_bytes() == data
    assert [p.name for p in kit.root.iterdir()] == [ep.VERSION], "yarım dosya / geçici klasör kaldı"
    assert kit.package.verified_solver() == kit.package.folder / ep.SOLVER
    assert kit.package.start() is False and len(kit.server.requests) == 1, "kuruluyken yeniden indirdi"
    assert "Range" not in kit.server.requests[0]


def test_progress_is_visible_and_second_start_does_not_open_a_second_download(kit):
    kit.server.gate = threading.Event()
    kit.package.start()
    assert kit.package.start() is True
    state = kit.package.status()
    assert (state["durum"], state["yuzde"], state["yarim"]) == ("iniyor", 0, 0)
    kit.package._received = len(kit.server.data) // 2
    assert kit.package.status()["yuzde"] in (49, 50) and kit.package.status()["inen"] == len(kit.server.data) // 2
    kit.server.gate.set()
    assert _finish(kit.package)["durum"] == "hazir" and len(kit.server.requests) == 1


def test_KRITIK_file_that_does_not_match_is_never_unpacked(kit):
    kit.server.data = kit.server.data[:-1] + bytes([kit.server.data[-1] ^ 1])
    kit.package.start()
    state = _finish(kit.package)
    assert (state["durum"], state["neden"], state["yarim"]) == ("hata", "dosya_bozuk", 0)
    assert list(kit.root.iterdir()) == [] and kit.package.verified_solver() is None


def test_longer_file_than_pinned_is_rejected(kit):
    kit.server.data += b"x" * 5000
    kit.package.start()
    assert _finish(kit.package)["neden"] == "dosya_bozuk"
    assert list(kit.root.iterdir()) == []


def test_broken_connection_keeps_the_part_and_resumes_where_it_stopped(kit):
    kit.server.cut = 3000
    kit.package.start()
    state = _finish(kit.package)
    assert (state["durum"], state["neden"], state["yarim"]) == ("hata", "internet_yok", 3000)
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir"
    assert kit.server.requests[1]["Range"] == "bytes=3000-"


def test_server_that_ignores_range_starts_from_zero(kit):
    kit.server.cut, kit.server.ranges = 3000, False
    kit.package.start()
    _finish(kit.package)
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir"


def test_connection_closed_early_is_internet_error(kit):
    whole, kit.server.data = kit.server.data, kit.server.data[:2500]
    kit.package.start()
    assert _finish(kit.package)["neden"] == "internet_yok"
    kit.server.data = whole
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir"


def test_complete_part_is_not_downloaded_again_and_oversized_part_is_dropped(kit):
    kit.root.mkdir()
    kit.package._part.write_bytes(kit.server.data)
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir" and kit.server.requests == []
    kit.package.remove()
    kit.package._part.write_bytes(kit.server.data + b"fazla")
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir" and "Range" not in kit.server.requests[0]


@pytest.mark.parametrize("code, reason", [(404, "kaynak_yok"), (410, "kaynak_yok"), (500, "sunucu"), (416, "sunucu")])
def test_http_errors_have_their_own_reason(kit, code, reason):
    kit.root.mkdir()
    kit.package._part.write_bytes(kit.server.data[:100])
    kit.server.error = urllib.error.HTTPError(ep.URL, code, "x", {}, None)
    kit.package.start()
    state = _finish(kit.package)
    assert (state["durum"], state["neden"]) == ("hata", reason)
    assert state["yarim"] == (0 if code == 416 else 100)


@pytest.mark.parametrize(
    "error, reason", [(urllib.error.URLError("dns"), "internet_yok"), (RuntimeError("beklenmeyen"), "acilamadi")]
)
def test_unreachable_page_and_unexpected_errors(kit, error, reason):
    kit.server.error = error
    kit.package.start()
    assert _finish(kit.package)["neden"] == reason


def test_cancel_deletes_the_part_and_returns_without_waiting_for_the_network(kit):
    kit.server.gate = threading.Event()
    kit.package.start()
    started = time.monotonic()
    kit.package.cancel()
    assert time.monotonic() - started < 2 and kit.package.status()["durum"] == "yok"
    kit.server.gate.set()
    assert (_finish(kit.package)["durum"], kit.package.status()["neden"]) == ("yok", "")
    assert kit.server.reads <= 1 and list(kit.root.iterdir()) == []  # gerisi indirilmez
    kit.package.start()  # vazgeçtikten sonra yeniden indirilebilir
    assert _finish(kit.package)["durum"] == "hazir"


def test_start_right_after_cancel_waits_for_the_old_download(kit):
    kit.server.gate = threading.Event()
    kit.package.start()
    old = kit.package._thread
    kit.package.cancel()
    threading.Timer(0.2, kit.server.gate.set).start()
    assert kit.package.start() is True and not old.is_alive()
    assert _finish(kit.package)["durum"] == "hazir"


def test_cancel_deletes_an_old_part_when_nothing_is_running(kit):
    kit.server.cut = 2000
    kit.package.start()
    assert _finish(kit.package)["yarim"] == 2000
    kit.package.cancel()
    assert (kit.package.status()["durum"], kit.package.status()["yarim"]) == ("yok", 0)


def test_cancel_during_unpacking_does_not_install(kit, monkeypatch):
    real = zipfile.ZipFile

    def cancelling(*a, **k):
        kit.package._cancel.set()
        return real(*a, **k)

    monkeypatch.setattr(ep.zipfile, "ZipFile", cancelling)
    kit.package.start()
    assert _finish(kit.package)["durum"] == "yok" and list(kit.root.iterdir()) == []


@pytest.mark.parametrize("extra", ["../disari.txt", "bin/baska.dll", "C:/disari.txt"])
def test_KRITIK_archive_with_unlisted_names_writes_nothing(kit, extra, tmp_path):
    server = kit.use(_zip({**CONTENT, extra: b"kotu"}))
    package = ep.ElmerPackage(kit.root, server)
    package.start()
    assert _finish(package)["neden"] == "dosya_bozuk"
    assert [p for p in tmp_path.rglob("*") if p.is_file()] == []


def test_archive_whose_file_differs_from_the_table_is_rejected(kit, monkeypatch):
    size, _ = ep.FILES["NOTICE.txt"]
    monkeypatch.setitem(ep.FILES, "NOTICE.txt", (size, "0" * 64))
    kit.package.start()
    assert _finish(kit.package)["neden"] == "dosya_bozuk" and list(kit.root.iterdir()) == []


def test_damaged_archive_is_rejected(kit):
    package = ep.ElmerPackage(kit.root, kit.use(b"zip degil" * 100))
    package.start()
    assert _finish(package)["neden"] == "dosya_bozuk" and list(kit.root.iterdir()) == []


@pytest.mark.parametrize("number, reason", [(errno.ENOSPC, "disk_yeri"), (errno.EACCES, "acilamadi")])
def test_disk_errors_while_unpacking(kit, monkeypatch, number, reason):
    def fail(*_):
        raise OSError(number, "disk")

    monkeypatch.setattr(ep.os, "replace", fail)
    kit.package.start()
    assert _finish(kit.package)["neden"] == reason


def test_no_space_refuses_before_downloading(kit, monkeypatch):
    need = len(kit.server.data) + sum(map(len, CONTENT.values())) + ep.SPARE_BYTES
    monkeypatch.setattr(ep.shutil, "disk_usage", lambda _: types.SimpleNamespace(free=need - 1))
    with pytest.raises(ep.PackageError) as e:
        kit.package.start()
    assert e.value.reason == "disk_yeri" and kit.server.requests == [] and kit.package.status()["durum"] == "yok"
    monkeypatch.setattr(ep.shutil, "disk_usage", lambda _: types.SimpleNamespace(free=need))
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir"


def test_KRITIK_changed_file_of_same_size_is_not_run(kit):
    kit.package.start()
    _finish(kit.package)
    solver = kit.package.folder / ep.SOLVER
    data = bytearray(solver.read_bytes())
    data[10] ^= 1
    solver.write_bytes(data)
    assert kit.package.installed() and kit.package.verified_solver() is None
    solver.unlink()
    assert not kit.package.installed() and kit.package.verified_solver() is None
    kit.package.start()  # bozuk kurulumun üstüne kurar
    assert _finish(kit.package)["durum"] == "hazir" and kit.package.verified_solver() is not None


def test_remove_deletes_the_program_and_old_leftovers_are_cleaned(kit):
    kit.root.mkdir()
    (kit.root / ".eski").mkdir()
    (kit.root / "elmer-25.0.zip.part").write_bytes(b"x")
    (kit.root / "not.txt").write_bytes(b"x")
    kit.package.start()
    assert _finish(kit.package)["durum"] == "hazir"
    assert sorted(p.name for p in kit.root.iterdir()) == [ep.VERSION, "not.txt"]
    kit.package.remove()
    assert kit.package.status()["durum"] == "yok" and [p.name for p in kit.root.iterdir()] == ["not.txt"]
    kit.package.remove()  # ikinci kez de sessiz


def test_only_windows_is_supported(monkeypatch):
    for platform, expected in (("win32", True), ("linux", False), ("darwin", False)):
        monkeypatch.setattr(ep.sys, "platform", platform)
        assert ep.supported() is expected


def test_remove_before_any_download_in_this_run(kit):
    folder = kit.root / ep.VERSION
    folder.mkdir(parents=True)
    kit.package.remove()
    assert list(kit.root.iterdir()) == []


def test_unsupported_system_says_so(kit, monkeypatch):
    monkeypatch.setattr(ep, "supported", lambda: False)
    assert kit.package.status()["durum"] == "desteklenmiyor"
    with pytest.raises(ep.PackageError) as e:
        kit.package.start()
    assert e.value.reason == "desteklenmiyor"


def test_install_root_is_the_launchers_big_parts_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("PEMF_AI_MODELS_DIR", str(tmp_path / "ai_models"))
    assert ep.install_root() == tmp_path / "ai_models" / "elmer" == ep.ElmerPackage().root
    monkeypatch.setenv("PEMF_AI_MODELS_DIR", " ")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "yerel"))
    assert ep.install_root() == tmp_path / "yerel" / "PEMF_Elmer"


def test_pinned_constants_are_ours_and_complete():
    from pemf_backend.update.update_manager import _validate_installer_url

    assert _validate_installer_url(ep.URL) == (True, "")
    assert ep.URL.endswith("/" + ep.ARCHIVE) and ep.VERSION in ep.ARCHIVE
    assert re.fullmatch(r"[0-9a-f]{64}", ep.ARCHIVE_SHA256) and 10_000_000 < ep.ARCHIVE_SIZE < 40_000_000
    assert ep.SOLVER in ep.FILES and all(
        size > 0 and re.fullmatch(r"[0-9a-f]{64}", sha) for size, sha in ep.FILES.values()
    )
    assert not any(".." in name or name.startswith("/") or ":" in name for name in ep.FILES)
    assert {"NOTICE.txt", "licenses/GPL-2.txt", "licenses/LGPL-2.1.txt"} <= set(ep.FILES), (
        "GPL metinleri paketin içinde"
    )


def test_default_opener_is_the_updaters_pinned_one(kit, monkeypatch):
    from pemf_backend.update import update_manager

    monkeypatch.setattr(update_manager, "_pinli_ac", kit.server)
    package = ep.ElmerPackage(kit.root)
    package.start()
    assert _finish(package)["durum"] == "hazir" and kit.server.requests[0]["User-Agent"] == "pemf-updater"
