# Author: mertaygn, cglrgrkn
"""Kırılgan test kalıbı depoya girince `tools/ci/robust_tests_gate.py` KIRMIZI ve ne yapılacağını söyler; taban yalnız küçülür (Y847)."""

import json
import subprocess

import pytest

from tools.ci import ci_quick_set
from tools.ci import robust_tests_gate as kapi

P, TS, RS = "backend/server/tests/test_x.py", "frontend/ui/src/__tests__/x.test.ts", "launcher/core/tests/x.rs"


def test_KRITIK_depo_tabani_tutuyor(capsys):
    assert kapi.main([]) == 0, capsys.readouterr().out
    assert "yeni kırılgan kalıp yok" in capsys.readouterr().out


@pytest.mark.parametrize(
    "yol, satir, kural",
    [
        (P, "time.sleep(0.5)", "sabit-bekleme"),
        (P, "assert time.monotonic() - t0 < 3", "sure-siniri"),
        (P, "assert sure <= 1.5", "sure-siniri"),
        (P, "subprocess.run(['x'], text=True)", "kodlama"),
        (P, "p.read_text()", "kodlama"),
        (P, "open(p)", "kodlama"),
        (P, "random.randint(1, 5)", "rastgele"),
        (P, "np.random.default_rng()", "rastgele"),
        (P, "s.bind(('127.0.0.1', 5100))", "sabit-port"),
        (P, "Path.home()", "kullanici-yolu"),
        (P, "def test_a():\n    os.environ['A'] = '1'", "ortam"),
        (P, "importlib.reload(m)", "modul-hali"),
        (P, "sys.modules['m'] = None", "modul-hali"),
        (P, "def test_a():\n    a = date.today()\n    b = datetime.now()", "gercek-gun"),
        (
            P,
            "assert 'x' in (kok() / 'a' / 'b.py').read_text(encoding='utf-8')",
            "kaynak-metni",
        ),  # sağlam: kaynak-metni — dizge, okuma değil
        (TS, "const g = new Date();", "gercek-gun"),
        (TS, "await new Promise((r) => setTimeout(r, 250));", "sabit-bekleme"),
        (TS, "process.env.TZ = 'UTC';", "ortam"),
        (TS, "expect(x).toBe(n.toLocaleString());", "bicim-dili"),
        (TS, "expect(performance.now() - t0).toBeLessThan(50);", "sure-siniri"),
        (TS, "const s = readFileSync('src/a.tsx', 'utf8');", "kaynak-metni"),
        (RS, "std::thread::sleep(d);", "sabit-bekleme"),
        (RS, "assert!(t0.elapsed() < d);", "sure-siniri"),
    ],
)
def test_KRITIK_kalip_BULUNUR_nedeni_yazilinca_sayilmaz(yol, satir, kural):
    yorum = "#" if yol.endswith(".py") else "//"
    assert [k for k, _ in kapi.bulgular(yol, satir)] == [kural]
    no = kapi.bulgular(yol, satir)[0][1]
    satirlar = satir.split("\n")
    satirlar[no - 1] += f"  {yorum} sağlam: {kural} — söz süredir, ölçülen budur"
    assert kapi.bulgular(yol, "\n".join(satirlar)) == []
    satirlar[no - 1] = satir.split("\n")[no - 1] + f"  {yorum} sağlam: {kural} —"
    assert [k for k, _ in kapi.bulgular(yol, "\n".join(satirlar))] == [kural], "nedensiz izin geçmez"


@pytest.mark.parametrize(
    "yol, kaynak",
    [
        (P, "time.sleep(0.01)"),
        (P, "assert adet < 3"),
        (P, "subprocess.run(['x'], text=True, encoding='utf-8')"),
        (P, "open(p, 'rb')"),
        (P, "fitz().open(p)"),  # başka nesnenin `open`ı
        (P, "random.Random(7).random()"),
        (P, "s.bind(('127.0.0.1', 0))"),
        (P, "os.environ['A'] = '1'"),  # modül düzeyi: toplama öncesi yalıtım
        (P, "def test_a():\n    gun = date.today()"),
        (P, "json.loads((kok() / 'a.json').read_text(encoding='utf-8'))"),
        (P, "assert (tmp_path / 'b.py').read_text(encoding='utf-8') == 'x'"),
        (TS, "jest.setSystemTime(gun);\nconst g = new Date();"),
        (TS, "// const g = new Date();"),
        (TS, "setTimeout(r, 5);"),
        (TS, "if (process.env.TZ === 'UTC') f();"),
        (TS, "n.toLocaleString('tr-TR');"),
    ],
)
def test_KARSIT_saglam_yazim_sayilmaz(yol, kaynak):
    assert kapi.bulgular(yol, kaynak) == []


@pytest.fixture
def depo(tmp_path):
    def yaz(**dosyalar):
        for ad, icerik in dosyalar.items():
            d = tmp_path / "backend" / "tests" / f"test_{ad}.py"
            d.parent.mkdir(parents=True, exist_ok=True)
            d.write_text(icerik, encoding="utf-8")

    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True, timeout=60)
    yaz(a="time.sleep(1)\ntime.sleep(2)\n", b="x = 1\n")
    taban = tmp_path / "taban.json"
    assert kapi.main(["--yaz"], tmp_path, taban, 1) == 0
    return tmp_path, taban, yaz


def test_KRITIK_yeni_kalip_kirmizi_ve_ne_yapilacagini_soyler(depo, capsys):
    kok, taban, yaz = depo
    yaz(b="time.sleep(3)\n")
    assert kapi.main([], kok, taban, 1) == 1
    cikti = capsys.readouterr().out
    assert (
        "backend/tests/test_b.py:1 · sabit-bekleme (0 → 1" in cikti
        and "Olayı bekleyin" in cikti
        and "nedeni yazın" in cikti
    )
    assert kapi.main(["--yaz"], kok, taban, 1) == 1 and "test_b" not in taban.read_text(encoding="utf-8"), (
        "taban büyüdü"
    )


def test_KRITIK_azalan_kalip_tabana_yazilir_geri_gelemez_dosya_tasinabilir(depo, capsys):
    kok, taban, yaz = depo
    yaz(a="time.sleep(1)\n")
    assert kapi.main([], kok, taban, 1) == 1 and "--yaz" in capsys.readouterr().out
    assert kapi.main(["--yaz"], kok, taban, 1) == 0 and kapi.main([], kok, taban, 1) == 0
    yaz(a="time.sleep(1)\ntime.sleep(2)\n")
    assert kapi.main([], kok, taban, 1) == 1
    yaz(a="x = 1\n", tasinan="time.sleep(1)\n")
    assert kapi.main(["--yaz"], kok, taban, 1) == 0
    assert json.loads(taban.read_text(encoding="utf-8"))["sabit-bekleme"] == {"backend/tests/test_tasinan.py": 1}


def test_KRITIK_az_dosya_ya_da_git_yoksa_yesil_SAYILMAZ(depo, tmp_path_factory, capsys):
    kok, taban, _ = depo
    assert kapi.main([], kok, taban, 50) == 2
    assert kapi.main([], tmp_path_factory.mktemp("git_yok"), taban, 1) == 2
    assert capsys.readouterr().out.count("[HATA]") == 2


def test_her_hizli_kumede_kosar():
    assert "tools/ci/tests/test_robust_tests_gate.py" in ci_quick_set.SABIT
