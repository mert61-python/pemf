# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SEANS YASAM DONGUSU — `TreatmentHistoryDB`nin cekirdegi (B4 · 7/N, 2026-09-18).

⚠️ AYRILMA GEREKCESI: bkz. `database/thdb_outbox.py` bas yorumu (B4 · 1/N).
Bu kume `treatment_sessions` · `session_parameters` · `session_events` tablolarina dokunur
ve hasta kaydinin (`upsert_patient`) tedavi tarafindaki aynasini tutar.

⚠️ BURASI TIBBI KAYDIN YAZILDIGI YER. `end_session` bir seansi "Tamamlandi" diye muhurler;
o satir sonradan PDF raporuna, KPI'ya ve hasta gecmisine GERCEK DOZ olarak girer. Bu depoda
olculmus ariza: bobinler hic enerjilenmemisken seans "basarili" kapaniyordu
(bellek `pemf-sahte-basarili-seans`). Yani buradaki bir satir, olmamis bir tedaviyi
kayitlara gecirebilir.

⚠️ `recover_stale_active_sessions` ACILISTA kosar ve "yarim kalmis" seanslari kapatir.
Kaniti TELEMETRIDEN alir (`_seansin_son_kaniti`, `thdb_telemetry`) — karisimlar `self`
paylastigi icin cagri degismedi.

⚠️ ARAYUZDE "SEANS", KOD/DB'DE "treatment" (sahip karari, bellek
`pemf-tedavi-seans-terminoloji`): tablo ve alan adlarini Turkcelestirmeyin.

⚠️ GOVDELER DEGISTIRILMEDI — AST ile bayt bayt tasindi.

`self` uzerinden kullandigi ve ANA SINIFTA kalan uyeler: `TOPLU_SILME_AZAMI`, `_PII_PARAM_NAMES`,
`_ensure_write_guardrail`, `_get_connection`, `logger`.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta
from typing import Dict, List, Optional

from pemf_backend.common import translate as ceviri
from pemf_backend.common.row_id import MAX_ROW_ID
from pemf_backend.common.turkish_text import arama_katla

# ⚠️ SQLCipher + sqlite3 istisna demetleri TEK KAYNAKTAN. Bu adlar MODUL DUZEYIDIR ve
# tasinan `except` dallarinda kullanilir; goturulmezse `NameError` olur ve TAM SUIT bunu
# GOREMEZ (o dallar yalnizca gercek bir DB hatasinda kosar). Bkz. database/db_errors.py.
from pemf_backend.database.db_errors import _DB_ERROR
from pemf_backend.database.thdb_telemetry import KanitOkunamadi
from pemf_backend.session import last_seen

#: INC-D-69 (4): başlatmada PLANLANAN süre (dk) — gerçekleşen `duration_minutes`tan AYRI. ⚠️ Adı `duration` OLAMAZ: PDF'in "Süre" hücresi
#: o parametreyi gerçekleşen sürenin yerine yazar (`pdf_report_generator._format_duration`).
PLANLANAN_SURE_PARAMETRESI = "planlanan_sure_dk"

#: Ortalama seans süresi (dk). Kayıtlı dakika aşağı kesilmiş tam sayıdır (1:50 → 1), ortalaması da kısa çıkıyordu (2.4.5 #Z12). AI Pro'da
#: bobinlerin sürdüğü saniye; ötekilerde damga kayıtlı dakikayla aynı dakikadaysa gerçek süre; yoksa (eski, düzeltilmiş) kayıtlı dakika.
ORTALAMA_SURE_SQL = """AVG(COALESCE(
    (SELECT CAST(sp.parameter_value AS REAL) / 60.0 FROM session_parameters sp
     WHERE sp.session_id = treatment_sessions.id AND sp.parameter_name = 'surus_suresi_sn'),
    CASE WHEN ended_epoch >= started_epoch AND CAST((ended_epoch - started_epoch) / 60 AS INTEGER) = duration_minutes
         THEN (ended_epoch - started_epoch) / 60.0 END,
    duration_minutes))"""


def ortalama_dakika(dk) -> float:
    """1 dakikanın altındaki ortalama dört ondalıkla: 4 sn 0,1 dakikaya (6 sn) yuvarlanmaz, 11 sn ekranda 11 sn kalır (iki ondalık 10,8 sn)."""
    return round(float(dk or 0.0), 4 if (dk or 0) < 1 else 1)


