# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Tek bir ağır test işine AYRI ZAMAN SINIRI — CY1 a (istem 70 · Y345-2). Yeni bağımlılık YOK (pytest-timeout kurulu değil).

İş bir artalan iş parçacığında koşar, çağıran `join(sinir_sn)` ile bekler. Süre aşılırsa `pytest.fail` → YALNIZ o test (modül
fikstüründe: o dosyanın testleri) KIRMIZI; süit sürer, backend işi 120 dk sınırında İPTAL olmaz. İleti kök neden kanıtıdır:
TÜM iş parçacıklarının yığını · süreç / sistem belleği · torch iş parçacığı sayısı · süreç-geneli ağır-import kilidinin
(`pemf_backend.ai.agir_import._KILIT`, RLock — sahibi repr'de) ve Scratch tek-iş kilidinin durumu.
⚠️ Asılan iş parçacığı öldürülemez (Python'da yok): daemon olarak kalır, işçi süreç kapanınca biter. Kapı:
`tools/ci/tests/test_CY1a_gercek_model_ZAMAN_SINIRI.py`.
"""

from __future__ import annotations

import sys
import threading
import time
import traceback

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


def _is_parcacigi_cpu(pencere: float = CPU_PENCERESI_SN) -> str:
    """CH3 (istem 99 · S-CH2.2): asılı iş DÖNÜYOR mu (meşgul bekleme / sonsuz hesap — CPU artar) yoksa KİLİTLİ mi (artış 0)? Python
    yığını yerli iş parçacıklarını (OpenMP / oneDNN havuzu) göstermez; 47585323929'da parça asılma sürerken yavaşladı (dönme
    belirtisi) ama ölçülmedi. Süreçteki her OS iş parçacığının kullanıcı + çekirdek CPU süresi `pencere` arayla iki kez okunur."""
    try:
        import psutil

        p = psutil.Process()
        once = {t.id: t.user_time + t.system_time for t in p.threads()}
        time.sleep(pencere)
        sonra = {t.id: t.user_time + t.system_time for t in p.threads()}
        artis = sorted(((round(v - once.get(k, 0.0), 2), k) for k, v in sonra.items()), reverse=True)
        donen = [(k, d) for d, k in artis if d > DONEN_ESIGI_SN]
        return (
            f"iş parçacığı CPU ({pencere:g} sn pencere): {len(sonra)} OS iş parçacığı · dönen (> {DONEN_ESIGI_SN:g} sn) "
            f"{len(donen)}: {donen[:8]} — dönen > 0 = meşgul bekleme / hesap, 0 = kilitlenme (bekleyen)"
        )
    except Exception as e:  # noqa: BLE001 — tanı yardımcı; yokluğu iletiye yazılır
        return f"iş parçacığı CPU: ölçülemedi ({type(e).__name__})"


def _tani() -> str:
    satirlar = []
    try:
        import psutil

        b = psutil.Process().memory_info()
        s = psutil.virtual_memory()
        satirlar.append(
            f"bellek: süreç rss {b.rss / 2**30:.2f} GiB · özel {getattr(b, 'private', 0) / 2**30:.2f} GiB · sistem boş "
            f"{s.available / 2**30:.2f} / {s.total / 2**30:.2f} GiB"
        )
    except Exception as e:  # noqa: BLE001 — tanı yardımcı; yokluğu iletiye yazılır
        satirlar.append(f"bellek: ölçülemedi ({type(e).__name__})")
    satirlar.append(_is_parcacigi_cpu())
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
    agir = sys.modules.get("pemf_backend.ai.agir_import")
    satirlar.append(f"agir_import._KILIT: {agir._KILIT!r}" if agir is not None else "agir_import: yüklenmemiş")
    ipd = sys.modules.get("pemf_ai.inference_paper_dilek_hoca.inference_paper_dilek_hoca")
    if ipd is not None:
        satirlar.append(f"scratch _KILIT kilitli: {ipd._KILIT.locked()} · önbellek: {sorted(ipd._PREDICTOR_CACHE)}")
    return "\n".join(satirlar)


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
