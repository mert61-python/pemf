# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Tek bir ağır test işine AYRI ZAMAN SINIRI — CY1 a (istem 70 · Y345-2). Yeni bağımlılık YOK (pytest-timeout kurulu değil).

İş bir artalan iş parçacığında koşar, çağıran `join(sinir_sn)` ile bekler. Süre aşılırsa `pytest.fail` → YALNIZ o test (modül
fikstüründe: o dosyanın testleri) KIRMIZI; süit sürer, backend işi 120 dk sınırında İPTAL olmaz. İleti kök neden kanıtıdır:
TÜM iş parçacıklarının yığını · süreç / sistem belleği · torch iş parçacığı sayısı · süreç-geneli ağır-import kilidinin
(`pemf_backend.ai.heavy_import._KILIT`, RLock — sahibi repr'de) ve Scratch tek-iş kilidinin durumu.
⚠️ Asılan iş parçacığı öldürülemez (Python'da yok): `sure_sinirli` onu daemon olarak bırakır, işçi süreç kapanınca biter.

GERÇEK MODEL İÇİN `taze_surecte` (2.4.5): CI'da CPN hesabı bazı koşularda uzun yaşayan işçide ~20 kat yavaşlıyordu (sürecin 7 GiB özel
belleğinin 0,4'ü RAM'de) ve sınır aşılınca kalan iş parçacıkları aynı işçideki süre testlerinin çekirdeğini yiyordu. İş artık taze bir
süreçte koşar; sınır aşılırsa süreç ÖLDÜRÜLÜR. Kapı: `tools/ci/tests/test_CY1a_real_model_time_limit.py`.
"""

from __future__ import annotations

import importlib.util
import inspect
import json
import os
import pickle
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from contextlib import contextmanager
from pathlib import Path

import pytest


def _yiginlar() -> str:
    adlar = {t.ident: f"{t.name} (daemon={t.daemon})" for t in threading.enumerate()}
    parcalar = []
    for kimlik, cerceve in sys._current_frames().items():
        parcalar.append(
            f"--- iş parçacığı {adlar.get(kimlik, '?')} id={kimlik}\n" + "".join(traceback.format_stack(cerceve))
        )
    return "\n".join(parcalar)


#: CH3 (S-CH2.2): asılmada OS iş parçacığı CPU artışının ölçüldüğü pencere (sn) ve "dönüyor" eşiği (pencerede CPU sn)
CPU_PENCERESI_SN = 2.0
DONEN_ESIGI_SN = 0.2


def _is_parcacigi_cpu(pencere: float = CPU_PENCERESI_SN, pid: int | None = None) -> str:
    """CH3 (istem 99 · S-CH2.2): asılı iş DÖNÜYOR mu (meşgul bekleme / sonsuz hesap — CPU artar) yoksa KİLİTLİ mi (artış 0)? Python
    yığını yerli iş parçacıklarını (OpenMP / oneDNN havuzu) göstermez; 47585323929'da parça asılma sürerken yavaşladı (dönme
    belirtisi) ama ölçülmedi. Süreçteki her OS iş parçacığının kullanıcı + çekirdek CPU süresi `pencere` arayla iki kez okunur."""
    try:
        import psutil

        p = psutil.Process(pid)
        once, hata = {t.id: t.user_time + t.system_time for t in p.threads()}, _sayfa_hatasi(p)
        time.sleep(pencere)
        sonra = {t.id: t.user_time + t.system_time for t in p.threads()}
        artis = sorted(((round(v - once.get(k, 0.0), 2), k) for k, v in sonra.items()), reverse=True)
        donen = [(k, d) for d, k in artis if d > DONEN_ESIGI_SN]
        return (
            f"iş parçacığı CPU ({pencere:g} sn pencere): {len(sonra)} OS iş parçacığı · dönen (> {DONEN_ESIGI_SN:g} sn) "
            f"{len(donen)}: {donen[:8]} — dönen > 0 = meşgul bekleme / hesap, 0 = kilitlenme (bekleyen)\n"
            f"sayfa hatası: toplam {_sayfa_hatasi(p)} · pencerede {_sayfa_hatasi(p) - hata} — yüksekse süre belleği geri okumaya gidiyor"
        )
    except Exception as e:  # noqa: BLE001 — tanı yardımcı; yokluğu iletiye yazılır
        return f"iş parçacığı CPU: ölçülemedi ({type(e).__name__})"


def _sayfa_hatasi(surec) -> int:
    return getattr(surec.memory_info(), "num_page_faults", 0)  # Windows'a özgü sayaç


def _islemci() -> str:
    """Koşucunun işlemcisi: yavaş koşular tek bir işlemci türünde mi toplanıyor, günlükten okunur."""
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
            return f"işlemci: {winreg.QueryValueEx(k, 'ProcessorNameString')[0].strip()} · {os.cpu_count()} mantıksal çekirdek"
    except (ImportError, OSError) as e:
        return f"işlemci: okunamadı ({type(e).__name__})"


def _calisma_kumesi_siniri(pid: int | None = None) -> str:
    """Windows'un sürece koyduğu çalışma kümesi (RAM payı) sınırı; "kesin" üst sınır varsa boş bellek dururken sayfalama olur."""
    try:
        import ctypes
        from ctypes import wintypes as wt

        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype, k.OpenProcess.argtypes = wt.HANDLE, [wt.DWORD, wt.BOOL, wt.DWORD]
        k.CloseHandle.argtypes = [wt.HANDLE]
        boy = ctypes.POINTER(ctypes.c_size_t)
        k.GetProcessWorkingSetSizeEx.argtypes = [wt.HANDLE, boy, boy, ctypes.POINTER(wt.DWORD)]
        en_az, en_cok, bayrak = ctypes.c_size_t(), ctypes.c_size_t(), wt.DWORD()
        tutamac = k.OpenProcess(0x1000, False, pid or os.getpid())  # PROCESS_QUERY_LIMITED_INFORMATION
        tamam = k.GetProcessWorkingSetSizeEx(tutamac, en_az, en_cok, bayrak)
        hata = ctypes.get_last_error()
        k.CloseHandle(tutamac)
        if not tamam:
            raise ctypes.WinError(hata)
        kesin = "KESİN" if bayrak.value & 4 else "esnek"  # QUOTA_LIMITS_HARDWS_MAX_ENABLE
        return f"çalışma kümesi sınırı: en az {en_az.value / 2**20:.1f} MiB · en çok {en_cok.value / 2**20:.1f} MiB ({kesin})"
    except (ImportError, AttributeError, OSError) as e:
        return f"çalışma kümesi sınırı: okunamadı ({type(e).__name__}: {e})"


