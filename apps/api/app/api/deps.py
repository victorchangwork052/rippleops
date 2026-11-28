from __future__ import annotations

import threading

from app.config import Settings, get_settings
from app.db.repository import Repository, get_repository
from app.services.state_store import load_workspace
from app.services.store import DemoStore, current_workspace, get_store

_load_lock = threading.Lock()


class UserFacingError(Exception):
    """An error whose message is safe and useful to show in the UI."""

    def __init__(self, message: str, status_code: int = 422, code: str = "invalid_request") -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def repo() -> Repository:
    return get_repository()


def store() -> DemoStore:
    """The current request's workspace store (see the workspace middleware in app.main)."""
    ws = current_workspace()
    s = get_store(ws)
    if not s.events:  # first request for this workspace: saved state if any, else the seeded events
        with _load_lock:
            if not s.events and not load_workspace(ws, s):
                s.reset(get_repository().index())
    return s


def settings() -> Settings:
    return get_settings()
