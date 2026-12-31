# -*- coding: utf-8 -*-
"""Kullanıcının ÇARESİNE BAKABİLECEĞİ hatalar (2.4.4 BG58 · BG88 · BG89): model paketi kurulu değil · dosya bozuk ya da çok büyük · disk dolu.

Uçların genel `except Exception` kolları bu üçünü de kısa genel iletiyle ("Landmark model hatası", "İşlem başarısız") örtüyordu; kullanıcı sağlam
dosyayla boşuna uğraşıyordu. Tanıma TEK yerde: `as_http(e)` bilinen hatada HTTP yanıtını, ötekinde None verir. Bilinmeyen hatanın ayrıntısı
istemciye SIZMAZ (çağıran kısa genel iletiyi kullanır). Kapı: backend/server/tests/test_errors_the_user_can_fix_are_named.py"""

from __future__ import annotations

import os
import re

from fastapi import HTTPException

from pemf_backend.common import model_packages
from pemf_backend.common import translate as ceviri
from pemf_backend.common.path_utils import get_app_data_directory
from pemf_backend.database.db_errors import _DB_ERROR, causes, disk_full

_WEIGHT_FILE = re.compile(r"\.(onnx|pt|pth|pkl|joblib)\b", re.IGNORECASE)
_NOT_THERE = re.compile(r"bulunama|(?:model|onnx) yok|NO_SUCHFILE|doesn't exist", re.IGNORECASE)


class DamagedFile(ValueError):
    """Biçimi tanınan ama çözülemeyen görüntü / ses (yarım inmiş, bozuk). Metni yalnız günlüğe gider."""


class FileTooLarge(ValueError):
    """`limit`: kullanıcıya yazılan sınır ("25 MB", "50 MP"). Metni yalnız günlüğe gider."""

    def __init__(self, message: str, limit: str):
        super().__init__(message)
        self.limit = limit


class NoMedia(ValueError):
    """Analiz istendi ama fotoğraf / ses hiç gelmedi ya da çözülemeyecek kadar bozuk geldi. `kind`: "image" | "sound"."""

    def __init__(self, kind: str):
        super().__init__(f"{kind}: veri gelmedi")
        self.kind = kind


class AmbiguousPatient(ValueError):
    """Yalnız adla istenen hasta raporu, bu adı birden çok hasta taşıdığı için hazırlanmadı."""


class NoSessions(ValueError):
    """Raporu istenen hastanın hiç seans kaydı yok (ya da böyle bir hasta yok; ikisi ayrılmaz)."""


def _missing_weight(e: BaseException) -> str | None:
    """Bir model AĞIRLIĞI dosyası yerinde yoksa hatanın metni. Başka dosyanın yokluğu ya da ağırlığın bozukluğu bu DEĞİL."""
    for x in causes(e):
        text = str(x)
        if (
            isinstance(x, (FileNotFoundError, RuntimeError))
            and _WEIGHT_FILE.search(text)
            and (isinstance(x, FileNotFoundError) or _NOT_THERE.search(text))
        ):
            return text
    return None


def data_folder_not_writable(e: BaseException) -> bool:
    """Hatanın nedeni veri klasörüne yazma izninin kapalı olması mı? Başka yerdeki izin hatası (model, geçici klasör) sayılmaz."""
    root = os.path.normcase(os.path.abspath(str(get_app_data_directory())))
    for x in causes(e):
        if isinstance(x, _DB_ERROR) and "readonly database" in str(x).lower():
            return True
        if isinstance(x, PermissionError) and x.filename is not None:
            path = os.path.normcase(os.path.abspath(os.fsdecode(x.filename)))
            if path == root or path.startswith(root + os.sep):
                return True
    return False


def model_missing(e: BaseException) -> bool:
    return _missing_weight(e) is not None


def as_http(e: BaseException) -> HTTPException | None:
    if disk_full(e):
        return HTTPException(status_code=507, detail=ceviri.t("hata.diskDolu"))
    if data_folder_not_writable(e):
        return HTTPException(status_code=507, detail=ceviri.t("hata.klasoreYazilamiyor"))
    if isinstance(e, NoMedia):
        return HTTPException(
            status_code=400, detail=ceviri.t("ai.hata.sesGelmedi" if e.kind == "sound" else "ai.hata.fotografGelmedi")
        )
    if isinstance(e, FileTooLarge):
        return HTTPException(status_code=413, detail=ceviri.t("ai.hata.dosyaBuyuk", sinir=e.limit))
    if isinstance(e, DamagedFile):
        return HTTPException(status_code=422, detail=ceviri.t("ai.hata.dosyaBozuk"))
    if isinstance(e, AmbiguousPatient):
        return HTTPException(status_code=409, detail=ceviri.t("gecmis.hata.adBirdenCokHasta"))
    if isinstance(e, NoSessions):
        return HTTPException(status_code=404, detail=ceviri.t("gecmis.hata.hastaSeansiYok"))
    if (weight := _missing_weight(e)) is not None:
        return HTTPException(status_code=503, detail=model_packages.missing_message(model_packages.module_of(weight)))
    return None


def http_error(e: BaseException, detail: str) -> HTTPException:
    """Uçların genel kolu: uçun KENDİ HTTP hatası aynen, bilinen hata kendi iletisiyle, geri kalan 500 + `detail`."""
    if isinstance(e, HTTPException):
        return e
    return as_http(e) or HTTPException(status_code=500, detail=detail)