def _surec_olcumu(pid: int | None = None) -> list[str]:
    """Süreç / sistem belleği, işlemci, çalışma kümesi sınırı, iş parçacığı CPU'su ve sayfa hatası (kendisi ya da `pid`)."""
    satirlar = []
    try:
        import psutil

        b = psutil.Process(pid).memory_info()
        s = psutil.virtual_memory()
        satirlar.append(
            f"bellek: süreç rss {b.rss / 2**30:.2f} GiB · özel {getattr(b, 'private', 0) / 2**30:.2f} GiB · sistem boş "
            f"{s.available / 2**30:.2f} / {s.total / 2**30:.2f} GiB"
        )
    except Exception as e:  # noqa: BLE001 — tanı yardımcı; yokluğu iletiye yazılır
        satirlar.append(f"bellek: ölçülemedi ({type(e).__name__})")
    return [*satirlar, _islemci(), _calisma_kumesi_siniri(pid), _is_parcacigi_cpu(pid=pid)]


def _tani() -> str:
    satirlar = _surec_olcumu()
    torch = sys.modules.get("torch")
    if torch is not None:
        try:
            satirlar.append(
                f"torch iş parçacığı: intra {torch.get_num_threads()} · inter {torch.get_num_interop_threads()}"
            )
            # CH3 (S-CH2.2): paralel arka uç (OpenMP / MKL / oneDNN sürümü + ortam değişkenleri) — asılma kök neden adayı
            satirlar.append("torch paralel: " + " | ".join(torch.__config__.parallel_info().strip().splitlines()[:12]))
        except Exception as e:  # noqa: BLE001
            satirlar.append(f"torch iş parçacığı: okunamadı ({type(e).__name__})")
    agir = sys.modules.get("pemf_backend.ai.heavy_import")
    satirlar.append(f"heavy_import._KILIT: {agir._KILIT!r}" if agir is not None else "heavy_import: yüklenmemiş")
    ipd = sys.modules.get("pemf_ai.inference_scratch_assay.inference_scratch_assay")
    if ipd is not None:
        satirlar.append(f"scratch _KILIT kilitli: {ipd._KILIT.locked()} · önbellek: {sorted(ipd._PREDICTOR_CACHE)}")
    return "\n".join(satirlar)


