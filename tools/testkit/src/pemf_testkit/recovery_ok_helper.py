# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GY-B2 (Y337 · istem 61 5b) — `POST /api/system/recovery-ack` artık "Kaydettim" BEYANI değil: sunucunun sorduğu grubun (5 karakter)
doğru yazılmasını ister (`GET /api/system/recovery-challenge`). Onay adımı olan testler bu tek yardımcıyla onaylar (soru → cihazın
`KURTARMA-KODU.txt`indeki koddan doğru grup → onay); davranışları (işaret, durum ucu, DB hatası) AYNEN ölçülür."""

from __future__ import annotations


def dogrulayarak_onayla(istemci):
    """Soru al → doğru grubu yaz → onay yanıtı (çağıran durum kodunu / gövdeyi ölçer)."""
    from pemf_backend.api.system_router import _kurtarma_kodu_oku

    s = istemci.get("/api/system/recovery-challenge")
    assert s.status_code == 200, f"aparat: doğrulama sorusu alınamadı ({s.status_code}): {s.text}"
    grup = s.json()["grup"]
    kod = _kurtarma_kodu_oku()
    assert kod, "aparat: cihazın KURTARMA-KODU.txt'inde kod yok"
    return istemci.post("/api/system/recovery-ack", json={"grup": grup, "deger": kod.split("-")[grup - 1]})
