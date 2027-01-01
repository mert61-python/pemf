# Author: mertaygn, cglrgrkn
"""Simülasyon hesaplarının sırası: aynı anda TEK çözücü süreci, geliş sırasıyla (2.4.5, Y812 · Y848).

İki hesap aynı sırayı paylaşır: hocanın kedi kesiti (Elmer, `cat_field.py`) ve ölçüsü yazılan kedinin elektrik alanı (`own_cat.py`, Elmer istemez).
Süreç konsol penceresi açmaz, DÜŞÜK öncelikle ve tek iş parçacığıyla koşar; ana sunucu ölürse o da ölür (`job_guard`). Geçici klasör
(Elmer'inki kendi klasörünün, ötekininki sistemin geçici klasörünün içinde) her durumda silinir; sunucu çökerse kalanı sonraki hesap siler.
Sonuçlar yalnız bellekte, son `KEEP` hesap; program yeniden açılınca sıra boştur.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path

from pemf_backend.common import hidden_process
from pemf_backend.common.loop_safety import dongu_hatasini_bildir
from pemf_backend.common.subprocesses import DUSUK_ONCELIK, TEK_IS_PARCACIGI, komut
from pemf_backend.common.temp_files import new_temp_folder
from pemf_backend.simulation import cat_field, job_guard, own_cat

logger = logging.getLogger(__name__)

TIME_LIMIT_S = 120
#: Süren hesapta seans denetiminin aralığı.
BLOCK_CHECK_S = 0.5
MAX_WAITING = 5
KEEP = 20
#: Ölçülü kedinin sonucu ~2,3 MB'tır; sayfa onu bir kez alıp kendinde saklar.
KEEP_OWN = 3
FOLDER_PREFIX = ".run_"
OWN_FOLDER_PREFIX = "pemf_kedi_alani_"
WAITING, RUNNING, DONE, FAILED, CANCELLED = "sirada", "hesapliyor", "bitti", "hata", "vazgecildi"


class QueueFull(Exception):
    pass


class _Stopped(Exception):
    pass


class _Run:
    def __init__(self, settings: dict, own: bool = False):
        self.id = uuid.uuid4().hex
        self.settings = settings
        #: ölçülü kedinin elektrik alanı mı (yoksa Elmer'in kedi kesiti)
        self.own = own
        self.percent = 0
        self.state = WAITING
        self.reason = ""
        self.result: dict | None = None
        self.stop = threading.Event()


class CatRuns:
    """`solver()` denetlenmiş Elmer yolunu, `mesh()` hazır kedi ağının yolunu (ya da None) verir; `blocked()` True iken hesap başlamaz, süren hesap
    durdurulur."""

    def __init__(self, solver, blocked=lambda: False, time_limit: float = TIME_LIMIT_S, mesh=lambda: None):
        self._solver = solver
        self._mesh = mesh
        self._blocked = blocked
        self._time_limit = time_limit
        self._lock = threading.Condition()
        self._runs: dict[str, _Run] = {}
        self._waiting: list[_Run] = []
        self._current: _Run | None = None
        self._thread: threading.Thread | None = None
        self._closed = False

    # ── dışa açık ──
    def start(self, settings: dict) -> str:
        return self._enqueue(_Run(settings))

    def start_own(self, shape: dict) -> str:
        """Ölçülü kedinin elektrik alanı (`own_cat.cat_shape`)."""
        return self._enqueue(_Run(shape, own=True))

    def _enqueue(self, run: _Run) -> str:
        with self._lock:
            if self._closed or len(self._waiting) >= MAX_WAITING:
                raise QueueFull
            self._runs[run.id] = run
            self._waiting.append(run)
            finished = [r for r in self._runs.values() if r.state not in (WAITING, RUNNING)]
            large = [r for r in finished if r.own]
            for old in {
                r.id for r in finished[: max(0, len(self._runs) - KEEP)] + large[: max(0, len(large) - KEEP_OWN)]
            }:
                del self._runs[old]
            if self._thread is None:
                self._thread = threading.Thread(target=self._work, daemon=True, name="simulasyon-hesabi")
                self._thread.start()
            self._lock.notify_all()
            return run.id

    def status(self, run_id: str) -> dict | None:
        with self._lock:
            run = self._runs.get(run_id)
            if run is None:
                return None
            ahead = self._waiting.index(run) + (self._current is not None) if run in self._waiting else 0
            state = {"id": run.id, "durum": run.state, "onunde": ahead, "neden": run.reason}
            return {**state, "yuzde": run.percent} if run.own else state

    def result(self, run_id: str) -> dict | None:
        with self._lock:
            run = self._runs.get(run_id)
            return run.result if run else None

    def cancel(self, run_id: str) -> None:
        with self._lock:
            run = self._runs.get(run_id)
            if run is None or run.state not in (WAITING, RUNNING):
                return
            run.stop.set()
            run.state = CANCELLED
            if run in self._waiting:
                self._waiting.remove(run)

    def busy(self) -> bool:
        with self._lock:
            return bool(self._waiting) or self._current is not None

    def close(self, timeout: float = 5.0) -> None:
        """Sunucu kapanırken: sıra boşalır, süren çözücü öldürülür, geçici klasörü silinir."""
        with self._lock:
            self._closed = True
            for run in [*self._waiting, *([self._current] if self._current else [])]:
                run.stop.set()
            self._waiting.clear()
            self._lock.notify_all()
            thread = self._thread
        if thread is not None:
            thread.join(timeout)

    # ── işçi ──
    def _work(self) -> None:
        while True:
            with self._lock:
                while not self._waiting and not self._closed:
                    self._lock.wait()
                if self._closed:
                    return
                run = self._current = self._waiting.pop(0)
                run.state = RUNNING
            state, reason, result = FAILED, "alan" if run.own else "cozucu", None
            try:
                result = self._solve(run)
                state, reason = DONE, ""
            except _Stopped as e:
                state, reason = (FAILED, str(e)) if str(e) else (CANCELLED, "")
            except (OSError, ValueError) as e:
                dongu_hatasini_bildir(
                    "simülasyon hesabı bitmedi: %s", e, logger=logger, seviye=logging.WARNING, exc_info=False
                )
            except Exception:
                dongu_hatasini_bildir("simülasyon hesabı bitmedi", logger=logger)
            with self._lock:
                self._current = None
                if run.state == RUNNING:
                    run.state, run.reason, run.result = state, reason, result

    def _solve(self, run: _Run) -> dict:
        if self._blocked():
            raise _Stopped("seans")
        if run.own:
            return self._solve_own(run)
        solver = self._solver()
        if solver is None:
            raise ValueError("Elmer dosyaları eksik ya da değişmiş")
        home = solver.parent.parent
        # Aynı anda tek hesap koşar: burada duran klasör çöken bir sunucudan kalmıştır.
        for left in home.glob(f"{FOLDER_PREFIX}*"):
            shutil.rmtree(left, ignore_errors=True)
        folder = Path(new_temp_folder(home, prefix=FOLDER_PREFIX))
        try:
            axes = cat_field.prepare_case(folder, run.settings)
            log = self._run_solver(run, solver, folder)
            result = cat_field.read_map(folder / "results", axes, run.settings)
            result["warnings"] = [
                line.strip()
                for line in log.splitlines()
                if "warning" in line.lower() and any(word in line.lower() for word in ("converg", "residual"))
            ]
            return result
        finally:
            _remove(folder)

    def _solve_own(self, run: _Run) -> dict:
        mesh = self._mesh()
        if mesh is None:
            raise ValueError("kedinin hazır ağı yok")
        home = Path(tempfile.gettempdir())
        for left in home.glob(f"{OWN_FOLDER_PREFIX}*"):
            shutil.rmtree(left, ignore_errors=True)
        folder = Path(new_temp_folder(home, prefix=OWN_FOLDER_PREFIX))
        try:
            (folder / own_cat.SHAPE).write_text(json.dumps(run.settings), encoding="utf-8")

            def progress() -> None:
                try:
                    run.percent = int((folder / own_cat.PROGRESS).read_text(encoding="ascii"))
                except (OSError, ValueError):
                    pass  # daha yazılmadı ya da tam yazılırken okundu: önceki yüzde kalır

            env = {**os.environ, **TEK_IS_PARCACIGI}
            command = komut(own_cat.SUBPROCESS, str(folder), str(mesh))
            code, text = self._watch(run, command, folder, env, progress)
            if code != 0:
                raise ValueError(f"çıkış kodu {code}: {text[-300:]!r}")
            data = (folder / own_cat.RESULT).read_bytes()
            return {"model": "own-cat", "bicim": run.settings, "alan": base64.b64encode(data).decode("ascii")}
        finally:
            _remove(folder)

    def _run_solver(self, run: _Run, solver: Path, folder: Path) -> str:
        # Sunucunun ortamı (anahtarlar dahil) aktarılmaz; kitaplıklar yalnız paketten ve Windows'tan bulunur.
        system = os.environ.get("SYSTEMROOT", "")
        env = {k: os.environ[k] for k in ("SYSTEMROOT", "TEMP", "TMP") if k in os.environ}
        # Elmer bu yolu ANSI kod sayfasıyla okur: içinde o sayfada olmayan harf (İngilizce Windows'ta «Ayşe») varsa kendi dosyalarını bulamaz.
        # Çalışma klasörü Elmer'in içinde olduğu için göreli yol yeter.
        env.update(TEK_IS_PARCACIGI, ELMER_HOME="..")
        env["PATH"] = os.pathsep.join([str(solver.parent), *([os.path.join(system, "System32")] if system else [])])
        code, text = self._watch(run, [str(solver), cat_field.CASE_FILE], folder, env)
        if code != 0 or "Elmer Solver: ALL DONE" not in text:
            raise ValueError(f"çözücü çıkış kodu {code}: {text[-300:]!r}")
        return text

    def _watch(self, run: _Run, command: list[str], folder: Path, env: dict, progress=lambda: None) -> tuple[int, str]:
        """Süreci gizli ve düşük öncelikle koşar, (çıkış kodu, çıktısı); vazgeçme, süre sınırı ve AI Pro onu öldürür."""
        log = folder / "solver.log"
        with open(log, "wb") as stream:
            process = hidden_process.baslat(
                command,
                cwd=folder,
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=stream,
                stderr=subprocess.STDOUT,
                creationflags=hidden_process.bayraklar() | (DUSUK_ONCELIK if os.name == "nt" else 0),
            )
            try:
                job_guard.guard(process)
                started = checked = time.monotonic()
                while process.poll() is None:
                    if run.stop.wait(0.1):
                        raise _Stopped("")
                    progress()
                    now = time.monotonic()
                    if now - started > self._time_limit:
                        raise _Stopped("zaman_asimi")
                    if now - checked >= BLOCK_CHECK_S:
                        checked = now
                        if self._blocked():
                            raise _Stopped("seans")
            finally:
                if process.poll() is None:
                    process.kill()
                process.wait(10)
        return process.returncode, log.read_text(encoding="utf-8", errors="replace")


def _remove(folder: Path) -> None:
    """Ölen sürecin dosya kilidi / virüs tarayıcı birkaç yüz ms sürebilir."""
    for _ in range(20):
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists():
            return
        time.sleep(0.1)
    logger.warning("geçici çözüm klasörü silinemedi: %s", folder)
