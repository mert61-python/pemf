# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GK6 YENİ-A2 — gösterim kipinin `/session/active` yanıtı gerçek sunucununkiyle AYNI alanları taşır.

ÖLÇÜLEN: gösterimde seans başlar başlamaz kart "KALAN 00:00 · %100" yazıyordu. Gösterimin yanıtında `remaining_sec` yoktu; ekran eksik kalan süreyi
"süresiz seans" diye okur (gerçek sunucuda 0 / eksik yalnız süresiz seansta gelir, orada doğrudur). Alan listesi elle tutulunca sunucuya eklenen
alan gösterimde unutuluyor → liste iki kaynaktan okunup karşılaştırılır. Davranış eşi: `frontend/ui/src/tutorial/__tests__/tourActiveSession.test.ts`.
"""

from __future__ import annotations

import re

from pemf_testkit import kok

KOK = kok()
API = KOK / "backend" / "server" / "src" / "pemf_backend" / "api"
DEPO = KOK / "frontend" / "ui" / "src" / "tutorial" / "tourCard.ts"
#: Sunucunun kendi iç işareti: yanıtta da çıkar ama hiçbir ekran okumaz. Buradaki ad arayüzde okunmaya başlarsa test düşer.
IC_ALAN = {
    "session_id", "start_mono", "surus_nesli", "baslatma_ucusta", "db_patient_id", "kart_surus_bitti_mono", "kesinti_uyku", "db_finalized",
}  # fmt: skip


def _sunucu_alanlari(api: str, uc: str) -> set[str]:
    """Elle başlatılan seansın sözlüğü + sonradan yazılan alanlar + ucun yanıta eklediği alanlar."""
    baslat = next(
        b for b in re.findall(r"_active_session\.update\(\s*\{(.*?)\n\s*\}\n\s*\)", api, re.S) if '"tur": "manuel"' in b
    )
    adlar = set(re.findall(r'^\s*"(\w+)":', baslat, re.M))
    adlar |= set(re.findall(r'_active_session\["(\w+)"\] = ', api))
    govde = uc.split("def get_active_session():", 1)[1].split("\ndef ", 1)[0]
    return adlar | set(re.findall(r'\bsess\["(\w+)"\] = ', govde))


def _gosterim_alanlari(kaynak: str) -> set[str]:
    govde = kaynak.split("function seansYaniti()", 1)[1].split("\n}\n", 1)[0]
    nesne = govde.split("const yanit", 1)[1].split("= {", 1)[1].split("\n  };", 1)[0]
    return set(re.findall(r"^    (\w+):", nesne, re.M))


def _oku() -> tuple[set[str], set[str]]:
    sunucu = _sunucu_alanlari(
        (API / "api_server.py").read_text(encoding="utf-8"), (API / "session_router.py").read_text(encoding="utf-8")
    )
    return sunucu, _gosterim_alanlari(DEPO.read_text(encoding="utf-8"))


def test_KRITIK_gosterimin_yaniti_sunucunun_her_alanini_tasir():
    sunucu, gosterim = _oku()
    assert {"is_active", "remaining_sec", "elapsed_sec", "db_session_id"} <= sunucu and len(sunucu) > 25, sunucu
    assert sunucu - gosterim == IC_ALAN, "sunucunun gönderdiği alan gösterimin yanıtında yok (ya da IC_ALAN bayat)"
    assert gosterim - sunucu == set(), "gösterim sunucuda olmayan alan uyduruyor"


def test_ic_alanlari_hicbir_ekran_okumaz():
    """İç alan bir ekranda okunmaya başlarsa gösterimin de onu taşıması gerekir."""
    tip = (KOK / "frontend" / "ui" / "src" / "services" / "sessionReading.ts").read_text(encoding="utf-8")
    okunan = set(
        re.findall(r"^  (\w+)\?:", tip.split("interface SessionActiveResponse {", 1)[1].split("\n}", 1)[0], re.M)
    )
    assert "remaining_sec" in okunan and not okunan & IC_ALAN


def test_tarayicilar_kendi_ornekleri():
    api = (
        '_active_session.update(\n    {\n        "tur": tur,\n        "yapay": 1,\n    }\n)\n'
        '_active_session.update(\n    {\n        "a": 1,\n        "tur": "manuel",\n    }\n)\n_active_session["b"] = 2\nx = _active_session["c"]\n'
    )
    uc = 'def get_active_session():\n    sess["d"] = 1\n    y = sess["e"]\n\ndef baska():\n    sess["f"] = 1\n'
    assert _sunucu_alanlari(api, uc) == {"a", "tur", "b", "d"}
    assert _gosterim_alanlari(
        "function seansYaniti(): X {\n  const yanit: Y = {\n    a: 1,\n    b: { c: 2 },\n  };\n  return yanit;\n}\n"
    ) == {"a", "b"}
