# -*- coding: utf-8 -*-
"""Y312 (sahip 20-11: "tam testlerde süreler kısalsın" · "xdist kur") — pytest-xdist `--dist loadgroup` altında İŞARETSİZ testler kendi
DOSYALARININ biriminde (`loadfile` gibi), `xdist_group("seri")` işaretliler farklı dosyalarda olsalar da TEK işçide koşar.

Neden: xdist'in `loadgroup` zamanlayıcısı işaretsiz testi TEK BAŞINA birim yapar (`load` gibi; 3.8 `scheduler/loadgroup._split_scope`)
→ bir dosyanın testleri işçilere bölünür. Süit dosya içi sıraya göre yazılmıştır (modül fikstürleri, iki kollu meta kapılar: 1. kol
kirletir, 2. kol temiz görmeli). İşaretsiz teste `xdist_group` vermek de çözüm DEĞİL: xdist işaretli testin düğüm kimliğine `@grup`
soneki ekler ve düğüm kimliğine bakan kapılar (OA24, C2_3_5) bozulur (PX'te ölçüldü). Bu yüzden düğüm kimliğine DOKUNULMAZ; yalnız
zamanlayıcının birim seçimi değişir: denetleyicide `pytest_xdist_make_scheduler` (tools/testkit/src/pemf_testkit/plugin.py) bu zamanlayıcıyı döndürür.
Seri koşuda ve başka dağıtım kiplerinde HİÇBİR şey yapmaz (None → xdist varsayılanı). Kapı: tools/ci/tests/test_xdist_dosya_grubu_Y312.py
"""

from __future__ import annotations

import json
from pathlib import Path

from pemf_testkit import kok

SERI = "seri"
#: CY2 (istem 70; koordinatör 01-12): GERÇEK model ağırlığı yükleyen test dosyaları TEK zamanlama birimi → ağırlıkları yalnız BİR işçi
#: yükler. GitHub koşucusu 16 GB: iki işçi gerçek-model testlerini aynı anda koşunca sayfalama (run 46524565199: CPN XAI 41 sn → 971 sn,
#: Scratch 56 sn → 600 sn sınırı). Düğüm kimliği DEĞİŞMEZ (yalnız zamanlayıcının birimi). Liste: `golden.eser` geçitli her dosya + Scratch
#: gerçek-model dosyası (tamlık kapısı tools/ci/tests/test_CY2_gercek_model_TEK_iscide.py — yeni gerçek-model testi eklenince buraya).
GERCEK_MODEL = "gercek_model"
GERCEK_MODEL_DOSYALARI = frozenset(
    {
        "backend/ai/tests/test_D3I_pt_coz_PT_ikizi_butunluk_denetimli.py",
        "backend/ai/tests/test_ai_golden_values.py",
        "backend/ai/tests/test_ai_hub_fantom_petri_v2v3_YANIT_ve_PARITE_AI2_C3.py",
        "backend/ai/tests/test_numbered_image_findings.py",
        "backend/ai/tests/test_ai_pro_arastirma_gercek_pipeline.py",
        "tools/ci/tests/test_atlama_ZORUNLU_kipte_DUSER_D5.py",
        "backend/ai/tests/test_cat_disease_xai.py",
        "backend/server/tests/test_ckd_min_input.py",
        "backend/ai/tests/test_ckd_xai.py",
        "backend/ai/tests/test_ckd_xai_ESZAMANLI_istekte_DETERMINISTIK_IG5_30.py",
        "backend/ai/tests/test_fantom_cv_v3_KAHIN_ve_SERTLESTIRME_AI2_C1.py",
        "backend/ai/tests/test_gercek_model_testleri_MODELS_DIR_gorur_AII_3_13.py",
        "backend/ai/tests/test_golden_BOZUK_eser_ATLANMAZ_4A38.py",
        "backend/ai/tests/test_gradient_xai_ses_termal.py",
        "backend/ai/tests/test_petri_cv_v2_KAHIN_MAKULLIK_ONNX_AI2_C1.py",
        "backend/ai/tests/test_petri_v2_KIRPIK_plaka_PEMF_kapisi_AII_1_1.py",
        "backend/ai/tests/test_renal_xai.py",
        "backend/ai/tests/test_scratch_gercek_model.py",
        "backend/ai/tests/test_xai_ckd_EGITIM_arka_plani_AI1_X4.py",
        "backend/ai/tests/test_xai_faz2_kuyruk.py",
        "backend/ai/tests/test_xai_hucre_SKOR_hedefli_cam_AI1_X5.py",
        "backend/ai/tests/test_xai_ses_BOS_harita_AI1_X7.py",
        "backend/ai/tests/test_xai_termal_HEDEF_tahminle_uyusur_AI1_X1.py",
        "backend/ai/tests/test_xai_termal_hedef_iddiasi_SINIF_DUYARSIZ_yontemde_AII_3_1.py",
        "backend/ai/tests/test_xai_termal_hedefsiz_karar_SINIRDA_AII_3_2.py",
        "backend/ai/tests/test_xai_yolo_TESPIT_hedefli_cam_AI1_X2_X3.py",
        "backend/ai/tests/test_xai_yolo_cam_ESIK_canli_tespitle_ayni_AII_3_4.py",
        # DS-19: ağırlık yüklemez; model yükleyen işçiyle aynı anda koşunca CI koşucusunda dakikalarca duraklıyordu (R5, 26-12) → aynı sırada.
        "backend/server/tests/test_ses_xai_hatasi_ACIKLAMA_URETILEMEDI_AII_3_7.py",
    }
)

