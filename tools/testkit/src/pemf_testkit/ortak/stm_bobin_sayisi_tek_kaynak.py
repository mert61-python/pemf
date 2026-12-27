# -*- coding: utf-8 -*-
"""`test_stm_bobin_sayisi_tek_kaynak` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re


def yorumsuz(kod: str) -> str:
    """C yorumlarını ve string/char literallerini BOŞLUKLA değiştirir (satır sayısı korunur).

    Neden gerekli: yorum içindeki `{500, 500, 500, 500, 500}` örneği kapıyı yanlış yere
    kilitler; string içindeki süslü parantez de eleman saymayı bozar.
    """
    out = []
    i, n, durum = 0, len(kod), "kod"
    while i < n:
        ch = kod[i]
        if durum == "kod":
            if kod[i : i + 2] == "//":
                durum = "satir"
                out.append("  ")
                i += 2
                continue
            if kod[i : i + 2] == "/*":
                durum = "blok"
                out.append("  ")
                i += 2
                continue
            if ch in '"' + chr(39):
                durum = "str" if ch == '"' else "chr"
                out.append(" ")
                i += 1
                continue
            out.append(ch)
        elif durum == "satir":
            out.append("\n" if ch == "\n" else " ")
            if ch == "\n":
                durum = "kod"
        elif durum == "blok":
            out.append("\n" if ch == "\n" else " ")
            if kod[i : i + 2] == "*/":
                out.append(" ")
                durum = "kod"
                i += 2
                continue
        else:  # str / chr
            if ch == chr(92):
                out.append("  ")
                i += 2
                continue
            kapanis = '"' if durum == "str" else chr(39)
            out.append("\n" if ch == "\n" else " ")
            if ch == kapanis:
                durum = "kod"
        i += 1
    return "".join(out)


def _kapanisi_bul(kod: str, acilis: int) -> int:
    """`kod[acilis] == '{'` varsayar; eşleşen '}' indeksini döndürür (-1 = eşleşme yok)."""
    derinlik = 0
    for j in range(acilis, len(kod)):
        if kod[j] == "{":
            derinlik += 1
        elif kod[j] == "}":
            derinlik -= 1
            if derinlik == 0:
                return j
    return -1


def ust_seviye_elemanlar(govde: str) -> list[str]:
    """`{a, b, {c, d}, e}` gövdesini ÜST SEVİYE virgüllerden ayırır (iç içe süslüyü sayar)."""
    parcalar, derinlik, son = [], 0, 0
    for i, ch in enumerate(govde):
        if ch in "{[(":
            derinlik += 1
        elif ch in "}])":
            derinlik -= 1
        elif ch == "," and derinlik == 0:
            parcalar.append(govde[son:i])
            son = i + 1
    parcalar.append(govde[son:])
    return [p.strip() for p in parcalar if p.strip() != ""]


#: `<tip> <ad>[NUM_COILS] = {` biçimindeki dosya-kapsamlı dizi tanımları.
#: ⚠️ D5.50 (B-10.160): tip eskiden yalnız `u?intN_t|float|char` idi → YAPI tipli `PEMF_CoilGPIO_t coil_gpio[NUM_COILS]` (bobin pin
#: haritası) kapı dışındaydı: 7. bobinin girdisi silinse C onu SIFIRLA doldurur (portA = NULL → ISR NULL'a yazar), derleyici uyarmaz,
#: kapı YEŞİL kalıyordu (ölçüldü). Artık HER tip (typedef'li yapılar dahil).
DIZI_TANIMI = re.compile(
    r"\b(?:static\s+)?(?:volatile\s+)?(?:const\s+)?(?:static\s+)?(?:volatile\s+)?(?:struct\s+)?"
    r"([A-Za-z_]\w*)\s+(\w+)\s*\[\s*NUM_COILS\s*\]\s*=\s*\{"
)


def num_coils(kod: str) -> int:
    m = re.search(r"#define\s+NUM_COILS\s+(\d+)", kod)
    assert m, "NUM_COILS #define bulunamadi -> kapi BAYAT"
    return int(m.group(1))


def ihlaller(kaynak: str) -> list[tuple[str, int, str]]:
    """NUM_COILS uzunluklu ama eleman sayısı NUM_COILS'e EŞİT OLMAYAN initializer'lar.

    `{0}` MEŞRUDUR: C kalan elemanları sıfırlar ve sayı bilgisi taşımaz → sürüklenemez.
    """
    kod = yorumsuz(kaynak)
    n = num_coils(kod)
    bulunan: list[tuple[str, int, str]] = []
    for m in DIZI_TANIMI.finditer(kod):
        acilis = kod.index("{", m.end() - 1)
        kapanis = _kapanisi_bul(kod, acilis)
        assert kapanis > acilis, f"{m.group(2)} initializer'i ayristirilamadi"
        elemanlar = ust_seviye_elemanlar(kod[acilis + 1 : kapanis])
        if len(elemanlar) == 1 and elemanlar[0] == "0":
            continue  # {0} → tam sıfırlama, sayıdan bağımsız
        if len(elemanlar) != n:
            satir = kod[:acilis].count("\n") + 1
            bulunan.append((m.group(2), satir, f"{len(elemanlar)} eleman / NUM_COILS={n}"))
    return bulunan
