# Author: mertaygn, cglrgrkn
"""Kritik yol: tedavi seansı DB kalıcılığı — start→end round-trip, geçmişte görünürlük,
sensör örnek batch yazımı, ve süre hesaplama. DB katmanı doğrudan (SQLCipher-farkında bağlantı)."""


class _SahteIstek:
    """`start_session` 2026-08-09'da `request` almaya başladı: kaydın SAHİBİNİ artık sunucu
    belirliyor (bkz. pemf_backend.security.auth.cozumlenmis_operator) — `operator_email` istemci beyanı
    olmaktan çıktı. Bu dosya HTTP katmanını atlayıp fonksiyonu doğrudan çağırdığı için asgari
    bir istek nesnesi gerekiyor. Kimlik kapısı test_operator_identity_server_side.py'de test edilir.
    """

    headers: dict = {}
    query_params: dict = {}


def _db(temp_app_data):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    return TreatmentHistoryDB(temp_app_data)


def test_session_start_end_roundtrip(temp_app_data):
    db = _db(temp_app_data)
    db.at_rest_encrypted = True  # PII intact (round-trip'i doğrulamak için)
    sid = db.start_session("Otomatik", target_condition="artrit", patient_name="Minnos")
    assert isinstance(sid, int) and sid > 0
    db.end_session(
        sid, parameters={"frequency_hz": 50.0, "intensity_mt": 2.0}, patient_notes="tamamlandı", duration_minutes=20
    )
    hist = db.get_session_history(limit=10)
    row = next((h for h in hist if h["id"] == sid), None)
    assert row is not None
    assert row["session_status"] == "completed"
    assert row["duration_minutes"] == 20
    assert row["patient_name"] == "Minnos"


def test_sensor_samples_batch_persist(temp_app_data):
    db = _db(temp_app_data)
    sid = db.start_session("Manuel", patient_name="Z")
    n = db.add_sensor_samples_batch(
        sid,
        [
            {
                "coil_id": "1",
                "sample_ts": 1.0,
                "temperature_c": 30.0,
                "magnetic_field_mt": 1.0,
                "current_a": 0.5,
                "pwm_frequency_hz": 50,
                "pwm_duty_percent": 25,
                "payload": {},
            },
            {
                "coil_id": "2",
                "sample_ts": 2.0,
                "temperature_c": 31.0,
                "magnetic_field_mt": 1.1,
                "current_a": 0.6,
                "pwm_frequency_hz": 50,
                "pwm_duty_percent": 25,
                "payload": {},
            },
        ],
    )
    assert n == 2
    with db._get_connection() as conn:
        cnt = conn.cursor().execute("SELECT COUNT(*) FROM sensor_samples WHERE session_id=?", (sid,)).fetchone()[0]
    assert cnt == 2


def test_health_snapshot_reports_encryption_flag(temp_app_data):
    db = _db(temp_app_data)
    snap = db.get_database_health_snapshot()
    assert "at_rest_encrypted" in snap
    assert isinstance(snap["at_rest_encrypted"], bool)


def test_end_session_computes_duration_when_absent(temp_app_data):
    """duration_minutes verilmezse başlangıç-bitiş farkından hesaplanır (negatif-clamp korumalı)."""
    db = _db(temp_app_data)
    sid = db.start_session("Manuel", patient_name="Q")
    db.end_session(sid)  # duration override YOK
    hist = db.get_session_history(limit=10)
    row = next((h for h in hist if h["id"] == sid), None)
    assert row is not None
    assert row["duration_minutes"] is not None and row["duration_minutes"] >= 0


