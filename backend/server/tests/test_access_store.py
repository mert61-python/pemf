# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — erişim bilgisinin bu bilgisayardaki mühürlü kopyası (`security/access_store.py`).

Ölçülen: kimlik yalnız doğrulanmış belirteçten çıkar, istek ağ beklemez, internetsiz kişi kendi mühürlü hakkıyla çalışır; saat, mühür ve imzalı
dosya kararsızlıklarının her biri (MODUL-KILIDI §5.2) iki yönde. En alt katlar sahte: `requests.post`, `_now`, iş parçacığı başlatma."""

import base64
import json
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
import requests
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pemf_backend.api import auth_router
from pemf_backend.security import access_store as st
from pemf_backend.security import module_gate as mg
from pemf_backend.security import secrets_manager, token
from pemf_backend.security.access_catalog import MODULES
from starlette.requests import Request

from pemf_testkit.access_lock import access
from pemf_testkit.jwt_test_key import es256_imzala, imzali_jwt

_START = datetime(2027, 1, 15, 9, 0, tzinfo=timezone.utc)
_MAIL = "vet@ornek.test"


def bearer(sub="u-1", **claims) -> str:
    return imzali_jwt({"sub": sub, "email": _MAIL, **claims})


def request(token_="", host="127.0.0.1") -> Request:
    headers = [(b"authorization", f"Bearer {token_}".encode())] if token_ else []
    return Request({"type": "http", "method": "POST", "path": "/x", "headers": headers, "client": (host, 5000)})


@pytest.fixture
def world(monkeypatch, temp_app_data):
    """Bir bilgisayar: saati, interneti ve veri tabanının yanıtı elde; `restart()` programı kapatıp açar."""
    w = SimpleNamespace(now=_START, online=True, calls=[], answer=access(), monotonic=1000.0, date=True, background=[])

    def _post(url, **kw):
        w.calls.append((url, kw))
        if not w.online:
            raise requests.ConnectionError("internet yok")
        sent = w.now.strftime("%a, %d %b %Y %H:%M:%S GMT")
        return SimpleNamespace(
            raise_for_status=lambda: None, json=lambda: w.answer, headers={"Date": sent} if w.date else {}
        )

    class _Thread:
        def __init__(self, target, args, name, daemon):
            assert daemon and name == "access-refresh"
            self.start = lambda: w.background.append(args[0]) or target(*args)

    monkeypatch.setattr(requests, "post", _post)
    monkeypatch.setattr(st, "_now", lambda: w.now)
    monkeypatch.setattr(st, "time", SimpleNamespace(monotonic=lambda: w.monotonic))
    monkeypatch.setattr(st, "threading", SimpleNamespace(Thread=_Thread))
    monkeypatch.setattr(auth_router, "_desktop_session", {})
    real_secret = secrets_manager.get_secret
    project = {"supabase_url": "https://proje.example/", "supabase_anon_key": " anon "}
    monkeypatch.setattr(secrets_manager, "get_secret", lambda n, *a, **k: project.get(n) or real_secret(n, *a, **k))

    def restart(days=0):
        w.now += timedelta(days=days)
        monkeypatch.setattr(st, "_records", None)
        monkeypatch.setattr(st, "_tried", {})
        monkeypatch.setattr(st, "_fresh", {})
        monkeypatch.setattr(st, "_RUN", f"{st._RUN}+")
        token._jwks_onbellek.update(anahtarlar={}, zaman=None, son_zorla=None, ham=None)

    def offline():
        w.online = False

        def _no_keys():
            raise OSError("internet yok")

        monkeypatch.setattr(token, "_jwks_getir", _no_keys)

    w.restart, w.offline = restart, offline
    w.folder = temp_app_data / "access"
    restart()
    return w


def modules(who) -> dict:
    return {m: d and d.reason for m in MODULES if (d := mg.decide(who, module=m)) or True}


# ── okuma ve yenileme ──
def test_refresh_reads_with_the_persons_own_session_and_seals_it(world):
    world.answer = access({"yara": "none"})
    who = bearer()
    assert st.refresh(who) is True
    ((url, call),) = world.calls
    assert url == "https://proje.example/rest/v1/rpc/my_access" and call["json"] == {}
    assert call["headers"] == {"apikey": "anon", "Authorization": f"Bearer {who}", "Content-Type": "application/json"}
    assert call["timeout"] == token._SUPABASE_TIMEOUT
    files = sorted(p.name for p in world.folder.iterdir())
    person = token.kimlik_ozeti("u-1")
    assert files == sorted(f"{n}{s}" for n in (person, "device") for s in (".seal", ".copy"))
    raw = b"".join(p.read_bytes() for p in world.folder.iterdir())
    assert _MAIL.encode() not in raw and b"yara" not in raw and b"Mavi" not in raw
    seen = st.snapshot(request(who))
    assert (seen.signed_in, seen.source, seen.as_of, seen.person) == (
        True,
        "online",
        "2027-01-15T09:00:00+00:00",
        person,
    )
    assert modules(seen) == {**dict.fromkeys(MODULES), "yara": "clinic_not_licensed"}


def test_request_reads_the_local_copy_and_never_waits_for_the_network(world, monkeypatch):
    """İstek yalnız iş parçacığı BAŞLATIR; ağ sonucu o isteği etkilemez."""
    started = []
    monkeypatch.setattr(st.threading, "Thread", lambda **k: SimpleNamespace(start=lambda: started.append(k)))
    first = st.snapshot(request(bearer()))
    assert world.calls == [] and first.access is None and len(started) == 1


def test_first_start_without_internet_does_not_say_sign_in(world):
    """Güncellemeden sonra hiç internete çıkmamış bilgisayar: imza doğrulanamaz ama kişi giriş yapmıştır; modül açılmaz, kayıt işi durmaz."""
    world.offline()
    who = st.snapshot(request(bearer(), host="192.168.1.9"))
    assert who.signed_in and who.access is None and who.person == ""
    assert mg.decide(who, module="yara").reason == "unknown" and mg.decide(who, permission="patient.write") is None
    assert not st.snapshot(request(host="192.168.1.9")).signed_in


def test_background_refresh_is_hourly_and_retries_once_a_minute(world):
    who = bearer()
    st.snapshot(request(who))
    assert len(world.calls) == 1  # hesap ilk görüldü
    world.monotonic += 3599
    st.snapshot(request(who))
    assert len(world.calls) == 1
    world.monotonic += 1
    world.online = False
    st.snapshot(request(who))
    st.snapshot(request(who))
    assert len(world.calls) == 2  # düştü: aynı dakika yeniden denenmez
    world.monotonic += 60
    st.snapshot(request(who))
    assert len(world.calls) == 3


def test_denied_person_is_read_again_after_a_minute(world):
    who = bearer()
    st.snapshot(request(who))
    world.monotonic += 59
    st.recheck(request(who))
    assert len(world.calls) == 1
    world.monotonic += 1
    world.answer = access({"yara": "none"})
    st.recheck(request(who))
    assert len(world.calls) == 2 and modules(st.snapshot(request(who)))["yara"] == "clinic_not_licensed"
    st.recheck(request())  # belirteç yok: okunacak kimse yok
    assert len(world.calls) == 2


@pytest.mark.parametrize(
    "answer", [None, [], {"user_id": "u-1"}, {"user_id": "başkası", "modules": []}, {"user_id": "u-1", "modules": None}]
)
def test_strange_answer_keeps_what_we_have(world, answer):
    who = bearer()
    assert st.refresh(who) is True
    world.answer = answer
    assert st.refresh(who) is False
    assert modules(st.snapshot(request(who))) == dict.fromkeys(MODULES)


def test_server_without_a_date_uses_our_clock(world):
    world.date = False
    st.refresh(bearer())
    assert st.snapshot(request(bearer())).as_of.startswith("2027-01-15")


# ── kimlik ──
def test_made_up_token_opens_nothing_and_writes_nothing(world):
    st.refresh(bearer())
    other = ec.generate_private_key(ec.SECP256R1())
    claims = {"sub": "u-1", "email": _MAIL, "exp": int(time.time()) + 3600}
    for fake in ("uydurma", "a.b.c", es256_imzala(claims, anahtar=other), es256_imzala(claims, baslik={"alg": "none"})):
        assert st.refresh(fake) is False
        who = st.snapshot(request(fake, host="192.168.1.9"))
        assert not who.signed_in and who.access is None and who.person == ""
    assert len(world.calls) == 1


def test_made_up_tokens_do_not_hammer_the_network(world):
    for i in range(20):
        st.snapshot(request(f"uydurma{i}"))
    assert len(world.background) == 1  # hepsi tek kişi sayılır


def test_expired_token_still_says_who_you_are_but_cannot_refresh(world):
    """İnternetsiz klinikte belirteç yenilenemez: süresi geçmişle mühürlü hak okunur, veri tabanından yeni hak alınmaz."""
    world.answer = access({"yara": "none"})
    st.refresh(bearer())
    old = bearer(exp=int(time.time()) - 86400 * 40)
    world.offline()
    world.restart()
    who = st.snapshot(request(old, host="192.168.1.9"))
    assert who.signed_in and modules(who)["yara"] == "clinic_not_licensed" and modules(who)["bobrek"] is None
    assert st.refresh(old) is False


def test_each_person_has_an_own_record(world):
    st.refresh(bearer("u-1"))
    world.answer = access({"yara": "none"}, user_id="u-2")
    st.refresh(bearer("u-2", email="iki@ornek.test"))
    assert modules(st.snapshot(request(bearer("u-1"))))["yara"] is None
    assert modules(st.snapshot(request(bearer("u-2"))))["yara"] == "clinic_not_licensed"


def test_offline_login_on_this_computer_uses_the_own_sealed_right(world):
    """Y57: internetsiz girişin belirteci yoktur; hesabı başlatıcı devretmiştir. Yalnız bu bilgisayarın ekranı için."""
    world.answer = access({"yara": "none"})
    st.refresh(bearer())
    world.offline()
    world.restart()
    auth_router._desktop_session.update(email=" VET@ornek.test ", cevrimdisi=True)
    who = st.snapshot(request())
    assert who.signed_in and modules(who)["yara"] == "clinic_not_licensed" and modules(who)["bobrek"] is None
    assert not st.snapshot(request(host="192.168.1.9")).signed_in  # telefon bilgisayarın hesabını kullanamaz
    auth_router._desktop_session.update(email="yeni@ornek.test")
    unknown = st.snapshot(request())
    assert unknown.signed_in and unknown.access is None and modules(unknown)["yara"] == "unknown"
    auth_router._desktop_session.update(cevrimdisi=False)
    assert not st.snapshot(request()).signed_in  # internetli oturum belirtecini kendisi yollar


# ── genel düğme ──
def test_general_switch_off_in_the_database_reaches_people_who_never_signed_in(world):
    assert st.snapshot(request()).lock_off is False
    world.answer = access({"yara": "none"}, lock=False)
    st.refresh(bearer())
    assert st.snapshot(request()).lock_off and st.snapshot(request(bearer())).lock_off
    world.answer = access({"yara": "none"}, lock=True)
    st.refresh(bearer())
    assert not st.snapshot(request()).lock_off and not st.snapshot(request(bearer())).lock_off


# ── saat ──
def _expiring(world, days=10):
    world.answer = access({"yara": ("open", str((world.now + timedelta(days=days)).date()))}, grace_days=0)
    st.refresh(bearer())
    world.offline()


def _wound(world) -> str | None:
    return modules(st.snapshot(request(bearer())))["yara"]


def test_time_passes_and_the_right_ends(world):
    _expiring(world, days=5)
    world.restart(days=5)
    assert _wound(world) is None
    world.restart(days=1)
    assert _wound(world) == "expired"


def test_clock_set_back_does_not_extend_the_right(world):
    _expiring(world, days=5)
    world.restart(days=6)
    assert _wound(world) == "expired"
    world.restart(days=-300)
    assert _wound(world) == "expired"
    assert st.snapshot(request()).today == (_START + timedelta(days=6)).date()


def test_clock_jumping_ahead_does_not_close_until_the_next_start(world):
    _expiring(world, days=10)
    world.restart(days=400)
    assert [_wound(world), _wound(world)] == [None, None]
    world.restart(days=-400)  # saat düzeltildi: hiçbir iz kalmaz
    assert _wound(world) is None and st.snapshot(request()).today == _START.date()
    world.restart(days=400)
    assert _wound(world) is None
    world.restart(days=1)  # bilgisayar gerçekten uzun kapalı kalmış
    assert _wound(world) == "expired"


def test_second_jump_starts_over(world):
    _expiring(world, days=10)
    world.restart(days=100)
    assert _wound(world) is None
    world.restart(days=-50)  # hâlâ ileride ama ilk sıçramadan geride: yeni sıçrama sayılır
    assert _wound(world) is None
    world.restart()
    assert _wound(world) == "expired"


def test_small_step_ahead_is_an_ordinary_week(world):
    _expiring(world, days=5)
    world.restart(days=st.JUMP_DAYS)
    assert _wound(world) == "expired"


def test_online_answer_fixes_a_wrong_day(world):
    _expiring(world, days=5)
    world.restart(days=400)
    st.snapshot(request())
    world.restart(days=0)
    assert _wound(world) == "expired"
    world.online, world.now = True, _START
    token._jwks_getir = lambda: __import__("pemf_testkit.jwt_test_key", fromlist=["x"]).TEST_JWKS
    assert st.refresh(bearer()) is True
    assert _wound(world) is None and st.snapshot(request()).today == _START.date()


# ── mühür ──
def _files(world):
    return sorted(world.folder.glob(f"{token.kimlik_ozeti('u-1')}.*"))


def test_half_written_file_falls_back_to_its_copy(world):
    world.answer = access({"yara": "none"})
    st.refresh(bearer())
    world.offline()
    for name in (".seal", ".copy"):
        world.restart()
        (broken,) = [p for p in _files(world) if p.suffix == name]
        whole = broken.read_bytes()
        broken.write_bytes(whole[: len(whole) // 2])
        assert _wound(world) == "clinic_not_licensed"
        world.restart()
        broken.unlink()  # hiç yazılmamış / silinmiş kopya
        assert _wound(world) == "clinic_not_licensed"
        broken.write_bytes(whole)


def _write(world, change):
    for path in _files(world):
        change(path)


@pytest.mark.parametrize(
    "change",
    [
        lambda p: p.write_bytes(b"\xff\xfe bozuk"),
        lambda p: p.write_bytes(b"DPAPI:" + base64.b64encode(b"baska bilgisayarin muhru")),
        lambda p: p.unlink(),
        # Elle yazılmış, mühürsüz dosya: `_dec` öneksiz metni düz sayar, burada kabul edilmez.
        lambda p: p.write_text(json.dumps({"name": p.stem, "source": "online", "access": access()}), encoding="ascii"),
        # Bu bilgisayarda mühürlü ama başka kişinin kaydı.
        lambda p: p.write_bytes((p.parent / f"{token.kimlik_ozeti('u-2')}.seal").read_bytes()),
    ],
    ids=["okunamaz", "başka bilgisayar", "yok", "mühürsüz", "başka kişi"],
)
def test_unusable_seal_is_like_no_file(world, change, caplog):
    """Yanlış açmaz (hepsi açık yazan sahte dosya hiçbir şey açmaz), yanlış suçlamaz (neden "alınmamış" değil "bilinmiyor")."""
    world.answer = access(user_id="u-2")
    st.refresh(bearer("u-2", email="iki@ornek.test"))
    world.answer = access()
    st.refresh(bearer())
    world.offline()
    _write(world, change)
    world.restart()
    who = st.snapshot(request(bearer()))
    assert who.signed_in and who.access is None
    assert modules(who) == {m: None if m == "seans" else "unknown" for m in MODULES}


def test_unreadable_folder_raises_so_that_the_gate_stays_open(world, monkeypatch):
    st.refresh(bearer())
    world.restart()

    def _denied(self):
        raise PermissionError("erişim yok")

    monkeypatch.setattr(type(world.folder), "read_bytes", _denied)
    with pytest.raises(PermissionError):
        st.snapshot(request(bearer()))
    monkeypatch.undo()


def test_right_that_cannot_be_written_still_works_until_closed(world, monkeypatch, caplog):
    def _full(*a, **k):
        raise OSError("disk dolu")

    monkeypatch.setattr(st.os, "replace", _full)
    world.answer = access({"yara": "none"})
    assert st.refresh(bearer()) is True
    assert _wound(world) == "clinic_not_licensed" and "yazılamadı" in caplog.text


# ── imzalı dosya ──
@pytest.fixture
def signer(world, monkeypatch):
    key = Ed25519PrivateKey.generate()
    public = base64.b64encode(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode()
    monkeypatch.setattr(st, "PUBLIC_KEYS", {"k1": public})

    def _file(*, key_=key, **over) -> bytes:
        body = {
            "key": "k1",
            "id": "lisans-1",
            "issued": "2027-01-15",
            "machine": st.machine_code(),
            "access": access({"yara": "none"}),
        }
        signed = json.dumps({**body, **over}).encode()
        doc = {
            "v": 1,
            "body": base64.b64encode(signed).decode(),
            "signature": base64.b64encode(key_.sign(signed)).decode(),
        }
        return json.dumps(doc).encode()

    return _file


def _rejected(raw) -> str:
    with pytest.raises(st.FileRejected) as e:
        st.accept_file(raw)
    return e.value.args[0]


def test_no_public_key_ships_so_no_file_is_accepted(world):
    assert st.PUBLIC_KEYS == {} and _rejected(b"{}") == "no_key"


def test_signed_file_works_without_any_account(world, signer):
    world.offline()
    assert st.accept_file(signer()) == {"moved": False, "limit": None}
    world.restart()
    who = st.snapshot(request(host="192.168.1.9"))
    assert (who.signed_in, who.source, who.as_of) == (True, "file", "2027-01-15")
    assert modules(who)["yara"] == "clinic_not_licensed" and modules(who)["bobrek"] is None


def test_account_right_comes_before_the_file(world, signer):
    st.accept_file(signer())
    st.refresh(bearer())
    assert st.snapshot(request(bearer())).source == "online"
    assert st.snapshot(request(bearer("tanınmayan"))).source == "file"


def test_tampered_or_foreign_file_opens_nothing(world, signer):
    good = json.loads(signer())
    body = json.loads(base64.b64decode(good["body"]))
    body["access"] = access()
    changed = {**good, "body": base64.b64encode(json.dumps(body).encode()).decode()}
    assert _rejected(json.dumps(changed).encode()) == "bad_signature"
    assert _rejected(signer(key_=Ed25519PrivateKey.generate())) == "bad_signature"
    assert _rejected(signer(key="k9")) == "no_key"
    assert [_rejected(r) for r in (b"", b"[]", b'{"body": 1}', json.dumps({**good, "body": "*"}).encode())] == [
        "broken"
    ] * 4
    assert st.snapshot(request()).access is None and not list(world.folder.glob("file.*"))


def test_older_file_cannot_replace_a_newer_one(world, signer):
    st.accept_file(signer(issued="2027-02-01"))
    assert _rejected(signer(issued="2027-01-31")) == "older"
    assert st.accept_file(signer(issued="2027-02-01"))["moved"] is False


def test_file_of_another_computer_opens_for_thirty_days_once(world, signer):
    """Bilgisayar değişmiş olabilir: hemen kapanmaz; aynı dosyayı yeniden yüklemek süreyi uzatmaz."""
    world.offline()
    raw = signer(machine="BASKA")
    first = st.accept_file(raw)
    assert first == {"moved": True, "limit": "2027-02-14"}
    for _ in range(4):
        world.restart(days=7)
        assert st.snapshot(request()).source == "file"
        assert st.accept_file(raw) == first
    world.restart(days=2)
    assert st.snapshot(request()).source == "file"  # 30. gün
    world.restart(days=1)
    who = st.snapshot(request())
    assert (who.source, who.signed_in, who.access) == ("none", False, None)
    assert st.accept_file(signer(machine="BASKA", id="lisans-2"))["limit"] == "2027-03-17"  # yeni dosya yeni süre


def test_machine_code_is_stable_and_not_the_device_id(world):
    code = st.machine_code()
    assert code == st.machine_code() and len(code) == 16 and code == code.upper()
    assert code.lower() not in secrets_manager.get_secret("device_id").lower()


# ── giriş kancası ──
def test_desktop_login_reads_the_right_only_while_the_lock_is_on(world, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server

    path = "/api/auth/desktop-session"
    body = {"access_token": bearer(), "refresh_token": "r", "email": _MAIL}
    client = TestClient(api_server.app, client=("127.0.0.1", 5000))
    assert client.post(path, json=body).status_code == 200 and world.calls == [] and not world.folder.exists()
    monkeypatch.setattr(mg, "KIP", "uygula")
    assert client.post(path, json=body).status_code == 200 and len(world.calls) == 1


def test_denied_answer_is_an_http_error_with_a_header(world):
    error = mg.decide(st.snapshot(request()), module="yara").error()
    assert isinstance(error, HTTPException) and error.headers["X-PEMF-Neden"] == "sign_in_required"


# ── unutma: çıkış, şifre değişikliği, hesap silme (İNC SN-2) ──
def _names(world) -> set:
    return {p.name for p in world.folder.iterdir()} if world.folder.exists() else set()


def test_forgotten_person_leaves_no_file_and_only_that_person(world):
    other = bearer("u-2", email="baska@ornek.test")
    st.refresh(bearer())
    world.answer = access(user_id="u-2")
    st.refresh(other)
    st.forget(" VET@ornek.test ")
    left = token.kimlik_ozeti("u-2")
    assert _names(world) == {f"{n}{s}" for n in (left, "device") for s in (".seal", ".copy")}
    world.restart()
    world.offline()
    assert modules(st.snapshot(request(other))) == dict.fromkeys(MODULES)
    gone = st.snapshot(request(bearer()))
    assert gone.signed_in and gone.access is None  # kim olduğu belli, hakkı bilinmiyor


def test_same_account_on_a_phone_is_not_locked_in_the_middle_of_work(world):
    """Bilgisayardan çıkmak, aynı hesapla bağlı telefonu durdurmaz: hak program kapanana dek bellekte, diskte değil."""
    st.refresh(bearer())
    world.offline()
    st.forget(_MAIL)
    assert modules(st.snapshot(request(bearer(), host="192.168.1.20"))) == dict.fromkeys(MODULES)
    assert _names(world) == {"device.seal", "device.copy"}


def test_phone_that_stays_signed_in_writes_its_own_copy_again(world):
    """Telefonun hesabı duruyor: bir sonraki isteği hakkı hemen yeniden okur, saatlik sırayı beklemez."""
    st.refresh(bearer())
    st.forget(_MAIL)
    st.snapshot(request(bearer(), host="192.168.1.20"))
    assert len(world.background) == 1 and len(_names(world)) == 4


def test_deleted_account_with_a_live_token_is_not_written_again(world):
    """Belirteç hesap silindikten sonra da bir süre geçerlidir; veri tabanı ona boş yanıt verir."""
    st.refresh(bearer())
    st.forget(_MAIL)
    world.answer = None
    assert st.refresh(bearer()) is False and _names(world) == {"device.seal", "device.copy"}


def test_offline_account_does_not_reach_the_forgotten_right(world, monkeypatch):
    st.refresh(bearer())
    monkeypatch.setattr(auth_router, "_desktop_session", {"cevrimdisi": True, "email": _MAIL})
    assert st.snapshot(request()).access
    st.forget(_MAIL)
    assert st.snapshot(request()).access is None


def test_reading_that_was_under_way_does_not_bring_the_file_back(world, monkeypatch):
    """Çıkış anında süren yenileme dosyayı geri yazardı; çıkıştan SONRA başlayan (yeniden giriş) yazar."""
    real = st._fetch

    def _slow(token_):
        answer = real(token_)
        st.forget(_MAIL)
        return answer

    monkeypatch.setattr(st, "_fetch", _slow)
    assert st.refresh(bearer()) is False and _names(world) == set()
    monkeypatch.setattr(st, "_fetch", real)
    assert st.refresh(bearer()) is True and len(_names(world)) == 4


def test_forgetting_when_there_is_nothing_creates_nothing(world, caplog):
    for mail in (_MAIL, "", "  "):
        st.forget(mail)
    assert not world.folder.exists() and not caplog.records


def test_person_without_a_mail_is_not_forgotten_by_an_empty_one(world):
    st.refresh(bearer(email=""))
    st.forget("")
    assert len(_names(world)) == 4


def test_file_that_cannot_be_deleted_is_written_to_the_log_and_never_stops_the_exit(world, monkeypatch, caplog):
    st.refresh(bearer())
    monkeypatch.setattr(st.Path, "unlink", lambda *a, **k: (_ for _ in ()).throw(PermissionError("kilitli")))
    st.forget(_MAIL)
    assert "silinemedi" in caplog.text and _MAIL not in caplog.text


@pytest.mark.parametrize("how", ["çıkış", "şifre ya da hesap silme"])
def test_exit_and_account_deletion_reach_the_file(world, how):
    app = FastAPI()
    app.include_router(auth_router.router)
    client = TestClient(app, client=("127.0.0.1", 5000))
    session = {"access_token": "SAHTE", "refresh_token": "SAHTE-R", "email": _MAIL, "expires_at": 1}
    assert client.post("/api/auth/desktop-session", json=session).status_code == 200
    st.refresh(bearer())
    if how == "çıkış":
        assert client.delete("/api/auth/desktop-session").status_code == 200
    else:
        other = {**session, "email": "baska@ornek.test", "cevrimdisi_sil": _MAIL}
        assert client.post("/api/auth/desktop-session", json=other).status_code == 200
    assert _names(world) == {"device.seal", "device.copy"}