#: Düzeneğin ön koşulu ("aparat: …") için bekleme sınırı. Ürünün süresini ölçmez: koşul sağlanınca bekleme hemen biter, sınır yalnız
#: gerçek takılma içindir. Dolu makinede 3 sn yetmedi (30-12). Kapı: `tools/ci/tests/test_rig_waits_tolerate_busy_machine.py`.
DUZENEK_SN = 15.0


def bekle(kosul, sure: float = DUZENEK_SN, aralik: float = 0.01) -> bool:
    """`kosul()` doğru olana dek yoklar; doğruysa hemen True. Testler sabit süre uyumak ya da kendi yoklamasını yazmak yerine bunu kullanır.
    Kısa `sure` yalnız "bu olmamalı" beklemesinde verilir; olması BEKLENEN olayın sınırı kısaltılmaz (dolu makinede yalancı kırmızı)."""
    son = time.monotonic() + sure
    while not (tamam := kosul()) and time.monotonic() < son:
        time.sleep(aralik)
    return bool(tamam)


@contextmanager
def onde_kos(*pidler: int):
    """Blok boyunca bu süreç ve `pidler` (ölçülen sözün öteki ucu: sürücü, kart) işlemci sırasında makinenin öteki işlerinin bir basamak
    önünde; çıkışta eski öncelik geri gelir. Süre sözü ürünün eklediği gecikmedir: çekirdeği paylaşan yabancı iş ölçüme girmez, ürünün
    kendi beklemesi (kilit, uyku, zaman aşımı) aynen ölçülür. Windows çocuğa bu önceliği geçirmez → çocuğun pid'i açıkça verilir;
    `psutil.children` kullanılmaz (yabancı süreci çocuk sayabilir). Windows dışında öncelik yükseltmek yetki ister, blok düz koşar."""
    if sys.platform != "win32":
        yield
        return
    import psutil

    eski = []
    try:
        for pid in (os.getpid(), *pidler):
            p = psutil.Process(pid)
            eski.append((p, p.nice()))
            p.nice(psutil.ABOVE_NORMAL_PRIORITY_CLASS)
        yield
    finally:
        for p, oncelik in eski:
            try:
                p.nice(oncelik)
            except psutil.NoSuchProcess:  # ölçülen süreç bu arada kapandı / öldürüldü
                continue


def en_kisa(dene, sinir_sn: float, deneme: int = 5) -> float:
    """`dene()` olayı baştan kurar ve ölçtüğü süreyi (sn) döndürür → en kısası; sınırın altına inince durur. Ürünün eklediği gecikme her
    denemede vardır, dolu makinenin eklediği yalnız bazılarında: sözleşme sınırı (ör. 50 ms) büyütülmeden ölçülür. Denemeler `onde_kos`
    altında koşar; ölçülen işi ayrı süreç yapıyorsa `dene` onun pid'iyle kendi `onde_kos` bloğunu açar."""
    en_iyi = float("inf")
    with onde_kos():
        for _ in range(deneme):
            en_iyi = min(en_iyi, dene())
            if en_iyi <= sinir_sn:
                break
    return en_iyi