def test_notes_do_not_overwrite_real_duration_after_stop(temp_app_data, monkeypatch):
    """DENETIM P1 regresyonu: /api/session/notes, /stop'un yazdığı GERÇEK süreyi EZMEMELİ.

    Hata: notes ucu zaten kapatılmış seansta end_session'ı TEKRAR çağırıyordu; end_session ise
    end_time/duration_minutes/session_status'u koşulsuz yeniden yazıyor. İstemci PLANLANAN süreyi
    (ControlScreen durationSec) gönderdiği için 4 dk'lık seans hasta dosyasında 20 dk PEMF
    maruziyeti olarak görünüyordu. `db_finalized` bayrağı tam bunun için yazılıyordu ama hiç
    okunmuyordu.
    """
    import pemf_backend.database.treatment_history_db as thdb
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server

    db = thdb.TreatmentHistoryDB(temp_app_data)
    db.at_rest_encrypted = True
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *a, **k: db)
    monkeypatch.setattr(api_server, "_app_data_dir", lambda: temp_app_data)

    sid = db.start_session("Manuel", patient_name="Minnos")
    db.set_session_meta(sid, frequency_hz=10.0, intensity_mt=1.0)  # Y116: reçeteyi başlatma (sunucu) yazar
    db.end_session(sid, duration_minutes=4)  # /stop GERÇEK süreyi yazdı

    with api_server._session_lock:
        api_server._active_session.clear()
        api_server._active_session.update({"is_active": False, "db_session_id": sid, "db_finalized": True})

    client = TestClient(api_server.app)
    r = client.post(
        "/api/session/notes",
        json={
            "notes": "iyi tolere etti",
            "duration_minutes": 20,  # istemci PLANLANAN süreyi gönderir
            "frequency": 50.0,
            "intensity": 2.0,
        },
    )
    assert r.status_code == 200

    # ÖNCE asıl zarar: tıbbi kayıttaki gerçek maruziyet süresi korunmalı.
    row = next(h for h in db.get_session_history(limit=10) if h["id"] == sid)
    assert row["duration_minutes"] == 4, "gerçek tedavi süresi PLANLANAN süreyle ezilmemeli"
    assert row["session_status"] == "completed"
    # ⚠️ Y116 (sahip kararı S-B2B2.1): BİTMİŞ seansın doz parametreleri not isteğiyle DEĞİŞMEZ — eskiden burası "parametreler
    # yine de güncellenmeli" diye kilitliydi (jetonsuz LAN isteği bitmiş seansı 50 → 999 Hz yapabiliyordu). Kapı:
    # backend/server/tests/test_session_end_note_needs_id_dose_same_Y116.py
    assert (row["frequency_hz"], row["intensity_mt"]) == (10.0, 1.0), "bitmiş seansın dozu not isteğiyle değişti (Y116)"
    assert row.get("patient_notes") == "iyi tolere etti" or "iyi tolere etti" in str(row.get("patient_notes") or "")
    assert r.json().get("durationPreserved") is True


def test_ai_session_opens_db_row_and_reuses_it(temp_app_data, monkeypatch):
    """DENETIM P1 regresyonu: otonom (AI Pro / AI Auto) tedavi DB'ye YAZILMALI.

    Hata: start_ai_session `_active_session`'ı db_session_id ALANI OLMADAN kuruyordu →
    _flush_sensor_buffer_if_active `if not _db_sid: return` ile tüm dakika-ortalamalarını
    atıyordu ve seansın DB satırı hiç açılmıyordu; canlı hayvana uygulanan dozun ve sıcaklık
    telemetrisinin kalıcı kaydı yoktu. Tekrarlı AI çağrısı (landmark auto_adjust her istekte
    çağırır) ise YENİ satır açmamalı.
    """
    import pemf_backend.database.treatment_history_db as thdb
    from pemf_backend.api import api_server

    db = thdb.TreatmentHistoryDB(temp_app_data)
    db.at_rest_encrypted = True
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda *a, **k: db)

    try:
        with api_server._session_lock:
            api_server._active_session.clear()

        api_server.start_ai_session(0.0, 0.0, 20, range(1, 8), "AI Pro")
        with api_server._session_lock:
            sid1 = api_server._active_session.get("db_session_id")
            started1 = api_server._active_session.get("started_epoch")
        assert sid1, "otonom tedavi DB seans satırı açmalı (sensör flush'ı buna bağlı)"
        assert started1, "started_epoch kurulmalı"

        # Aynı AI seansının tekrarlı çağrısı → MEVCUT satırı kullan
        api_server.start_ai_session(0.0, 0.0, 20, range(1, 8), "AI Pro")
        with api_server._session_lock:
            sid2 = api_server._active_session.get("db_session_id")
        assert sid2 == sid1, "tekrarlı AI çağrısı yeni DB satırı AÇMAMALI"

        assert len([h for h in db.get_session_history(limit=20) if h["id"] == sid1]) == 1
    finally:
        with api_server._session_lock:
            api_server._active_session.clear()


