# Author: mertaygn, cglrgrkn
"""Elmer çözücüsünün ilk kullanımda inmesi, kurulması ve kaldırılması (2.4.5, Y812).

Kaynak bizim GitHub Release sayfamızdır; adres, boyut ve sha256 KODDA sabittir (manifest okunmaz). Paket, resmî Elmer 26.1 Windows paketinin
hocanın kedi hesabına yeten dosyalarıdır (`tools/release/make_elmer_package.py` üretir; lisans metinleri + kaynak kodu bilgisi içinde).

  * Uymayan dosya AÇILMAZ: önce boyut + sha256, sonra açma. Açarken yalnız `FILES` tablosundaki adlar, tablodaki boyut + özetle yazılır →
    arşiv dışına yazma yolu yok. Kurulu dosyalar her hesaptan ÖNCE yeniden özetlenir (`verified_solver`).
  * Yarım dosya (`.part`) bağlantı kopunca KALIR, sonraki indirme kaldığı yerden sürer; vazgeçince / uymayınca silinir.
  * Yer: `PEMF_AI_MODELS_DIR` (başlatıcının büyük parça klasörü, `<kurulum kökü>/ai_models`) altında `elmer/`; değişken yoksa (kaynaktan
    koşu) `%LOCALAPPDATA%/PEMF_Elmer`. Hasta verisinin kökü DEĞİL. Program kaldırılırken "uygulama verisini de sil" seçilirse gider.
"""

from __future__ import annotations

import errno
import hashlib
import logging
import os
import shutil
import sys
import threading
import urllib.error
import uuid
import zipfile
from pathlib import Path

logger = logging.getLogger(__name__)

