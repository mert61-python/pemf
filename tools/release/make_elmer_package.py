# Author: mertaygn, cglrgrkn
"""Simülasyon sekmesinin indirdiği Elmer paketini üretir (2.4.5, Y812).

  python tools/release/make_elmer_package.py --elmer <resmî paketin açılmış klasörü> --licenses <lisans metinleri klasörü> --out elmer-26.1-pemf1.zip

Resmî Windows paketinden (ElmerFEM-nogui-nompi-Windows-AMD64, 26.1) hocanın eksenel simetrik kedi hesabına yeten dosyaları DEĞİŞTİRMEDEN alır;
yanına lisans metinlerini ve kaynak kodunun adresini koyar. Çıktı her koşuda bayt bayt aynıdır. Ekrana `elmer_package.py`'nin sabitlerini
(`ARCHIVE_SIZE`, `ARCHIVE_SHA256`, `FILES`) basar. Yükleme elle yapılır: paketle AYNI sayfaya kaynak arşivi de konur (GPL).
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import zipfile
from pathlib import Path

#: Hesabın gerçekten okuduğu dosyalar (tek tek çıkarılıp denendi; eksik biriyle çözüm bitmiyor).
SOLVER_FILES = (
    "bin/ElmerSolver.exe",
    "bin/libarpack.dll",
    "bin/libelmersolver.dll",
    "bin/libfhuti.dll",
    "bin/libgcc_s_seh-1.dll",
    "bin/libgfortran-5.dll",
    "bin/libmatc.dll",
    "bin/libmpi_stubs.dll",
    "bin/libopenblas.dll",
    "bin/libquadmath-0.dll",
    "bin/libwinpthread-1.dll",
    "share/elmersolver/lib/MagnetoDynamics.dll",
    "share/elmersolver/lib/MagnetoDynamics2D.dll",
    "share/elmersolver/lib/ResultOutputSolve.dll",
    "share/elmersolver/lib/SOLVER.KEYWORDS",
    "share/elmersolver/lib/elements.def",
)
SOURCE_ARCHIVE = "elmerfem-release-26.1-source.tar.gz"
NOTICE = f"""Elmer FEM 26.1 - PEMF Vet icin kucultulmus paket / reduced package for PEMF Vet

TR: Bu klasordeki programlar CSC - IT Center for Science'in resmi Elmer 26.1 Windows paketinden DEGISTIRILMEDEN alindi
(ElmerFEM-nogui-nompi-Windows-AMD64-rel26.1.zip, https://www.elmerfem.org). PEMF Vet onlari ayri surec olarak calistirir.
Lisans: Elmer GPL-2.0-or-later, bazi kitapliklari LGPL-2.1-or-later. Kaynak kodu: bu paketin indirildigi sayfadaki
{SOURCE_ARCHIVE} (ayni surum) ve https://github.com/ElmerCSC/elmerfem/tree/release-26.1

EN: The programs in this folder are UNMODIFIED files of the official Elmer 26.1 Windows package. PEMF Vet runs them as a separate process.
License: Elmer is GPL-2.0-or-later, some of its libraries LGPL-2.1-or-later. Source code: {SOURCE_ARCHIVE} (same version)
on the page this package was downloaded from, and https://github.com/ElmerCSC/elmerfem/tree/release-26.1

Other libraries: OpenBLAS (BSD-3-Clause) https://github.com/OpenMathLib/OpenBLAS - ARPACK (BSD-3-Clause)
https://github.com/opencollab/arpack-ng - UMFPACK / AMD (inside libelmersolver, see ELMER-SOLVER-LICENSES.txt) - GCC 10.2.0 runtime
(libgcc, libgfortran: GPL-3.0 with the GCC Runtime Library Exception; libquadmath: LGPL-2.1-or-later) https://gcc.gnu.org -
winpthreads (MIT / BSD) https://www.mingw-w64.org. The binaries come from MSYS2; package sources: https://repo.msys2.org/mingw/sources/
"""


def build(elmer: Path, licenses: Path, out: Path) -> tuple[int, str, dict[str, tuple[int, str]]]:
    """Zip'i yazar; (boyut, sha256, dosya tablosu)."""
    texts = {f"licenses/{p.name}": p.read_bytes() for p in licenses.iterdir() if p.is_file()}
    if not texts:
        raise SystemExit("lisans metni yok")
    content = (
        {name: (elmer / name).read_bytes() for name in SOLVER_FILES} | texts | {"NOTICE.txt": NOTICE.encode("ascii")}
    )
    with zipfile.ZipFile(out, "w") as archive:
        for name in sorted(content):
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 0
            archive.writestr(info, content[name], compresslevel=9)
    data = out.read_bytes()
    table = {name: (len(content[name]), hashlib.sha256(content[name]).hexdigest()) for name in sorted(content)}
    return len(data), hashlib.sha256(data).hexdigest(), table


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("elmer", "licenses", "out"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    arguments = parser.parse_args(argv)
    size, digest, table = build(arguments.elmer, arguments.licenses, arguments.out)
    print(f'ARCHIVE_SIZE = {size}\nARCHIVE_SHA256 = "{digest}"\nFILES = {{')
    for name, (length, sha) in table.items():
        print(f'    "{name}": ({length}, "{sha}"),')
    print("}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