def test_MANUEL_seans_db_satirini_active_sessiona_damgalar(temp_app_data, monkeypatch):
    """MUTASYON TESTİ BULGUSU: AI yolu (yukarıdaki test) korunuyordu ama ASIL KLİNİK YOL —
    manuel `/api/session/start` — korumasızdı: `_active_session["db_session_id"]` damgasını
    silen bir mutasyon TÜM takımdan geçti.

    Damga düşerse sessizce şunların hepsi kaybolur (hata da vermez):
      - `_finalize_session_db` daha ilk satırda `if not db_session_id: return 0` ile çıkar
        → seans DB'de kalıcı 'active' kalır (KPI/geçmiş şişer),
      - `session_state.current_db_session_id()` None → bobin çalışma kayıtları yazılmaz,
      - sensör/sıcaklık dakika-ortalamaları flush edilmez.
    Yani canlı hayvana uygulanan manuel tedavinin kalıcı kaydı olmaz.
    """
    import asyncio

    import pemf_backend.database.treatment_history_db as thdb
    from pemf_backend.api import api_server
    from pemf_backend.device.live_state import ESP_COIL_IDS as _ESP_IDS

    db = thdb.TreatmentHistoryDB(temp_app_data)
    db.at_rest_encrypted = True
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda *a, **k: db)
    # ESP-only bobinler (6-8) → STM donanımı gerekmez; MQTT/broker mock'lanır
    # (test_session_lifecycle.py'deki yerleşik desen). Ölçtüğümüz şey DB damgası.
    monkeypatch.setattr(api_server, "_mqtt_publish", lambda *a, **k: True)
    monkeypatch.setattr(api_server, "_broker_reachable", lambda: True)
    # ⚠️ ESP ALT SİSTEMİ AÇIK (2026-09-12): bu test ESP bobinleriyle seans açıyor (STM
    # donanımı gerektirmesin diye). ESP kapalıyken `/session/start` artık o bobinleri
    # kapsamdan ÇIKARIYOR ve "hiçbir bobin sürülmedi" diye reddediyor — hayalet bobin-8
    # kaydını önleyen düzeltme. Kural: kod SİLİNMEZ, test bayrakla KOŞMAYA DEVAM EDER.
    monkeypatch.setenv("PEMF_ESP_ENABLED", "1")

    try:
        with api_server._session_lock:
            api_server._active_session.clear()

        payload = api_server.SessionStartPayload(
            # FAZ 4: bobin 6-7 STM'e tasindi → STM donanimi gerekir. Bu test donanimsiz
            # kosuyor, o yuzden ESP kapsamini kullan (slot 8: cihaz yok, yol canli).
            coil_ids=sorted(_ESP_IDS),
            mode="Manuel",
            operator_name="op",
            frequency=10.0,
            duty=25.0,
            intensity=2.0,
            phase=0,
            duration_minutes=20,
            patient_name="Boncuk",
        )
        asyncio.run(api_server.start_session(payload, _SahteIstek()))

        with api_server._session_lock:
            sid = api_server._active_session.get("db_session_id")
            started = api_server._active_session.get("started_epoch")

        assert sid, (
            "manuel seans DB satırı açmalı ve db_session_id'yi _active_session'a "
            "DAMGALAMALI — yoksa finalize/coil-run/sensör persist'in tamamı sessizce düşer"
        )
        assert started, "started_epoch kurulmalı (finalize süreyi buradan hesaplar)"

        # Damganın GERÇEK bir satırı gösterdiğini doğrula (rastgele bir int değil)
        satirlar = [h for h in db.get_session_history(limit=20) if h["id"] == sid]
        assert len(satirlar) == 1, "db_session_id gerçek bir treatment_sessions satırına işaret etmeli"

        # Ve damga zinciri gerçekten çalışıyor: finalize kapatabilmeli
        api_server._finalize_session_db(sid, started, coil_ids=[1, 2], reason="test")
        kapali = [h for h in db.get_session_history(limit=20) if h["id"] == sid][0]
        assert str(kapali.get("session_status", "")).lower() != "active", (
            "damga doğru ama seans DB'de kapatılamadı → zincir kopuk"
        )
    finally:
        with api_server._session_lock:
            api_server._active_session.clear()


