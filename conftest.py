# Author: mertaygn, cglrgrkn
"""Bütün test köklerinin conftest'i: ortak eklentiyi (yalıtım + fikstürler) yükler. Kural buraya değil eklentiye yazılır.

pytest `pytest_plugins`'i yalnız KÖK conftest'te kabul eder; bu dosya bu yüzden depo kökünde. `pemf_testkit` yolu
pyproject `pythonpath`inden gelir (conftest'ten ÖNCE uygulanır). Kapı: tools/ci/tests/test_C7_testkit_root_isolation.py
"""

import pytest

# Paketteki `assert`ler test dosyasındaki gibi ayrıntılı kırılsın (eklenti ve aparatlar içe aktarılmadan ÖNCE).
pytest.register_assert_rewrite("pemf_testkit")

pytest_plugins = ["pemf_testkit.plugin"]
