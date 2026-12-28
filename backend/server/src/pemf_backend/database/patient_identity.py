# -*- coding: utf-8 -*-
"""Bir seans hangi hastanın? Ad yetmez: aynı adlı iki hayvan olabilir.

Kimliği yazılı seans o kimliğindir. Kimliksiz ESKİ seans yalnız adı TEK hastaya çözülüyorsa o hastanındır: defterde ya da geçmişteki kimlikli
seanslarda (defterden silinmiş hasta) aynı adı taşıyan başkası varsa tahmin EDİLMEZ (AI geçmişindeki kural, `thdb_ai_history.py`). Hasta
defteri okunamazsa hata yükselir: eksik liste "başka seans yok" demek olurdu. Kapı: backend/server/tests/test_history_by_patient_identity.py"""

from __future__ import annotations

from pemf_backend.common.turkish_text import arama_katla


def _registered() -> dict[str, str]:
    """Hasta defteri: kimlik → bugünkü ad."""
    from pemf_backend.database.patient_database import get_patient_database

    return {str(p["id"]): p.get("name") or "" for p in get_patient_database().get_all_patients(kati=True)}


def _with_name(registered: dict[str, str], name: str) -> set[str]:
    wanted = arama_katla(name)
    return {uuid for uuid, own in registered.items() if arama_katla(own) == wanted}


def registered_name(patient_uuid: str) -> str:
    """Hastanın defterdeki bugünkü adı; defterde yoksa boş."""
    return _registered().get(patient_uuid, "")


def registered_with_name(name: str) -> set[str]:
    """Hasta defterinde bu adı taşıyanların kimlikleri (Türkçe harf kuralıyla, tam ad)."""
    return _with_name(_registered(), name)


def session_filter(db, patient_uuid: str) -> dict:
    """`get_session_history` süzgeci: hastanın kimlikli seansları ve, ad yalnız onunsa, bu adla yazılmış kimliksiz eski seanslar."""
    registered = _registered()
    name = registered.get(patient_uuid)
    owners = _with_name(registered, name) | db.patients_in_sessions_named(name) if name else set()
    return {"patient_uuid": patient_uuid, "unidentified_name": name if owners == {patient_uuid} else None}