def sinir_asanlar(dene, sinir_sn: float, deneme: int = 3, izin: int = 1) -> list[float]:
    """ACİL DURDUR süresi: `deneme` ölçümün en çok `izin` tanesi sınırı aşabilir → aşanların süreleri (`len(...) <= izin` beklenir). `en_kisa`
    tek iyi denemeyle yetinir, ara sıra olan gecikmeyi kaçırır. Sonuç kesinleşince durur."""
    asan, uygun = [], 0
    with onde_kos():
        while uygun < deneme - izin and len(asan) <= izin:
            sure = dene()
            if sure <= sinir_sn:
                uygun += 1
            else:
                asan.append(sure)
    return asan


def sure_sinirli(is_, *, sinir_sn: float, ad: str):
    """`is_()`in dönüşü; istisnası AYNEN yükselir; `sinir_sn` içinde bitmezse tanılı `pytest.fail`."""
    sonuc: dict = {}

    def _kos():
        try:
            sonuc["deger"] = is_()
        except BaseException as e:  # noqa: BLE001 — çağıranın iş parçacığına AYNEN taşınır
            sonuc["hata"] = e

    bas = time.monotonic()
    t = threading.Thread(target=_kos, name=f"sure-sinirli:{ad}", daemon=True)
    t.start()
    t.join(sinir_sn)
    if t.is_alive():
        pytest.fail(
            f"ZAMAN SINIRI AŞILDI — {ad}: {time.monotonic() - bas:.0f} sn (sınır {sinir_sn} sn). İş hâlâ koşuyor / asılı; "
            f"yalnız bu test kırmızı, süit sürer (Y345-2).\n{_tani()}\n\nYIĞINLAR:\n{_yiginlar()}",
            pytrace=False,
        )
    if "hata" in sonuc:
        raise sonuc["hata"]
    return sonuc["deger"]


#: `taze_surecte`: sınırın üstüne, sürecin açılışı (torch içe aktarımı) + tanı dökümü için tanınan süre
ACILIS_PAYI_SN = 180.0
_IS_MODULU = "taze_surec_isi"


