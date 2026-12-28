# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""ACL-KİLİTLİ TEST ARTIĞI TEMİZLİĞİ — ürünün sertleştirdiği düz-metin yedekleri testin kendi tmp'sinde bırakılmaz.

⚠️ BU DOSYA BİR TEST DEĞİL, YARDIMCIDIR (`topology.py` deseni): adı `test_*` olmadığı için pytest onu TOPLAMAZ.

NEDEN (1-A §7 açık madde 13 / 1-B (iii)): emanet açıkken ürün `.plain.bak`'ı `pemf_backend.security.file_acl.lock_down_file` ile
YALNIZ SYSTEM + Administrators'a kilitler (miras kesik). `test_escrow_ISTENIRSE_hala_saklanir` (ve
`test_KARSIT_KANIT_ACL_TUTARSA_…`) bu dosyayı pytest tmp'sinde bırakıyordu.
ÖLÇÜLEN (2026-10-01): kullanıcı dosyayı OKUYAMAZ; PowerShell `Remove-Item -Recurse -Force` dizini
"Access denied" ile SİLEMEZ (1-A oturum sonu temizliğinin `icacls /reset` gerektirmesinin sebebi). Üst dizin
kullanıcıya tam yetki verdiği için (alt öğe silme hakkı) `os.unlink` / pytest `rm_rf` / MSYS `rm` SİLER —
yani "pytest tmp rotasyonu kilitlenir" öncülü bu ölçümde DOĞRULANMADI; temizlik hijyen içindir (TEMP'te
kullanıcının açamadığı düz-metin-biçimli yedek kalmasın, Remove-Item temelli temizlikler takılmasın).

YALNIZ verilen kökün (testin kendi tmp'si) altında, YALNIZ desenle eşleşen dosyalarda çalışır.

ÖNCE ÜRÜNÜN ARKA PLAN İŞİ BEKLENİR (ölçüldü 2026-12-25, 2.4.3 tam testi): göçten sonra ürün düz dönem yedeklerini ayrı iş
parçacığında şifreler (Y94, `duz-yedek-sifreleme (…)`). Test bitince `PEMF_KEEP_PLAIN_BAK` geri alınır; hâlâ süren tarama
emaneti istenmemiş sayıp `.plain.bak`ı AÇAR ve silme aynı anda `WinError 32` ile düşerdi (500 yinelemede 9 kez; dosyayı tutan
BU süreçti). Yeniden deneme DEĞİL bekleme: ürünün işi dışında bir tutan varsa dosya yine `kalan`da görünür.
"""

from __future__ import annotations

import threading
import time
from pathlib import Path

#: `sqlcipher_util.duz_yedekleri_arka_planda_sifrele` iş parçacığının ad öneki (modül kopyasından bağımsız aranır).
ARKA_PLAN_YEDEK_ISI = "duz-yedek-sifreleme"

#: Ürünün kilitlediği düz-metin yedek sınıfı (`*.plain.bak` ve kenara alınmış `*.plain.bak.<zaman>`).
DUZ_METIN_YEDEK_DESENI = "*.plain.bak*"


def _arka_plan_yedek_isini_bekle(bekleme_sn: float) -> None:
    son = time.monotonic() + bekleme_sn
    for t in threading.enumerate():
        if t.name.startswith(ARKA_PLAN_YEDEK_ISI):
            t.join(max(0.0, son - time.monotonic()))


def acl_kilitli_artiklari_temizle(
    kok: Path, desen: str = DUZ_METIN_YEDEK_DESENI, bekleme_sn: float = 30.0
) -> list[str]:
    """`kok` altındaki desenle eşleşen dosyaları siler; SİLİNEMEYENLERİ döndürür (çağıran görünür kılar)."""
    kalan: list[str] = []
    if any(Path(kok).rglob(desen)):
        _arka_plan_yedek_isini_bekle(bekleme_sn)
    for p in sorted(Path(kok).rglob(desen)):
        if not p.is_file():
            continue
        try:
            p.unlink()
        except OSError:
            kalan.append(str(p))
    return kalan
