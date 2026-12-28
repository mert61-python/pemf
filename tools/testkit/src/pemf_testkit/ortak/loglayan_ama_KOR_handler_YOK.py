# -*- coding: utf-8 -*-
"""`test_loglayan_ama_KOR_handler_YOK` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import ast

#: ⚠️ D5.05 · İG-5.63: kapı eskiden YALNIZ bu iki seviyeyi KÖR sayıyordu ve YALNIZ `backend/server/src/pemf_backend`i tarıyordu — WARNING/ERROR
#: seviyesinde zinciri basmayan handler'lar (ölçüldü HEAD 5bc99be1: backend/server/src/pemf_backend 41, pemf_ai_service 12; em_fantom/em_petri XAI
#: dahil) ve `pemf_ai_service/` HİÇ görülmüyordu. Artık HER seviyede zincirsiz log KÖR'dür; seviye yalnız CIRCIR sınıfını belirler:
#: düşük (info/debug) kör handler hiçbir listeye ALINMAZ, yüksek seviyeli bugünkü borç `BILINEN_YUKSEK_SEVIYE_KOR`da BİREBİR.
DUSUK_SEVIYE = {"info", "debug"}
ALT_SISTEM_ISARETLERI = {
    "import_module",
    "find_spec",
    "agir_import",
    "torch_isit",
    "reload",
    "connect",
    "start",
    "Thread",
    "serve",
    "bind",
    "listen",
    "open_port",
    "Serial",
    "load",
    "isit",
    "warmup",
    "initialize",
    "init",
}


def _cagri_adi(d: ast.AST) -> str:
    f = getattr(d, "func", None)
    if isinstance(f, ast.Attribute):
        return f.attr
    if isinstance(f, ast.Name):
        return f.id
    return ""


def _govde_agaci(govde):
    return ast.Module(body=govde, type_ignores=[])


_SEVIYE_SABITLERI = {
    "NOTSET": 0,
    "DEBUG": 10,
    "INFO": 20,
    "WARNING": 30,
    "WARN": 30,
    "ERROR": 40,
    "CRITICAL": 50,
    "FATAL": 50,
}


def _log_seviyesi(ad: str, cagri: ast.Call) -> str:
    """Çağrının ETKİN seviyesi. ⚠️ D2.37 (B-10.244): `.log(<seviye>, …)` eskiden "log" adıyla kalıyor ve DÜŞÜK sayılmıyordu —
    `logger.log(logging.INFO, …)` kör handler'ı gizliyordu. Seviye SABİTTEN çözülür (`logging.INFO` / `INFO` / `20`); sabit
    değilse (değişken) bilinmez → düşük SAYILMAZ (kanıt yok)."""
    if ad != "log":
        return ad
    arg = cagri.args[0] if cagri.args else next((k.value for k in cagri.keywords if k.arg == "level"), None)
    deger = None
    if isinstance(arg, ast.Constant) and isinstance(arg.value, int) and not isinstance(arg.value, bool):
        deger = arg.value
    elif isinstance(arg, (ast.Attribute, ast.Name)):
        deger = _SEVIYE_SABITLERI.get(arg.attr if isinstance(arg, ast.Attribute) else arg.id)
    if deger is None:
        return "log?"
    return "debug" if deger <= 10 else "info" if deger <= 20 else "warning"


def _log_cagrilari(govde):
    out = []
    for d in ast.walk(_govde_agaci(govde)):
        if isinstance(d, ast.Call):
            ad = _cagri_adi(d)
            if ad in ("debug", "info", "warning", "error", "critical", "exception", "log"):
                out.append((_log_seviyesi(ad, d), d))
    return out


def _zincir_basar(cagri: ast.Call) -> bool:
    """⚠️ D2.37: `exc_info`/`stack_info` anahtarının VARLIĞI değil DEĞERİ — `False`/`None`/`0` zincir BASMAZ; değişken, çağrı ya da
    doğru sabit (ör. `exc_info=last_err`, `exc_info=True`) basar."""
    # ⚠️ E2-3.13: `stack_info` ÇAĞRI yığınını basar, yakalanan istisnanın zincirini DEĞİL → zincir sayılmaz; `exc_info=(None, None,
    # None)` (hep-None demet) de basmaz.
    for k in cagri.keywords:
        if k.arg == "exc_info":
            if isinstance(k.value, ast.Constant) and not k.value.value:
                continue
            if isinstance(k.value, ast.Tuple) and all(
                isinstance(e, ast.Constant) and e.value is None for e in k.value.elts
            ):
                continue
            return True
    return False


def _olu_test_mu(test: ast.AST) -> bool:
    """E2-3.13: çalışmada hep yanlış koşul — sabit-yanlış, `not <sabit-doğru>`, `TYPE_CHECKING` / `typing.TYPE_CHECKING`."""
    if isinstance(test, ast.Constant):
        return not test.value
    if isinstance(test, ast.UnaryOp) and isinstance(test.op, ast.Not) and isinstance(test.operand, ast.Constant):
        return bool(test.operand.value)
    return (isinstance(test, ast.Name) and test.id == "TYPE_CHECKING") or (
        isinstance(test, ast.Attribute) and test.attr == "TYPE_CHECKING"
    )


def _yeniden_firlatir(govde) -> bool:
    """Handler GERÇEKTEN yeniden fırlatıyor mu? ⚠️ D2.37: `if False: raise` / `while False: raise` ÖLÜ daldır — eskiden herhangi bir
    `raise` düğümü "yeniden fırlatıyor" sayılıyor, kör handler kapıdan geçiyordu. Ölü dalın yalnız `else`i erişilebilir."""
    yigin = list(govde)
    while yigin:
        d = yigin.pop()
        if isinstance(d, ast.Raise):
            return True
        if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            continue  # E2-3.13: iç tanımın `raise`i handler'ı yeniden fırlatıcı YAPMAZ
        if isinstance(d, (ast.If, ast.While)) and _olu_test_mu(d.test):
            yigin.extend(d.orelse)
            continue
        yigin.extend(ast.iter_child_nodes(d))
    return False


def _alt_sistem_isi(try_govdesi) -> set[str]:
    bulunan = set()
    for d in ast.walk(_govde_agaci(try_govdesi)):
        if isinstance(d, (ast.Import, ast.ImportFrom)):
            bulunan.add("import")
        elif isinstance(d, ast.Call):
            ad = _cagri_adi(d)
            if ad in ALT_SISTEM_ISARETLERI:
                bulunan.add(ad)
    return bulunan


def kor_seviyesi(dugum: ast.Try) -> str | None:
    """Tek `try` düğümünün körlük sınıfı: None (kör değil) · "dusuk" (info/debug ile kör — hiçbir listeye alınmaz) ·
    "yuksek" (yalnız warning/error/critical/bilinmeyen seviyeyle kör — bugünkü borç `BILINEN_YUKSEK_SEVIYE_KOR`).
    ⚠️ D5.05 · İG-5.63: eskiden `not any(s in DUSUK_SEVIYE)` → `continue` vardı: WARNING/ERROR'da zincirsiz handler KÖR SAYILMIYORDU."""
    if not _alt_sistem_isi(dugum.body):
        return None
    sinif = None
    for h in dugum.handlers:
        if _yeniden_firlatir(h.body):
            continue
        loglar = _log_cagrilari(h.body)
        if not loglar:
            continue  # sessiz handler → ÖTEKİ kapının konusu
        if any(s == "exception" for s, _ in loglar):
            continue
        if any(_zincir_basar(c) for _, c in loglar):
            continue
        if any(s in DUSUK_SEVIYE for s, _ in loglar):
            return "dusuk"
        sinif = "yuksek"
    return sinif


def kor_mu(dugum: ast.Try) -> bool:
    """Tek `try` düğümü KÖR mü? (kapının tek karar noktası — testler bunu sınar). HER seviye (D5.05 · İG-5.63)."""
    return kor_seviyesi(dugum) is not None
