# Author: mertaygn, cglrgrkn
"""Bütün test köklerinin conftest'i: ortak eklentiyi (yalıtım + fikstürler) yükler. Kural buraya değil eklentiye yazılır.

pytest `pytest_plugins`'i yalnız KÖK conftest'te kabul eder; bu dosya bu yüzden depo kökünde. `pemf_testkit` yolu
pyproject `pythonpath`inden gelir (conftest'ten ÖNCE uygulanır). Kapı: tools/ci/tests/test_C7_testkit_root_isolation.py
"""

import pytest
from _pytest.assertion import rewrite

# `enable_assertion_pass_hook` (pyproject.toml) derlenmiş test dosyasını değiştirir ama pytest önbelleği bunu ayırt etmez: eski `.pyc` kullanılırsa
# iddialar sayılmaz, bütün testler «hiçbir şey ölçmedi» diye düşerdi. Ayrı ad → eski önbellek okunmaz.
rewrite.PYC_TAIL = "-olcum" + rewrite.PYC_TAIL

# Paketteki `assert`ler test dosyasındaki gibi ayrıntılı kırılsın (eklenti ve aparatlar içe aktarılmadan ÖNCE).
pytest.register_assert_rewrite("pemf_testkit")

pytest_plugins = ["pemf_testkit.plugin"]
