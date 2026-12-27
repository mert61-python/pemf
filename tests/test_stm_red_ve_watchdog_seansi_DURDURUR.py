# Author: mertaygn, cglrgrkn
"""D1.31 · B-10.56 (+ 1-A açık madde 7) — STM sistematik NACK ve STM watchdog → aktif STM seansı DURUR.

ÖLÇÜLEN KÖRLÜK: `test_sahte_basarili_seans::test_KRITIK_NACK_dali_aktif_seansi_DURDURUR` NACK dalının
2000 karakterlik METİN diliminde yalnız çağrı ADLARINI arıyordu — çağrı `if False:` altına alınsa da,
`stm_komut_reddi_bildir` dönüş anlamı bozulup durdurma hiç tetiklenmese de YEŞİL (plan C1b-63: B-1.1
"sistematik red" kararını değiştirecek; bu kapı o zincirin önüne gelir). Sonuç kategori 2: bobin
çalışmadan seans "Tamamlandı" yazılır (sahte-başarılı seans).

1-A açık madde 7 (D1.03 kapı ailesi): `hardware.stm.watchdog_timeout` dalı da aynı topoloji koşuluyla
(`any(c in STM_COIL_IDS …)`) seansı durduruyor ve kapısızdı; koşul eski 5-bobin kümesine dönse bobin 6-7
seansı firmware watchdog'undan sonra "aktif" sürerdi.

Kapı GERÇEK zinciri koşar (D1.03 düzeni): taze `EventBus` + gerçek `_register_event_bus_handlers` +
gerçek `publish(...)` → `_handle_backend_event` → `estop-…` iş parçacığı → gerçek `_emergency_stop_all`
→ `_finalize_session_db`. Tedavi DB'si tmp; donanım kaydedici sahte. Bobin kümeleri TOPOLOJİDEN türer.

⚠️ Ö.4-Y8: kapı yalnız durdurmanın KAYBOLMASINI yakalar; "şu durumda durdurma" yasağı pinlenmez.
"""

from __future__ import annotations

import pytest

from pemf_testkit.ortak.stm_red_ve_watchdog_seansi_DURDURUR import (
    _aktif_seans_kur,
    _estop_bekle,
    _KaydediciDonanim,
    ortam,
)
from pemf_testkit.topoloji import TUM_ESP, TUM_STM  # noqa: E402  (literal bobin numarası YAZILMAZ)

_STM = sorted(TUM_STM)
# 1-B inceleme (i7): yalnız-STM kümeleri `any(…)` → `all(…)` mutantını göremiyordu; karışık + boş (varsayılan 1..8).
SEANS_KUMELERI = {"ilk_STM": _STM[:1], "son_STM": _STM[-1:], "tum_STM": _STM, "varsayilan_BOS": []}
if TUM_ESP:
    SEANS_KUMELERI["karisik_STM_ESP"] = _STM[-1:] + sorted(TUM_ESP)


def _durum(db, sid):
    with db._get_connection() as conn:
        return conn.execute("SELECT session_status FROM treatment_sessions WHERE id=?", (sid,)).fetchone()[0]


def _estop_olayi(db, sid, sebep):
    with db._get_connection() as conn:
        olaylar = conn.execute(
            "SELECT event_type, severity, payload FROM session_events WHERE session_id=?", (sid,)
        ).fetchall()
    return [o for o in olaylar if o[0] == "emergency_stop" and sebep in (o[2] or "")], olaylar