VERSION = "26.1"
ARCHIVE = "elmer-26.1-pemf1.zip"
URL = f"https://github.com/mert61-python/pemf-update/releases/download/elmer-26.1/{ARCHIVE}"
ARCHIVE_SIZE = 15446560
ARCHIVE_SHA256 = "10c20f85cbeda00761634b2b0086ef4c08686594009aa579e29b83527ddb2c2c"
SOLVER = "bin/ElmerSolver.exe"
#: Paketteki dosyaların tamamı: ad → (bayt, sha256).
FILES: dict[str, tuple[int, str]] = {
    "NOTICE.txt": (1428, "9d57a06c5ea62e338bb8f2eeebd9945e76f9def11682a6c2e980a49a3004d9fb"),
    "bin/ElmerSolver.exe": (133014, "d79ad418b15db3bcb353ec19be6ce76cd7c44211134fc4f43cebbaf3b80cefe0"),
    "bin/libarpack.dll": (504850, "4ebdb565954a7e1103ecb54efba9036e6d33926f94a4d6b632bbbcf9c616599f"),
    "bin/libelmersolver.dll": (10654947, "0193f9d84c2fc69d0bbb011fe2c3710f6554f1efc0ed65c9e8cb80280c533f32"),
    "bin/libfhuti.dll": (413306, "24641e48a6ee0995ab0fc8323a593da42064bb3bdb3e5de35f1bf5ce792b62c9"),
    "bin/libgcc_s_seh-1.dll": (81585, "2c8d6743e68da2ceb87643346820ab640aeefc81189b9544ea4995498ec3ce7d"),
    "bin/libgfortran-5.dll": (3034732, "ebdc5ff6a21c9ffa252fcbf130ce1d6f0ab9cf2d3ed38a8f72907cb787ac65ca"),
    "bin/libmatc.dll": (699809, "3b6ec84aa3f61c1328a74bad02b98cc2aeb26986656e48ecfb4b35e827818740"),
    "bin/libmpi_stubs.dll": (98392, "aada23a123c5dada26fa7f8a2217b9882b429828ef781a0ba1796ce60ff5b158"),
    "bin/libopenblas.dll": (30700798, "ac6fbe60646c9039b5d12d01822a233f656225b8e0ae438601c92194bb0c3827"),
    "bin/libquadmath-0.dll": (381742, "c9778b85f1c3c3b679b17849b35d6d05f791b26ff0c03d3f20085e9de4e849da"),
    "bin/libwinpthread-1.dll": (58539, "d480c28d0bc6116a9d3aec81e852a9cddaffe13363e4a644cd5858f2df891bdb"),
    "licenses/ARPACK-COPYING.txt": (1892, "0926566f9f406178d1214f8cc796e166b1213dd7c05e0c5b461a8b8ac9e50bbe"),
    "licenses/ELMER-LICENSE.md": (23942, "fda6cfbb5c9e83ea0b5c0c9ddd07142a245bd47264f1c983354c748047f554b9"),
    "licenses/ELMER-LICENSES-GPL.txt": (21390, "0375fd3ccd26e5fd793c6e689d69db4ce2498e5de095b1a3a7ff55a7201eaf0d"),
    "licenses/ELMER-LICENSES.txt": (6066, "1b6dd02c460368851deb733b83b2a6df639d61a260b73f567ca0b8e6e74d72b4"),
    "licenses/ELMER-SOLVER-LICENSES.txt": (12196, "c513619e013cce2c533ffabb4d294a55a7a025dc2e82eccb6566929a9204675c"),
    "licenses/ElmerLicensePolicy.md": (2882, "fefdd4bb844eab34720e0a605a1d0c3f5e03b37ac5ae65322ce5ab94b4667181"),
    "licenses/GCC-COPYING.LIB.txt": (26527, "a9bdde5616ecdd1e980b44f360600ee8783b1f99b8cc83a2beb163a0a390e861"),
    "licenses/GCC-COPYING.RUNTIME.txt": (3324, "9d6b43ce4d8de0c878bf16b54d8e7a10d9bd42b75178153e3af6a815bdc90f74"),
    "licenses/GCC-COPYING3.txt": (35147, "8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903"),
    "licenses/GPL-2.txt": (17992, "32b1062f7da84967e7019d01ab805935caa7ab7321a7ced0e30ebe75e5df1670"),
    "licenses/LGPL-2.1.txt": (26530, "dc626520dcd53a22f727af3ee42c770e56c97a64fe3adb063799d8ab032fe551"),
    "licenses/OpenBLAS-LICENSE.txt": (1548, "190b5a9c8d9723fe958ad33916bd7346d96fab3c5ea90832bb02d854f620fcff"),
    "licenses/winpthreads-COPYING.txt": (2883, "63263614cdd29f2f93cba85e992f041b31f9fc7b4033692f31269489a8a1b177"),
    "share/elmersolver/lib/MagnetoDynamics.dll": (
        957637,
        "467951d158dac9152a568d6de968f4b20131d679c41ced014e55a72553a1253a",
    ),
    "share/elmersolver/lib/MagnetoDynamics2D.dll": (
        440981,
        "ccf405783496c792bc32be25771daa7e7cdd5214b2c75ecfbca882f7ef6bcae6",
    ),
    "share/elmersolver/lib/ResultOutputSolve.dll": (
        326328,
        "fe497638fb0482c7a3146c12f37d99871e938875d2647f7f8af3ae1034a1f831",
    ),
    "share/elmersolver/lib/SOLVER.KEYWORDS": (
        86711,
        "a3940f36400a23e32a24466ba195eb2ca9200c57c5ebde288ccd8ed44db1f277",
    ),
    "share/elmersolver/lib/elements.def": (21195, "fd7797060c26856026a246dc986c3a8e1e0b56e9de0843b99c81f1176609edbd"),
}
#: İndirme + açma bittiğinde diskte kalması gereken pay.
SPARE_BYTES = 200 * 1024 * 1024
CHUNK = 1 << 18
TIMEOUT_S = 30


class PackageError(Exception):
    """İndirme / açma hatası; `reason` sözleşmedeki `neden` kodudur."""

    def __init__(self, reason: str, detail: str = ""):
        super().__init__(detail or reason)
        self.reason = reason


class _Cancelled(Exception):
    pass


def supported() -> bool:
    return sys.platform == "win32"


def install_root() -> Path:
    models = os.getenv("PEMF_AI_MODELS_DIR", "").strip()
    if models:
        return Path(models) / "elmer"
    return Path(os.getenv("LOCALAPPDATA") or Path.home()) / "PEMF_Elmer"


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        while block := stream.read(1 << 20):
            digest.update(block)
    return digest.hexdigest()


def _reason_of(error: OSError) -> str:
    return "disk_yeri" if error.errno == errno.ENOSPC or getattr(error, "winerror", None) in (39, 112) else "acilamadi"


