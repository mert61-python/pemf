# Author: mertaygn, cglrgrkn
"""SEANS DIŞINDA SÜRÜLEN BOBİNİN KAYDI (2.4.5 · Y844).

«Bobini başlat» seans açmaz: bobin kendi süresiyle sürer, ekran seans kipine geçmez. Hasta (ya da deney örneği) seçiliyse sürüş yine de
Geçmiş'e yazılır: ilk bobin bir «Manuel» kaydı açar, o sürerken aynı hasta için başlatılan bobinler AYNI kayda eklenir, son bobin durunca
kayıt kapanır. Bobinin değeri ve süresi koşu satırındadır.

⚠️ SÜRÜŞ VE DURDURMA BUNU BEKLEMEZ: kayıt, kart komutu kabul ettikten SONRA kayıt kuyruğunda (`common/off_loop_write`, tek işçi) açılır;
açılamazsa bobin sürer, kullanıcıya söylenir. Bu modül donanıma dokunmaz ve `_active_session`'ı değiştirmez; satırı açan ve kapatan işlevleri
`api_server` bağlar. Aktif seans sürerken kullanılmaz: o zaman koşu seansa yazılır.

KAPANIŞ: koşu nasıl biterse bitsin `coil_run_tracker` haber verir (`run_closed`); son koşuyla kayıt da kapanır. Neden dışarıdan yazılmadıysa
(`set_reason`: ACİL DURDUR, kablo kopması, devralma, kapanış) süresini dolduran sürüş «sure-doldu», erken biten «tekil-durdurma»dır."""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass, field

from pemf_backend.session import coil_run_tracker

#: Süresinin son saniyesinde durdurulan bobin süresini doldurmuş sayılır (Y306 ile aynı pay).
END_MARGIN_S = 1.0


@dataclass(frozen=True)
class Subject:
    """Sürüşün kime yapıldığı."""

    patient_id: str
    patient_name: str
    profile: str
    #: (e-posta, ad). Kayıt kuyruğunda çözülür: kimlik veritabanı sürüşü bekletmez.
    operator: Callable[[], tuple]

    @property
    def key(self) -> tuple:
        return (self.patient_id or self.patient_name.casefold(), self.profile)


@dataclass
class Run:
    coil_id: int
    #: Bobinin süresinin dolacağı an (monotonik); süresiz sürüşte None.
    planned_end: float | None


@dataclass
class Record:
    sid: int
    subject: Subject
    #: (duvar saati, monotonik)
    started: tuple[float, float]
    joining: int = 0
    joining_coil: int | None = None
    open_runs: dict[int, Run] = field(default_factory=dict)
    all_runs: set[int] = field(default_factory=set)
    #: bobin → karta giden son değerler (`coil_settings.json_yaz` biçimi)
    coils: dict[int, dict] = field(default_factory=dict)
    last_end: float | None = None
    early: bool = False
    reason: str = ""


_lock = threading.RLock()
_records: dict[int, Record] = {}
#: Kuyruğa girmiş, henüz yazılmamış sürüş sayısı.
_expected = 0


def _no_row(*_a):
    return None


_open_row: Callable = _no_row
_save_plan: Callable = _no_row
_close_row: Callable = _no_row


def bind(open_row: Callable, save_plan: Callable, close_row: Callable) -> None:
    """`open_row(subject, started) → kayıt numarası` · `save_plan(record)` · `close_row(record, reason)`."""
    global _open_row, _save_plan, _close_row
    _open_row, _save_plan, _close_row = open_row, save_plan, close_row
    coil_run_tracker.set_run_closed_hook(run_closed)


def expect() -> None:
    """Bir sürüşün kaydı kuyruğa giriyor (`arrived` ile biter): o sırada başlayan seans onu da kapatsın."""
    global _expected
    with _lock:
        _expected += 1


def arrived() -> None:
    global _expected
    with _lock:
        _expected -= 1


def busy() -> bool:
    """Açık ya da açılmak üzere olan kayıt var mı."""
    with _lock:
        return bool(_records or _expected)


