# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SEMA KURULUMU VE GOCU — (B4 · 8/N, 2026-09-18).

⚠️ AYRILMA GEREKCESI: bkz. `database/thdb_outbox.py` bas yorumu (B4 · 1/N).
Bu kume tablolari/indeksleri kurar, sema surumunu yonetir ve duz-metin -> SQLCipher gocunu
tetikler.

⚠️ EN HASSAS KUME. 2026-09-13'te hasta gecmisini kaybettiren yol TAM BURADAN geciyordu:
yarim kalmis bir goc diskte `db` YOK + `db.plain.bak` VAR birakiyor, toparlanmazsa bir
sonraki acilis BOS bir veritabani yaratiyor ve klinik gecmisi BOS goruyordu. Bu yuzden:
  · `_migrate_to_encrypted_if_needed` KENDI govdesini TASIMAZ — `sqlcipher_util`e delege eder
    (A1 birlestirmesi). Buraya govde GERI YAZMAYIN; iki kopya sessizce ayrisir.
  · `_run_startup_migrations_with_rollback` YALNIZ sema surumu adimini (`_ensure_schema_version` — metadata)
    rollback'le korur. ⚠️ D6.61 (B-3.80, OLCULDU): kurucu ONCE `_init_database` → `_semayi_kur` kosar; kolon
    gocleri (`_safe_add_column` = ALTER TABLE ADD COLUMN) bu yedekten ONCE calisir ve geri alinmaz — eklemeli +
    idempotent olduklari icin veri kaybettirmez. `pre_migration_*` yedegi ancak SONRA ve yalniz surum < TARGET
    iken alinir, yani goc SONRASI semayi tasir. Kapi: backend/server/tests/test_goc_yedegi_KOLON_gocunden_SONRA_belge_GERCEK_D6_61.py
Kapilar (D2.02, 2026-10-06'da OLCULDU — eski satir "10 yarim-goc testi" diyordu; 10'un 4'u
sqlcipher3 YOKSA ATLANIR, `test_KRITIK_HER_IKI_goc_yolu_da_KORUNUYOR` tedavi delegasyonuna KORDU:
delege `pass` / kurucudaki cagri yorumda / yanlis DB yolu — ucunde de YESIL):
  · delegasyon (bu dosyadaki cagri + tedavi kurucusundaki cagri + `self.db_path`):
    backend/server/tests/test_goc_yarim_kalirsa_db_kaybolmaz.py::test_KRITIK_tedavi_DB_kurucusu_yarim_gocu_KENDI_yolunda_TOPARLAR
    (davranis, sqlcipher3 GEREKTIRMEZ) + ::test_KRITIK_HER_IKI_goc_yolu_da_KORUNUYOR (AST) +
    backend/server/tests/test_duz_metin_yedek_bayragi_tek_ad.py::test_KRITIK_tedavi_yolu_ORTAK_goce_DELEGE_eder (AST).
  · yarim-goc davranisi (geri alma / toparlama / gecici kilit): ayni dosyanin 4 davranis testi
    sqlcipher3 ISTER. 48 urun senaryosu (tools/dev/urun_senaryolari.py) yalniz donmus EXE'de, elle.

⚠️ `_safe_add_column` var-olan sutunu SESSIZCE atlar (idempotent). Bunu "hata gizliyor" diye
sertlestirmeyin: sema gocu her aciliste kosar ve ikinci kosuda patlamamalidir.
⚠️ D2.24 (B-3.81 · Y9, 2026-10-06): YALNIZ `duplicate column` sessizdir. Kilit / G-Ç / disk-dolu
eskiden de yutuluyordu → yeni kolonun ilk acilisinda sema KOLONSUZ kaliyor, `is_ready` yesil, kolonu
yazan islem "no such column" ile dusuyordu (olculdu). Artik WARNING + YUKSELIR → DB DB'siz kisitli
kipte acilir (D1.37 / Y43: ACIL DURDUR ve STOP calisir, DB arka planda yeniden acilir).

⚠️ GOVDELER DEGISTIRILMEDI — AST ile bayt bayt tasindi.