@pytest.mark.parametrize("bobinler", list(SEANS_KUMELERI.values()), ids=list(SEANS_KUMELERI))
def test_KRITIK_sistematik_NACK_aktif_STM_seansini_DURDURUR_kayit_tamamlandi_DEGIL(ortam, bobinler):
    import pemf_backend.event_bus as eb
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA
    from pemf_backend.device import live_state as ls

    api, db, hw, bildirimler = ortam
    sid = _aktif_seans_kur(api, db, bobinler)
    assert _durum(db, sid) == "active"  # senaryo: kayıt gerçekten açık

    # Eşiğin BİR altı: tek tük gürültü NACK'i seansı DURDURMAZ (her şeyi durduran mutanta karşı).
    for _ in range(ls.STM_RED_ESIGI - 1):
        assert eb.publish("hardware.stm.nack", {"message": "STM_NACK: CRC"}) is True
    assert _estop_bekle() == [], "eşiğin altındaki NACK seansı durdurdu (gürültüde klinik durur)"
    with api._session_lock:
        assert api._active_session.get("is_active") is True

    assert eb.publish("hardware.stm.nack", {"message": "STM_NACK: CRC"}) is True  # eşik
    gorulen = _estop_bekle()
    assert gorulen, "sistematik NACK'te E-stop yolu HİÇ başlatılmadı"
    with api._session_lock:
        assert api._active_session.get("is_active") is False, "kart sistematik reddediyor ama seans 'aktif' kaldı"
    durum = _durum(db, sid)
    assert durum not in ("active", "completed"), f"sahte-başarılı seans: kayıt {durum!r}"
    assert durum == SEANS_DURUMU_ACIL_DURDURMA, f"kayıt {durum!r} (beklenen {SEANS_DURUMU_ACIL_DURDURMA})"
    estop, olaylar = _estop_olayi(db, sid, "stm_komut_reddi")
    assert estop, f"denetim izinde stm_komut_reddi sebepli emergency_stop yok: {olaylar!r}"
    assert hw.stop_all >= 1, "donanıma STOP denenmedi"
    assert any("Seans DURDURULDU" in m for m, _t in bildirimler), "operatöre durdurma bildirimi gitmedi"


@pytest.mark.parametrize("bobinler", list(SEANS_KUMELERI.values()), ids=list(SEANS_KUMELERI))
def test_KRITIK_STM_watchdog_aktif_STM_seansini_DURDURUR(ortam, bobinler):
    """1-A açık madde 7: watchdog dalının topoloji koşulu — bobin 6-7 seansı da durmalı."""
    import pemf_backend.event_bus as eb
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA

    api, db, hw, _b = ortam
    sid = _aktif_seans_kur(api, db, bobinler)
    assert eb.publish("hardware.stm.watchdog_timeout", {"message": "Watchdog Timeout"}) is True
    assert _estop_bekle(), "STM watchdog'unda E-stop yolu HİÇ başlatılmadı"
    with api._session_lock:
        assert api._active_session.get("is_active") is False, f"STM watchdog sonrası {bobinler} seansı 'aktif' kaldı"
    assert _durum(db, sid) == SEANS_DURUMU_ACIL_DURDURMA, f"kayıt {_durum(db, sid)!r}"
    estop, olaylar = _estop_olayi(db, sid, "stm_watchdog_timeout")
    assert estop, f"denetim izinde stm_watchdog_timeout sebepli emergency_stop yok: {olaylar!r}"
    assert hw.stop_all >= 1, "donanıma STOP denenmedi"


# ── D1.51 · B-1.1: sistematik-NACK kenarı SÜREÇ ÖMRÜNDE BİR KEZ değil — bayat karardan sonraki YENİ dizide de ──


class _SeansDonanimi(_KaydediciDonanim):
    """`/api/session/start` için: STM bobinlerini KABUL eder (kart reddi ancak ASENKRON NACK ile gelir)."""

    def update_coil(self, coil_id, freq, duty, phase, duration, start=True, duration_seconds=None):
        return True

    def get_all_coils_state(self):
        return {}


def _ham_nack(core, n: int) -> None:
    """GERÇEK `HeadlessCore._handle_stm_line`'a firmware'in ham NACK satırı (sayı SABİT; eşik kaynaktan OKUNMAZ)."""
    for _ in range(n):
        core._handle_stm_line("-> STM_NACK: CRC hatasi", None)


def _seans_baslat(c):
    r = c.post(
        "/api/session/start",
        json={
            "mode": "Manuel",
            "frequency": 100,
            "duty": 30,
            "phase": 0,
            "intensity": 0.0,
            "duration_minutes": 20,
            "coil_ids": _STM[:2],
            "patient_name": "Pamuk",
        },
    )
    assert r.status_code == 200, f"seans baslamadi: {r.status_code} {r.text[:300]}"
    return r


