import json

from app import geocode
from app.models import Person


class _FakeResponse:
    def __init__(self, payload):
        self._payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return json.dumps(self._payload).encode("utf-8")


def test_geocode_parses_amap_response(monkeypatch):
    payload = {
        "status": "1",
        "info": "OK",
        "geocodes": [{"location": "111.467855,27.239528", "formatted_address": "湖南省邵阳市"}],
    }
    monkeypatch.setattr(geocode.urllib.request, "urlopen", lambda req, timeout: _FakeResponse(payload))
    result = geocode.geocode("邵阳", "test-key")
    assert result == {"lat": 27.239528, "lng": 111.467855, "formatted": "湖南省邵阳市"}


def test_geocode_rejects_amap_error(monkeypatch):
    payload = {"status": "0", "info": "INVALID_USER_KEY", "geocodes": []}
    monkeypatch.setattr(geocode.urllib.request, "urlopen", lambda req, timeout: _FakeResponse(payload))
    assert geocode.geocode("邵阳", "bad-key") is None


def test_person_addresses_skips_male_marriage_place():
    p = Person(surname="李", given_name="某", gender="male", marriage_place="某村", residence="邵阳市")
    assert geocode.person_addresses(p) == ["邵阳市"]