`self` uzerinden kullandigi ve ANA SINIFTA kalan uyeler: `TARGET_SCHEMA_VERSION`, `_get_connection`, `app_data_dir`,
`close_connections`, `db_path`, `logger`.
"""

from __future__ import annotations

import os
import shutil
from datetime import datetime

# ⚠️ Modul duzeyi istisna demeti — tasinan `except` dallari kullanir. Bkz. db_hatalari.py.
from pemf_backend.database.db_hatalari import _DB_OPERATIONAL


class SemaKarisimi:
    def _migrate_to_encrypted_if_needed(self):
        """Duz-metin tedavi DB'sini SQLCipher'a gocurur — GOVDE ORTAK (A1 · 2/2, 2026-09-15).

        ⚠️ BURADA 157 SATIRLIK BIR KOPYA VARDI. `sqlcipher_util.migrate_to_encrypted_if_needed`
        ile %91 ayniydi ve kalan farklarin TAMAMI mekanikti (metot/fonksiyon imzasi, yerel
        import'lar, `if logger:` korumalari, etiket metni). Olculdu:
          · `self._get_sqlcipher_key()` ZATEN `sqlcipher_util.get_sqlcipher_key`e delege ediyor,
          · `self._import_sqlcipher()` BIREBIR kopyaydi (o da delege edildi),
          · tek davranissal fark sanilan `_yarim_goc_toparla` try/except'i OLU: o fonksiyon
            kendi hatalarini yutup `False` doner, HIC firlatmaz.
        Yani enjeksiyon gerekmedi; parametre yetti.

        ⚠️ NEDEN BIRLESTIRILDI: bu kopya, TEK bir oturumda UC ayri yerden ayristigi olculen
        kuyrugun sahibiydi (bayrak adi · ACL fail-open · log seviyesi) ve ayrismalarin hicbiri
        denetimde gorunmuyordu. Dorduncusu kacinilmazdi. Kendi kopyanizi YAZMAYIN.
        Kapilar: backend/server/tests/test_goc_yarim_kalirsa_db_kaybolmaz.py (delegasyon: davranis + AST) ·
                 backend/server/tests/test_at_rest_encryption_rollout.py (sqlcipher3 ISTER) ·
                 backend/server/tests/test_escrow_acl_dusunce_fail_closed.py
        """
        from pemf_backend.database.sqlcipher_util import migrate_to_encrypted_if_needed

        migrate_to_encrypted_if_needed(self.db_path, self.app_data_dir, self.logger, etiket="Tedavi DB")

    def _safe_add_column(self, cursor, table: str, column_def: str, log_msg: str = None) -> None:
        """Idempotent şema-migrasyonu: `ALTER TABLE <table> ADD COLUMN <column_def>`.
        Sütun zaten varsa (yeni DB / önceki migrasyon) `duplicate column` → sessizce geçilir.
        Eski DB'lere yeni kolon eklemenin TEK noktası (tekrarlanan try/except kalıbı buraya toplandı).

        ⚠️ D2.24 (B-3.81 · Y9): BAŞKA her `OperationalError` (kilit, G-Ç, disk dolu) WARNING ile loglanır ve
        YÜKSELİR — açılış görünür biçimde durur (DB'siz kısıtlı kip; dosyaya dokunulmaz). Eskiden hepsi yutuluyordu.
        Kapı: backend/server/tests/test_sema_gocu_KILITTE_sessiz_gecmez_D224.py (gerçek yazma kilidiyle)."""
        try:
            cursor.execute(f"ALTER TABLE {table} ADD COLUMN {column_def}")
            if log_msg:
                self.logger.info(log_msg)
        except _DB_OPERATIONAL as e:
            if "duplicate column" in str(e).lower():
                return
            self.logger.warning(
                "Sema gocu: %s.%s kolonu eklenemedi (%s) — tedavi DB'si HAZIR DEGIL, acilis durduruluyor "
                "(dosyaya dokunulmadi; kilit kalkinca kolon eklenir).",
                table,
                column_def.split()[0],
                e,
            )
            raise

    def _semayi_kur(self, conn):
        cursor = conn.cursor()
        self._create_core_tables(cursor)
        self._create_core_indexes(cursor)
        self._migrate_and_index_core(cursor)
        self._create_vet_tables(cursor)
        self._migrate_vet_columns(cursor)
        self._create_vet_indexes(cursor)
        self._create_audit_table(cursor)
        conn.commit()

    def _create_core_tables(self, cursor):
        """Çekirdek tabloları oluştur (seans + parametreler + ayarlar + migration-kaydı + outbox + sensör örnekleri + event'ler)."""
        # Tedavi seansları tablosu
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS treatment_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_date TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT,
                duration_minutes INTEGER,
                treatment_mode TEXT NOT NULL,
                target_condition TEXT,
                frequency_hz REAL,
                intensity_mt REAL,
                pulse_duration_ms INTEGER,
                operator_name TEXT,
                operator_email TEXT,
                patient_name TEXT,
                patient_notes TEXT,
                session_status TEXT DEFAULT 'completed',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT,
                sync_status INTEGER DEFAULT 0
            )
        ''')

        self._safe_add_column(cursor, "treatment_sessions", "sync_status INTEGER DEFAULT 0")
        # KRİTİK: mevcut DB'lerde updated_at yoksa ekle — end_session ve
        # update_session_notes bu kolonu yazıyor; yoksa OperationalError (seans bitirme/not patlar).
        self._safe_add_column(cursor, "treatment_sessions", "updated_at TEXT")
        # SG.G1 (2026-10-14): seansın açıldığı ARAYÜZ profili (veterinarian / researcher / pet_owner) — liste / rapor / KPI profile göre
        # süzülür. EKLEMELİ ve boş varsayılan: eski satırlar DEĞİŞMEZ, profilleri okumada türetilir (`database/profil.seans_profili`).
        self._safe_add_column(
            cursor, "treatment_sessions", "profil TEXT DEFAULT ''", "treatment_sessions.profil eklendi"
        )

        # Tedavi parametreleri detay tablosu
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS session_parameters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER NOT NULL,
                parameter_name TEXT NOT NULL,
                parameter_value TEXT NOT NULL,
                parameter_unit TEXT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (session_id) REFERENCES treatment_sessions (id)
            )
        ''')

        # Sistem ayarları tablosu
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS system_settings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                setting_key TEXT UNIQUE NOT NULL,
                setting_value TEXT NOT NULL,
                description TEXT,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        ''')

        # AI Analiz Geçmişi (2026-07): profesyonel DETAYLI kayıt — eski düz-metin ai_diagnoses.jsonl
        # yerine SQLCipher-ŞİFRELİ (hasta adı TAM yazılabilir, KVKK-güvenli). TÜM profillerin AI analizleri.
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS ai_analyses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                mode TEXT,
                module_id TEXT,
                module_label TEXT,
                patient_name TEXT,
                operator_email TEXT,
                input_type TEXT,
                result_summary TEXT,
                result_detail TEXT,
                confidence REAL
            )
        ''')
        cursor.execute('CREATE INDEX IF NOT EXISTS idx_ai_analyses_module ON ai_analyses(module_id)')
        # Klinik-ici sahiplik (2026-07-12): islemi yapan hekim e-postasi (eski DB'lere idempotent).
        self._safe_add_column(cursor, "ai_analyses", "operator_email TEXT", "ai_analyses.operator_email eklendi")

        # HEKİM DEĞERLENDİRMESİ (2026-08-06, sahip isteği: "veteriner red/onay/düzeltme — AI modlarında").
        # AI çıktısı bir ÖNERİdir; klinik karar hekimindir. Bu üç kolon kararın kalıcı izini tutar:
        #   review_status  : "" (değerlendirilmedi) | "approved" | "rejected" | "corrected"
        #   review_note    : red gerekçesi / düzeltme metni (hekimin kendi teşhisi)
        #   reviewed_by/at : kim, ne zaman karar verdi (klinik sorumluluk zinciri)
        # ⚠️ Varsayılan BOŞ — geçmişteki kayıtlar "onaylanmış" GİBİ görünmemeli; değerlendirilmemiş
        # bir AI çıktısını onaylı saymak yanlış güvence olurdu.
        self._safe_add_column(
            cursor, "ai_analyses", "review_status TEXT DEFAULT ''", "ai_analyses.review_status eklendi"
        )
        self._safe_add_column(cursor, "ai_analyses", "review_note TEXT DEFAULT ''", "ai_analyses.review_note eklendi")
        self._safe_add_column(cursor, "ai_analyses", "reviewed_by TEXT DEFAULT ''", "ai_analyses.reviewed_by eklendi")
        self._safe_add_column(cursor, "ai_analyses", "reviewed_at TEXT DEFAULT ''", "ai_analyses.reviewed_at eklendi")
        # ⚠️ Y114 (S-B2.6): ÖNCEKİ değerlendirmeler (karar, gerekçe / düzeltilmiş teşhis METNİ, kim, ne zaman) — JSON liste,
        # eskiden yeniye. Metin AI kaydının kendi (şifreli) tablosunda kalır; denetim izi metinsiz (D2.19).
        self._safe_add_column(
            cursor, "ai_analyses", "review_history TEXT DEFAULT ''", "ai_analyses.review_history eklendi"
        )

        # ── HASTA KİMLİĞİ BAĞI (sahip isteği 2026-09-12) ───────────────────────────────
        # ⚠️ ANALİZLER HASTAYA *ADLA* BAĞLIYDI ve bunun üç ayrı kırılganlığı vardı:
        #   1) AYNI ADLI İKİ HAYVAN: "Mia" adlı iki kedinin analizleri karışıyordu.
        #   2) AD DEĞİŞİKLİĞİ: hasta kaydında ad düzeltilince eski analizler KOPUYORDU.
        #   3) MASKELEME: `PEMF_MASK_HISTORY_PII=1` açıkken ad `[SIFRELENMEMIS-DB]` yazılır →
        #      TÜM analizler aynı "ada" düşer ve eşleme bütünüyle çöker.
        # `patient_uuid` PII DEĞİLDİR (opak kimlik) → maskelenmez, şifrelemeden bağımsız çalışır.
        # ⚠️ AD KOLONU SİLİNMEZ: eski kayıtların tek bağı o ve gösterimde hâlâ kullanılıyor.
        self._safe_add_column(cursor, "ai_analyses", "patient_uuid TEXT DEFAULT ''", "ai_analyses.patient_uuid eklendi")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_ai_analyses_patient_uuid ON ai_analyses(patient_uuid)")

        # ── AI PRO ÖNERİ KARARLARI (Y119 · S-C.1 · O-A2.2) ─────────────────────────────────────────────────────────────
        # Hekimin onay/ret kararı ve ret gerekçesi METNİ burada (şifreli DB'nin kendi tablosu). `session_events` izi METİNSİZ
        # kalır (yalnız `gerekce_var`) — gerekçe hasta/sahip adı, klinik bulgu taşıyabilir (Y114 deseni). Hasta bağı opak
        # `patient_uuid`; ad YAZILMAZ. Anonimleştirme (A-06 / Y125) metne ulaşır, hekim atfı kalır (A-27).
        # Kapı: backend/server/tests/test_ai_pro_red_gerekcesi_KARAR_TABLOSUNDA_Y119.py
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS ai_pro_kararlari (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                proposal_id TEXT NOT NULL,
                karar TEXT NOT NULL,
                gerekce TEXT DEFAULT '',
                operator_email TEXT DEFAULT '',
                patient_uuid TEXT DEFAULT ''
            )
        ''')
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_ai_pro_kararlari_patient_uuid ON ai_pro_kararlari(patient_uuid)")

        # Schema migration kayıtları
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS schema_migrations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version INTEGER NOT NULL,
                description TEXT,
                applied_at TEXT DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(version)
            )
        ''')

        # Unified outbox (cloud sync kuyruğu)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS outbox_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                message_uuid TEXT UNIQUE NOT NULL,
                idempotency_key TEXT,
                topic TEXT NOT NULL,
                payload TEXT NOT NULL,
                qos INTEGER DEFAULT 0,
                retain INTEGER DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'pending',
                retry_count INTEGER NOT NULL DEFAULT 0,
                available_at REAL NOT NULL,
                sent_at REAL,
                last_error TEXT,
                source TEXT,
                correlation_id TEXT,
                created_at REAL NOT NULL
            )
        ''')

        # Session'e ait ham sensör örnekleri
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS sensor_samples (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER NOT NULL,
                coil_id TEXT NOT NULL,
                sample_ts REAL NOT NULL,
                temperature_c REAL,
                magnetic_field_mt REAL,
                current_a REAL,
                pwm_frequency_hz REAL,
                pwm_duty_percent REAL,
                payload TEXT,
                created_at REAL NOT NULL,
                FOREIGN KEY (session_id) REFERENCES treatment_sessions (id)
            )
        ''')

        # Session lifecycle / operational events
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS session_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_uuid TEXT UNIQUE NOT NULL,
                session_id INTEGER,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL DEFAULT 'info',
                payload TEXT,
                created_at REAL NOT NULL,
                FOREIGN KEY (session_id) REFERENCES treatment_sessions (id)
            )
        ''')

        # Y308 (sahip 19-11): kabin sensörü (MLX) konum kaydı — İSTEĞE BAĞLI, AYRI tablo (mevcut tablolara ALTER YOK); idempotent,
        # `_semayi_kur`un işleminde. Eski sürüm bu tabloyu tanımaz / yok sayar. Bkz. `pemf_backend.database.thdb_sensor_konumu`.
        from pemf_backend.database import thdb_sensor_konumu

        cursor.execute(thdb_sensor_konumu.SEMA)
        cursor.execute(thdb_sensor_konumu.DIZIN)

    def _create_core_indexes(self, cursor):
        """Çekirdek tabloların sorgu indekslerini oluştur."""
        # İndeksler oluştur
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_session_date
            ON treatment_sessions(session_date)
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_treatment_mode
            ON treatment_sessions(treatment_mode)
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_session_parameters
            ON session_parameters(session_id)
        ''')
        # B-6.3: get_session_history 11× self-JOIN'i (session_id + parameter_name filtreler) hızlandır →
        # composite index ile her JOIN indeksli lookup olur (aksi halde parameter_name için tarama).
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_session_params_sid_name
            ON session_parameters(session_id, parameter_name)
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_outbox_status_available
            ON outbox_messages(status, available_at)
        ''')

        cursor.execute('''
            CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idempotency
            ON outbox_messages(idempotency_key)
            WHERE idempotency_key IS NOT NULL
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_outbox_created_at
            ON outbox_messages(created_at)
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_session_events_session
            ON session_events(session_id, created_at)
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_sensor_samples_session_ts
            ON sensor_samples(session_id, sample_ts)
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_sensor_samples_coil_ts
            ON sensor_samples(coil_id, sample_ts)
        ''')

    def _migrate_and_index_core(self, cursor):
        """Çekirdek kolon-migrasyonları (patient_name/session_uuid/idempotency_key) + bağımlı session_uuid indeksi."""
        # Mevcut tabloya patient_name sütunu ekle (migration)
        self._safe_add_column(cursor, "treatment_sessions", "patient_name TEXT", "patient_name sütunu eklendi")
        # Session bazlı idempotent kimlik
        self._safe_add_column(cursor, "treatment_sessions", "session_uuid TEXT", "session_uuid sütunu eklendi")
        self._safe_add_column(cursor, "outbox_messages", "idempotency_key TEXT", "idempotency_key sütunu eklendi")

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_treatment_sessions_uuid
            ON treatment_sessions(session_uuid)
        ''')

    def _create_vet_tables(self, cursor):
        """Veteriner katmanı tabloları: patients + bobin çalışmaları + sensör-özeti (geriye uyumlu)."""
        # === VETERINER YEREL KATMAN GENISLETMESI (geriye uyumlu, idempotent) ===
        # Hasta (patient) kayit defteri — cloud sync icin sync_status ile.
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS patients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                patient_uuid TEXT UNIQUE,
                name TEXT NOT NULL,
                species TEXT,
                breed TEXT,
                age TEXT,
                weight_kg REAL,
                owner_name TEXT,
                owner_email TEXT,
                vet_contact TEXT,
                veteriner TEXT,
                notes TEXT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT,
                sync_status INTEGER DEFAULT 0
            )
        ''')

        # Bobin calismalari — "hangi bobin, hangi parametreyle, saat kacta
        # basladi/durdu, ne kadar surdu" sorusunu cevaplar.
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS session_coil_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER,
                coil_id INTEGER NOT NULL,
                started_epoch REAL NOT NULL,
                ended_epoch REAL,
                duration_seconds REAL,
                frequency_hz REAL,
                duty_percent REAL,
                phase REAL,
                intensity_mt REAL,
                hw_type TEXT,
                created_at REAL NOT NULL
            )
        ''')

        # Bobin calismasi basina sensor ozet istatistigi (1-1, coil_run_id UNIQUE).
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS sensor_run_summary (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                coil_run_id INTEGER UNIQUE,
                sample_count INTEGER,
                temp_min REAL,
                temp_max REAL,
                temp_avg REAL,
                current_avg REAL,
                field_avg REAL,
                created_at REAL NOT NULL
            )
        ''')

    def _migrate_vet_columns(self, cursor):
        """Veteriner katmanı için idempotent kolon-migrasyonları (treatment_sessions/patients/sensor_samples)."""
        # treatment_sessions yeni kolonlari (idempotent, nullable).
        self._safe_add_column(
            cursor, "treatment_sessions", "patient_id INTEGER", "treatment_sessions.patient_id sütunu eklendi"
        )
        self._safe_add_column(
            cursor, "treatment_sessions", "started_epoch REAL", "treatment_sessions.started_epoch sütunu eklendi"
        )
        self._safe_add_column(
            cursor, "treatment_sessions", "ended_epoch REAL", "treatment_sessions.ended_epoch sütunu eklendi"
        )
        # Klinik-ici sahiplik (2026-07-12): seansi baslatan hekim e-postasi ("Benim/Tum Klinik" filtresi).
        self._safe_add_column(
            cursor, "treatment_sessions", "operator_email TEXT", "treatment_sessions.operator_email sütunu eklendi"
        )
        # patients.owner_email (rapor e-postasi) — eski DB'lere idempotent ekle.
        self._safe_add_column(cursor, "patients", "owner_email TEXT", "patients.owner_email sütunu eklendi")
        # sensor_samples yeni kolonlari (idempotent, nullable).
        # SEMANTIK NOT: sensor_samples artik DAKIKA-ORTALAMASI tutabilir;
        # sample_count = ortalamaya giren ham okuma sayisi. Sema ayni kalir,
        # mevcut satirlar (ham okuma) icin bu kolonlar NULL kalir — geriye uyumlu.
        self._safe_add_column(
            cursor, "sensor_samples", "coil_run_id INTEGER", "sensor_samples.coil_run_id sütunu eklendi"
        )
        self._safe_add_column(
            cursor, "sensor_samples", "ambient_temp_c REAL", "sensor_samples.ambient_temp_c sütunu eklendi"
        )
        self._safe_add_column(cursor, "sensor_samples", "phase REAL", "sensor_samples.phase sütunu eklendi")
        self._safe_add_column(
            cursor, "sensor_samples", "sample_count INTEGER", "sensor_samples.sample_count sütunu eklendi"
        )
        # CH3 · Y152 (sahip 2026-10-15): ölçülen alanın DÜZELTME İŞARETİ + ORİJİNALİ (eklemeli; eski satırlar '' = göç adayı).
        # '' eski · 'yok' TD2 sonrası yazım (düzeltilmez) · 'bolu5' ÷5 uygulandı — bkz. database/mt_duzeltme, thdb_telemetri._mt_bolu5_gocu.
        for _tablo, _orijinal in (
            ("sensor_samples", "magnetic_field_mt_orijinal"),
            ("sensor_run_summary", "field_avg_orijinal"),
        ):
            self._safe_add_column(
                cursor, _tablo, "alan_duzeltme TEXT DEFAULT ''", f"{_tablo}.alan_duzeltme sütunu eklendi (CH3)"
            )
            self._safe_add_column(cursor, _tablo, f"{_orijinal} REAL", f"{_tablo}.{_orijinal} sütunu eklendi (CH3)")

    def _create_vet_indexes(self, cursor):
        """Veteriner tablo indeksleri + (migration SONRASI) treatment_sessions.patient_id indeksi."""
        # Yeni tablolar icin indeksler (mevcut idx'lere dokunulmadi).
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_coil_runs_session
            ON session_coil_runs(session_id, started_epoch)
        ''')
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_coil_runs_coil
            ON session_coil_runs(coil_id, started_epoch)
        ''')
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_sensor_run_summary
            ON sensor_run_summary(coil_run_id)
        ''')
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_patients_name
            ON patients(name)
        ''')
        # P2 audit 2026-06-28: get_session_history patients'a ts.patient_id ile JOIN yapar;
        # index yoksa full-scan (binlerce seansta yavas). patient_id sutunu migration'dan
        # SONRA olustugu icin index'i burada (sema sonrasi) ekliyoruz.
        try:
            cursor.execute('CREATE INDEX IF NOT EXISTS idx_ts_patient_id ON treatment_sessions(patient_id)')
        except _DB_OPERATIONAL:
            pass  # patient_id sutunu yoksa (cok eski DB) sessizce atla

    def _run_startup_migrations_with_rollback(self):
        """Migration çalıştır; hata olursa backup'tan geri dön."""
        # ⚠️ D2-1.11 (2-D incelemesi · Y100): `<db>.rollback.tmp` YALNIZ yarıda kalan geri almanın imzasıdır (başarılı yolda canlı ada
        # taşınır, istisna yolunda silinir). Kenara alma ile yerine koyma arasında süreç ölürse bu açılış ana dosyayı WAL'SİZ açar:
        # checkpoint edilmemiş son seanslar kenardaki `-wal.rollback-*`te kalır, eskiden HİÇ söylenmiyordu (ölçüldü). Dosyalara dokunulmaz
        # (S-D.5: elle). Kapı: backend/server/tests/test_goc_geri_almasi_YARIDA_kaldiysa_acilis_SOYLER_D2_1_11.py
        _yarim = str(self.db_path) + ".rollback.tmp"
        if os.path.exists(_yarim):
            _ad = os.path.basename(str(self.db_path))
            try:
                _kenar = sorted(
                    f
                    for f in os.listdir(os.path.dirname(str(self.db_path)) or ".")
                    if f.startswith(_ad + "-wal.rollback-") or f.startswith(_ad + "-shm.rollback-")
                )
            except OSError:
                _kenar = []
            self.logger.error(
                "Onceki goc geri almasi YARIDA kalmis olabilir: %s ve kenardaki dosyalar (%s) duruyor — checkpoint edilmemis SON "
                "SEANSLAR kenardaki -wal.rollback-* dosyasinda olabilir. Dosyalari SILMEYIN; teknik destekle inceleyin (elle geri "
                "adlandirma).",
                _yarim,
                ", ".join(_kenar) or "kenar dosyasi yok",
            )
        version_key = 'db_schema_version'
        current_raw = self._get_system_setting(version_key)
        current_version = int(current_raw) if current_raw and current_raw.isdigit() else 0

        if current_version >= self.TARGET_SCHEMA_VERSION:
            return

        backup_dir = self.app_data_dir / 'migration_backups'
        backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        backup_path = backup_dir / f'pre_migration_v{current_version}_{stamp}.db'

        # Migration öncesi backup.
        # DENETIM P2: donus degeri YOK SAYILIYORDU. create_backup hata halinde istisnayi yutup
        # sessizce False doner ve geride 0-baytlik/yarim bir dosya BIRAKABILIR. Asagidaki rollback
        # dali ise yedegin gecerliligini HIC dogrulamadan once CANLI DB'yi siliyordu → disk-dolu
        # gibi bilesik bir arizada (once create_backup, sonra _ensure_schema_version basarisiz)
        # tum tedavi gecmisi bos/bozuk bir dosyayla degistirilip KALICI kayboluyordu.
        _backup_ok = False
        try:
            _backup_ok = bool(self.create_backup(str(backup_path)))
        except Exception:
            self.logger.exception("Migration oncesi yedek alinamadi (istisna).")
        if not _backup_ok or not os.path.exists(backup_path) or os.path.getsize(backup_path) == 0:
            _backup_ok = False
            self.logger.error(
                "Migration oncesi yedek OLUSTURULAMADI (%s) → rollback GUVENLI DEGIL; "
                "yarim yedek dosyasi temizleniyor ve rollback denenmeyecek.",
                backup_path,
            )
            try:
                if os.path.exists(backup_path):
                    os.remove(backup_path)
            except Exception:
                pass
        # B-7.2: migration_backups ROTASYONU — son 5; eskiden her migration bir tam-DB kopyası
        # bırakıp sınırsız büyüyordu.
        # ⚠️ D2.64 (B-3.76, 2026-10-07): az önce alınan yedek rotasyondan MUAF ve sıra AD değil değişiklik ZAMANI.
        # Eskiden ada göre sıralanıp taze yedek de rotasyona giriyordu: adı ondan SONRA gelen ≥5 dosya (ileri tarihli /
        # farklı sürüm önekli — v10→v11'de ada göre sıra kendiliğinden bozulur) taze yedeği siliyor, göç patlayınca
        # rollback canlı DB'yi silip kopyalayamıyordu → BOŞ tedavi geçmişi (ölçüldü). Kapı: test_goc_rollback_CANLI_DByi_SILMEZ_D264.py
        try:
            _taze = os.path.normcase(os.path.abspath(str(backup_path)))
            _mbks = sorted(
                (
                    p
                    for p in backup_dir.glob("pre_migration_*.db")
                    if os.path.normcase(os.path.abspath(str(p))) != _taze
                ),
                key=lambda p: p.stat().st_mtime,
            )
            for _old in _mbks[:-4]:  # taze yedek + en yeni 4 = son 5
                try:
                    _old.unlink()
                except Exception:
                    pass
        except Exception:
            pass

        try:
            self._ensure_schema_version()
        except Exception as migration_error:
            self.logger.error(f"Schema migration başarısız, rollback deneniyor: {migration_error}")
            # DENETIM P2: yedek GECERSIZSE rollback yapma — canli DB'yi silip yerine bos/bozuk
            # dosya koymak, migration hatasindan cok daha kotudur (kalici veri kaybi). Yedek yoksa
            # canli DB'ye DOKUNMA ve orijinal hatayi yukselt; veri diskte saglam kalir.
            if not _backup_ok:
                self.logger.error(
                    "Gecerli yedek YOK → rollback ATLANDI, canli DB'ye DOKUNULMADI. "
                    "Veri saglam; migration hatasi yukseltiliyor."
                )
                raise
            # ⚠️ D2.64 (B-3.76): geçerlilik ROTASYONDAN SONRA, yıkıcı adımdan hemen önce YENİDEN sınanır — yedek artık
            # yoksa/boşsa canlı DB'ye DOKUNULMAZ (ilk sınama rotasyondan ÖNCEydi; taze yedek arada silinebiliyordu).
            if not (os.path.exists(backup_path) and os.path.getsize(backup_path) > 0):
                self.logger.error(
                    "Rollback yedegi artik YOK/BOS (%s) → rollback ATLANDI, canli DB'ye DOKUNULMADI. "
                    "Veri saglam; migration hatasi yukseltiliyor.",
                    backup_path,
                )
                raise
            _gecici = str(self.db_path) + ".rollback.tmp"
            try:
                self.close_connections()
                # ⚠️ D2.64: yedek ÖNCE geçici dosyaya kopyalanır — disk dolu / G-Ç burada düşerse canlı DB YERİNDE kalır.
                # Eskiden canlı DB önce SİLİNİYOR, sonra kopyalanıyordu: kopya düşünce veri gidiyordu (ölçüldü).
                shutil.copy2(backup_path, _gecici)
                # DENETIM P2: WAL modunda kalan yan-dosyalar SILINMIYORDU. Son baglanti temiz
                # kapandiginda SQLite bunlari kendi siler; ama kapanis-checkpoint'i de basarisiz
                # olduysa (ayni disk-dolu/I-O arizasi) bayat -wal cerceveleri geri-yuklenen DB'ye
                # REPLAY edilip sema/veriyi karistirir. Kopyalamadan once acikca temizle
                # (sqlcipher_util'daki dogrulanmis desenin aynisi).
                # ⚠️ DENETİM 2026-08-17: burada `self.db_path + _sfx` yazıyordu ve `self.db_path` bir `Path` → `TypeError`;
                # ifade dosya işlemine HİÇ ulaşmıyordu → koruma ölü koddu. Doğru kardeş desen: `security/auth_db.py` →
                # `Path(str(...) + _sfx)`. Kilit: `backend/server/tests/test_rollback_wal_temizligi.py`.
                # ⚠️ Y100 (sahip · O-A2-3.1): yan dosyalar SİLİNMEZ, KENARA adlandırılır (`<db>-wal.rollback-<damga>`): kapanış
                # checkpoint'i düşmüşse `-wal` canlı DB'nin SON çerçevelerini taşır. Eskiden burada siliniyordu; ardından yerine
                # koyma (`os.replace`) düşerse (AV / yedekleyici tutamağı) canlı DB son seanslarını YİTİRİYORDU (ölçüldü).
                # Kenara alma düşerse geri alma YAPILMAZ (canlı DB + WAL olduğu gibi kalır); yerine koyma düşerse kenara
                # alınanlar GERİ KONUR. Kapı: backend/server/tests/test_goc_rollback_WAL_SHM_KENARA_alinir_Y100.py
                _damga = datetime.now().strftime("%Y%m%d_%H%M%S")
                _kenarda = []
                try:
                    for _sfx in ("-wal", "-shm"):
                        _side = str(self.db_path) + _sfx
                        if os.path.exists(_side):
                            _kenar = f"{_side}.rollback-{_damga}"
                            os.replace(_side, _kenar)
                            _kenarda.append((_side, _kenar))
                    # Canlı DB ancak kopya TAMAMLANINCA tek adımda değiştirilir.
                    os.replace(_gecici, self.db_path)
                except Exception:
                    for _side, _kenar in reversed(_kenarda):
                        try:
                            os.replace(_kenar, _side)
                        except Exception:
                            self.logger.error(
                                "Rollback: %s GERI KONAMADI — canli DB'nin son cerceveleri %s dosyasinda; ELLE geri adlandirin.",
                                _side,
                                _kenar,
                                exc_info=True,
                            )
                    raise
                if _kenarda:
                    self.logger.warning(
                        "Rollback: canli DB'nin yan dosyalari SILINMEDI, kenara alindi (geri yuklenen DB'ye uygulanmasin diye): %s",
                        ", ".join(_k for _, _k in _kenarda),
                    )
                self.logger.warning(f"Migration rollback tamamlandı: {backup_path}")
            except Exception as rollback_error:
                self.logger.error(f"Migration rollback başarısız: {rollback_error}")
                try:
                    if os.path.exists(_gecici):
                        os.remove(_gecici)
                except Exception:
                    self.logger.warning("Rollback gecici dosyasi temizlenemedi: %s", _gecici, exc_info=True)
                raise
            raise

    def _ensure_schema_version(self):
        """Schema version metadata'sını garanti altına al."""
        version_key = 'db_schema_version'
        current_raw = self._get_system_setting(version_key)
        current_version = int(current_raw) if current_raw and current_raw.isdigit() else 0

        if current_version == 0:
            # İlk kez kurulan veya eski sürümde metadata'sı olmayan DB
            self._set_system_setting(version_key, str(self.TARGET_SCHEMA_VERSION), 'PEMF DB schema version')
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute(
                    'INSERT OR IGNORE INTO schema_migrations (version, description) VALUES (?, ?)',
                    (self.TARGET_SCHEMA_VERSION, 'bootstrap schema version'),
                )
                conn.commit()
            return

        if current_version < self.TARGET_SCHEMA_VERSION:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                for version in range(current_version + 1, self.TARGET_SCHEMA_VERSION + 1):
                    cursor.execute(
                        'INSERT OR IGNORE INTO schema_migrations (version, description) VALUES (?, ?)',
                        (version, f'upgrade schema to v{version}'),
                    )
                conn.commit()
            self._set_system_setting(version_key, str(self.TARGET_SCHEMA_VERSION), 'PEMF DB schema version')

    def get_schema_version(self) -> int:
        """Aktif DB schema version değerini döndür."""
        value = self._get_system_setting('db_schema_version')
        try:
            return int(value) if value is not None else 0
        except (TypeError, ValueError):
            return 0