class SeansKarisimi:
    #: ⚠️ D2.50 · A-07: SÜRESİZ saklanan kritik seans olayları — önemi bu kümede olan HER olay ...
    KRITIK_OLAY_ONEMLERI = ("critical", "warning")
    #: ... ve önemi ne olursa olsun bu türler (ACİL DURDUR + nedeni, kilit sıfırlama, AI önerisinin hekim onay/ret izi, seansı kesen
    #: servis kapanışı). Yeni bir güvenlik olayı türü eklenirse ya önemi `critical`/`warning` yazılmalı ya da buraya eklenmeli.
    KRITIK_OLAY_TURLERI = (
        "emergency_stop",
        "estop_mandali_sifirlandi",
        "ai_proposal_approved",
        "ai_proposal_rejected",
        "service_shutdown",
    )
    #: ⚠️ Y207 (S-D5.3, sahip): kanıtı bu kadar AÇILIŞ boyunca okunamayan seans "süre bilinmiyor" olarak kapanır (D1.79'un "sonraki
    #: açılışta yeniden dene"si kalıcı arızada seansı her açılışta "sürüyor" bırakıyordu). Süre / doz UYDURULMAZ (NULL kalır).
    KANIT_OKUNAMADI_AZAMI_ACILIS = 3
    SEANS_DURUMU_SURE_BILINMIYOR = "ABORTED_DURATION_UNKNOWN"
    #: BG79: yarım kalan seans bu kadar gün sonra açılışta artık söylenmez (kayıt Geçmiş'te durur).
    INTERRUPTION_TOLD_DAYS = 7

    def _kanit_okunamadi_isle(self, cursor, session_id: int) -> bool:
        """Y207: kanıtı okunamayan açılışı `session_events`'e yaz (önem `warning` → süresiz saklanır, A-07); AZAMİ açılışa ulaşınca seansı
        "süre bilinmiyor" mühürle — `end_time` / `duration_minutes` ve açık bobin koşularının süresi NULL kalır (doz uydurulmaz), kayıt
        ve ekran açıklamayı söyler. Sayılamazsa / yazılamazsa mühürlemez (D1.79 güvenli tarafı: seans `active` kalır).
        @return seans mühürlendi mi."""
        try:
            onceki = int(
                cursor.execute(
                    "SELECT COUNT(*) FROM session_events WHERE session_id = ? AND event_type = 'kurtarma_kaniti_okunamadi'",
                    (session_id,),
                ).fetchone()[0]
                or 0
            )
            deneme = onceki + 1
            olay_sql = "INSERT INTO session_events (event_uuid, session_id, event_type, severity, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)"
            cursor.execute(
                olay_sql,
                (
                    str(uuid.uuid4()),
                    session_id,
                    "kurtarma_kaniti_okunamadi",
                    "warning",
                    json.dumps({"deneme": deneme, "azami": self.KANIT_OKUNAMADI_AZAMI_ACILIS}),
                    datetime.now().timestamp(),
                ),
            )
            if deneme < self.KANIT_OKUNAMADI_AZAMI_ACILIS:
                return False
            cursor.execute(
                "UPDATE treatment_sessions SET end_time = NULL, duration_minutes = NULL, session_status = ?, sync_status = 0, "
                "updated_at = CURRENT_TIMESTAMP WHERE id = ? AND session_status = 'active'",
                (self.SEANS_DURUMU_SURE_BILINMIYOR, session_id),
            )
            cursor.execute(
                olay_sql,
                (
                    str(uuid.uuid4()),
                    session_id,
                    "seans_sure_bilinmiyor",
                    "warning",
                    json.dumps({"neden": "kanit_okunamadi", "acilis": deneme}),
                    datetime.now().timestamp(),
                ),
            )
            return True
        except Exception:
            self.logger.error(
                "Kurtarma: seans %s kanit-okunamadi sayaci yazilamadi — muhurlenmedi, sonraki acilista denenecek",
                session_id,
                exc_info=True,
            )
            return False

    def recover_stale_active_sessions(self, max_age_hours: int = 12) -> int:
        """Açık kalmış `active` seansları güvenli şekilde kapat (recovery).

        `max_age_hours <= 0` → YAŞ FİLTRESİ YOK, tüm `active` seanslar kapatılır.

        ⚠️ AÇILIŞTA YAŞ FİLTRESİ UYGULANMAZ (kampanya bulgusu S01, 2026-08-14). Bu metodun
        TEK çağrıldığı yer `__init__`, yani BACKEND AÇILIŞIDIR; açılışta bu cihazın hiçbir
        seansı canlı olamaz — süreç yeni başlamıştır. Eski 12 saatlik eşik, çalıştığı tek
        bağlamda hiçbir şey korumuyor, yalnızca kaydı belirsiz bırakıyordu: seans sürerken
        çöken bir cihaz yeniden açıldığında kayıt `active` / `end_time=NULL` /
        `duration_minutes=NULL` kalıyor, üstelik bobin çalışmaları da kapanmıyordu →
        **hastaya uygulanan doz hiç yazılmıyordu.**
        """
        recovered_count = 0
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    SELECT id, session_date, start_time
                    FROM treatment_sessions
                    WHERE session_status = 'active'
                ''')
                rows = cursor.fetchall()

                now = datetime.now()
                yas_filtresi = int(max_age_hours) > 0
                threshold = now - timedelta(hours=max(1, int(max_age_hours))) if yas_filtresi else None

                for row in rows:
                    session_id = int(row['id'])
                    session_date = str(row['session_date'])
                    start_time = str(row['start_time'])

                    try:
                        started_at = datetime.strptime(f"{session_date} {start_time}", '%Y-%m-%d %H:%M:%S')
                    except ValueError:
                        # Parse edilemeyen kaydı da recovery et
                        started_at = now - timedelta(hours=abs(int(max_age_hours)) + 1)

                    if yas_filtresi and started_at > threshold:
                        continue

                    # Bitiş: KANITTAN (bkz. `_seansin_son_kaniti`); kanıt yoksa başlangıç.
                    baslangic_epoch = started_at.timestamp()
                    try:
                        son_kanit = self._seansin_son_kaniti(cursor, session_id, baslangic_epoch)
                    except KanitOkunamadi:
                        # D1.79 (B-3.73): geçici okuma hatası → bu seans MÜHÜRLENMEZ (0 dk / 0 sn koşu yazılmaz); 'active'
                        # kalır, sonraki açılışın kurtarması kanıtla yeniden dener.
                        # ⚠️ Y207 (S-D5.3): AZAMİ açılış (3) boyunca okunamazsa "süre bilinmiyor" mühürlenir — süre / doz NULL.
                        # Kapı: backend/server/tests/test_startup_recovery_proof_3_starts_time_unknown_Y207.py
                        if self._kanit_okunamadi_isle(cursor, session_id):
                            self.logger.error(
                                "Kurtarma: seans %s kaniti %d acilis boyunca OKUNAMADI — 'sure bilinmiyor' olarak kapatildi "
                                "(sure ve doz yazilmadi, uydurulmadi)",
                                session_id,
                                self.KANIT_OKUNAMADI_AZAMI_ACILIS,
                            )
                            recovered_count += 1
                            continue
                        self.logger.error(
                            "Kurtarma: seans %s kaniti OKUNAMADI (gecici hata) — muhurlenmedi, sonraki acilista denenecek",
                            session_id,
                            exc_info=True,
                        )
                        continue
                    bitis_epoch = son_kanit if son_kanit is not None else baslangic_epoch
                    bitis_dt = datetime.fromtimestamp(bitis_epoch)
                    duration_minutes = max(0, int((bitis_epoch - baslangic_epoch) / 60))
                    # BG79 · Y776: AI Pro'da süre bobinlerin SÜRDÜĞÜ süredir (duraklama sayılmaz); Geçmiş saniyeyi bu alandan okur.
                    surulen_sn = self._son_gorulen_surus_sn(cursor, session_id)
                    if surulen_sn is not None:
                        duration_minutes = int(surulen_sn // 60)
                        cursor.execute(
                            "INSERT INTO session_parameters (session_id, parameter_name, parameter_value, parameter_unit) "
                            "VALUES (?, 'surus_suresi_sn', ?, 'sn')",
                            (session_id, str(surulen_sn)),
                        )

                    # ⚠️ DOZ KAYDI seans satırında DEĞİL, bobin çalışmalarında durur. Seansı
                    # kapatıp bunları açık bırakmak "hangi bobin ne kadar sürdü"yü cevapsız
                    # bırakır — kaydın tıbbi değeri kalmaz.
                    try:
                        cursor.execute(
                            '''
                            UPDATE session_coil_runs
                            SET ended_epoch = ?,
                                duration_seconds = MAX(0, ? - started_epoch)
                            WHERE session_id = ? AND ended_epoch IS NULL
                        ''',
                            (bitis_epoch, bitis_epoch, session_id),
                        )
                    except Exception:
                        self.logger.warning("Kurtarma: bobin calismalari kapatilamadi (seans %s)", session_id)

                    # ⚠️ D2.65 (B-3.66): kurtarılan kapanış PUSH için işaretlenir (sync_status=0) — seans aktifken buluta gitmişse
                    # (1) kapanış eskiden HİÇ gönderilmiyor, bulut kopyası kalıcı 'active' kalıyordu (bayrak A-15 ile uykuda).
                    # Kapı: backend/server/tests/test_sync_flag_after_recovery_and_shutdown_D265.py
                    cursor.execute(
                        '''
                        UPDATE treatment_sessions
                        SET end_time = ?,
                            ended_epoch = ?,
                            duration_minutes = ?,
                            session_status = 'ABORTED_DUE_TO_POWER',
                            sync_status = 0,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    ''',
                        # GK6 YENİ-C9: süre saniyesi damgadan okunur; kanıt yoksa damga da yazılmaz.
                        (bitis_dt.strftime('%H:%M:%S'), son_kanit, duration_minutes, session_id),
                    )
                    recovered_count += 1

                conn.commit()

            if recovered_count > 0:
                self.logger.warning(
                    f"Recovery: {recovered_count} stale active session kurtarıldı (ABORTED_DUE_TO_POWER)"
                )
        except Exception as e:
            self.logger.warning(f"Stale session recovery uyarısı: {e}")

        return recovered_count

    @staticmethod
    def _son_gorulen_surus_sn(cursor, session_id: int) -> Optional[float]:
        """BG79: yarıda kalan AI Pro seansında son görülmeye kadar bobinlerin sürdüğü süre (sn); yazılmamışsa / okunamıyorsa None."""
        satir = cursor.execute(
            "SELECT parameter_value FROM session_parameters WHERE session_id = ? AND parameter_name = ?",
            (session_id, last_seen.DRIVEN_PARAMETER),
        ).fetchone()
        try:
            return max(0.0, float(satir[0])) if satir else None
        except (TypeError, ValueError):
            return None

    def interrupted_session(self, profil: Optional[str] = None) -> Optional[Dict]:
        """BG79 · Y777 (2): açılışta söylenecek YARIM KALAN seans, yoksa None. Yalnız profilin EN SON seansı (sonrasında yeni seans
        yapıldıysa satır yanıltır), son bir hafta, süresi bilinen (son görülme damgalı) ve henüz görülmemiş olan."""
        from pemf_backend.database.profile import gecerli_profil, sqlite_islevleri

        p = gecerli_profil(profil)
        with self._get_connection() as conn:
            sqlite_islevleri(conn)
            satir = conn.execute(
                "SELECT id, session_status, patient_name, treatment_mode, started_epoch, ended_epoch FROM treatment_sessions "
                "WHERE ? IS NULL OR pemf_seans_profil(profil, treatment_mode) = ? ORDER BY id DESC LIMIT 1",
                (p, p),
            ).fetchone()
            if satir is None or satir[1] != 'ABORTED_DUE_TO_POWER' or not satir[4]:
                return None
            deger = dict(
                conn.execute(
                    "SELECT parameter_name, parameter_value FROM session_parameters WHERE session_id = ?", (satir[0],)
                ).fetchall()
            )
        baslangic = float(satir[4])
        if last_seen.TOLD_PARAMETER in deger or last_seen.PARAMETER not in deger:
            return None
        if datetime.now().timestamp() - baslangic > self.INTERRUPTION_TOLD_DAYS * 86400:
            return None
        sn = deger.get("surus_suresi_sn")
        sn = float(sn) if sn is not None else float(satir[5] or deger[last_seen.PARAMETER]) - baslangic
        plan = str(deger.get(PLANLANAN_SURE_PARAMETRESI) or "")
        return {
            "id": int(satir[0]),
            "patient_name": satir[2] or "",
            "mode": satir[3] or "",
            "started_epoch": baslangic,
            "driven_seconds": max(0, int(sn)),
            "planned_minutes": int(plan) if plan.isdigit() else None,
        }

    def mark_interruption_seen(self, session_id: int) -> bool:
        """BG79: kullanıcı satırı gördü → bir daha söylenmez. Yarım kalan bir seans değilse False."""
        with self._get_connection() as conn:
            satir = conn.execute(
                "SELECT session_status FROM treatment_sessions WHERE id = ?", (int(session_id),)
            ).fetchone()
        if satir is None or satir[0] != 'ABORTED_DUE_TO_POWER':
            return False
        return self.set_session_parameter(session_id, last_seen.TOLD_PARAMETER, "1", "")

    def purge_old_session_events(self, retain_days: int = 365) -> int:
        """Retention süresini aşan session event kayıtlarını temizle."""
        # ⚠️ D2.49 (B-3.1): süre <= 0 → "adım kapalı" — HİÇBİR şey silinmez. Eskiden `max(1, …)` 0'ı 1 GÜNE çeviriyordu:
        # çağıran "0 = kapalı" kuralını bir kez unutursa bir günden eski TÜMÜ gidiyordu (2026-08-17 doz olayı ve B2-1.6'da iki kez oldu).
        # Kapı: backend/server/tests/test_delete_functions_at_zero_delete_nothing_D249.py
        if int(retain_days) <= 0:
            return 0
        # ⚠️ F2-1.2 · A-73: günlük döngü bu işlevi DOĞRUDAN çağırır (headless turu dışında) — saat akla yatkın değilse silinmez.
        if not self.saat_akla_yatkin_mi():
            return 0
        cutoff_ts = datetime.now().timestamp() - (int(retain_days) * 86400)
        # ⚠️ D2.50 (B-3.25) · SAHİP KARARI A-07: kritik tıbbi olaylar SÜRESİZ saklanır, diğer seans olayları süre dolunca silinir,
        # silme İZ bırakır. Eskiden tür/önem ayrımı yoktu: seans başlığındaki "Acil Durduruldu" ve doz kaydı 3650 gün kalırken
        # durdurmanın NEDENİ (aşırı akım, NACK, STM kopması, bekçi — `emergency_stop` yükü), kilidi kimin sıfırladığı ve AI önerisinin
        # hekim onay/ret izi 365. günde İZ BIRAKMADAN siliniyordu. Kritik = önemi `KRITIK_OLAY_ONEMLERI`nde olan HER olay (listede
        # olmayan yeni bir alarm türü de korunur) + `KRITIK_OLAY_TURLERI` (önemi `info` yazılan onay/ret/kapanış dahil).
        # Kapı: backend/server/tests/test_critical_events_unlimited_delete_trail_D250.py
        on_yer = ",".join("?" for _ in self.KRITIK_OLAY_ONEMLERI)
        tur_yer = ",".join("?" for _ in self.KRITIK_OLAY_TURLERI)
        kritik_disi = (
            f"created_at < ? AND COALESCE(severity, 'info') NOT IN ({on_yer}) AND event_type NOT IN ({tur_yer})"
        )
        parametre = (cutoff_ts, *self.KRITIK_OLAY_ONEMLERI, *self.KRITIK_OLAY_TURLERI)
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(f'DELETE FROM session_events WHERE {kritik_disi}', parametre)
                removed = int(cursor.rowcount)
                korunan = int(
                    cursor.execute('SELECT COUNT(*) FROM session_events WHERE created_at < ?', (cutoff_ts,)).fetchone()[
                        0
                    ]
                )
                conn.commit()
                if removed:
                    # F2-2.3 (Y13 · D2.29 ilkesi): WAL kipinde silinen yükün ESKİ sayfası denetim noktasına kadar ana dosyada kalır.
                    self._silme_sonrasi_denetim_noktasi(conn, "olay saklama silmesi")
        except Exception as e:
            self.logger.warning(f"Session event retention temizleme uyarısı: {e}")
            return 0
        # ⚠️ İZ `with` bloğunun DIŞINDA (purge_old_coil_runs ile aynı gerekçe: `denetim_yaz` kilidi alır, istisna atmaz). Yalnız
        # gerçekten silinen turda — boş turlar 6 saatte bir iz satırı biriktirmez. İçerik YOK: yalnız sayı, süre, korunan kritik sayısı.
        # ⚠️ 2-F incelemesi §10 #18 (D5): `kritik_korunan` BİRİKİMLİDİR — silmeden sonra süresi dolmuş TÜM olaylar (= saklanan süresi dolmuş
        # kritikler, yalnız bu turda yaşlananlar DEĞİL); her turun izi büyüyen aynı toplamı yazar. Ad "bu turda korunan" gibi okunuyordu;
        # anlamı adında taşıyan `suresi_dolmus_kritik_toplam` eklendi, eski anahtar eski okuyucular için KALIR. (Seans silme izlerindeki
        # aynı adlı anahtar ise O silmenin koruduğu kritik olaylardır — `seans_silme_ozeti`.)
        # Kapı: backend/server/tests/test_retention_trail_counter_units_D5E18.py
        if removed:
            self.denetim_yaz(
                "retention.olay_silindi",
                scope="otomatik",
                item_count=removed,
                detail={"gun": int(retain_days), "kritik_korunan": korunan, "suresi_dolmus_kritik_toplam": korunan},
            )
        return removed

    def start_session(
        self,
        treatment_mode: str,
        target_condition: str = None,
        operator_name: str = None,
        patient_name: str = None,
        operator_email: str = None,
        profil: str = None,
    ) -> int:
        """
        Yeni tedavi seansı başlat

        Args:
            treatment_mode: Tedavi modu (Autonomous, Manual, vb.)
            target_condition: Hedef durum (artrit, yara iyileşmesi, vb.)
            operator_name: Uygulayıcı adı
            patient_name: Hasta adı
            profil: SG.G1 — isteğin bildirdiği arayüz profili (`database/profile`); yoksa boş (okumada türetilir)

        Returns:
            int: Oluşturulan seans ID'si
        """
        from pemf_backend.database.profile import gecerli_profil

        profil = gecerli_profil(profil) or ""
        try:
            self._ensure_write_guardrail()
            # HIGH FIX: Use connection pool instead of new connection
            with self._get_connection() as conn:
                cursor = conn.cursor()

                now = datetime.now()
                session_date = now.strftime('%Y-%m-%d')
                start_time = now.strftime('%H:%M:%S')
                session_uuid = str(uuid.uuid4())

                cursor.execute(
                    '''
                    INSERT INTO treatment_sessions
                    (session_date, start_time, treatment_mode, target_condition,
                     operator_name, operator_email, patient_name, session_status, session_uuid, profil)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
                ''',
                    (
                        session_date,
                        start_time,
                        treatment_mode,
                        target_condition,
                        self._redact_pii(operator_name),
                        (operator_email or None),
                        self._redact_pii(patient_name),
                        session_uuid,
                        profil,
                    ),
                )

                session_id = cursor.lastrowid
                conn.commit()

                self.logger.info(f"Yeni tedavi seansı başlatıldı: ID {session_id}")
                return session_id

        except _DB_ERROR as e:
            self.logger.error(f"Seans başlatma hatası: {e}")
            raise

    def end_session(
        self,
        session_id: int,
        parameters: Dict = None,
        patient_notes: str = None,
        duration_minutes: int = None,
        session_status: str = "completed",
    ):
        """
        Tedavi seansını sonlandır

        Args:
            session_id: Seans ID'si
            parameters: Tedavi parametreleri sözlüğü
            patient_notes: Hasta notları
        """
        try:
            self._ensure_write_guardrail()
            with self._get_connection() as conn:
                cursor = conn.cursor()

                # Seans bilgilerini al
                cursor.execute(
                    '''
                    SELECT start_time, session_date FROM treatment_sessions
                    WHERE id = ?
                ''',
                    (session_id,),
                )

                result = cursor.fetchone()
                if not result:
                    raise ValueError(f"Seans bulunamadı: {session_id}")

                start_time_str, session_date = result

                # Süreyi hesapla (opsiyonel override varsa kullan)
                now = datetime.now()
                end_time = now.strftime('%H:%M:%S')

                if duration_minutes is None:
                    # Savunmali: negatif-clamp (saat kaymasi/DST/session_date tutarsizligi) + malformed
                    # tarih guard'i (strptime patlarsa end_session komple basarisiz olmasin, 0 yaz).
                    try:
                        start_datetime = datetime.strptime(f"{session_date} {start_time_str}", '%Y-%m-%d %H:%M:%S')
                        duration_minutes = max(0, int((now - start_datetime).total_seconds() / 60))
                    except Exception:
                        self.logger.warning(
                            "Sure hesaplanamadi (session_date=%s start=%s) → 0 dk.", session_date, start_time_str
                        )
                        duration_minutes = 0

                # Seans bilgilerini güncelle.
                # ⚠️ Durum artık SABİT DEĞİL: acil durdurma ile biten seans normal bitenden ayırt
                # edilebilmeli (bkz. SEANS_DURUMU_ACIL_DURDURMA). Varsayılan 'completed' kalır →
                # normal akış değişmez.
                update_data = [end_time, duration_minutes, session_status or 'completed', session_id]
                # D1 (denetim 2026-08-24): KAPANIŞ senkronlanmayı İŞARETLER (sync_status=0). Seans
                # AKTİFKEN buluta push edilmiş olabilir (worker 60 sn interval → 1 dk'dan uzun her
                # seansta sync_status=1 olur); kapanış bayrağı 0'a çekmezse bir sonraki PUSH
                # ('WHERE sync_status=0') kapanışı HİÇ görmez → bulut kopyası sonsuza dek 'active'
                # kalır (end_time/duration bulutta hiç oluşmaz). Kilit: backend/server/tests/test_sync_pull_stale_active.py
                update_query = '''
                    UPDATE treatment_sessions
                    SET end_time = ?, duration_minutes = ?, session_status = ?,
                        sync_status = 0,
                        updated_at = CURRENT_TIMESTAMP
                '''

                if parameters:
                    # Ana parametreleri güncelle
                    if 'frequency_hz' in parameters:
                        update_query += ', frequency_hz = ?'
                        update_data.insert(-1, parameters['frequency_hz'])
                    if 'intensity_mt' in parameters:
                        update_query += ', intensity_mt = ?'
                        update_data.insert(-1, parameters['intensity_mt'])
                    if 'pulse_duration_ms' in parameters:
                        update_query += ', pulse_duration_ms = ?'
                        update_data.insert(-1, parameters['pulse_duration_ms'])

                if patient_notes:
                    update_query += ', patient_notes = ?'
                    update_data.insert(-1, self._redact_pii(patient_notes))

                update_query += ' WHERE id = ?'

                cursor.execute(update_query, update_data)

                # Detaylı parametreleri kaydet
                if parameters:
                    for param_name, param_value in parameters.items():
                        if param_name not in ['frequency_hz', 'intensity_mt', 'pulse_duration_ms']:
                            _pv = str(param_value)
                            if param_name in self._PII_PARAM_NAMES:
                                _pv = self._redact_pii(_pv)
                            cursor.execute(
                                '''
                                INSERT INTO session_parameters
                                (session_id, parameter_name, parameter_value)
                                VALUES (?, ?, ?)
                            ''',
                                (session_id, param_name, _pv),
                            )

                conn.commit()
                self.logger.info(f"Tedavi seansı sonlandırıldı: ID {session_id}")

        except _DB_ERROR as e:
            self.logger.error(f"Seans sonlandırma hatası: {e}")
            raise

    #: Seansın hasta adı (ad + soyad), arama anahtarı biçiminde: Türkçe-doğru küçük harf, tek boşluk.
    _SESSION_NAME_KEY = (
        "pemf_arama_katla(COALESCE(sp_name.parameter_value, ts.patient_name, '') || ' ' || "
        "COALESCE(sp_surname.parameter_value, ''))"
    )

    @staticmethod
    def _register_name_folding(conn) -> None:
        conn.create_function("pemf_arama_katla", 1, arama_katla)

    def patients_in_sessions_named(self, name: str) -> set:
        """Bu adla yazılmış KİMLİKLİ seansların hasta kimlikleri; defterden silinmiş hastanınki de. Okuma hatası yükselir."""
        with self._get_connection() as conn:
            self._register_name_folding(conn)
            rows = conn.execute(
                "SELECT DISTINCT pt.patient_uuid FROM treatment_sessions ts JOIN patients pt ON ts.patient_id = pt.id "
                "LEFT JOIN session_parameters sp_name ON ts.id = sp_name.session_id AND sp_name.parameter_name = 'patient_name' "
                "LEFT JOIN session_parameters sp_surname ON ts.id = sp_surname.session_id "
                "AND sp_surname.parameter_name = 'patient_surname' "
                f"WHERE COALESCE(pt.patient_uuid, '') != '' AND {self._SESSION_NAME_KEY} = ?",
                (arama_katla(name),),
            ).fetchall()
        return {r[0] for r in rows}

    def get_session_history(
        self,
        limit: int = 100,
        start_date: str = None,
        end_date: str = None,
        treatment_mode: str = None,
        before_id: int = None,
        internal_full: bool = False,
        session_ids=None,
        profil: str = None,
        patient_uuid: str = None,
        unidentified_name: str = None,
    ) -> List[Dict]:
        """
        Tedavi geçmişini getir

        Args:
            limit: Maksimum kayıt sayısı
            start_date: Başlangıç tarihi (YYYY-MM-DD)
            end_date: Bitiş tarihi (YYYY-MM-DD)
            treatment_mode: Tedavi modu filtresi
            before_id: audit B-8.2 keyset (cursor) pagination — verilirse yalnız bu id'den ESKİ
                       (daha küçük id) seanslar döner. Bir sonraki sayfa için: son öğenin id'sini geçir.
            patient_uuid: yalnız bu hastanın seansları; `unidentified_name` de verilirse bu adla yazılmış KİMLİKSİZ eski seanslar da
                       (hangi adın verileceğini `database/patient_identity.py` bilir)

        INC-D-69 (Y704): `patient_uuid` = hastanın kimliği (TE-7 bağı; kimliksiz / eski seansta None) — aynı adlı iki hayvanın seansları
        ADLA ayrılamaz. `treatment_duration` = başlatmada PLANLANAN dakika; seans ortasında süre değiştiyse None (eski plan yanıltır).
        `damga_sn` = başlangıç / bitiş damgasının farkı (sn); damgasız eski kayıtta None.

        Returns:
            List[Dict]: Tedavi seansları listesi (id DESC = kronolojik, yeni önce)
        """
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()

                query = '''
                    SELECT ts.id, ts.session_date, ts.start_time, ts.end_time, ts.duration_minutes,
                           ts.treatment_mode, ts.target_condition, ts.frequency_hz, ts.intensity_mt,
                           ts.pulse_duration_ms, ts.operator_name, ts.operator_email, ts.patient_notes, ts.session_status,
                           COALESCE(sp_name.parameter_value, ts.patient_name) as patient_name,
                           sp_surname.parameter_value as patient_surname,
                           sp_age.parameter_value as patient_age,
                           sp_species.parameter_value as patient_species,
                           sp_breed.parameter_value as patient_breed,
                           sp_weight.parameter_value as patient_weight,
                           sp_owner.parameter_value as patient_owner,
                           sp_vet.parameter_value as patient_vet_contact,
                           sp_veteriner.parameter_value as patient_veteriner,
                           CASE WHEN EXISTS (
                                    SELECT 1 FROM session_parameters sd
                                    WHERE sd.session_id = ts.id AND sd.parameter_name LIKE 'degisiklik_sure_dk@%'
                                ) THEN NULL
                                ELSE COALESCE(sp_plan.parameter_value, sp_duration.parameter_value) END as treatment_duration,
                           NULLIF(pt.patient_uuid, '') as patient_uuid,
                           COALESCE(NULLIF(sp_owner_email.parameter_value, ''), pt.owner_email) as owner_email,
                           sp_durdurma.parameter_value as durdurma_nedeni,
                           sp_baslatma.parameter_value as baslatma_turu,
                           sp_bobin_ayar.parameter_value as bobin_ayarlari,
                           sp_odak_amac.parameter_value as odak_amac,
                           sp_kapanis.parameter_value as kapanis_nedeni,
                           CAST(sp_surus.parameter_value AS REAL) as surus_sn,
                           ts.ended_epoch - ts.started_epoch as damga_sn
                    FROM treatment_sessions ts
                    LEFT JOIN session_parameters sp_name ON ts.id = sp_name.session_id AND sp_name.parameter_name = 'patient_name'
                    LEFT JOIN session_parameters sp_surname ON ts.id = sp_surname.session_id AND sp_surname.parameter_name = 'patient_surname'
                    LEFT JOIN session_parameters sp_age ON ts.id = sp_age.session_id AND sp_age.parameter_name = 'patient_age'
                    LEFT JOIN session_parameters sp_species ON ts.id = sp_species.session_id AND sp_species.parameter_name = 'patient_species'
                    LEFT JOIN session_parameters sp_breed ON ts.id = sp_breed.session_id AND sp_breed.parameter_name = 'patient_breed'
                    LEFT JOIN session_parameters sp_weight ON ts.id = sp_weight.session_id AND sp_weight.parameter_name = 'patient_weight'
                    LEFT JOIN session_parameters sp_owner ON ts.id = sp_owner.session_id AND sp_owner.parameter_name = 'patient_owner'
                    LEFT JOIN session_parameters sp_vet ON ts.id = sp_vet.session_id AND sp_vet.parameter_name = 'patient_vet_contact'
                    LEFT JOIN session_parameters sp_veteriner ON ts.id = sp_veteriner.session_id AND sp_veteriner.parameter_name = 'patient_veteriner'
                    LEFT JOIN session_parameters sp_duration ON ts.id = sp_duration.session_id AND sp_duration.parameter_name = 'duration'
                    LEFT JOIN session_parameters sp_plan ON ts.id = sp_plan.session_id AND sp_plan.parameter_name = 'planlanan_sure_dk'
                    LEFT JOIN session_parameters sp_owner_email ON ts.id = sp_owner_email.session_id AND sp_owner_email.parameter_name = 'patient_owner_email'
                    LEFT JOIN session_parameters sp_durdurma ON ts.id = sp_durdurma.session_id AND sp_durdurma.parameter_name = 'durdurma_nedeni'
                    LEFT JOIN session_parameters sp_baslatma ON ts.id = sp_baslatma.session_id AND sp_baslatma.parameter_name = 'baslatma_turu'
                    LEFT JOIN session_parameters sp_bobin_ayar ON ts.id = sp_bobin_ayar.session_id AND sp_bobin_ayar.parameter_name = 'bobin_ayarlari'
                    LEFT JOIN session_parameters sp_odak_amac ON ts.id = sp_odak_amac.session_id AND sp_odak_amac.parameter_name = 'odak_amac'
                    LEFT JOIN session_parameters sp_kapanis ON ts.id = sp_kapanis.session_id AND sp_kapanis.parameter_name = 'kapanis_nedeni'
                    LEFT JOIN session_parameters sp_surus ON ts.id = sp_surus.session_id AND sp_surus.parameter_name = 'surus_suresi_sn'
                    LEFT JOIN patients pt ON ts.patient_id = pt.id
                    WHERE 1=1
                '''
                params = []

                if start_date:
                    query += ' AND session_date >= ?'
                    params.append(start_date)

                if end_date:
                    query += ' AND session_date <= ?'
                    params.append(end_date)

                if treatment_mode:
                    query += ' AND treatment_mode = ?'
                    params.append(treatment_mode)

                # SG.G1: profil süzgeci SQL'de (sayfalama süzülmüş kümeyle tutarlı). Profil yok (eski istemci) → süzgeç YOK.
                from pemf_backend.database.profile import gecerli_profil, sqlite_islevleri

                _p = gecerli_profil(profil)
                if _p:
                    sqlite_islevleri(conn)
                    query += ' AND pemf_seans_profil(ts.profil, ts.treatment_mode) = ?'
                    params.append(_p)

                # audit B-8.2: keyset (cursor) pagination — before_id verilirse ondan ESKI (daha kucuk id)
                # satirlar. id PK (monoton+benzersiz, indexli) → buyuk-OFFSET taramasi YOK + araya yeni
                # seans girse de sayfa kaymasi/atlama YOK (offset'in aksine). id DESC = kronolojik (yeni once);
                # pratikte session_date DESC ile ozdes (id insertion-order = tedavi-baslama-order).
                if before_id is not None:
                    query += ' AND ts.id < ?'
                    params.append(int(before_id))

                if patient_uuid is not None:
                    owner = "pt.patient_uuid = ?"
                    params.append(patient_uuid)
                    if unidentified_name:
                        self._register_name_folding(conn)
                        owner += f" OR (COALESCE(pt.patient_uuid, '') = '' AND {self._SESSION_NAME_KEY} = ?)"
                        params.append(arama_katla(unidentified_name))
                    query += f' AND ({owner})'

                # DENETIM P3: cagiranlar (CSV export, PDF) istenen id kumesini SQL'e HIC
                # gecirmiyor; 10.000 satirlik tam sonucu 11 LEFT JOIN ile cekip Python'da
                # filtreliyorlardi (olculen tepe ~24 MB + gereksiz JOIN isi). Filtre artik
                # SQL'de: yalnizca istenen satirlar okunur/materyalize edilir.
                # GUVENLIK: id'ler int()'e zorlanir → SQL enjeksiyonu yuzeyi yok.
                # None = filtre YOK (geriye uyumlu). BOS LISTE = "hicbir kayit" demektir:
                # istemci ?session_ids=, gonderdiginde filtreyi yok sayip TUM KLINIGI dokmek
                # KVKK ihlalidir ("Benim Seanslarim" secili iken tum-klinik PII dokumu).
                if session_ids is not None:
                    _ids = [int(x) for x in session_ids]
                    if not _ids:
                        return []
                    query += f" AND ts.id IN ({','.join('?' * len(_ids))})"
                    params.extend(_ids)

                query += ' ORDER BY ts.id DESC LIMIT ?'
                # DoS-clamp: istemci-kontrollü limit'i [1,500]'e sabitle (get_ai_analyses ile tutarlı) →
                # limit=99999999 ile devasa fetch/RAM engellenir. Audit P2: iç export/PDF yolları
                # (internal_full=True) TAM-geçmiş çektiği için daha yüksek kapak — eskiden 500'e sessizce
                # kırpılıyor, >500 seanslı klinikte eski medikal kayıtlar 'tümü indirildi' denip düşüyordu.
                _cap = 100000 if internal_full else 500
                params.append(max(1, min(int(limit), _cap)))

                cursor.execute(query, params)
                rows = cursor.fetchall()

                # Sonuçları sözlük formatına çevir
                columns = [desc[0] for desc in cursor.description]
                sessions = []

                for row in rows:
                    session = dict(zip(columns, row))
                    sessions.append(session)

                return sessions

        except _DB_ERROR as e:
            self.logger.error(f"Geçmiş getirme hatası: {e}")
            raise

    def seans_sahipleri(self, session_ids) -> Dict[int, str]:
        """{seans kimliği: seansın operator_email'i} — YALNIZ var olan seanslar.

        Silme yetkisi (D2.72 · Y92) için. ⚠️ Hata YUTULMAZ (fail-closed): okunamayan sahiplik boş sözlük dönerse silme
        kapısı geçerdi."""
        kimlikler = []
        for x in session_ids or ():
            try:
                kimlikler.append(int(x))
            except (TypeError, ValueError):
                continue
        kimlikler = sorted({k for k in kimlikler if abs(k) <= MAX_ROW_ID})  # daha büyüğü hiçbir kayda ait olamaz
        if not kimlikler:
            return {}
        yer = ",".join("?" for _ in kimlikler)
        with self._get_connection() as conn:
            satirlar = conn.execute(
                f"SELECT id, operator_email FROM treatment_sessions WHERE id IN ({yer})", kimlikler
            ).fetchall()
        return {int(s[0]): (s[1] or "") for s in satirlar}

    def seans_silme_ozeti(self, session_id: int) -> Dict[str, int]:
        """Silinmek üzere olan seansın bağlı kayıtlarının SAYILARI (D2.17 · B-3.27) — denetim izine girer.

        `olay` (session_events), `acil_durdurma` (bunlardan `emergency_stop`), `bobin_kosusu` (session_coil_runs = doz
        kaydı: süre + frekans + yoğunluk), `sensor_ornegi`. İÇERİK YOK: olay yükü, hasta adı, not okunmaz. Silmeden ÖNCE
        çağrılmalı. Hata çağırana gider (çağıran silmeyi KISITLAMAZ, yalnız izde "okunamadı" der)."""
        sid = int(session_id)
        with self._get_connection() as conn:
            c = conn.cursor()
            olay = c.execute("SELECT COUNT(*) FROM session_events WHERE session_id = ?", (sid,)).fetchone()[0]
            estop = c.execute(
                "SELECT COUNT(*) FROM session_events WHERE session_id = ? AND event_type = 'emergency_stop'", (sid,)
            ).fetchone()[0]
            on_yer = ",".join("?" for _ in self.KRITIK_OLAY_ONEMLERI)
            tur_yer = ",".join("?" for _ in self.KRITIK_OLAY_TURLERI)
            kritik = c.execute(
                f"SELECT COUNT(*) FROM session_events WHERE session_id = ? AND (COALESCE(severity, 'info') IN ({on_yer}) "
                f"OR event_type IN ({tur_yer}))",
                (sid, *self.KRITIK_OLAY_ONEMLERI, *self.KRITIK_OLAY_TURLERI),
            ).fetchone()[0]
            kosu = c.execute("SELECT COUNT(*) FROM session_coil_runs WHERE session_id = ?", (sid,)).fetchone()[0]
            sensor = c.execute("SELECT COUNT(*) FROM sensor_samples WHERE session_id = ?", (sid,)).fetchone()[0]
        return {
            "olay": int(olay or 0),
            "acil_durdurma": int(estop or 0),
            "bobin_kosusu": int(kosu or 0),
            "sensor_ornegi": int(sensor or 0),
            # S-F.1 (A-07): bunlar seansla SİLİNMEZ — bağı kopar, kayıt süresiz kalır (iz "kaç acil durdurma gitti" diye okunmasın).
            "kritik_korunan": int(kritik or 0),
        }

    def seans_silme_ozeti_toplu(self, session_ids) -> Dict[str, int]:
        """O-B.7: TOPLU silmede `seans_silme_ozeti` sayılarının TOPLAMI (aynı anahtarlar, aynı "içerik yok" kuralı). Silmeden ÖNCE ve
        yalnız gerçekten silinecek kimliklerle çağrılmalı. Hata çağırana gider (çağıran silmeyi KISITLAMAZ)."""
        toplam = {"olay": 0, "acil_durdurma": 0, "bobin_kosusu": 0, "sensor_ornegi": 0, "kritik_korunan": 0}
        for sid in sorted({int(x) for x in (session_ids or ())}):
            for anahtar, deger in self.seans_silme_ozeti(sid).items():
                toplam[anahtar] += int(deger)
        return toplam

    def get_session_details(self, session_id: int) -> Optional[Dict]:
        """
        Belirli bir seansın detaylarını getir

        Args:
            session_id: Seans ID'si

        Returns:
            Dict: Seans detayları ve parametreleri
        """
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()

                # Ana seans bilgileri
                cursor.execute(
                    '''
                    SELECT * FROM treatment_sessions WHERE id = ?
                ''',
                    (session_id,),
                )

                session_row = cursor.fetchone()
                if not session_row:
                    return None

                columns = [desc[0] for desc in cursor.description]
                session = dict(zip(columns, session_row))

                # Parametreler
                cursor.execute(
                    '''
                    SELECT parameter_name, parameter_value, parameter_unit
                    FROM session_parameters WHERE session_id = ?
                ''',
                    (session_id,),
                )

                parameters = {}
                for param_row in cursor.fetchall():
                    param_name, param_value, param_unit = param_row
                    parameters[param_name] = {'value': param_value, 'unit': param_unit}

                session['parameters'] = parameters
                return session

        except _DB_ERROR as e:
            self.logger.error(f"Seans detayları getirme hatası: {e}")
            raise

    def get_statistics(self, profil: str = None) -> Dict:
        """
        Tedavi istatistiklerini getir

        Args:
            profil: SG.G1 — verilirse yalnız o profilin seansları sayılır (`database/profil.seans_profili`; yoksa tüm seanslar)

        Returns:
            Dict: İstatistik bilgileri
        """
        from pemf_backend.database.profile import gecerli_profil, sqlite_islevleri

        _p = gecerli_profil(profil)
        # SG.G1: tek süzgeç — her sorgu AYNI kümeyi sayar (profil yoksa koşul her zaman doğru).
        _ks, _kp = ("pemf_seans_profil(profil, treatment_mode) = ?", (_p,)) if _p else ("1 = 1", ())
        try:
            with self._get_connection() as conn:
                if _p:
                    sqlite_islevleri(conn)
                cursor = conn.cursor()

                stats = {}

                # Toplam seans sayısı
                cursor.execute(f'SELECT COUNT(*) FROM treatment_sessions WHERE {_ks}', _kp)
                stats['total_sessions'] = cursor.fetchone()[0]

                # Tamamlanan seans (mobil KPI fallback 'completed_sessions' okuyor)
                cursor.execute(
                    "SELECT COUNT(*) FROM treatment_sessions WHERE LOWER(COALESCE(session_status,'')) = 'completed' "
                    f"AND {_ks}",
                    _kp,
                )
                stats['completed_sessions'] = cursor.fetchone()[0]

                # Bu ay seans sayısı
                current_month = datetime.now().strftime('%Y-%m')
                cursor.execute(
                    f'''
                    SELECT COUNT(*) FROM treatment_sessions
                    WHERE session_date LIKE ? AND {_ks}
                ''',
                    (f"{current_month}%", *_kp),
                )
                stats['monthly_sessions'] = cursor.fetchone()[0]

                # Tedavi modlarına göre dağılım
                cursor.execute(
                    f'''
                    SELECT treatment_mode, COUNT(*)
                    FROM treatment_sessions
                    WHERE {_ks}
                    GROUP BY treatment_mode
                ''',
                    _kp,
                )
                stats['mode_distribution'] = dict(cursor.fetchall())

                # Ortalama seans süresi
                cursor.execute(
                    f'''
                    SELECT {ORTALAMA_SURE_SQL}
                    FROM treatment_sessions
                    WHERE duration_minutes IS NOT NULL AND {_ks}
                ''',
                    _kp,
                )
                stats['average_duration'] = ortalama_dakika(cursor.fetchone()[0])

                return stats

        except _DB_ERROR as e:
            self.logger.error(f"İstatistik getirme hatası: {e}")
            raise

    def son_biten_seans_kimligi(self, patient_name: str, en_cok_yas_s: float = 12 * 3600, simdi: float = None):
        """D1.66 / D1.78: seans kimliği GÖNDERMEYEN (eski) istemcinin gözlem notunun bağlanacağı seans — bu hastanın
        (birebir aynı ad) en son BAŞLAYAN, artık AKTİF OLMAYAN seansı (son `en_cok_yas_s` içinde). Yoksa None.

        Eskiden kimliksiz not her çağrıda YENİ bir 'completed' satır açıyordu (yeniden başlatma sonrası kurtarılmış
        "Elektrik Kesintisi" satırının yanında ikinci, koşusuz bir tedavi). Aktif seans HARİÇ: süren seans başka bir
        hastanındır (eski istemci notu seansı BİTTİKTEN sonra gönderir)."""
        import time as _time

        ad = (patient_name or "").strip()
        if not ad:
            return None
        sinir = (_time.time() if simdi is None else float(simdi)) - float(en_cok_yas_s)
        try:
            with self._get_connection() as conn:
                row = conn.execute(
                    "SELECT id FROM treatment_sessions WHERE patient_name = ? AND session_status != 'active' "
                    "AND started_epoch IS NOT NULL AND started_epoch >= ? ORDER BY started_epoch DESC, id DESC LIMIT 1",
                    (ad, sinir),
                ).fetchone()
        except _DB_ERROR as e:
            self.logger.error(f"son_biten_seans_kimligi hatası: {e}")
            return None
        return int(row[0]) if row else None

    def son_biten_seans_aday_sayisi(
        self, patient_name: str, en_cok_yas_s: float = 12 * 3600, simdi: float = None
    ) -> int:
        """Y209 (S-D5.4): kimliksiz notun ADLA eşleştiği aday sayısı — `son_biten_seans_kimligi` ile AYNI ölçüt (aynı ad, aktif değil,
        son `en_cok_yas_s`). > 1 ise not en sonuncuya gider ama eşleşme BELİRSİZDİR (kayıt + ekran uyarır). Okuma düşerse 0 (uyarı yok;
        not yolu değişmez)."""
        import time as _time

        ad = (patient_name or "").strip()
        if not ad:
            return 0
        sinir = (_time.time() if simdi is None else float(simdi)) - float(en_cok_yas_s)
        try:
            with self._get_connection() as conn:
                row = conn.execute(
                    "SELECT COUNT(*) FROM treatment_sessions WHERE patient_name = ? AND session_status != 'active' "
                    "AND started_epoch IS NOT NULL AND started_epoch >= ?",
                    (ad, sinir),
                ).fetchone()
        except _DB_ERROR as e:
            self.logger.error(f"son_biten_seans_aday_sayisi hatası: {e}")
            return 0
        return int(row[0] or 0) if row else 0

    def son_biten_seans_belirsiz_mi(
        self, patient_name: str, en_cok_yas_s: float = 12 * 3600, simdi: float = None
    ) -> bool:
        """C2-2.1 (2-C inceleme): kimliksiz (eski istemci) notun AD eşlemesi BELİRSİZ mi — aynı adlı, son `en_cok_yas_s`
        içinde başlamış bitmiş seanslar birden çok HASTAYA (`patient_id`) mı ait? Belirsizse not hiçbir satıra yazılmaz
        (A-62 · D2.21 · D2.22 ilkesi: ad belirsizse bağlanmaz). Okuma düşerse belirsiz sayılır (not istemcide kalır)."""
        import time as _time

        ad = (patient_name or "").strip()
        if not ad:
            return False
        sinir = (_time.time() if simdi is None else float(simdi)) - float(en_cok_yas_s)
        try:
            with self._get_connection() as conn:
                row = conn.execute(
                    "SELECT COUNT(DISTINCT patient_id) FROM treatment_sessions WHERE patient_name = ? "
                    "AND session_status != 'active' AND started_epoch IS NOT NULL AND started_epoch >= ? "
                    "AND patient_id IS NOT NULL",
                    (ad, sinir),
                ).fetchone()
        except _DB_ERROR as e:
            self.logger.error(f"son_biten_seans_belirsiz_mi hatası: {e}")
            return True
        return bool(row and int(row[0] or 0) > 1)

    def seans_ozeti(self, session_id: int):
        """D1.66: not yönlendirmesi için seansın durumu (var mı, aktif mi). Yoksa None."""
        try:
            with self._get_connection() as conn:
                row = conn.execute(
                    "SELECT id, session_status, patient_name FROM treatment_sessions WHERE id = ?", (int(session_id),)
                ).fetchone()
        except _DB_ERROR as e:
            self.logger.error(f"seans_ozeti hatası: {e}")
            return None
        return {"id": int(row[0]), "session_status": row[1], "patient_name": row[2]} if row else None

    def update_session_finalized_extras(
        self, session_id: int, notes: str = None, frequency_hz=None, intensity_mt=None
    ) -> None:
        """ZATEN kapatilmis (finalized) bir seansta YALNIZ not/parametre alanlarini gunceller.

        DENETIM P1: gozlem-notu akisi (POST /api/session/notes) eskiden end_session'i TEKRAR
        cagiriyordu; end_session ise end_time / duration_minutes / session_status alanlarini
        KOSULSUZ yeniden yaziyor ve duration_minutes=None gelirse sureyi `now - start` ile
        YENIDEN hesapliyor. Sonuc: /stop'un yazdigi GERCEK tedavi suresi, istemcinin gonderdigi
        PLANLANAN sure ile (4 dk -> 20 dk) ya da notun yazildigi ana kadar gecen sureyle
        (45 dk sonra not -> 65 dk) eziliyordu = tibbi kayit bozulmasi. Bu metod zaman/durum
        alanlarina DOKUNMAZ; yalnizca verilen alanlari gunceller.
        """
        try:
            self._ensure_write_guardrail()
            if not session_id:
                return
            sets, vals = [], []
            if notes is not None:
                sets.append('patient_notes = ?')
                vals.append(self._redact_pii(notes))
            if frequency_hz is not None:
                sets.append('frequency_hz = ?')
                vals.append(frequency_hz)
            if intensity_mt is not None:
                sets.append('intensity_mt = ?')
                vals.append(intensity_mt)
            if not sets:
                return
            # ⚠️ D2.65 (B-3.66): kapanış sonrası değişiklik PUSH için işaretlenir — eskiden buluta gitmiyor, aynı döngüdeki PULL
            # bayat bulut değeriyle yerel frekansı eziyordu (77.0 → None, ölçüldü). PULL tarafı: `sync_worker._sync_sessions`.
            sets.append('sync_status = 0')
            sets.append('updated_at = CURRENT_TIMESTAMP')
            vals.append(int(session_id))
            with self._get_connection() as conn:
                cursor = conn.cursor()
                # SET parcalari yalnizca yukaridaki SABIT literallerden gelir (kullanici girdisi
                # DEGIL); tum degerler parametrelidir → enjeksiyon yuzeyi yok.
                cursor.execute('UPDATE treatment_sessions SET ' + ', '.join(sets) + ' WHERE id = ?', vals)
                conn.commit()
            self.logger.info(f"Kapatilmis seansin not/parametreleri guncellendi: ID {session_id}")
        except _DB_ERROR as e:
            # ⚠️ D2.15 (B-3.23): hata YÜKSELTİLİR — eskiden yalnız loglanıyordu, uç 200 "success" dönüp not ekranı
            # kapanıyor, klinik gözlem notu kilit/G-Ç hatasında SESSİZCE kayboluyordu (gerçek 5,7 sn'lik kilitle ölçüldü).
            self.logger.error(f"update_session_finalized_extras hatasi: {e}")
            raise

    def update_session_notes(self, session_id: int, notes: str) -> bool:
        """
        Tedavi seansının notlarını güncelle. Seans yoksa False (hiçbir şey yazılmaz).

        Args:
            session_id: Güncellenecek seans ID'si
            notes: Yeni notlar
        """
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()

                cursor.execute(
                    '''
                    UPDATE treatment_sessions
                    SET patient_notes = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                ''',
                    (self._redact_pii(notes), session_id),
                )  # Audit P3: end_session ile AYNI `_redact_pii` kuralı (maske yalnız PEMF_MASK_HISTORY_PII=1 + şifresiz DB)

                conn.commit()
                self.logger.info(f"Seans notları güncellendi: ID {session_id} ({cursor.rowcount} kayıt)")
                return cursor.rowcount > 0

        except _DB_ERROR as e:
            self.logger.error(f"Seans notları güncelleme hatası: {e}")
            raise

    def delete_session(self, session_id: int):
        """
        Tedavi seansını sil

        Args:
            session_id: Silinecek seans ID'si
        """
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()

                # Önce parametreleri sil
                cursor.execute('DELETE FROM session_parameters WHERE session_id = ?', (session_id,))
                # Çocuk kayıtları sil — FK ON DELETE CASCADE yok; aksi halde veri-içeren seansı
                # silmek FOREIGN KEY hatasıyla 500 döner.
                cursor.execute('DELETE FROM sensor_samples WHERE session_id = ?', (session_id,))
                # ⚠️ S-F.1 (A-07): seansın KRİTİK olayları silinmez — bağı kopar, yüke silinen seansın kimliği yazılır.
                self._kritik_olaylari_seanstan_ayir(cursor, [int(session_id)])
                cursor.execute('DELETE FROM session_events WHERE session_id = ?', (session_id,))
                # P2 audit 2026-06-28: per-bobin run tablolari da silinsin (eskiden orphan kaliyordu).
                cursor.execute(
                    'DELETE FROM sensor_run_summary WHERE coil_run_id IN '
                    '(SELECT id FROM session_coil_runs WHERE session_id = ?)',
                    (session_id,),
                )
                cursor.execute('DELETE FROM session_coil_runs WHERE session_id = ?', (session_id,))
                # Y308: kabin sensörü konum girişleri seansla birlikte silinir (yetim kalmaz).
                cursor.execute('DELETE FROM sensor_konumlari WHERE session_id = ?', (session_id,))

                # Sonra seansı sil
                cursor.execute('DELETE FROM treatment_sessions WHERE id = ?', (session_id,))

                conn.commit()
                self.logger.info(f"Tedavi seansı silindi: ID {session_id}")
                # F2-2.3 (Y13 · D2.29 ilkesi): silinen seansın ESKİ sayfaları denetim noktasına kadar ana dosyada kalıyordu (ölçüldü).
                self._silme_sonrasi_denetim_noktasi(conn, "seans silme")

        except _DB_ERROR as e:
            self.logger.error(f"Seans silme hatası: {e}")
            raise

    def delete_sessions_bulk(self, session_ids, yalniz=None) -> int:
        """Birden çok seansı TEK İŞLEMDE (atomik) siler; silinen seans sayısını döndürür.

        ⚠️ NEDEN AYRI BİR METOT, NEDEN DÖNGÜYLE `delete_session` DEĞİL:
        200 kaydı tek tek silerken 137.'de hata çıkarsa yarısı gitmiş, yarısı durur ve operatör
        HANGİSİNİN gittiğini bilemez. Geri alınamaz bir işlemde "kısmen oldu" en kötü sonuçtur.
        Burada hepsi tek transaction: ya hepsi gider ya hiçbiri. (Hasta tarafındaki
        `clear_all_patients` atomikliği ile aynı gerekçe — audit P3.)

        ⚠️ ÇOCUK TABLOLAR ÖNCE: FK ON DELETE CASCADE YOK. `delete_session` ile AYNI tablo
        listesi kullanılır; ayrışırsa burada orphan satır kalır (P2 denetiminde bir kez oldu).
        """
        kimlikler = []
        for x in session_ids or ():
            try:
                kimlikler.append(int(x))
            except (TypeError, ValueError):
                continue
        kimlikler = sorted(set(kimlikler))
        if not kimlikler:
            return 0
        if len(kimlikler) > self.TOPLU_SILME_AZAMI:
            raise ValueError(ceviri.t("seans.hata.topluSilmeAzami", azami=self.TOPLU_SILME_AZAMI))
        if yalniz is not None:
            # ⚠️ B2-1.3: yalnız sahipliği DENETLENMİŞ (denetim anında var olan) kimlikler — denetimle bu DELETE arasında
            # açılan başka hekimin seansı (AUTOINCREMENT, tahmin edilebilir kimlik) sorulmadan silinmesin. Üst sınır yukarıda
            # İSTENEN listeyle aynen uygulanır. Kapı: backend/server/tests/test_session_bulk_delete_race_unchecked_kept_B2_1_3.py
            kimlikler = [k for k in kimlikler if k in yalniz]
            if not kimlikler:
                return 0
        try:
            self._ensure_write_guardrail()
            yer = ",".join("?" for _ in kimlikler)
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(f'DELETE FROM session_parameters WHERE session_id IN ({yer})', kimlikler)
                cursor.execute(f'DELETE FROM sensor_samples WHERE session_id IN ({yer})', kimlikler)
                # ⚠️ S-F.1 (A-07): seansların KRİTİK olayları silinmez — bağı kopar (bkz. `_kritik_olaylari_seanstan_ayir`).
                self._kritik_olaylari_seanstan_ayir(cursor, kimlikler)
                cursor.execute(f'DELETE FROM session_events WHERE session_id IN ({yer})', kimlikler)
                cursor.execute(
                    'DELETE FROM sensor_run_summary WHERE coil_run_id IN '
                    f'(SELECT id FROM session_coil_runs WHERE session_id IN ({yer}))',
                    kimlikler,
                )
                cursor.execute(f'DELETE FROM session_coil_runs WHERE session_id IN ({yer})', kimlikler)
                cursor.execute(f'DELETE FROM sensor_konumlari WHERE session_id IN ({yer})', kimlikler)  # Y308
                cursor.execute(f'DELETE FROM treatment_sessions WHERE id IN ({yer})', kimlikler)
                silinen = cursor.rowcount if cursor.rowcount and cursor.rowcount > 0 else 0
                conn.commit()
                self.logger.info("TOPLU seans silme: %d istendi, %d silindi.", len(kimlikler), silinen)
                if silinen:
                    self._silme_sonrasi_denetim_noktasi(conn, "toplu seans silme")  # F2-2.3 (Y13 · D2.29 ilkesi)
                return silinen
        except _DB_ERROR as e:
            self.logger.error(f"Toplu seans silme hatası: {e}")
            raise

    def _kritik_olaylari_seanstan_ayir(self, cursor, session_ids) -> int:
        """⚠️ S-F.1 [ÖNERİLEN UYGULANDI] · A-07: silinen seansların KRİTİK olaylarını (önemi `KRITIK_OLAY_ONEMLERI` ya da türü
        `KRITIK_OLAY_TURLERI` — ACİL DURDUR ve nedeni, seansı kesen servis kapanışı…) SİLMEK yerine seanstan AYIRIR: `session_id` NULL
        (FK seans satırının silinmesine izin versin), yüke `silinen_seans_id` yazılır (kayıt hangi seansa ait olduğunu söylemeye devam
        eder). Kritik olay yükünde PII yok (neden, kip, bobin listesi). ÇAĞIRANIN işleminde koşar (commit yok). Eskiden seans silmesi bu
        kayıtları da götürüyordu — D2.17/O-B.7 izi kaç acil durdurmanın "gittiğini" yazıyordu.
        Kapı: backend/server/tests/test_session_delete_keeps_critical_log_SF1.py"""
        kimlikler = sorted({int(x) for x in (session_ids or ())})
        if not kimlikler:
            return 0
        yer = ",".join("?" for _ in kimlikler)
        on_yer = ",".join("?" for _ in self.KRITIK_OLAY_ONEMLERI)
        tur_yer = ",".join("?" for _ in self.KRITIK_OLAY_TURLERI)
        satirlar = cursor.execute(
            f"SELECT id, session_id, payload FROM session_events WHERE session_id IN ({yer}) "
            f"AND (COALESCE(severity, 'info') IN ({on_yer}) OR event_type IN ({tur_yer}))",
            (*kimlikler, *self.KRITIK_OLAY_ONEMLERI, *self.KRITIK_OLAY_TURLERI),
        ).fetchall()
        for eid, sid, yuk in satirlar:
            try:
                d = json.loads(yuk or "{}")
            except (TypeError, ValueError):
                d = {"_ham_yuk": str(yuk)[:2000]}
            if not isinstance(d, dict):
                d = {"_ham_yuk": d}
            d["silinen_seans_id"] = int(sid)
            cursor.execute(
                "UPDATE session_events SET session_id = NULL, payload = ? WHERE id = ?",
                (json.dumps(d, ensure_ascii=True), eid),
            )
        return len(satirlar)

    def record_session_event(
        self, session_id: Optional[int], event_type: str, payload: Optional[Dict] = None, severity: str = 'info'
    ) -> Optional[int]:
        """Seans olayını local event tablosuna kaydet."""
        try:
            self._ensure_write_guardrail()
            payload_json = json.dumps(payload or {}, ensure_ascii=True)
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    '''
                    INSERT INTO session_events
                    (event_uuid, session_id, event_type, severity, payload, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                ''',
                    (str(uuid.uuid4()), session_id, event_type, severity, payload_json, datetime.now().timestamp()),
                )
                conn.commit()
                return cursor.lastrowid
        except Exception as e:
            self.logger.warning(f"Session event kaydedilemedi: {e}")
            return None

    def upsert_patient(self, patient: Dict) -> Optional[int]:
        """Hasta kaydini ekle/guncelle. patient_uuid varsa ona gore, yoksa
        name (+owner_name) ile eslestir; varsa UPDATE, yoksa INSERT eder.
        Geri donus: patient_id (int) veya hata halinde None."""
        try:
            self._ensure_write_guardrail()
            name = patient.get('name')
            if not name:
                self.logger.warning("upsert_patient: 'name' zorunlu, atlandi")
                return None

            patient_uuid = patient.get('patient_uuid')
            owner_name = patient.get('owner_name')
            now_iso = datetime.now().isoformat(sep=' ', timespec='seconds')

            # B-1.3: `_redact_pii` kuralı — maske YALNIZ PEMF_MASK_HISTORY_PII=1 + şifresiz DB (sahip kararı: varsayılan
            # KAPALI, değerler AYNEN geçer). Dedup ÖNCESİ uygulanır → opt-in maskede maskeli name/owner tutarlı eşleşir.
            # Üretimde (SQLCipher) değerler AYNEN geçer.
            name = self._redact_pii(name)
            owner_name = self._redact_pii(owner_name)
            _owner_email = self._redact_pii(patient.get('owner_email') or None)
            _vet_contact = self._redact_pii(patient.get('vet_contact'))
            _veteriner = self._redact_pii(patient.get('veteriner'))
            _notes = self._redact_pii(patient.get('notes'))

            with self._get_connection() as conn:
                cursor = conn.cursor()

                existing_id = None
                if patient_uuid:
                    cursor.execute('SELECT id FROM patients WHERE patient_uuid = ?', (patient_uuid,))
                    row = cursor.fetchone()
                    if row:
                        existing_id = int(row['id'])
                else:
                    # name (+ owner_name) ile eslestir.
                    # ⚠️ D2.21 (B-3.65): YALNIZ KİMLİKSİZ ayna satırları — kimliksiz bir seans başlangıcı AYNI ADLI başka bir
                    # (kimlikli) hastanın satırına bağlanıp onun alanlarını NULL'luyordu; o hasta anonimleşince seans geri
                    # dönüşsüz [ANONIM] oluyordu (ölçüldü). Kapı: backend/server/tests/test_upsert_patient_name_path_not_tied_to_id_row_D221.py.
                    if owner_name is not None:
                        cursor.execute(
                            'SELECT id FROM patients WHERE name = ? AND IFNULL(owner_name, "") = ? '
                            "AND COALESCE(patient_uuid, '') = '' ORDER BY id LIMIT 1",
                            (name, owner_name),
                        )
                    else:
                        cursor.execute(
                            "SELECT id FROM patients WHERE name = ? AND owner_name IS NULL "
                            "AND COALESCE(patient_uuid, '') = '' ORDER BY id LIMIT 1",
                            (name,),
                        )
                    row = cursor.fetchone()
                    if row:
                        existing_id = int(row['id'])

                if existing_id is not None:
                    # ⚠️ 2-C incelemesi §9 #9: GÖNDERİLMEYEN (None) alan mevcut değeri KORUR. Üç çağıranın üçü de (seans başlangıcı,
                    # AI Pro seansı, SessionManager) yalnız ad / kimlik / sahip e-postası gönderir; eskiden her seans başlangıcı ayna
                    # satırının tür, ırk, yaş, kilo, sahip adı, veteriner ve notunu NULL'luyordu (ölçüldü).
                    # Kapı: backend/server/tests/test_upsert_patient_unsent_field_not_nulled_C2_9.py
                    cursor.execute(
                        '''
                        UPDATE patients SET
                            patient_uuid = COALESCE(?, patient_uuid),
                            name = ?,
                            species = COALESCE(?, species),
                            breed = COALESCE(?, breed),
                            age = COALESCE(?, age),
                            weight_kg = COALESCE(?, weight_kg),
                            owner_name = COALESCE(?, owner_name),
                            owner_email = COALESCE(?, owner_email),
                            vet_contact = COALESCE(?, vet_contact),
                            veteriner = COALESCE(?, veteriner),
                            notes = COALESCE(?, notes),
                            updated_at = ?,
                            sync_status = 0
                        WHERE id = ?
                    ''',
                        (
                            patient_uuid,
                            name,
                            patient.get('species'),
                            patient.get('breed'),
                            patient.get('age'),
                            patient.get('weight_kg'),
                            owner_name,
                            _owner_email,
                            _vet_contact,
                            _veteriner,
                            _notes,
                            now_iso,
                            existing_id,
                        ),
                    )
                    conn.commit()
                    return existing_id

                cursor.execute(
                    '''
                    INSERT INTO patients
                    (patient_uuid, name, species, breed, age, weight_kg, owner_name,
                     owner_email, vet_contact, veteriner, notes, updated_at, sync_status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                ''',
                    (
                        patient_uuid,
                        name,
                        patient.get('species'),
                        patient.get('breed'),
                        patient.get('age'),
                        patient.get('weight_kg'),
                        owner_name,
                        _owner_email,
                        _vet_contact,
                        _veteriner,
                        _notes,
                        now_iso,
                    ),
                )
                conn.commit()
                return cursor.lastrowid
        except Exception as e:
            self.logger.error(f"Hasta upsert hatası: {e}")
            return None

    def seans_hasta_kimligi(self, session_id) -> Optional[str]:
        """TE-7 (istem 120): seansın bağlı olduğu hastanın KİMLİĞİ (hasta DB'si `patients.id` = ayna satırın `patient_uuid`'i); bağ
        yoksa (kimliksiz seans / eski kayıt) None. PDF'in yaş / tür / ırk satırları hasta KAYDINDAN okunur: bunları seansa yazan üretim
        yolu yoktur, ayna satır (`upsert_patient`) da yalnız ad / kimlik / sahip e-postası taşır. Okuma hatası YUKARI gider."""
        with self._get_connection() as conn:
            satir = conn.execute(
                'SELECT pt.patient_uuid FROM treatment_sessions ts JOIN patients pt ON pt.id = ts.patient_id WHERE ts.id = ?',
                (int(session_id),),
            ).fetchone()
        return (satir[0] or None) if satir else None

    def set_session_meta(
        self, session_id, *, started_epoch=None, ended_epoch=None, patient_id=None, frequency_hz=None, intensity_mt=None
    ) -> None:
        """treatment_sessions satirina yeni kolonlari (gercek wall-clock epoch + patient_id FK)
        baglar. Mevcut start_session/end_session bu Asama-2 kolonlarini bilmedigi icin ayrica cagrilir.
        Yalniz verilen alanlar UPDATE edilir; hepsi best-effort.

        GK6 YENİ-C2: `ended_epoch` KAPANMIŞ satırın bitiş saatini de aynı ana çeker — bilgisayar uyuduysa `end_session` oraya uyanma saatini
        yazmıştır. `end_time` buluta da gider → satır yeniden gönderilir.

        `frequency_hz` / `intensity_mt` (Y116): seansın REÇETESİ başlatmada SUNUCU tarafından yazılır — doz kaydı seansın
        kendi kaydıdır; eskiden satıra yalnız seans sonu not isteğinin gövdesinden giriyordu (istemci beyanı)."""
        try:
            self._ensure_write_guardrail()
            sets, params = [], []
            if started_epoch is not None:
                sets.append('started_epoch = ?')
                params.append(float(started_epoch))
            if ended_epoch is not None:
                sets.append(
                    'ended_epoch = ?, end_time = CASE WHEN end_time IS NULL THEN NULL ELSE ? END, sync_status = 0'
                )
                params += [float(ended_epoch), datetime.fromtimestamp(float(ended_epoch)).strftime('%H:%M:%S')]
            if patient_id is not None:
                sets.append('patient_id = ?')
                params.append(int(patient_id))
            if frequency_hz is not None:
                sets.append('frequency_hz = ?')
                params.append(float(frequency_hz))
            if intensity_mt is not None:
                sets.append('intensity_mt = ?')
                params.append(float(intensity_mt))
            if not sets:
                return
            params.append(int(session_id))
            with self._get_connection() as conn:
                conn.execute('UPDATE treatment_sessions SET ' + ', '.join(sets) + ' WHERE id = ?', params)
                conn.commit()
        except Exception as e:
            self.logger.error(f"set_session_meta hatası: {e}")

    def set_session_parameter(
        self, session_id, parameter_name: str, parameter_value: str, parameter_unit: str = ''
    ) -> bool:
        """Seansa tek bir parametre yaz (varsa GUNCELLE, yoksa EKLE) — idempotent.
        React seans-akisinda hasta meta-parametrelerini (orn. patient_owner_email)
        kaydetmek icin. Best-effort: hata seansi/donanimi DURDURMAZ.

        D2.40 (B-1.32): sonucu DÖNDÜRÜR (yazıldı → True, yazılamadı → False) — çağıran "kayda yazıldı" diyebilmek için
        bilmeli (eskiden hata yutulup `kayda_yazildi: True` dönüyordu). Mevcut çağıranlar dönüşü yok sayabilir."""
        try:
            self._ensure_write_guardrail()
            if not session_id or not parameter_name:
                return False
            _pv = str(parameter_value)
            if parameter_name in self._PII_PARAM_NAMES:
                _pv = self._redact_pii(_pv)  # B-1.3: maske yalnız opt-in (PEMF_MASK_HISTORY_PII=1)
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    'UPDATE session_parameters SET parameter_value = ?, parameter_unit = ? '
                    'WHERE session_id = ? AND parameter_name = ?',
                    (_pv, parameter_unit, int(session_id), parameter_name),
                )
                if cursor.rowcount == 0:
                    cursor.execute(
                        'INSERT INTO session_parameters '
                        '(session_id, parameter_name, parameter_value, parameter_unit) '
                        'VALUES (?, ?, ?, ?)',
                        (int(session_id), parameter_name, _pv, parameter_unit),
                    )
                conn.commit()
            return True
        except Exception as e:
            self.logger.error(f"set_session_parameter hatası: {e}")
            return False
