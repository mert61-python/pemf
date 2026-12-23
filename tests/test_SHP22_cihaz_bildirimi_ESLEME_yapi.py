# Author: mertaygn, cglrgrkn
"""SHP-22 / BLD-1…8 (D:G6a) — YAPI kapısı: hangi zil bildirimi telefona hangi türle gider TEK tabloda (SURUM-243 BLD satırları). Her
`_bildir(...)` çağrısının katalog anahtarı ↔ `meta=live_state.cihaz_meta("<tür>")` eşlemesi AST'den okunur: ESP yolları (bugün kapalı,
Y142) dahil HİÇBİR güvenlik bildirimi meta'sız kalamaz; "yalnız zil" olanlar (termal soğudu, uyku zil satırı) telefona GİTMEZ.
Davranış testleri `test_SHP22_BLDK_cihaz_bildirimi_SECILMIS_alt_kume.py`.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

_KAYNAK = Path(__file__).resolve().parents[1] / "apps" / "backend" / "servers" / "api_server.py"

#: katalog anahtarı → beklenen tür (None = YALNIZ zil). Tabloda olmayan `_bildir` çağrısı serbest (meta'sız, yalnız zil).
BEKLENEN = {
    "bildirim.teyitsizStop": "BLD-1",
    "seans.uyari.stopDogrulanamadi": "BLD-1",
    "bildirim.telemetriYanitYokStopYok": "BLD-1",
    "bildirim.estopEspReddetti": "BLD-1",
    "bildirim.estopEspOnayYok": "BLD-1",
    "bildirim.asiriSicaklik": "BLD-2",
    "bildirim.termalKesme": "BLD-2",
    "bildirim.bobinAlarm": "BLD-2",
    "bildirim.termalSogudu": None,
    "bildirim.mandalStmKopma": "BLD-3",
    "bildirim.stmKoptuSeansDurdu": "BLD-3",
    "bildirim.stmWatchdogSeansDurdu": "BLD-3",
    "bildirim.kapanisMandal": "BLD-3",
    "bildirim.uykuSeansKesildi": None,  # K-d15: telefon `session.sleep_interrupted` abonesinden
    "bildirim.beklenmedikCalisiyordu": "BLD-4",
    "bildirim.seansIkiDakika": "BLD-5",
    "bildirim.mlxDustu": "BLD-7?",  # yalnız seans sürerken (`_t_meta`)
    "bildirim.mlxGeriGeldi": "BLD-7?",
    "bildirim.acilDurdurUygulandi": "ACIL-DURDUR",
    "bildirim.seansTamamlandi": "SEANS-BITTI",
}


def _meta_turu(cagri: ast.Call):
    meta = next((k.value for k in cagri.keywords if k.arg == "meta"), None)
    if meta is None and len(cagri.args) >= 3:
        meta = cagri.args[2]
    if meta is None:
        return None
    if isinstance(meta, ast.Call) and getattr(meta.func, "attr", "") == "cihaz_meta":
        return meta.args[0].value
    if isinstance(meta, ast.Name) and meta.id == "_t_meta":
        return "BLD-7?"
    return f"<{ast.dump(meta)[:40]}>"


def _eslemeler() -> dict[str, set]:
    agac = ast.parse(_KAYNAK.read_text(encoding="utf-8"))
    bulunan: dict[str, set] = {}
    for d in ast.walk(agac):
        if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id == "_bildir" and d.args:
            anahtarlar = {
                n.value
                for n in ast.walk(d.args[0])
                if isinstance(n, ast.Constant) and isinstance(n.value, str) and re.fullmatch(r"[a-z]+(\.\w+)+", n.value)
            }
            for a in anahtarlar:
                bulunan.setdefault(a, set()).add(_meta_turu(d))
    return bulunan


def test_KRITIK_SHP22_her_BLD_bildirimi_beklenen_turle_telefona_gider():
    b = _eslemeler()
    yanlis = {a: sorted(map(str, b.get(a, {"<çağrı YOK>"}))) for a, t in BEKLENEN.items() if b.get(a) != {t}}
    assert yanlis == {}, f"telefon eşlemesi tablodan farklı (anahtar → bulunan türler): {yanlis}"


def test_BLD7_meta_kosulu_seans_suruyor():
    k = _KAYNAK.read_text(encoding="utf-8")
    assert '_t_meta = live_state.cihaz_meta("BLD-7") if _seans_suruyor() else None' in k


def test_BEKLENEN_turler_live_state_tablosunda():
    from servers import live_state as ls

    for t in {t.rstrip("?") for t in BEKLENEN.values() if t}:
        assert t in ls.CIHAZ_BILDIRIM_TURLERI, t