def test_session_finalized_in_db_on_watchdog_and_estop(temp_app_data, monkeypatch):
    """DENETIM P2 regresyonu: /session/stop DIŞINDAKİ bitiş yolları da seansı DB'de kapatmalı.

    Hata: süre-watchdog otomatik tamamlanması ve acil durdurma DB'ye HİÇ dokunmuyordu →
    treatment_sessions satırı kalıcı 'active' kalıyor, son dakikanın sensör verisi ve açık
    coil-run'lar kayboluyordu. Frontend timer bitiminde /stop çağırmadığı için NORMAL tam-süre
    bitişi de bu yoldan geçer; acil durdurmada ise güvenlik olayının telemetri kanıtı yok oluyordu.
    """
    import time

    import pemf_backend.database.treatment_history_db as thdb
    from pemf_backend.api import api_server as api

    db = thdb.TreatmentHistoryDB(temp_app_data)
    db.at_rest_encrypted = True
    monkeypatch.setattr(api, "_get_treatment_db", lambda *a, **k: db)

    sid = db.start_session("Manuel", patient_name="Minnos")
    started = time.time() - 120  # 2 dk önce başlamış

    # Önceki testin yarım dakikası bu seansın satırı sayılmasın
    with api._minute_acc_lock:
        api._minute_acc.clear()
    # Seansın son dakikası buffer'da bekliyor olsun
    with api._sensor_sample_buffer_lock:
        api._sensor_sample_buffer.clear()
        api._sensor_sample_buffer.append(
            {
                "coil_id": "1",
                "sample_ts": time.time(),
                "temperature_c": 31.5,
                "magnetic_field_mt": 1.2,
                "current_a": 0.5,
                "pwm_frequency_hz": 50,
                "pwm_duty_percent": 25,
                "payload": {},
            }
        )

    flushed = api._finalize_session_db(sid, started, coil_ids=[1], reason="test")

    assert flushed == 1, "buffer'daki son sensör satırı DB'ye yazılmalı"
    row = next(h for h in db.get_session_history(limit=10) if h["id"] == sid)
    assert row["session_status"] == "completed", "seans DB'de kapanmalı ('active' kalmamalı)"
    assert row["duration_minutes"] >= 1, "gerçek süre yazılmalı"
    with api._sensor_sample_buffer_lock:
        assert not api._sensor_sample_buffer, "buffer boşaltılmalı"

    # Yardımcının VAR olması yetmez — iki bitiş yolunun da onu ÇAĞIRDIĞINI kilitle.
    import inspect

    assert "_finalize_session_db(" in inspect.getsource(api._session_duration_watchdog), (
        "süre-watchdog seansı DB'de kapatmalı"
    )
    assert "_finalize_session_db(" in inspect.getsource(api._emergency_stop_all), (
        "acil durdurma seansı DB'de kapatmalı (güvenlik olayının telemetri kanıtı)"
    )


def test_minute_acc_cleared_on_new_session(temp_app_data, monkeypatch):
    """DENETIM P2 regresyonu: yeni seans başlarken _minute_acc temizlenmeli.

    Hata: tek temizleme noktası _emit_minute_averages'tı; onu yalnız dakika-loop'u ve
    /api/session/stop çağırır. Süre-watchdog ve acil durdurma is_active=False yaptığından /stop
    "Aktif seans yok" ile erken döner → birikmiş kısmi dakika hiç boşaltılmaz ve SONRAKİ hastanın
    ilk dakika-ortalamasına karışırdı (tıbbi kayıt kirlenmesi).
    """
    import inspect

    from pemf_backend.api import api_server as api

    # Önceki hastadan artmış birikim
    with api._minute_acc_lock:
        api._minute_acc.clear()
        api._minute_acc[1] = {"n": 5, "t_sum": 150.0, "t_n": 5}

    src = inspect.getsource(api.start_session)
    assert "_minute_acc.clear()" in src, "start_session önceki seansın dakika-birikimini temizlemeli"