def taze_surecte(is_, *, sinir_sn: float, ad: str, acilis_payi_sn: float = ACILIS_PAYI_SN):
    """`is_()`i TAZE bir süreçte, `sure_sinirli` altında koşar → dönüşü; istisnası (atlama dahil) aynen yükselir. Süre dolarsa süreç
    öldürülür: geride işlemci harcayan iş parçacığı kalmaz. `is_` modül düzeyinde bir işlev, dönüşü `pickle`lanır olmalı. Koşu kapsam
    ölçüyorsa alt süreç de ölçer; verisi ana verinin yanına yazılır, pytest-cov onu işçilerin verisiyle birlikte birleştirir."""
    assert is_.__qualname__ == is_.__name__, f"{is_.__qualname__}: taze süreçte yalnız modül düzeyi işlev koşar"
    with tempfile.TemporaryDirectory(prefix="pemf_taze_surec_", ignore_cleanup_errors=True) as d:
        gorev, sonuc, gunluk = (Path(d) / a for a in ("gorev.json", "sonuc.pickle", "gunluk.txt"))
        gorev.write_text(
            json.dumps(
                {
                    "yol": sys.path,
                    "dosya": inspect.getfile(is_),
                    "islev": is_.__name__,
                    "sinir_sn": sinir_sn,
                    "ad": ad,
                    "sonuc": str(sonuc),
                    "kapsam": _kapsam_ayari(),
                }
            ),
            encoding="utf-8",
        )
        with gunluk.open("wb") as cikis:
            surec = subprocess.Popen(
                [sys.executable, "-X", "utf8", __file__, str(gorev)],
                stdin=subprocess.DEVNULL,
                stdout=cikis,
                stderr=subprocess.STDOUT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            olcum = None
            try:
                surec.wait(sinir_sn + acilis_payi_sn)
            except subprocess.TimeoutExpired:
                olcum = "\n".join(_surec_olcumu(surec.pid))
            finally:
                surec.kill()
                surec.wait()
        if sonuc.is_file():
            tur, deger = pickle.loads(sonuc.read_bytes())
            if tur == "dustu":
                pytest.fail(deger, pytrace=False)
            if tur == "atla":
                pytest.skip(deger)
            if tur == "hata":
                raise deger
            return deger
        son = gunluk.read_text(encoding="utf-8", errors="replace")[-3000:]
    neden = (
        f"ZAMAN SINIRI AŞILDI — {ad}: süreç {sinir_sn + acilis_payi_sn:g} sn'de yanıt vermedi, öldürüldü.\n{olcum}"
        if olcum is not None
        else f"{ad}: taze süreç sonuç yazmadan kapandı (çıkış kodu {surec.returncode})"
    )
    pytest.fail(f"{neden}\n\nSÜRECİN ÇIKTISI (sonu):\n{son}", pytrace=False)


def _kapsam_ayari() -> dict | None:
    """Bu koşunun kapsam ölçümünün ayarı (ölçmüyorsa None): alt süreç aynı dosyaları ölçer, verisini ana verinin yanına yazar."""
    olcer = getattr(sys.modules.get("coverage"), "Coverage", None)
    olcer = olcer.current() if olcer is not None else None
    if olcer is None:
        return None
    ayar = {ad: olcer.get_option(f"run:{ad}") for ad in ("branch", "source", "include", "omit")}
    return {**ayar, "data_file": os.path.abspath(olcer.get_option("run:data_file"))}


def _tasinir(hata: BaseException) -> BaseException:
    """İstisna ana sürece taşınır; `pickle`lanamıyorsa türü ve iletisi taşınır. Alt süreçteki yığın notuna eklenir."""
    hata.add_note("taze süreçteki yığın:\n" + "".join(traceback.format_exception(hata)))
    try:
        pickle.loads(pickle.dumps(hata))
        tasinir = type(hata).__module__ != _IS_MODULU  # işin kendi dosyasındaki tür ana süreçte bu adla yok
    except Exception:  # noqa: BLE001 — taşınamayan istisna türü ne olursa olsun iletisi kaybolmasın
        tasinir = False
    if tasinir:
        return hata
    return RuntimeError(f"{type(hata).__name__}: {hata}\n{hata.__notes__[-1]}")


def _alt_surec(gorev: dict) -> None:
    sys.path[:] = gorev["yol"]
    olcer = None
    if gorev["kapsam"]:
        import coverage

        olcer = coverage.Coverage(config_file=False, data_suffix=True, **gorev["kapsam"])
        olcer.start()
    try:
        tanim = importlib.util.spec_from_file_location(_IS_MODULU, gorev["dosya"])
        modul = importlib.util.module_from_spec(tanim)
        sys.modules[_IS_MODULU] = modul
        tanim.loader.exec_module(modul)
        sonuc = ("deger", sure_sinirli(getattr(modul, gorev["islev"]), sinir_sn=gorev["sinir_sn"], ad=gorev["ad"]))
    except (
        pytest.fail.Exception,
        pytest.skip.Exception,
    ) as e:  # pytest'in sonuç türleri `pickle`lanamaz: ileti taşınır
        sonuc = ("atla" if isinstance(e, pytest.skip.Exception) else "dustu", str(e))
    except BaseException as e:  # noqa: BLE001 — ana sürece taşınır
        sonuc = ("hata", _tasinir(e))
    if olcer is not None:
        olcer.stop()
        olcer.save()
    gecici = Path(gorev["sonuc"] + ".yarim")
    gecici.write_bytes(pickle.dumps(sonuc))
    gecici.replace(gorev["sonuc"])
    sys.stdout.flush()
    os._exit(0)  # sınır aşıldıysa iş parçacığı hâlâ hesapta: yorumlayıcının kapanışı beklenmez


if __name__ == "__main__":
    _alt_surec(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")))
