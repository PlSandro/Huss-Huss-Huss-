import threading

import pytest

pytest.importorskip("flask")
from server.app import create_app, parse_line  # noqa: E402


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path / "board.txt", origins="https://plsandro.github.io", post_interval=0)
    app.config["path"] = tmp_path / "board.txt"
    return app.test_client(), app


def post(c, **kw):
    body = {"name": "Zoe", "huss": 40, "duration": 20, "dabs": 2} | kw
    return c.post("/api/scores", json=body)


def test_post_appends_a_text_line_and_ranks(client):
    c, app = client
    r = post(c, huss=40)
    assert r.status_code == 201 and r.json["rank"] == 1
    assert r.json["entry"]["score"] == 2.0
    r = post(c, name="Sandro", huss=60)
    assert r.json["rank"] == 1
    lines = app.config["path"].read_text().splitlines()
    assert len(lines) == 2
    assert lines[1].split("\t")[1:] == ["Sandro", "3.00", "60", "20", "2"]


def test_get_returns_sorted_top(client):
    c, _ = client
    for h in (10, 50, 30):
        post(c, huss=h)
    r = c.get("/api/scores?limit=2")
    assert [s["huss"] for s in r.json["scores"]] == [50, 30]
    assert r.json["total"] == 3


def test_score_is_computed_server_side(client):
    c, _ = client
    r = post(c, huss=20, duration=10, score=999)
    assert r.json["entry"]["score"] == 2.0


@pytest.mark.parametrize("body", [
    {"huss": 0}, {"huss": 9999}, {"duration": 15}, {"duration": "x"},
    {"dabs": 50}, {"dabs": -1},
])
def test_invalid_payloads_rejected(client, body):
    c, app = client
    assert post(c, **body).status_code == 400
    assert app.config["path"].read_text() == ""


def test_name_is_sanitised(client):
    c, app = client
    r = post(c, name="  a\tb\nc  " + "x" * 40)
    name = r.json["entry"]["name"]
    assert "\t" not in name and "\n" not in name and len(name) <= 16
    assert len(app.config["path"].read_text().splitlines()) == 1
    assert post(c, name="").json["entry"]["name"] == "Anonyme"


def test_rate_limit(tmp_path):
    c = create_app(tmp_path / "b.txt", origins="*", post_interval=60).test_client()
    assert post(c).status_code == 201
    assert post(c).status_code == 429


def test_cors_only_for_allowed_origin(client):
    c, _ = client
    ok = c.get("/api/scores", headers={"Origin": "https://plsandro.github.io"})
    assert ok.headers["Access-Control-Allow-Origin"] == "https://plsandro.github.io"
    bad = c.get("/api/scores", headers={"Origin": "https://evil.example"})
    assert "Access-Control-Allow-Origin" not in bad.headers


def test_corrupt_lines_are_ignored(client):
    c, app = client
    app.config["path"].write_text("garbage\nx\ty\n")
    post(c)
    assert c.get("/api/scores").json["total"] == 1
    assert parse_line("a\tb\tc\td\te\tf") is None


def test_concurrent_posts_all_written(tmp_path):
    app = create_app(tmp_path / "c.txt", origins="*", post_interval=0)

    def worker(i):
        app.test_client().post("/api/scores", json={"name": f"p{i}", "huss": i + 1, "duration": 10, "dabs": 0})

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(30)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len((tmp_path / "c.txt").read_text().splitlines()) == 30