def start(subject: Subject, coil_id: int, values: dict, seconds: float, hw_type: str, stamp: tuple) -> int | None:
    """Kabul edilmiş sürüşü kayda yazar → kayıt numarası; yazılamadıysa None. Kayıt kuyruğunda koşar."""
    with _lock:
        record = next((r for r in _records.values() if r.subject.key == subject.key and not r.reason), None)
        if record is not None:
            record.joining += 1
    if record is None:
        sid = _open_row(subject, stamp)
        if not sid:
            return None
        record = Record(sid, subject, stamp, joining=1)
        with _lock:
            _records[sid] = record
    run_id = None
    try:
        record.joining_coil = coil_id
        run_id = coil_run_tracker._begin_coil_run_govde(
            coil_id, values["frequency"], values["duty"], values["phase"], None, hw_type, stamp, session_id=record.sid
        )
        if run_id is not None:
            with _lock:
                record.open_runs[run_id] = Run(coil_id, stamp[1] + seconds if seconds else None)
                record.all_runs.add(run_id)
                record.coils[coil_id] = {"coil_id": coil_id, **values}
            try:  # sürüş yazıldı; eksik kalan yalnız planlanan süre ve bobin ayarları
                _save_plan(record)
            except Exception:
                logging.getLogger(__name__).warning(
                    "bobin kaydinin plani yazilamadi (kayit %s)", record.sid, exc_info=True
                )
    finally:
        with _lock:
            record.joining -= 1
            record.joining_coil = None
        _close_if_done(record)
    return record.sid if run_id is not None else None


def run_closed(run_id: int, end_mono: float) -> None:
    """Koşu kapandı (`coil_run_tracker` çağırır). Aynı bobini yeni değerle yeniden başlatmak da eski koşuyu kapatır: o erken bitiş değildir."""
    with _lock:
        record = next((r for r in _records.values() if run_id in r.open_runs), None)
        if record is None:
            return
        run = record.open_runs.pop(run_id)
        record.last_end = end_mono if record.last_end is None else max(record.last_end, end_mono)
        in_time = run.planned_end is not None and end_mono >= run.planned_end - END_MARGIN_S
        if not in_time and record.joining_coil != run.coil_id:
            record.early = True
    _close_if_done(record)


def _close_if_done(record: Record) -> None:
    with _lock:
        if record.joining or record.open_runs or _records.pop(record.sid, None) is None:
            return
    if not record.all_runs:
        reason = "iptal:kosu-yazilamadi"
    else:
        reason = record.reason or ("tekil-durdurma" if record.early else "sure-doldu")
    try:
        _close_row(record, reason)
    except Exception:
        logging.getLogger(__name__).exception("bobin kaydi kapatilamadi (kayit %s)", record.sid)


def set_reason(reason: str) -> bool:
    """Açık kayıtlar bu nedenle kapanacak (koşuları çağıran ya da bekçi kapatır). İlk neden kalır. Yalnız bellek; hiçbir şey beklemez.
    @return açık kayıt var mı."""
    with _lock:
        for record in _records.values():
            record.reason = record.reason or reason
        return bool(_records)


def open_records() -> list[Record]:
    with _lock:
        return list(_records.values())


def open_runs() -> list[tuple[int, Run]]:
    """Açık koşular: (koşu numarası, koşu)."""
    with _lock:
        return [x for r in _records.values() for x in r.open_runs.items()]


def planned_ends(record: Record) -> list:
    """Kaydın açık koşularının biteceği anlar; koşular o arada kapanmış olabilir (boş liste)."""
    with _lock:
        return [run.planned_end for run in record.open_runs.values()]


def subject_of(coil_id: int) -> Subject | None:
    """Bobin süren bir kayıttaysa o kaydın sahibi."""
    with _lock:
        return next((r.subject for r in _records.values() for x in r.open_runs.values() if x.coil_id == coil_id), None)


def reset() -> None:
    """Yalnız testler: açık kayıtları KAPATMADAN unutur."""
    global _expected
    with _lock:
        _records.clear()
        _expected = 0
