# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Bir testin açtığı tedavi / hasta veritabanları o test biterken kapanır (süit eklentisinin teardown kancası çağırır).

Kapatılmayan bağlantı, çöp toplamaya kalıyor ve SONRAKİ testin süre ölçümü sırasında ölüyordu; WAL kipindeki son bağlantının kapanışı
diske yazdığı için disk doluyken saniyeler sürdü (CI 52670810642: 3,56 sn, sınır 3,0). Modül / oturum fikstürünün veritabanı da kapanır:
ürün sınıfları bir sonraki kullanımda bağlantıyı yeniden açar. Kapı: `tools/ci/tests/test_test_databases_close_at_teardown.py`.
"""

from __future__ import annotations

import contextlib
import functools
import sys
import threading
import weakref

#: (modül, sınıf, bağlantıları kapatan yöntem)
_SINIFLAR = (
    ("pemf_backend.database.treatment_history_db", "TreatmentHistoryDB", "close_connections"),
    ("pemf_backend.database.patient_database", "PatientDatabase", "_reset_thread_conn"),
)
_acik: weakref.WeakSet = weakref.WeakSet()
_sarilan: set = set()


def izle() -> None:
    """Yüklenmiş veritabanı sınıflarının kurucusunu bir kez sarar; yüklenmemiş modül içe aktarılmaz."""
    for modul, ad, _ in _SINIFLAR:
        sinif = getattr(sys.modules.get(modul), ad, None)
        if isinstance(sinif, type) and sinif not in _sarilan:
            _sarilan.add(sinif)
            sinif.__init__ = _kaydeden(sinif.__init__)


def _kaydeden(kurucu):
    @functools.wraps(kurucu)
    def __init__(self, *a, **k):
        _acik.add(self)
        kurucu(self, *a, **k)

    return __init__


def _sql_baglantisi_mi(deger) -> bool:
    return type(deger).__name__ == "Connection" and "sql" in type(deger).__module__


def _baska_is_parcacigi_kullaniyor() -> bool:
    """Bu iş parçacığı dışında bir SQL bağlantısıyla çalışan var mı (deyim koşarken kapatılan bağlantı süreci düşürür)."""
    benim = threading.get_ident()
    for kimlik, cerceve in sys._current_frames().items():
        while kimlik != benim and cerceve is not None:
            if any(_sql_baglantisi_mi(d) for d in cerceve.f_locals.values()):
                return True
            cerceve = cerceve.f_back
    return False


def kapat(*dbler) -> bool:
    """Verilen (yoksa yaşayan bütün) örneklerin bağlantılarını kapatır; kapatamazsa False (sonraki testin kancası yeniden dener).

    Önce arka plandaki kayıt yazımı biter: yazım sürerken kapatılan bağlantı süreci erişim ihlaliyle düşürüyordu (AI Pro koşu kaydı)."""
    yazici = sys.modules.get("pemf_backend.common.off_loop_write")
    if (yazici is not None and not yazici.bosalt(30)) or _baska_is_parcacigi_kullaniyor():
        return False
    for db in dbler or list(_acik):
        for _, ad, yontem in _SINIFLAR:
            if any(s.__name__ == ad for s in type(db).__mro__):
                with contextlib.suppress(AttributeError):  # yarım kurulmuş nesnede bağlantı alanı olmayabilir
                    getattr(db, yontem)()
    return True
