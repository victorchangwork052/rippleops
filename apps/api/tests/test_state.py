"""Workspaces, state written through to a backend (Firestore in production), and the web-to-API key."""

import dataclasses

import pytest
from fastapi.testclient import TestClient

from app.api import workspace as workspace_mw
from app.config import get_settings
from app.main import app
from app.services import state_store, store

client = TestClient(app)
EVENT = {"event_type": "COMPONENT_EOL", "part_id": "MCU-X100",
         "recommended_alternative_part_id": "MCU-X200", "source": "demo"}


class FakeBackend:
    """Firestore stand-in: workspace -> {item key -> compressed JSON}."""

    name = "fake"

    def __init__(self) -> None:
        self.docs: dict[str, dict[str, bytes]] = {}
        self.writes = 0

    def load(self, workspace):
        return dict(self.docs.get(workspace, {}))

    def write(self, workspace, upserts, deletes):
        self.writes += 1
        docs = self.docs.setdefault(workspace, {})
        docs.update(upserts)
        for k in deletes:
            docs.pop(k, None)


def ws(name: str) -> dict[str, str]:
    return {"X-RippleOps-Workspace": name}


def restart() -> None:
    """Simulate a new API instance: drop every in-memory workspace."""
    store._stores.clear()
    state_store._saved.clear()


@pytest.fixture
def backend():
    fake = FakeBackend()
    state_store.set_backend(fake)
    restart()
    yield fake
    state_store.set_backend(None)
    restart()


def test_workspaces_are_isolated():
    client.post("/api/demo/reset", headers=ws("judge"))
    client.post("/api/demo/reset", headers=ws("team"))
    judge_event = client.post("/api/events", json=EVENT, headers=ws("judge")).json()["event_id"]
    team_ids = [e["event_id"] for e in client.get("/api/events", headers=ws("team")).json()]
    assert judge_event not in team_ids
    team_event = client.post("/api/events", json=EVENT, headers=ws("team")).json()["event_id"]
    client.post("/api/demo/reset", headers=ws("judge"))
    assert client.get(f"/api/events/{team_event}", headers=ws("team")).status_code == 200
    assert client.get(f"/api/events/{judge_event}", headers=ws("judge")).status_code == 404


def test_unknown_workspace_header_falls_back_to_team():
    assert workspace_mw.workspace_from("Judge") == "judge"
    assert workspace_mw.workspace_from("../x") == "team"
    assert workspace_mw.workspace_from(None) == "team"


def test_state_survives_a_restart(backend):
    eid = client.post("/api/events", json=EVENT, headers=ws("judge")).json()["event_id"]
    assert client.post("/api/impact/analyze", json={"event_id": eid}, headers=ws("judge")).status_code == 200
    before = client.get(f"/api/planning/{eid}", headers=ws("judge")).json()
    assert backend.docs["judge"] and "team" not in backend.docs

    restart()
    assert client.get(f"/api/impact/{eid}", headers=ws("judge")).status_code == 200
    after = client.get(f"/api/planning/{eid}", headers=ws("judge")).json()
    assert [p["plan_id"] for p in after["strategies"]] == [p["plan_id"] for p in before["strategies"]]
    assert [p["recommended"] for p in after["strategies"]] == [p["recommended"] for p in before["strategies"]]
    # Counters are restored too, so new ids do not collide with saved ones.
    assert client.post("/api/events", json=EVENT, headers=ws("judge")).json()["event_id"] != eid


def test_only_changes_are_written_and_reset_deletes(backend):
    eid = client.post("/api/events", json=EVENT, headers=ws("judge")).json()["event_id"]
    writes = backend.writes
    client.get(f"/api/events/{eid}", headers=ws("judge"))  # a read changes nothing
    assert backend.writes == writes
    assert any(k.startswith("events~") and k.endswith(eid) for k in backend.docs["judge"])
    client.post("/api/demo/reset", headers=ws("judge"))
    assert not any(k.endswith(eid) for k in backend.docs["judge"])


def test_shared_key_guards_the_api(monkeypatch):
    keyed = dataclasses.replace(get_settings(), api_shared_key="s3cret")
    monkeypatch.setattr(workspace_mw, "get_settings", lambda: keyed)
    assert client.get("/api/events").status_code == 401
    assert client.get("/api/events", headers={"X-RippleOps-Key": "wrong"}).status_code == 401
    assert client.get("/api/events", headers={"X-RippleOps-Key": "s3cret"}).status_code == 200
    assert client.get("/api/health").status_code == 200
