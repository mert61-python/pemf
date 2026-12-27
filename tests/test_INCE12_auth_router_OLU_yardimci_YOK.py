# -*- coding: utf-8 -*-
"""INC-E-12 (E:G4b erken incelemesi E-G4b-K1 · Y619 · R243 E:G4b2) — `auth_router.py`'de ÇAĞIRANI OLMAYAN özel yardımcı KALMAZ.

ESKİ: SEC-1 (E:G4b) kimliksiz `login` / `reset` uçlarını sildi ama yalnız onların çağırdığı `_throttle_locked` / `_throttle_note_fail` /
`_throttle_clear` / `_throttle_429` yardımcıları ve `_THROTTLE_MAX_FAILS` / `_THROTTLE_LOCK_SEC` sabitleri kaldı (çağıran 0). Gövdeleri hiçbir
testte koşmuyordu → sunucu paketinde +8 kapsanmayan satır: Bİ'nin ölçtüğü +3 ile Y439 toleransını (10) AŞIYORDU (kapsam kapısı KIRMIZI),
guii CLAUDE.md "ölü kod silinirse testleri de temizlenir" kuralının tersi (kod kaldı, testi gitti).
YENİ: ölü yardımcılar silindi; bu kapı modül düzeyindeki her özel (`_` önekli) işlev / sabitin ÜRÜN kodunda bir kullanımı olduğunu ister
(test kullanımı SAYILMAZ — yalnız testin çağırdığı yardımcı da ölü koddur). Yönlendirici süslemeli uçlar (`@router.*`) kullanım sayılır.
"""

from __future__ import annotations

import ast
import re

from pemf_testkit import kok, suit_dosyasi

KOK = kok()
BACKEND = KOK / "backend" / "server" / "src" / "pemf_backend"
MODUL = BACKEND / "api" / "auth_router.py"


def _ozel_tanimlar(agac: ast.Module) -> dict[str, ast.AST]:
    """Modül düzeyindeki süslemesiz özel işlevler + özel sabit / değişken atamaları (ad → tanım düğümü)."""
    tanim: dict[str, ast.AST] = {}
    for d in agac.body:
        if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef)) and not d.decorator_list:
            tanim[d.name] = d
        elif isinstance(d, ast.Assign):
            for h in d.targets:
                if isinstance(h, ast.Name):
                    tanim[h.id] = d
        elif isinstance(d, ast.AnnAssign) and isinstance(d.target, ast.Name):
            tanim[d.target.id] = d
    return {ad: d for ad, d in tanim.items() if ad.startswith("_") and not ad.startswith("__")}


def _modul_ici_kullanimlar(agac: ast.Module, ad: str, haric: list[ast.AST]) -> int:
    """`ad`ın modülde OKUNDUĞU yerler — `haric` tanımların içi (kendi tanımı: özyineleme / atamanın kendisi; ölü tanımlar) sayılmaz."""
    ic = {id(n) for t in haric for n in ast.walk(t)}
    return sum(
        1
        for n in ast.walk(agac)
        if id(n) not in ic and isinstance(n, ast.Name) and n.id == ad and isinstance(n.ctx, ast.Load)
    )


def _dis_urun_kullanimi(ad: str) -> list[str]:
    """Başka ÜRÜN modülünden `auth_router.<ad>` / `from …auth_router import <ad>` (testler sayılmaz)."""
    desen = re.compile(rf"auth_router\.{re.escape(ad)}\b|from\s+[\w.]*auth_router\s+import\s+[^\n]*\b{re.escape(ad)}\b")
    return [
        str(p.relative_to(KOK))
        for p in BACKEND.rglob("*.py")
        if p != MODUL and desen.search(p.read_text(encoding="utf-8", errors="replace"))
    ]


def olu_ozel_adlar(kaynak: str) -> list[str]:
    """GEÇİŞLİ: yalnız ölü bir yardımcının kullandığı sabit de ölüdür (SEC-1'de `_THROTTLE_*` yalnız `_throttle_note_fail`ten okunuyordu)."""
    agac = ast.parse(kaynak)
    tanimlar = _ozel_tanimlar(agac)
    olu: set[str] = set()
    while True:
        yeni = {
            ad
            for ad, tanim in tanimlar.items()
            if ad not in olu
            and _modul_ici_kullanimlar(agac, ad, [tanim, *(tanimlar[o] for o in olu)]) == 0
            and not _dis_urun_kullanimi(ad)
        }
        if not yeni:
            return sorted(olu)
        olu |= yeni


def test_KRITIK_INCE12_auth_router_cagirani_olmayan_ozel_yardimci_YOK():
    olu = olu_ozel_adlar(MODUL.read_text(encoding="utf-8"))
    assert olu == [], (
        f"auth_router.py'de ÜRÜNDE çağıranı olmayan özel tanım(lar): {olu} — ölü kod kapsam tabanını (Y439) harcar; "
        "silin (yalnız testin çağırdığı yardımcı da ölüdür) ya da gerçek çağırana bağlayın"
    )


def test_INCE12_kapi_kendi_dogrulugu_olu_yardimciyi_YAKALAR_canliyi_YAKALAMAZ():
    # Aparat sınaması: kapı gerçekten ölü yardımcıyı görür (sahte yeşil olmasın) ve kullanılan / uç süslemeli tanımı ölü saymaz.
    kaynak = (
        "_SABIT = 3\n"
        "_OLU_SABIT = 4\n"
        "_YALNIZ_OLUDEN = 5\n"
        "def _canli():\n    return _SABIT\n"
        "def _olu(x):\n    return _olu(x - 1) if x else _YALNIZ_OLUDEN\n"
        "@router.post('/x')\nasync def _uc():\n    return _canli()\n"
    )
    assert olu_ozel_adlar(kaynak) == ["_OLU_SABIT", "_YALNIZ_OLUDEN", "_olu"]


def test_INCE12_kaldirilan_kisitlama_yardimcilari_ve_testsiz_baslik_GERI_GELMEDI():
    metin = MODUL.read_text(encoding="utf-8")
    agac = ast.parse(metin)
    tanimli = {
        getattr(d, "name", None) for d in agac.body if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef))
    } | {h.id for d in agac.body if isinstance(d, ast.Assign) for h in d.targets if isinstance(h, ast.Name)}
    okunan = {n.id for n in ast.walk(agac) if isinstance(n, ast.Name)} | {
        n.attr for n in ast.walk(agac) if isinstance(n, ast.Attribute)
    }
    for ad in (
        "_throttle_locked",
        "_throttle_note_fail",
        "_throttle_clear",
        "_throttle_429",
        "_THROTTLE_MAX_FAILS",
        "_THROTTLE_LOCK_SEC",
        "_safe_compare",
    ):
        assert ad not in tanimli and ad not in okunan, f"{ad} geri geldi (SEC-1'in ölü bıraktığı yardımcı — INC-E-12)"
    # Takas ucunun KENDİ kovası (8 hata / 60 sn) yerinde: ölü yardımcı silinirken canlı kısıtlama gitmedi.
    assert "_exchange_bucket" in metin and '_bkt["fails"] >= 8' in metin
    # Altı boş kalan test başlığı da temizlendi (kod + testi BİRLİKTE).
    hazirlik = suit_dosyasi("test_prod_readiness_fixes.py").read_text(encoding="utf-8")
    assert "SEC-2 : login/reset throttle" not in hazirlik and "login/reset kaba-kuvvet throttle" not in hazirlik
