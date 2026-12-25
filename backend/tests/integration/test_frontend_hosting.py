"""The backend serves the built frontend only in production; in development Vite serves it."""

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import FrontendBuildMissingError, serve_built_frontend

_BUILT_PAGE = "<html>built frontend</html>"


@pytest.fixture()
def built_frontend(tmp_path) -> Path:
    (tmp_path / "index.html").write_text(_BUILT_PAGE)
    return tmp_path


def _settings(mode: str) -> Settings:
    return Settings(_env_file=None, mode=mode)


def test_development_does_not_serve_a_built_frontend(built_frontend):
    app = FastAPI()

    serve_built_frontend(app, built_frontend, _settings("development"))

    assert TestClient(app).get("/").status_code == 404


def test_production_serves_the_built_frontend_at_the_root(built_frontend):
    app = FastAPI()

    serve_built_frontend(app, built_frontend, _settings("production"))

    assert TestClient(app).get("/").text == _BUILT_PAGE


def test_production_without_a_build_fails_with_the_command_to_run(tmp_path):
    with pytest.raises(FrontendBuildMissingError, match="npm run build"):
        serve_built_frontend(FastAPI(), tmp_path, _settings("production"))


# --- a page that is reloaded (012 FR-067) --------------------------------------------------

_SCRIPT = "console.log('built')"
_SECRET = "only for the server"
_PAGE_ADDRESSES = ["/chat/5", "/chat/5?from=home", "/settings", "/podcasts/episodes/7", "/apiary"]


@pytest.fixture()
def production(tmp_path) -> TestClient:
    """The built frontend as Vite writes it, behind one API route, with a secret next to it."""
    build = tmp_path / "static"
    (build / "assets").mkdir(parents=True)
    (build / "index.html").write_text(_BUILT_PAGE)
    (build / "favicon.svg").write_text("<svg/>")
    (build / "assets" / "index-abc.js").write_text(_SCRIPT)
    (tmp_path / "secret").write_text(_SECRET)
    (build / "link").symlink_to(tmp_path / "secret")
    app = FastAPI()
    app.get("/api/known")(lambda: {"is_api": True})
    serve_built_frontend(app, build, _settings("production"))
    return TestClient(app, follow_redirects=False)


@pytest.mark.parametrize("address", _PAGE_ADDRESSES)
def test_a_reloaded_page_gets_the_built_frontend(production, address):
    response = production.get(address)

    assert (response.status_code, response.text) == (200, _BUILT_PAGE)
    assert response.headers["content-type"].startswith("text/html")


def test_a_page_address_answers_head_without_a_body(production):
    response = production.head("/chat/5")

    assert (response.status_code, response.content) == (200, b"")


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_a_page_address_takes_no_other_method(production, method):
    assert production.request(method, "/chat/5").status_code == 405


@pytest.mark.parametrize("method", ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
@pytest.mark.parametrize("address", ["/api", "/api/", "/api/unknown", "/api/unknown/5", "//api/x"])
def test_an_unknown_api_address_is_a_json_404(production, method, address):
    response = production.request(method, f"http://testserver{address}")

    assert response.status_code == 404
    assert response.headers["content-type"] == "application/json"


@pytest.mark.parametrize(
    "address",
    ["/assets/index-old.js", "/assets/old", "/assets", "/robots.txt", "/chat/old.js", "/.env"],
)
def test_a_missing_file_is_never_answered_with_the_page(production, address):
    response = production.get(address)

    assert response.status_code == 404
    assert _BUILT_PAGE not in response.text


def test_files_of_the_build_and_the_api_are_served_as_before(production):
    script = production.get("/assets/index-abc.js")

    assert (script.text, script.headers["content-type"]) == (
        _SCRIPT,
        "text/javascript; charset=utf-8",
    )
    assert "cache-control" not in script.headers
    assert production.get("/favicon.svg").text == "<svg/>"
    assert production.get("/api/known").json() == {"is_api": True}


@pytest.mark.parametrize("address", ["/%2e%2e/secret", "/chat/%2e%2e/%2e%2e/secret", "/link"])
def test_nothing_outside_the_build_can_be_read(production, address):
    assert _SECRET not in production.get(address).text


@pytest.mark.parametrize("address", ["/", "/index.html", "/chat/5"])
def test_the_page_is_checked_for_a_newer_build_every_time(production, address):
    first = production.get(address)
    again = production.get(address, headers={"If-None-Match": first.headers["etag"]})

    assert first.headers["cache-control"] == "no-cache"
    assert (again.status_code, again.headers["cache-control"]) == (304, "no-cache")


def test_development_answers_no_page_address(built_frontend):
    app = FastAPI()

    serve_built_frontend(app, built_frontend, _settings("development"))

    assert TestClient(app).get("/chat/5").status_code == 404
