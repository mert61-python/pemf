# -*- coding: utf-8 -*-
"""BG79 · Y777 (2) — SEANSIN SON GÖRÜLME ANI.

NEDEN: program seans ortasında ölünce (çökme, elektrik) kayıtta süre "0 sn" kalıyordu; açılış kurtarması bitişi yalnız kabin sensörünün
dakikalık örneğinden okuyordu. Sensör takılı değilse iz yoktu, takılıysa son dakikaya kadar eksikti. Hekim seansı baştan yaparsa hayvan
fazla süre alırdı.

NASIL: seans sürerken `INTERVAL_S`de bir, var olan `session_parameters` tablosuna tek satır yazılır (üzerine). Tabloya sütun EKLENMEZ:
2.4.3'e dönülürse eski sürüm aynı dosyayı okur, bu satırları yok sayar. Yazan döngü sensör kalıcılık döngüsüdür; süre bekçisi (güvenlik)
veritabanını BEKLEMEZ. Okuyan: `thdb_telemetry._seansin_son_kaniti`, `thdb_session.recover_stale_active_sessions / interrupted_session`."""

from __future__ import annotations

import time

#: Seansın son görüldüğü an (duvar saati, epoch sn).
PARAMETER = "son_gorulme_epoch"
#: AI Pro: o ana kadar bobinlerin SÜRDÜĞÜ süre (sn, Y776). Kapanışın yazdığı `surus_suresi_sn`den ayrı addır: kapanış kaydını ezmez.
DRIVEN_PARAMETER = "son_gorulme_surus_sn"
#: Kullanıcı "yarıda kaldı" satırını gördü → bir daha söylenmez.
TOLD_PARAMETER = "yarida_kaldi_goruldu"

#: İki yazım arası en az süre; çağıran döngü 2 sn'de bir döndüğü için pratikte 6 sn (karar: 5-10 sn).
INTERVAL_S = 5.0

#: (seans kimliği, son BAŞARILI yazımın monotonik anı). Yalnız tek döngü yazar.
_last: tuple = (None, 0.0)


def reset() -> None:
    global _last
    _last = (None, 0.0)


def tick(session: dict, get_db, now_mono: float | None = None) -> bool:
    """Süren seansın damgasını tazele. @return bu turda yazıldı mı (yazılamazsa bir sonraki turda yeniden denenir)."""
    global _last
    sid = session.get("db_session_id")
    if not session.get("is_active") or not sid:
        return False
    now_mono = time.monotonic() if now_mono is None else now_mono
    if _last[0] == sid and now_mono - _last[1] < INTERVAL_S:
        return False
    db = get_db()
    if db is None:
        return False
    if session.get("tur") == "ai_pro":
        from pemf_backend.ai import ai_pro_drive_accounting

        driven = ai_pro_drive_accounting.surulen_s(sid)
        if driven is not None:
            db.set_session_parameter(sid, DRIVEN_PARAMETER, f"{driven:.1f}", "sn")
    if not db.set_session_parameter(sid, PARAMETER, f"{time.time():.1f}", "epoch"):
        return False
    _last = (sid, now_mono)
    return True