def test_KRITIK_bayat_red_kararindan_sonra_YENI_NACK_dizisi_seansi_YINE_DURDURUR(ortam, monkeypatch):
    """Plan D1.51 (probe_f12c): seans A → 3 NACK → durur → karar BAYATLAR (son NACK'ten bu yana geçerlilik + 1 sn)
    → seans B başlar (bayat karar engellemez) → 3 NACK. Eskiden kenar `ard_arda`'nın <3→≥3 geçişiydi ve sayaç
    yalnız KABUL'de sıfırlanıyordu: reddeden kartta B'nin NACK'leri 4,5,6 sayılıp HİÇ kenar üretmiyor, B "aktif"
    kalıp sahte "Tamamlandı" yazılıyordu. Bayatlık süreç saati yamasıyla değil son NACK anını geriye alarak kurulur
    (süreç geneli `time` yaması diğer iş parçacıklarını da etkilerdi)."""
    import logging

    import pemf_backend.headless_core as hcm
    from fastapi.testclient import TestClient
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA
    from pemf_backend.device import live_state as ls
    from pemf_backend.session import coil_run_tracker

    api, db, _hw, _b = ortam
    monkeypatch.setattr(api.state, "hardware", _SeansDonanimi())
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    import pemf_backend.event_bus as eb

    core = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    core.logger = logging.getLogger("test-d151")
    core.event_bus = eb.get_event_bus()
    c = TestClient(api.app)

    _seans_baslat(c)
    with api._session_lock:
        sid_a = api._active_session.get("db_session_id")
    _ham_nack(core, 3)
    assert _estop_bekle(), "aparat: seans A icin sistematik red E-stop'u HIC baslamadi"
    with api._session_lock:
        assert api._active_session.get("is_active") is False, "aparat: seans A durmadi"
    assert _durum(db, sid_a) == SEANS_DURUMU_ACIL_DURDURMA

    with ls._stm_red_lock:
        ls._stm_red["son_an"] -= ls.STM_RED_GECERLILIK_S + 1.0
    assert ls.stm_komutlari_reddediyor() is False, "aparat: red karari bayatlamadi"

    # D1.81 · Y4: seans A'nın sistematik-red E-stop'u MANDALLADI — yeni seanstan önce operatörün "Sıfırla"sı gerekir.
    assert c.post("/api/hardware/estop_mandali/sifirla", json={"onay": True}).status_code == 200
    _seans_baslat(c)
    with api._session_lock:
        sid_b = api._active_session.get("db_session_id")
    assert sid_b and sid_b != sid_a
    _ham_nack(core, 3)
    gorulen = _estop_bekle()
    with api._session_lock:
        aktif_b = api._active_session.get("is_active")
    assert gorulen, "bayat karardan sonraki YENI NACK dizisi E-stop yolunu HIC baslatmadi (kenar surecte bir kez)"
    assert aktif_b is False, "kart hala reddediyor ama seans B 'aktif' kaldi — sahte 'Tamamlandi' yazilir"
    assert _durum(db, sid_b) == SEANS_DURUMU_ACIL_DURDURMA, f"seans B kaydi {_durum(db, sid_b)!r}"
    estop, olaylar = _estop_olayi(db, sid_b, "stm_komut_reddi")
    assert estop, f"seans B denetim izinde stm_komut_reddi sebepli emergency_stop yok: {olaylar!r}"


def test_KARSIT_TAZE_red_kararinda_her_NACK_YENI_kenar_URETMEZ():
    """Kenar her NACK'te tekrarlanmasın: kart reddettikçe keep-alive 2 Hz NACK üretir; taze kararda 4., 5., 6. NACK
    yeni "sistematik red" sayılırsa seans başına saniyede iki E-stop ve bildirim seli doğar."""
    from pemf_backend.device import live_state as ls

    ls.stm_komut_kabulu_bildir()
    try:
        sonuc = [ls.stm_komut_reddi_bildir("STM_NACK: CRC") for _ in range(6)]
        assert sonuc == [False, False, True, False, False, False], f"taze kararda kenar tekrarlandi: {sonuc}"
    finally:
        ls.stm_komut_kabulu_bildir()
