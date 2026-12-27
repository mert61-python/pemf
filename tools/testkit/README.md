# tools/testkit/ — `pemf_testkit`: testlerin ortak aygıtı

Test dosyaları birden çok kökte yaşayabilir; hepsinin paylaştığı kod burada, tek pakette durur. Ürün paketine GİRMEZ (yalnız test).

| Parça | Ne |
|---|---|
| `src/pemf_testkit/__init__.py` | `kok()` (depo kökü — işaret dosyalarından; bulamazsa DÜŞER) · `suit_agaci()` (bütün test kökleri + bu paket: ağacı tarayan kapılar bunu kullanır) · `cocuk_yollari()` (ayrı süreç için `sys.path` başı) · `TESTKIT_YOLU`, `PLUGIN_YOLU` |
| `src/pemf_testkit/plugin.py` | pytest eklentisi: veri kökü / ağ / kasa / donanım yalıtımı + ortak fikstürler. Kök [`conftest.py`](../../conftest.py) yükler |
| `src/pemf_testkit/<yardımcı>.py` | aparatlar, soyucular, sahte sunucular (`capraz`, `i18n_yardimci`, `kayitci_donanim`, `firmware_host_aparat` …) |
| `src/pemf_testkit/gecici_depo.py` | gerçek depodan KOPUK geçici kök kurar (eksik eser / tek dosya kapıları) |
| `src/pemf_testkit/ortak/<konu>.py` | iki ya da daha çok test dosyasının paylaştığı fikstür / yardımcı / sabit |

## Kullanım
```python
from pemf_testkit import kok, capraz
from pemf_testkit.kayitci_donanim import gercek_hc
KOK = kok()
```
- Yol ayarı `pyproject.toml` `[tool.pytest.ini_options]` `pythonpath`'te; test dosyası `sys.path`'e dokunmaz.
- Ayrı süreç (`python -c …`, geçici betik) pytest ayarını görmez → kodun başına `sys.path[:0] = {cocuk_yollari()!r}` konur
  (gömülü Python `PYTHONPATH`'i yok sayar).
- `ortak/` modülünden içe aktarılan fikstür adı testte kullanılmıyor görünebilir (F401) — pytest onu addan bulur; SİLME.

Kapı: `tests/test_C7_testkit_kok_ve_yalitim.py` · İlgili: [tests/](../../tests/README.md) · [tools/](../README.md)
