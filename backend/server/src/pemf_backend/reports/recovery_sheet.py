# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GY-B1 (Y337 · istem 61 5b) — KURTARMA KODU BELGESİ: yalnız kod + talimat taşıyan PDF (hasta verisi YOK) ve takılı USB bellekler.

Bant eskiden yalnız `KURTARMA-KODU.txt` yolunu söylüyordu (ProgramData Windows'ta gizli klasör; veteriner oraya gitmek zorundaydı). Kod
artık cihazın KENDİ ekranında (loopback — `system_router.recovery_code*`) gösterilir ve buradan "PDF olarak kaydet" (kullanıcının belge
klasörü `~\\PEMF Vet\\Raporlar`, OneDrive dışı — Y342; başlatıcı penceresi `<a download>`u desteklemez) ya da "USB'ye kaydet" (takılı
ÇIKARILABİLİR sürücünün kökü) ile makine dışına alınır. USB hedefi yalnız sistemin çıkarılabilir dediği köklerden biri olabilir —
istemci keyfi yol VEREMEZ. PDF bellekte üretilir, geçici adla yazılıp yerine konur (yarım belge kalmaz).
"""

from __future__ import annotations

import io
import os
from pathlib import Path

from pemf_backend.common import translate as ceviri

DOSYA_ADI = "PEMF-Kurtarma-Kodu.pdf"
_DRIVE_REMOVABLE = 2  # GetDriveTypeW


def _mantiksal_suruculer() -> int:
    import ctypes

    return int(ctypes.windll.kernel32.GetLogicalDrives())


def _surucu_turu(kok: str) -> int:
    import ctypes

    return int(ctypes.windll.kernel32.GetDriveTypeW(ctypes.c_wchar_p(kok)))


def cikarilabilir_suruculer() -> list[str]:
    """Takılı ÇIKARILABİLİR sürücülerin kökleri (`E:\\`)."""
    if os.name != "nt":  # pragma: no cover — PLATFORM: Windows dışı kol (USB hedefi yalnız Windows'ta sunulur)
        return []
    maske = _mantiksal_suruculer()
    kokler = [f"{chr(65 + i)}:\\" for i in range(26) if maske >> i & 1]
    return [k for k in kokler if _surucu_turu(k) == _DRIVE_REMOVABLE]


def pdf_uret(kod: str, app_data_dir: Path) -> bytes:
    """Kod + talimat (etkin dilde) — tek sayfa A4. Türkçe harfler için ürünün PDF yazı tipi ailesi (yoksa Helvetica)."""
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    yazi = PDFReportGenerator(app_data_dir).unicode_font
    baslik = ceviri.t("sistem.kurtarma.belge.baslik")
    tampon = io.BytesIO()
    c = canvas.Canvas(tampon, pagesize=A4, pageCompression=0)  # tek sayfa; sıkıştırmasız (kod metni denetlenebilir)
    c.setTitle(baslik)
    y = A4[1] - 80
    c.setFont(yazi, 18)
    c.drawString(56, y, baslik)
    y -= 56
    c.setFont("Courier-Bold", 20)  # kod alfabesi A-Z 2-7 — eşaralıklı yazı karıştırmayı önler
    c.drawString(56, y, kod)
    y -= 44
    c.setFont(yazi, 11)
    for satir in ceviri.t("sistem.kurtarma.belge.talimat").split("\n"):
        c.drawString(56, y, satir)
        y -= 17
    c.showPage()
    c.save()
    return tampon.getvalue()


def kaydet(kod: str, hedef: str, app_data_dir: Path) -> Path:
    """`hedef` = "raporlar" (belge klasörü) ya da `cikarilabilir_suruculer()`'den bir kök. Başka değer → `ValueError` (yazılmaz)."""
    if hedef == "raporlar":
        from pemf_backend.session.session_field_log import raporlar_dizini

        dizin = raporlar_dizini()[0]
    elif hedef in cikarilabilir_suruculer():
        dizin = Path(hedef)
    else:
        raise ValueError(hedef)
    dizin.mkdir(parents=True, exist_ok=True)
    yol = dizin / DOSYA_ADI
    gecici = dizin / (DOSYA_ADI + ".yaziliyor")
    gecici.write_bytes(pdf_uret(kod, app_data_dir))
    os.replace(gecici, yol)
    return yol
