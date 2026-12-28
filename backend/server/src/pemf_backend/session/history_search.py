# -*- coding: utf-8 -*-
"""BG8 (2.4.4): seans geçmişinde ARAMA — kaydın tamamında, yüklenmiş sayfada değil.

Arayüz yalnız elindeki 50 satırda arıyordu: 13 seansı olan hasta için "12" yazıyor, eksik olduğunu söylemiyordu; listede "25.12.2026" görünen
tarih de bulunmuyordu (kayıtta "2026-12-25"). Harf kuralı arayüzle AYNI (`frontend/ui/src/utils/searchTier.ts`, BG13): tam eşleşenler ve
yalnız harfleri benzeyenler ("ayse" → "Ayşe") AYNI listede, yeniden eskiye gelir; hangisinin tam eşleştiğini arayüz ayırır. Ad ve not
şifreli veritabanından okunur, günlüğe YAZILMAZ. Kapı: backend/server/tests/test_history_search_covers_everything.py"""

from __future__ import annotations

import re
import unicodedata

from pemf_backend.common.turkce_metin import arama_katla

_PAGE = 500  # `get_session_history` tavanı


def _dates(value) -> list[str]:
    """Kayıttaki "2026-12-25" → aranabilir yazılışlar: kendisi, "25.12.2026", "25/12/2026" (EN), baştaki sıfırsız "5.1.2026"."""
    text = str(value or "")
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", text)
    if not m:
        return [text]
    year, month, day = m.groups()
    out = [text]
    for sep in (".", "/"):
        out += [f"{day}{sep}{month}{sep}{year}", f"{int(day)}{sep}{int(month)}{sep}{year}"]
    return out


def _plain(value) -> str:
    """Türkçe-doğru küçültülmüş metin, harflerin işaretleri düşmüş: ı → i, ş → s, ö → o. Tam eşleşen metin bununla da eşleşir."""
    text = unicodedata.normalize("NFD", arama_katla(value).replace("ı", "i"))
    return re.sub("[\u0300-\u036f]", "", text)


def matches(session: dict, query: str) -> bool:
    """`query` = `_plain`den geçmiş sorgu."""
    texts = [session.get("patient_name"), session.get("patient_notes"), *_dates(session.get("session_date"))]
    return any(query in _plain(t) for t in texts)


def find_sessions(
    db, query: str, *, limit: int, before_id: int | None = None, profile: str | None = None, **patient
) -> list[dict]:
    """Eşleşen seanslar (yeniden eskiye), en çok `limit`. `limit`ten az dönerse geçmişte başka eşleşme YOKTUR. `patient`: tek hastanın
    süzgeci (`patient_identity.session_filter`)."""
    wanted = _plain(query)
    limit = max(1, min(int(limit), _PAGE))
    found: list[dict] = []
    while True:
        page = db.get_session_history(limit=_PAGE, before_id=before_id, profil=profile, **patient)
        for s in page:
            if matches(s, wanted):
                found.append(s)
                if len(found) == limit:
                    return found
        if len(page) < _PAGE:
            return found
        before_id = page[-1]["id"]
