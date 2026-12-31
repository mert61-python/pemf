# Author: mertaygn, cglrgrkn
"""Kedi kesiti hesaplarının sırası: aynı anda TEK Elmer süreci, geliş sırasıyla (2.4.5, Y812).

Süreç konsol penceresi açmaz, DÜŞÜK öncelikle ve tek iş parçacığıyla koşar; ana sunucu ölürse o da ölür (`job_guard`). Geçici klasör
Elmer'in klasörünün içindedir ve her durumda silinir; sunucu çökerse kalanı sonraki hesap siler. Sonuçlar yalnız bellekte, son `KEEP`
hesap; program yeniden açılınca sıra boştur.
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

from pemf_backend.common import hidden_process
from pemf_backend.common.loop_safety import dongu_hatasini_bildir
from pemf_backend.common.subprocesses import DUSUK_ONCELIK, TEK_IS_PARCACIGI
from pemf_backend.common.temp_files import new_temp_folder
from pemf_backend.simulation import cat_field, job_guard

logger = logging.getLogger(__name__)

TIME_LIMIT_S = 120
#: Süren hesapta seans denetiminin aralığı.
BLOCK_CHECK_S = 0.5
MAX_WAITING = 5
KEEP = 20
FOLDER_PREFIX = ".run_"
WAITING, RUNNING, DONE, FAILED, CANCELLED = "sirada", "hesapliyor", "bitti", "hata", "vazgecildi"


class QueueFull(Exception):
    pass


class _Stopped(Exception):
    pass


class _Run:
    def __init__(self, settings: dict):
        self.id = uuid.uuid4().hex
        self.settings = settings
        self.state = WAITING
        self.reason = ""
        self.result: dict | None = None
        self.stop = threading.Event()


class CatRuns:
    """`solver()` denetlenmiş çözücü yolunu (ya da None) verir; `blocked()` True iken hesap başlamaz, süren hesap durdurulur."""

    def __init__(self, solver, blocked=lambda: False, time_limit: float = TIME_LIMIT_S):
        self._solver = solver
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
        with self._lock:
            if self._closed or len(self._waiting) >= MAX_WAITING:
                raise QueueFull
            run = _Run(settings)
            self._runs[run.id] = run
            self._waiting.append(run)
            finished = [r for r in self._runs.values() if r.state not in (WAITING, RUNNING)]
            for old in finished[: max(0, len(self._runs) - KEEP)]:
                del self._runs[old.id]
            if self._thread is None:
                self._thread = threading.Thread(target=self._work, daemon=True, name="kedi-kesiti")
                self._thread.start()
            self._lock.notify_all()
            return run.id

    def status(self, run_id: str) -> dict | None:
        with self._lock:
            run = self._runs.get(run_id)
            if run is None:
                return None
            ahead = self._waiting.index(run) + (self._current is not None) if run in self._waiting else 0
            return {"id": run.id, "durum": run.state, "onunde": ahead, "neden": run.reason}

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
            state, reason, result = FAILED, "cozucu", None
            try:
                result = self._solve(run)
                state, reason = DONE, ""
            except _Stopped as e:
                state, reason = (FAILED, str(e)) if str(e) else (CANCELLED, "")
            except (OSError, ValueError) as e:
                dongu_hatasini_bildir(
                    "kedi kesiti hesabı bitmedi: %s", e, logger=logger, seviye=logging.WARNING, exc_info=False
                )
            except Exception:
                dongu_hatasini_bildir("kedi kesiti hesabı bitmedi", logger=logger)
            with self._lock:
                self._current = None
                if run.state == RUNNING:
                    run.state, run.reason, run.result = state, reason, result

    def _solve(self, run: _Run) -> dict:
        if self._blocked():
            raise _Stopped("seans")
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

    def _run_solver(self, run: _Run, solver: Path, folder: Path) -> str:
        # Sunucunun ortamı (anahtarlar dahil) aktarılmaz; kitaplıklar yalnız paketten ve Windows'tan bulunur.
        system = os.environ.get("SYSTEMROOT", "")
        env = {k: os.environ[k] for k in ("SYSTEMROOT", "TEMP", "TMP") if k in os.environ}
        # Elmer bu yolu ANSI kod sayfasıyla okur: içinde o sayfada olmayan harf (İngilizce Windows'ta «Ayşe») varsa kendi dosyalarını bulamaz.
        # Çalışma klasörü Elmer'in içinde olduğu için göreli yol yeter.
        env.update(TEK_IS_PARCACIGI, ELMER_HOME="..")
        env["PATH"] = os.pathsep.join([str(solver.parent), *([os.path.join(system, "System32")] if system else [])])
        log = folder / "solver.log"
        with open(log, "wb") as stream:
            process = hidden_process.baslat(
                [str(solver), cat_field.CASE_FILE],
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
        text = log.read_text(encoding="utf-8", errors="replace")
        if process.returncode != 0 or "Elmer Solver: ALL DONE" not in text:
            raise ValueError(f"çözücü çıkış kodu {process.returncode}: {text[-300:]!r}")
        return text


def _remove(folder: Path) -> None:
    """Ölen sürecin dosya kilidi / virüs tarayıcı birkaç yüz ms sürebilir."""
    for _ in range(20):
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists():
            return
        time.sleep(0.1)
    logger.warning("geçici çözüm klasörü silinemedi: %s", folder)
