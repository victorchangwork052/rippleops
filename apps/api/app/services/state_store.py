"""Where demo state is kept between restarts.

STATE_BACKEND=memory (default, local development and tests) keeps state in the
process only. STATE_BACKEND=firestore writes every workspace through to
Firestore: one document per item at workspaces/{workspace}/state/{item}, each
holding the item's compressed JSON. Only changed items are written after a
request, and items that no longer exist (after Reset Demo) are deleted.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from typing import Protocol
from urllib.parse import quote, unquote

from app.config import get_settings
from app.services.store import DemoStore, get_store

log = logging.getLogger("rippleops.state")

_BATCH = 400  # Firestore allows 500 writes per batch


class StateBackend(Protocol):
    name: str

    def load(self, workspace: str) -> dict[str, bytes]: ...

    def write(self, workspace: str, upserts: dict[str, bytes], deletes: list[str]) -> None: ...


class MemoryBackend:
    name = "memory"

    def load(self, workspace: str) -> dict[str, bytes]:
        return {}

    def write(self, workspace: str, upserts: dict[str, bytes], deletes: list[str]) -> None:
        return None


class FirestoreBackend:
    name = "firestore"

    def __init__(self, project: str, database: str) -> None:
        from google.cloud import firestore

        self._client = firestore.Client(project=project or None, database=database)

    def _collection(self, workspace: str):
        return self._client.collection("workspaces").document(workspace).collection("state")

    def load(self, workspace: str) -> dict[str, bytes]:
        return {unquote(doc.id): doc.get("data") for doc in self._collection(workspace).stream()}

    def write(self, workspace: str, upserts: dict[str, bytes], deletes: list[str]) -> None:
        col = self._collection(workspace)
        ops = [("set", k, v) for k, v in upserts.items()] + [("delete", k, None) for k in deletes]
        for start in range(0, len(ops), _BATCH):
            batch = self._client.batch()
            for op, key, data in ops[start:start + _BATCH]:
                ref = col.document(quote(key, safe=""))
                if op == "set":
                    batch.set(ref, {"data": data, "updated_at": time.time()})
                else:
                    batch.delete(ref)
            batch.commit()


_backend: StateBackend | None = None
_backend_lock = threading.Lock()
# Per workspace: the hash of each item as last loaded or saved, so only changes are written.
_saved: dict[str, dict[str, str]] = {}
_save_locks: dict[str, threading.Lock] = {}


def backend() -> StateBackend:
    global _backend
    with _backend_lock:
        if _backend is None:
            cfg = get_settings()
            _backend = (FirestoreBackend(cfg.google_cloud_project, cfg.firestore_database)
                        if cfg.state_backend == "firestore" else MemoryBackend())
        return _backend


def set_backend(new: StateBackend | None) -> None:
    """Tests swap in a fake backend; None goes back to the configured one."""
    global _backend
    with _backend_lock:
        _backend = new
        _saved.clear()


def _digest(blob: bytes) -> str:
    return hashlib.sha256(blob).hexdigest()


def load_workspace(workspace: str, st: DemoStore) -> bool:
    """Fill the store from the backend. Returns False when there is nothing saved yet."""
    data = backend().load(workspace)
    if not data:
        return False
    st.restore(data)
    _saved[workspace] = {k: _digest(v) for k, v in st.dump().items()}
    log.info("state.loaded", extra={"workspace": workspace, "items": len(data)})
    return True


def save_workspace(workspace: str) -> None:
    """Write the items that changed since the last save; never raises (the request already succeeded)."""
    be = backend()
    if be.name == "memory":
        return
    lock = _save_locks.setdefault(workspace, threading.Lock())
    with lock:
        try:
            current = get_store(workspace).dump()
            before = _saved.get(workspace, {})
            digests = {k: _digest(v) for k, v in current.items()}
            upserts = {k: current[k] for k, d in digests.items() if before.get(k) != d}
            deletes = [k for k in before if k not in current]
            if not upserts and not deletes:
                return
            started = time.perf_counter()
            be.write(workspace, upserts, deletes)
            _saved[workspace] = digests
            log.info("state.saved", extra={"workspace": workspace, "written": len(upserts), "deleted": len(deletes),
                                           "duration_ms": int((time.perf_counter() - started) * 1000)})
        except Exception:  # noqa: BLE001 - keep serving from memory; the next request retries
            log.exception("state.save_failed", extra={"workspace": workspace, "error_category": "state_backend"})