class ElmerPackage:
    """Tek indirme iş parçacığı; durum kilit altında. `opener(url, timeout, headers)` yönlendirmesi pinli açıcıdır (güncelleyicininki)."""

    def __init__(self, root: Path | None = None, opener=None):
        self._root = root
        self._opener = opener
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._cancel = threading.Event()
        self._phase = ""  # "" | "iniyor" | "aciliyor"
        self._reason = ""
        self._received = 0

    # ── yer ──
    @property
    def root(self) -> Path:
        return self._root or install_root()

    @property
    def folder(self) -> Path:
        return self.root / VERSION

    @property
    def _part(self) -> Path:
        return self.root / f"{ARCHIVE}.part"

    def _part_size(self) -> int:
        try:
            return self._part.stat().st_size
        except OSError:
            return 0

    # ── durum ──
    def installed(self) -> bool:
        """Dosyaların tamamı yerinde ve boyutları doğru mu (ucuz; özet denetimi `verified_solver`)."""
        try:
            return all((self.folder / name).stat().st_size == size for name, (size, _) in FILES.items())
        except OSError:
            return False

    def status(self) -> dict:
        with self._lock:
            phase = "" if self._cancel.is_set() else self._phase
            reason, received = self._reason, self._received
        if phase:
            state = phase
        elif not supported():
            state, reason = "desteklenmiyor", ""
        elif self.installed():
            state, reason = "hazir", ""
        else:
            state = "hata" if reason else "yok"
        return {
            "durum": state,
            "surum": VERSION,
            "boyut": ARCHIVE_SIZE,
            "kurulu_boyut": sum(size for size, _ in FILES.values()),
            "inen": received if phase == "iniyor" else 0,
            "yuzde": min(100, received * 100 // max(1, ARCHIVE_SIZE)) if phase == "iniyor" else 0,
            "yarim": 0 if phase or state == "hazir" else self._part_size(),
            "neden": reason,
        }

    # ── indir / vazgeç / kaldır ──
    def start(self) -> bool:
        """İndirmeyi başlatır. True: iniyor; False: gerek yok (zaten kurulu). Yer yoksa / Windows değilse `PackageError`."""
        if not supported():
            raise PackageError("desteklenmiyor")
        if self._cancel.is_set() and self._thread is not None:
            # Az önce vazgeçilen indirme son okumasını bitirsin (kilit DIŞINDA: o da kilidi ister).
            self._thread.join(TIMEOUT_S + 5)
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return True
            if self.installed():
                return False
            self._need_space()
            self._cancel.clear()
            self._phase, self._reason, self._received = "iniyor", "", self._part_size()
            self._thread = threading.Thread(target=self._run, daemon=True, name="elmer-indirme")
            self._thread.start()
            return True

    def cancel(self) -> None:
        """Süren indirmeyi durdurur, yarım dosyayı siler (indirme yokken de)."""
        self._cancel.set()  # süren indirme bunu görünce yarım dosyayı kendi siler; yanıt ağ okumasını beklemez
        with self._lock:
            self._reason = ""
            if self._thread is None or not self._thread.is_alive():
                self._part.unlink(missing_ok=True)

    def remove(self) -> None:
        """Elmer'i diskten siler (indirme sürüyorsa önce vazgeçilir)."""
        self.cancel()
        if self._thread is not None:
            self._thread.join(TIMEOUT_S + 5)
        if self.folder.exists():
            # Yarıda kesilen silme kurulu sayılmasın: önce ad değişir, sonra silinir.
            trash = self.root / f".{uuid.uuid4().hex}"
            os.replace(self.folder, trash)
            shutil.rmtree(trash, ignore_errors=True)

    def _need_space(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        need = ARCHIVE_SIZE - self._part_size() + sum(size for size, _ in FILES.values()) + SPARE_BYTES
        if shutil.disk_usage(self.root).free < need:
            raise PackageError("disk_yeri")

    def _run(self) -> None:
        reason = ""
        try:
            self._clean_leftovers()
            self._download()
            with self._lock:
                self._phase = "aciliyor"
            self._unpack()
            logger.info("Elmer %s kuruldu: %s", VERSION, self.folder)
        except _Cancelled:
            logger.info("Elmer indirmesinden vazgeçildi")
        except PackageError as e:
            reason = e.reason
            logger.warning("Elmer kurulamadı (%s): %s", reason, e)
        except OSError as e:
            reason = _reason_of(e)
            logger.warning("Elmer kurulamadı (%s): %s", reason, e)
        except Exception:
            reason = "acilamadi"
            logger.exception("Elmer kurulamadı")
        with self._lock:
            if self._cancel.is_set():
                reason = ""
            if self._cancel.is_set() or reason == "dosya_bozuk":
                self._part.unlink(missing_ok=True)
            self._phase, self._reason = "", reason

    def _clean_leftovers(self) -> None:
        """Yarıda kesilmiş açma klasörleri ve eski sürümün yarım dosyası."""
        for path in self.root.iterdir():
            if path.is_dir() and path.name.startswith("."):
                shutil.rmtree(path, ignore_errors=True)
            elif path.suffix == ".part" and path != self._part:
                path.unlink(missing_ok=True)

    def _open(self, offset: int):
        opener = self._opener
        if opener is None:
            from pemf_backend.update.update_manager import _pinli_ac as opener
        headers = {"User-Agent": "pemf-updater"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        return opener(URL, TIMEOUT_S, headers)

    def _download(self) -> None:
        offset = self._part_size()
        if offset > ARCHIVE_SIZE:
            self._part.unlink()
            offset = 0
        if offset < ARCHIVE_SIZE:
            try:
                self._receive(offset)
            except urllib.error.HTTPError as e:
                if e.code == 416:  # sunucudaki dosya kısalmış: yarım dosya işe yaramaz
                    self._part.unlink(missing_ok=True)
                raise PackageError("kaynak_yok" if e.code in (404, 410) else "sunucu", f"HTTP {e.code}") from e
        if self._part_size() != ARCHIVE_SIZE or _sha256(self._part) != ARCHIVE_SHA256:
            raise PackageError("dosya_bozuk", "boyut / sha256 uymuyor")

    def _receive(self, offset: int) -> None:
        import http.client

        try:
            response = self._open(offset)
        except urllib.error.HTTPError:
            raise
        except (OSError, http.client.HTTPException) as e:
            raise PackageError("internet_yok", str(e)) from e
        with response:
            resumed = (
                offset
                and response.status == 206
                and (response.headers.get("Content-Range") or "").startswith(f"bytes {offset}-")
            )
            received = offset if resumed else 0
            with open(self._part, "ab" if resumed else "wb") as stream:
                while received < ARCHIVE_SIZE:
                    if self._cancel.is_set():
                        raise _Cancelled
                    try:
                        block = response.read(CHUNK)
                    except (OSError, http.client.HTTPException) as e:
                        raise PackageError("internet_yok", str(e)) from e
                    if not block:
                        raise PackageError("internet_yok", f"bağlantı {received} baytta kapandı")
                    received += len(block)
                    stream.write(block)  # beklenenden uzunsa döngü biter, boyut denetimi reddeder
                    with self._lock:
                        self._received = received

    def _unpack(self) -> None:
        target = self.root / f".{uuid.uuid4().hex}"
        try:
            with zipfile.ZipFile(self._part) as archive:
                if {i.filename for i in archive.infolist() if not i.is_dir()} != set(FILES):
                    raise PackageError("dosya_bozuk", "paketin dosya listesi beklenen değil")
                for name, (size, digest) in FILES.items():
                    path = target / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    seen = hashlib.sha256()
                    with archive.open(name) as source, open(path, "wb") as stream:
                        while block := source.read(1 << 20):
                            seen.update(block)
                            stream.write(block)
                    if path.stat().st_size != size or seen.hexdigest() != digest:
                        raise PackageError("dosya_bozuk", name)
            if self._cancel.is_set():
                raise _Cancelled
            if self.folder.exists():
                shutil.rmtree(self.folder)
            os.replace(target, self.folder)
        except zipfile.BadZipFile as e:
            raise PackageError("dosya_bozuk", str(e)) from e
        finally:
            shutil.rmtree(target, ignore_errors=True)
        self._part.unlink(missing_ok=True)

    # ── çalıştırmadan önce ──
    def verified_solver(self) -> Path | None:
        """Bütün dosyaların özeti tutuyorsa çözücünün yolu, tutmuyorsa None (değişmiş dosya ÇALIŞTIRILMAZ)."""
        try:
            for name, (size, digest) in FILES.items():
                path = self.folder / name
                if path.stat().st_size != size or _sha256(path) != digest:
                    logger.warning("Elmer dosyası değişmiş, çalıştırılmadı: %s", name)
                    return None
        except OSError as e:
            logger.warning("Elmer dosyası okunamadı: %s", e)
            return None
        return self.folder / SOLVER


package = ElmerPackage()
