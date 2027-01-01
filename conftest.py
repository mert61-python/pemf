# Author: mertaygn, cglrgrkn
"""Bütün test köklerinin conftest'i: ortak eklentiyi (yalıtım + fikstürler) yükler. Kural buraya değil eklentiye yazılır.

pytest `pytest_plugins`'i yalnız KÖK conftest'te kabul eder; bu dosya bu yüzden depo kökünde. `pemf_testkit` yolu
pyproject `pythonpath`inden gelir (conftest'ten ÖNCE uygulanır). Kapı: tools/ci/tests/test_C7_testkit_root_isolation.py
"""

import pytest

# Paketteki `assert`ler test dosyasındaki gibi ayrıntılı kırılsın (eklenti ve aparatlar içe aktarılmadan ÖNCE).
pytest.register_assert_rewrite("pemf_testkit")

from pemf_testkit import measured  # noqa: E402

measured.saymayi_ac()  # geçen iddialar sayılır; hiçbir şey ölçmeyen test yeşil kalmaz

pytest_plugins = ["pemf_testkit.plugin"]
