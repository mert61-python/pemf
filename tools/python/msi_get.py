# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""C1 (istem 91 · Y364-6 · Y365) — python.org bileşen MSI'sini (ör. `dev.msi`: `include\\` + `libs\\python310.lib`) YÖNETİCİSİZ açar.

Neden: gömülü Python zip'i (`python-3.10.2-embed-amd64.zip`) C başlıklarını ve `python310.lib`'i TAŞIMAZ; `tools/build/compile_pyd.py`
(Cython kod koruması) bunlarsız derleyemez. Bugünkü makinede `KÖK\\Include` + `KÖK\\libs` elle kopyalanmıştı — temiz makinede yoktu.
`msiexec /a` UAC isteyebilir (görünür pencere) → bu betik MSI'yi (OLE bileşik dosyası) yalnız standart kitaplıkla okur, gömülü kabini
`expand.exe` (Windows'la gelir) ile açar ve dosyaları MSI'nin kendi `File` / `Component` / `Directory` tablolarına göre yerleştirir.

Kullanım:  python msi_get.py <dosya.msi> <hedef_dizin> [--liste]
Çıkış: 0 tamam · 1 biçim / tablo / açma hatası (EYLEM yazılır) · 2 kullanım.
"""

from __future__ import annotations

import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

IMZA = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
SON_ZINCIR = 0xFFFFFFFE
_MSI_KUME = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._"


class MsiHatasi(Exception):
    pass


def msi_adi(ham: str) -> str:
    """MSI akış adlarının sıkıştırılmış UTF-16 kodlamasını çözer (0x3800–0x47FF iki, 0x4800–0x483F tek karakter; 0x4840 tablo öneki)."""
    out = []
    for ch in ham:
        c = ord(ch)
        if 0x3800 <= c < 0x4800:
            c -= 0x3800
            out.append(_MSI_KUME[c & 0x3F])
            out.append(_MSI_KUME[(c >> 6) & 0x3F])
        elif 0x4800 <= c < 0x4840:
            out.append(_MSI_KUME[c - 0x4800])
        elif c == 0x4840:
            out.append("!")
        else:
            out.append(ch)
    return "".join(out)


class Bilesik:
    """En küçük OLE bileşik dosya (CFB) okuyucusu: yalnız akış okuma."""

    def __init__(self, veri: bytes):
        if veri[:8] != IMZA:
            raise MsiHatasi("MSI / OLE imzası yok — dosya MSI değil ya da bozuk")
        self.v = veri
        self.ss = 1 << struct.unpack_from("<H", veri, 0x1E)[0]
        self.mss = 1 << struct.unpack_from("<H", veri, 0x20)[0]
        n_fat = struct.unpack_from("<I", veri, 0x2C)[0]
        ilk_dizin = struct.unpack_from("<I", veri, 0x30)[0]
        self.kesim = struct.unpack_from("<I", veri, 0x38)[0]
        ilk_mfat = struct.unpack_from("<I", veri, 0x3C)[0]
        if struct.unpack_from("<I", veri, 0x44)[0] not in (SON_ZINCIR, 0xFFFFFFFF) or n_fat > 109:
            # Ek DIFAT zinciri yalnız ~7 MB üstü bileşik dosyada olur; kullandığımız python.org bileşen MSI'leri (dev.msi ~300 KB) küçük.
            raise MsiHatasi("büyük MSI (ek DIFAT zinciri) desteklenmez")
        difat = list(struct.unpack_from("<109I", veri, 0x4C))
        fat_sektorleri = difat[:n_fat]
        self.fat: list[int] = []
        for fs in fat_sektorleri:
            self.fat.extend(struct.unpack("<%dI" % (self.ss // 4), self._sektor(fs)))
        dizin = self._zincir(ilk_dizin)
        self.girdiler = []
        for i in range(0, len(dizin), 128):
            e = dizin[i : i + 128]
            uz = struct.unpack_from("<H", e, 0x40)[0]
            tur = e[0x42]
            if tur == 0 or uz < 2:
                continue
            ad = e[: uz - 2].decode("utf-16-le")
            bas = struct.unpack_from("<I", e, 0x74)[0]
            boy = struct.unpack_from("<I", e, 0x78)[
                0
            ]  # sürüm 3'te üst 4 bayt tanımsız olabilir; MSI akışları 4 GB'tan küçük
            self.girdiler.append((ad, tur, bas, boy))
        kok = [g for g in self.girdiler if g[1] == 5]
        if not kok:
            raise MsiHatasi("bileşik dosyada kök girdi yok")
        self.mini = self._zincir(kok[0][2])[: kok[0][3]]
        self.mfat: list[int] = []
        if ilk_mfat not in (SON_ZINCIR, 0xFFFFFFFF):
            m = self._zincir(ilk_mfat)
            self.mfat = list(struct.unpack("<%dI" % (len(m) // 4), m))

    def _sektor(self, n: int) -> bytes:
        o = (n + 1) * self.ss
        if o + self.ss > len(self.v):
            raise MsiHatasi("sektör dosya sınırının dışında — MSI kesik indirilmiş olabilir")
        return self.v[o : o + self.ss]

    def _zincir(self, bas: int) -> bytes:
        parca, s, gorulen = [], bas, set()
        while s != SON_ZINCIR:
            if s in gorulen or s >= len(self.fat):
                raise MsiHatasi("FAT zinciri bozuk")
            gorulen.add(s)
            parca.append(self._sektor(s))
            s = self.fat[s]
        return b"".join(parca)

    def akis(self, istenen: str) -> bytes:
        for ad, tur, bas, boy in self.girdiler:
            if tur == 2 and msi_adi(ad) == istenen:
                if boy < self.kesim:
                    parca, s = [], bas
                    while s != SON_ZINCIR and len(parca) * self.mss < boy:
                        parca.append(self.mini[s * self.mss : (s + 1) * self.mss])
                        s = self.mfat[s]
                    return b"".join(parca)[:boy]
                return self._zincir(bas)[:boy]
        raise MsiHatasi(f"akış yok: {istenen}")


def kabin_uyeleri(veri: bytes) -> list[str]:
    """CAB başlığından (CFHEADER `coffFiles` / `cFiles` → CFFILE `szName`) üye adları."""
    if veri[:4] != b"MSCF":
        raise MsiHatasi("gömülü akış CAB değil (MSCF imzası yok)")
    ofs = struct.unpack_from("<I", veri, 0x10)[0]
    adlar = []
    for _ in range(struct.unpack_from("<H", veri, 0x1C)[0]):
        son = veri.index(b"\0", ofs + 16)
        adlar.append(veri[ofs + 16 : son].decode("latin-1"))
        ofs = son + 1
    return adlar


def _tablo(db, sql: str, n: int) -> list[tuple[str, ...]]:

    v = db.OpenView(sql)
    v.Execute(None)
    out = []
    while (r := v.Fetch()) is not None:  # 3.10 _msi: kayıt bitince None döner (MSIError değil)
        out.append(tuple(r.GetString(i) for i in range(1, n + 1)))
    v.Close()
    return out


def _uzun(ad: str) -> str:
    return ad.split("|")[-1]


def plan_cikar(msi: Path) -> tuple[list[tuple[str, str]], list[str]]:
    """(kabin içi ad, hedefe göre göreli yol) listesi + gömülü kabin adları."""
    import msilib

    try:
        db = msilib.OpenDatabase(str(msi), msilib.MSIDBOPEN_READONLY)
    except msilib.MSIError as e:
        raise MsiHatasi(f"MSI veritabanı açılamadı ({e})") from e
    dizinler = {
        d: (ust, varsayilan)
        for d, ust, varsayilan in _tablo(db, "SELECT Directory, Directory_Parent, DefaultDir FROM Directory", 3)
    }
    bilesen = dict(_tablo(db, "SELECT Component, Directory_ FROM Component", 2))
    dosyalar = _tablo(db, "SELECT File, Component_, FileName FROM File", 3)
    kabinler = [c for _d, _s, c in _tablo(db, "SELECT DiskId, LastSequence, Cabinet FROM Media", 3) if c]

    def yol(d: str) -> list[str]:
        parca: list[str] = []
        gorulen = set()
        while d and d in dizinler and d not in ("TARGETDIR",) and d not in gorulen:
            gorulen.add(d)
            ust, varsayilan = dizinler[d]
            hedef = _uzun(varsayilan.split(":")[0])
            if hedef not in (".", "SourceDir", "SOURCEDIR"):
                parca.append(hedef)
            d = ust
        return list(reversed(parca))

    plan = []
    for anahtar, comp, ad in dosyalar:
        if comp not in bilesen:
            raise MsiHatasi(f"File {anahtar}: bileşen {comp} tabloda yok")
        plan.append((anahtar, "/".join(yol(bilesen[comp]) + [_uzun(ad)])))
    if any(not k.startswith("#") for k in kabinler):
        raise MsiHatasi("dış kabinli MSI desteklenmez (yalnız gömülü '#…' kabin)")
    return plan, [k[1:] for k in kabinler]


def ac(msi: Path, hedef: Path) -> list[str]:
    plan, kabinler = plan_cikar(msi)
    cfb = Bilesik(msi.read_bytes())
    hedef.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="msiac") as tmp:
        t = Path(tmp)
        for k in kabinler:
            kabin_verisi = cfb.akis(k)
            (t / k).write_bytes(kabin_verisi)
            acik = t / ("_" + k)
            acik.mkdir()
            r = subprocess.run(["expand.exe", str(t / k), "-F:*", str(acik)], capture_output=True, text=True)
            if r.returncode != 0:
                raise MsiHatasi(f"expand.exe {k} çıkış {r.returncode} — Windows'un expand.exe aracı gerekli")
            uyeler = kabin_uyeleri(kabin_verisi)
            cikan = [p for p in acik.iterdir() if p.is_file()]
            if len(uyeler) == 1 and len(cikan) == 1 and cikan[0].name != uyeler[0]:
                # expand.exe TEK dosyalı kabini üye adıyla değil kabin adıyla yazar (ölçüldü 04-12) → üye adına çevir.
                cikan[0].rename(acik / uyeler[0])
        yazilan = []
        for anahtar, goreli in plan:
            kaynak = next((p for p in (t / ("_" + k) / anahtar for k in kabinler) if p.is_file()), None)
            if kaynak is None:
                raise MsiHatasi(f"kabinde yok: {anahtar}")
            hedef_dosya = hedef / goreli
            hedef_dosya.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(kaynak, hedef_dosya)
            yazilan.append(goreli)
    return yazilan


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(errors="replace")  # cp1254 boruda '↔' / '→' çökme yapmasın (kod sayfası kapısı)
    a = list(sys.argv[1:] if argv is None else argv)
    liste = "--liste" in a
    a = [x for x in a if x != "--liste"]
    if len(a) != 2:
        print(__doc__)
        return 2
    msi, hedef = Path(a[0]), Path(a[1])
    try:
        if not msi.is_file():
            raise MsiHatasi(f"MSI yok: {msi}")
        yazilan = ac(msi, hedef)
    except (MsiHatasi, OSError) as e:
        print(
            f"[HATA] {msi.name}: {e}. EYLEM: MSI'yi python.org'dan yeniden indirip SHA-256'sını tools/python/python-version.json ile doğrulayın."
        )
        return 1
    if liste:
        for y in yazilan:
            print(y)
    print(f"[OK] {msi.name}: {len(yazilan)} dosya -> {hedef}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
