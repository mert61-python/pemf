# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1c c (istem 64) · Y347 — GEÇİCİ YOL: paket yakıcısızsa (st-flash tezgâhta doğrulanana dek ya da paketteki bozuksa) müşteri makinesine
ST'nin STM32CubeProgrammer'ı st.com'dan AYRI kurulur; ürün onu `C:\\Program Files\\STMicroelectronics` altında kendisi bulur.

  - Ekrandaki BEKLE bandı (FW-YAKICI, `guvenlik.stmUyum.yakiciYok`) bu adımı TR + EN söyler (EYLEM: güncelle / yeniden kur, olmazsa
    STM32CubeProgrammer'ı st.com'dan kur, uygulamayı yeniden aç; destek kodu aynen).
  - Kurulum belgesi (`docs/TEMIZ-MAKINE.md` Yol A) adımı TR + EN taşır; işletim kitabı (`docs/RUNBOOK.md`) yakıcının nereden geldiğini doğru söyler.
Ölçü katalog / belge dosyalarının kendisi (ağ yok).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
UI = KOK / "frontend" / "ui" / "src" / "i18n"


def _metin(dil: str) -> str:
    return json.loads((UI / dil / "guvenlik.json").read_text(encoding="utf-8"))["stmUyum"]["yakiciYok"]


def test_KRITIK_OF1c_FW_YAKICI_bandi_TR_STM32CubeProgrammeri_st_comdan_kur_der():
    tr = _metin("tr")
    for parca in (
        "yakıcısı bulunamadı",
        "güncelleyin ya da yeniden kurun",
        "STM32CubeProgrammer",
        "st.com",
        "yeniden açın",
        "FW-YAKICI",
    ):
        assert parca in tr, f"TR bant metni {parca!r} söylemiyor: {tr}"


def test_KRITIK_OF1c_FW_YAKICI_bandi_EN_ayni_eylemi_soyler():
    en = _metin("en")
    for parca in (
        "programmer was not found",
        "Update or reinstall",
        "STM32CubeProgrammer",
        "st.com",
        "reopen the app",
        "FW-YAKICI",
    ):
        assert parca in en, f"EN bant metni {parca!r} söylemiyor: {en}"


def test_KRITIK_OF1c_kurulum_belgesi_GECICI_YOL_TR_ve_EN():
    belge = (KOK / "docs" / "TEMIZ-MAKINE.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    yol_a = re.sub(
        r"\n>\s*", " ", belge[belge.index("## Yol A") : belge.index("## Yol B")]
    )  # alıntı bloğu satır kırılımları
    assert "STM32CubeProgrammer" in yol_a and "st.com" in yol_a and "FW-YAKICI" in yol_a, (
        "Yol A geçici yol adımını (TR) taşımıyor"
    )
    assert "If the package has no board firmware programmer" in yol_a, "Yol A adımın İngilizcesini taşımıyor"
    assert "C:\\Program Files\\STMicroelectronics" in yol_a and "st-flash" in yol_a


def test_OF1c_RUNBOOK_yakicinin_kaynagini_dogru_soyler():
    rb = (KOK / "docs" / "RUNBOOK.md").read_text(encoding="utf-8")
    assert "tools\\stlink\\" in rb and "st-flash" in rb and "STM32CubeProgrammer" in rb, (
        "RUNBOOK yakıcı satırı güncel değil"
    )
    assert "yakıcı\n#    paketin içinden (`PEMF_Backend\\tools\\stm32prog\\`)" not in rb.replace("\r\n", "\n"), (
        "RUNBOOK hâlâ yakıcının yalnız tools\\stm32prog'dan geldiğini söylüyor (S-OF.7'den beri yayın paketinde YOK)"
    )
