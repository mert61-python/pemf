# Author: mertaygn, cglrgrkn
"""Alt süreci ana sunucuya bağlar: sunucu nasıl kapanırsa kapansın (çökme, görev yöneticisinden sonlandırma) çözücü de ölür.

Windows iş nesnesi (Job Object, `KILL_ON_JOB_CLOSE`): tutamacı yalnız ana sunucu tutar; süreç ölünce işletim sistemi tutamacı kapatır, işteki
bütün süreçler sonlanır. Windows dışında ve iş nesnesi kurulamazsa sessizce `None` (normal kapanışta süreci `cat_runs.close` öldürür).
"""

from __future__ import annotations

import logging
import os

logger = logging.getLogger(__name__)

_KILL_ON_JOB_CLOSE = 0x2000
_EXTENDED_LIMIT_INFORMATION = 9


def _create_job():
    import ctypes
    from ctypes import wintypes

    class Basic(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", wintypes.DWORD),
            ("SchedulingClass", wintypes.DWORD),
        ]

    class Extended(ctypes.Structure):
        _fields_ = [
            ("Basic", Basic),
            ("IoInfo", ctypes.c_uint64 * 6),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    job = kernel.CreateJobObjectW(None, None)
    limits = Extended()
    limits.Basic.LimitFlags = _KILL_ON_JOB_CLOSE
    if not job or not kernel.SetInformationJobObject(
        job, _EXTENDED_LIMIT_INFORMATION, ctypes.byref(limits), ctypes.sizeof(limits)
    ):
        raise ctypes.WinError(ctypes.get_last_error())
    return kernel, job


_job = None


def guard(process) -> bool:
    """Süreci iş nesnesine koyar (nesne ilk kullanımda kurulur, sunucu yaşadıkça açık kalır). Başardıysa True."""
    global _job
    if os.name != "nt":
        return False
    try:
        if _job is None:
            _job = _create_job()
        kernel, job = _job
        if not kernel.AssignProcessToJobObject(job, int(process._handle)):
            raise OSError("AssignProcessToJobObject")
        return True
    except OSError as e:
        logger.warning("çözücü iş nesnesine bağlanamadı: %s", e)
        return False
