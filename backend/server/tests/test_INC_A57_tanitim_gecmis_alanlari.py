# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-A-57 — tanıtımın ÖRNEK seans kaydı gerçek ucun alan adlarını taşır (uydurma ad ya da sunucuda adı değişen alan → KIRMIZI).

Geçmiş ekranı ve hasta sayfası `/history/` satırını okur; tanıtımda aynı satırı arayüzün örnek deposu (`ogretici/tanitimKarti.ts`) üretir. Alan
adları ayrışırsa tanıtımda satır tarihsiz / durumsuz görünür. Karşılaştırma burada (jest'te DEĞİL): iki kaynağı da pytest zaten okur; jest'te
kalsaydı yalnız `thdb_seans.py`'yi değiştiren commit frontend-ci'yi tetiklemezdi (INC-A-51 kapısının güçlenen hâli yakaladı).

DA-45 (A-G8.2 TD-8): (1) uç alanları yalnız SELECT listesinin ÇIKTI adlarından okunur — sütunun bir süzgeçte ya da ifadenin içinde geçmesi onu
"uç döndürüyor" saydırmaz; (2) TERS YÖN: bu satırı çizen ekranların okuduğu her uç alanı örnek kayıtta var ya da bilerek yok (`BILEREK_YOK`).
"""

from __future__ import annotations

import re

from pemf_testkit import kok

KOK = kok()
UC = KOK / "backend" / "server" / "src" / "pemf_backend" / "database" / "thdb_seans.py"
ARAYUZ = KOK / "frontend" / "ui" / "src"
DEPO = ARAYUZ / "ogretici" / "tanitimKarti.ts"
#: `/history/` satırını çizen kaynaklar (Geçmiş · ayrıntı penceresi · hasta sayfası · Ana Ekran listesi · seans ↔ hasta eşlemesi)
OKUYANLAR = (
    "screens/TreatmentHistoryScreen.tsx",
    "components/domain/SessionDetailModal.tsx",
    "components/domain/SessionHistoryRow.tsx",
    "components/domain/SessionSummaryPanel.tsx",
    "components/domain/HastaSayfasi.tsx",
    "screens/DashboardScreen.tsx",
    "utils/seansHastasi.ts",
)
#: Ekranın okuduğu ama örnek kaydın BİLEREK taşımadığı alanlar: boşken satır eksik görünmez.
BILEREK_YOK = {
    "baslatma_turu": "yalnız 'Birlikte / Ayrı ayrı başlatıldı' rozeti; boşken çizilmez",
    "durdurma_nedeni": "örnek seans ya süresini doldurur ya kullanıcı durdurur; ikisini session_status söyler",
    "kapanis_nedeni": "yalnız yarım kalan / kurtarılan seansta dolu",
    "odak_amac": "yalnız AI Pro seansında dolu",
    "operator_name": "ayrıntıda '—' çizilir; örnek seansın hekimi yoktur",
    "patient_owner": "örnek hastanın sahibi tanıtımda yazılmaz",
    "patient_uuid": "örnek seans hastaya adıyla bağlanır (tanıtımda ad tektir)",
    "target_condition": "satırda mod yazar; hedef boşken ayrıntıda '—'",
}


def _uc_alanlari(kaynak: str) -> set[str]:
    """`get_session_history` SELECT listesinin ÇIKTI adları: `… as ad` → ad, düz `ts.ad` → ad (ifadenin içindekiler sayılmaz)."""
    govde = kaynak.split("def get_session_history(", 1)[1]
    liste = govde.split("SELECT ", 1)[1].split("FROM treatment_sessions", 1)[0]
    parcalar, derinlik, son = [], 0, 0
    for i, h in enumerate(liste):
        derinlik += {"(": 1, ")": -1}.get(h, 0)
        if h == "," and derinlik == 0:
            parcalar.append(liste[son:i])
            son = i + 1
    parcalar.append(liste[son:])
    return {re.search(r"(\w+)\s*$", p).group(1) for p in parcalar}


def _ornek_alanlari(kaynak: str) -> set[str]:
    govde = kaynak.split("interface BitenSeans {", 1)[1].split("\n}", 1)[0]
    return set(re.findall(r"^\s+(\w+)\??:", govde, re.M))


def _okunanlar(kaynaklar: list[str], alanlar: set[str]) -> set[str]:
    return {a for a in alanlar if any(re.search(rf"\.{a}\b", k) for k in kaynaklar)}


def test_KRITIK_ornek_kaydin_her_alani_gercek_ucta_var():
    uc = _uc_alanlari(UC.read_text(encoding="utf-8"))
    ornek = _ornek_alanlari(DEPO.read_text(encoding="utf-8"))
    assert len(uc) > 20 and len(ornek) > 10, (len(uc), len(ornek))  # tarayıcılar çalışıyor
    assert ornek - uc == set(), "tanıtımın örnek seans kaydında gerçek ucun DÖNDÜRMEDİĞİ alan"


def test_KRITIK_ekranin_okudugu_her_alan_ornek_kayitta_ya_da_bilerek_yok():
    uc = _uc_alanlari(UC.read_text(encoding="utf-8"))
    ornek = _ornek_alanlari(DEPO.read_text(encoding="utf-8"))
    okunan = _okunanlar([(ARAYUZ / y).read_text(encoding="utf-8") for y in OKUYANLAR], uc)
    assert {"id", "session_date", "session_status"} <= okunan, okunan  # tarayıcı çalışıyor
    assert okunan - ornek == set(BILEREK_YOK), (
        "ekranın okuduğu alan tanıtımın örnek kaydında eksik (ya da BILEREK_YOK bayat)"
    )


def test_tarayicilar_kendi_ornekleri():
    kaynak = (
        "def get_session_history(x): SELECT ts.id, ts.a_b as cd,\n COALESCE(NULLIF(ts.gizli, ''), pt.x) as e\n"
        "FROM treatment_sessions ts WHERE f(ts.suzgec) = ? AND ts.sonra < ?"
    )
    assert _uc_alanlari(kaynak) == {"id", "cd", "e"}
    assert _ornek_alanlari("interface BitenSeans {\n  id: number;\n  ad?: string;\n}\nconst x = { yok: 1 }") == {
        "id",
        "ad",
    }
    assert _okunanlar(["s.ad; t.adi", "x?.cd"], {"ad", "cd", "adi_yok"}) == {"ad", "cd"}