#: DS-20 (R4-E.1): gerçek saatle ölçen testler — öteki BÜTÜN işçiler bitince tek başına koşar (dolu koşucuda ürün doğruyken kırmızı veriyordu).
TEK_BASINA = "tek_basina"


def kapsam(nodeid: str) -> str:
    """Zamanlama birimi: `xdist_group` işaretli test → grup adı (xdist'in `@grup` soneki), gerçek-model dosyası → `gercek_model`
    (CY2), işaretsiz → dosya yolu."""
    if nodeid.rfind("@") > nodeid.rfind("]"):  # parametre kimliğindeki '@' grup soneki sayılmaz (xdist ile aynı ölçüt)
        return nodeid.split("@")[-1]
    dosya = nodeid.split("::", 1)[0]
    return GERCEK_MODEL if dosya.replace("\\", "/") in GERCEK_MODEL_DOSYALARI else dosya


#: CH3 (istem 99 · Y438): parça içi birim SIRASI için dosya süre tablosu (tools/ci/ci_parca.py ile ORTAK) ve tabloda olmayan dosyanın süresi
SURE_TABLOSU = kok() / "tools" / "ci" / "ci_parca_sureleri.json"
VARSAYILAN_SN = 1.0


def sure_tablosu(yol: Path = SURE_TABLOSU) -> dict[str, float]:
    """Dosya → sn. Okunamazsa boş (her birim VARSAYILAN_SN → sıra xdist'inki kalır; koşu düşmez)."""
    try:
        return {k: float(v) for k, v in json.loads(yol.read_text(encoding="utf-8"))["dosyalar"].items()}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}


def birim_sirasi(workqueue, sureler: dict[str, float]) -> list[str]:
    """Birimler tahmini süreye göre AZALAN (LPT); eşitlikte mevcut sıra (kararlı sıralama). Birim süresi = içerdiği dosyaların süresi.
    Tablo boşsa (okunamadı) sıra AYNEN (xdist'inki)."""
    if not sureler:
        return list(workqueue)

    def agirlik(dugumler) -> float:
        return sum(sureler.get(d, VARSAYILAN_SN) for d in {n.split("::", 1)[0].replace("\\", "/") for n in dugumler})

    return sorted(workqueue, key=lambda birim: -agirlik(workqueue[birim]))


def zamanlayici(config, log):
    """`--dist loadgroup` ise dosya birimli grup zamanlayıcısı; değilse None (xdist kendi varsayılanını seçer)."""
    if config.getvalue("dist") != "loadgroup":
        return None
    from xdist.scheduler import LoadGroupScheduling

    class DosyaGrubuZamanlayici(LoadGroupScheduling):
        #: CH3: xdist 3.8 birimleri TEST SAYISINA göre dizer (`loadscopereorder`) → 3–4 testlik 180–265 sn'lik dosya sona kalıp tek
        #: işçide kuyruk yapıyordu (47605079598 parça 5: işçiler 808 / 713 sn). İlk atamadan önce iş kuyruğu süre tablosuna göre
        #: azalan sıraya alınır (benzetim, aynı koşu: en yüklü işçi 769 → 696 sn). Birimler ve düğüm kimlikleri DEĞİŞMEZ.
        _sirali = False

        def _split_scope(self, nodeid: str) -> str:
            return kapsam(nodeid)

        def _yalniz_tek_basina_kaldi(self) -> bool:
            return bool(self.workqueue) and set(self.workqueue) == {TEK_BASINA}

        def _tek_basina_ver(self, node) -> None:
            """DS-20: bir işçi kalana dek işçiler kapatılır (elindeki testleri bitirirler); birim ancak hepsi bitince kalan işçiye verilir."""
            acik = [n for n in self.nodes if not n.shutting_down]
            if len(acik) > 1 and node in acik:
                node.shutdown()
                acik.remove(node)
            if len(acik) == 1 and not any(
                self._pending_of(self.assigned_work[n]) for n in self.nodes if n is not acik[0]
            ):
                super()._assign_work_unit(acik[0])

        def _reschedule(self, node) -> None:
            if self._yalniz_tek_basina_kaldi():
                self._tek_basina_ver(node)
            else:
                super()._reschedule(node)

        def _assign_work_unit(self, node) -> None:
            if not self._sirali:
                self._sirali = True
                for birim in reversed(birim_sirasi(self.workqueue, sure_tablosu())):
                    self.workqueue.move_to_end(birim, last=False)
            if TEK_BASINA in self.workqueue:  # her seferinde: çöken işçinin işi kuyruğun SONUNA geri eklenir
                self.workqueue.move_to_end(TEK_BASINA)
            # İlk dağıtımda (işçi sayısı ≥ birim sayısı) sıra tek başına koşacak birime gelirse verilmez; `_reschedule` sırası gelince verir.
            if not self._yalniz_tek_basina_kaldi():
                super()._assign_work_unit(node)

    return DosyaGrubuZamanlayici(config, log)