def test_migration_rollback_requires_valid_backup(temp_app_data, monkeypatch):
    """DENETIM P2 regresyonu: geçersiz yedekle rollback CANLI DB'yi yok etmemeli.

    Hata: create_backup dönüş değeri yok sayılıyordu; hata halinde istisnayı yutup sessizce
    False dönüyor ve geride 0-baytlık dosya bırakabiliyordu. Rollback dalı ise yedeği hiç
    doğrulamadan `os.remove(db_path)` yapıp boş/bozuk yedeği üzerine kopyalıyordu → disk-dolu
    gibi bileşik arızada tüm tedavi geçmişi KALICI kayboluyordu.
    """
    import ast
    import inspect
    import textwrap

    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    src = inspect.getsource(TreatmentHistoryDB._run_startup_migrations_with_rollback)
    assert "_backup_ok" in src, "yedek geçerliliği doğrulanmalı"
    # ⚠️ D2.09 (B-10.263, 2026-10-06): burada `src.index("if not _backup_ok") < src.index("os.remove(self.db_path)")`
    # vardı — `.index` İLK eşleşmeyi (yedek alma sonrası `if not _backup_ok or not os.path.exists(...)`) buluyordu,
    # asıl korumayı (except içindeki `if not _backup_ok: … raise`) DEĞİL. Koruma `raise` → `pass` yapılınca ya da
    # koşulu `if _backup_ok is None:` yapılınca YEŞİL kaldı (ölçüldü; yalnız davranış ikizi
    # `test_other_behavioral::test_gecersiz_yedekle_rollback_CANLI_DByi_yok_etmez` kırmızıydı).
    # Artık AST: göçü (`_ensure_schema_version`) saran try'ın except'inde DOĞRUDAN `if not _backup_ok:` vardır, gövdesi
    # ÇIPLAK `raise` ile biter ve canlı DB silmesi (`os.remove(self.db_path)`) ondan SONRA gelir.
    fn = ast.parse(textwrap.dedent(src)).body[0]
    gocu_saran = [
        t
        for t in ast.walk(fn)
        if isinstance(t, ast.Try)
        and any(
            isinstance(c, ast.Call) and getattr(c.func, "attr", None) == "_ensure_schema_version"
            for s in t.body
            for c in ast.walk(s)
        )
    ]
    assert len(gocu_saran) == 1 and gocu_saran[0].handlers, "göçü saran try/except bulunamadı -> kapı KÖR kaldı"
    handler = gocu_saran[0].handlers[0]
    koruma = next(
        (s for s in handler.body if isinstance(s, ast.If) and ast.unparse(s.test) == "not _backup_ok"),
        None,
    )
    assert koruma is not None, (
        "except içinde `if not _backup_ok:` koruması YOK -> geçersiz yedekle rollback canlı DB'yi siler"
    )
    assert isinstance(koruma.body[-1], ast.Raise) and koruma.body[-1].exc is None, (
        "geçersiz yedek koruması hatayı YENİDEN YÜKSELTMİYOR (çıplak raise yok) -> akış rollback'e düşer, canlı DB silinir"
    )
    # Canlı DB'yi DEĞİŞTİREN yıkıcı adım: `os.remove(self.db_path)` ya da (D2.64'ten beri) `os.replace(<geçici>, self.db_path)`.
    silmeler = [
        c
        for c in ast.walk(handler)
        if isinstance(c, ast.Call)
        and (
            (getattr(c.func, "attr", None) == "remove" and c.args and ast.unparse(c.args[0]) == "self.db_path")
            or (
                getattr(c.func, "attr", None) == "replace"
                and len(c.args) > 1
                and ast.unparse(c.args[1]) == "self.db_path"
            )
        )
    ]
    assert silmeler, "rollback dalında canlı DB'yi değiştiren adım bulunamadı -> kapı KÖR kaldı"
    # ⚠️ 2-A inceleme A2-9.3: ölçüt korumanın `if` satırı değil GÖVDESİNİN SONU (`end_lineno`). Eskiden koruma gövdesine,
    # `raise`den önce konan `os.remove(self.db_path)` "korumadan sonra" sayılıyor, kapı YEŞİL kalıyordu (ölçüldü).
    assert all(c.lineno > koruma.end_lineno for c in silmeler), (
        "yedek kontrolü canlı DB silinmeden ÖNCE gelmeli (koruma gövdesinde canlı DB'ye dokunulmaz)"
    )
    # WAL yan-dosyaları geri-yüklemeden önce temizlenmeli (bayat frame replay'i)
    assert '"-wal"' in src and '"-shm"' in src, "rollback öncesi WAL/SHM temizlenmeli"
