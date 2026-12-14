"""Per-request workspace and the web-to-API shared key.

The web app signs people in and tells the API which workspace a request belongs
to ("team", "judge", ...) with X-RippleOps-Workspace. When API_SHARED_KEY is set,
the API only accepts requests that carry it in X-RippleOps-Key, so only the web
service can reach it. After each request the workspace's changed state is saved
(a no-op with the in-memory backend).
"""

from __future__ import annotations

import re
from hmac import compare_digest

from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.ai.language import LANG_HEADER, reset_language, set_language
from app.config import get_settings
from app.services.state_store import save_workspace
from app.services.store import WORKSPACE_DEFAULT, reset_workspace, set_workspace

_WORKSPACE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
OPEN_PATHS = {"/api/health"}


def workspace_from(value: str | None) -> str:
    value = (value or "").strip().lower()
    return value if _WORKSPACE.match(value) else WORKSPACE_DEFAULT


class WorkspaceMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api"):
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        key = get_settings().api_shared_key
        if key and scope["method"] != "OPTIONS" and scope["path"] not in OPEN_PATHS \
                and not compare_digest(headers.get("x-rippleops-key", ""), key):
            response = JSONResponse(status_code=401, content={"error": {
                "code": "unauthorized", "message": "This API only accepts requests from the RippleOps web app."}})
            await response(scope, receive, send)
            return
        workspace = workspace_from(headers.get("x-rippleops-workspace"))
        token = set_workspace(workspace)
        lang = set_language(headers.get(LANG_HEADER))
        try:
            await self.app(scope, receive, send)  # returns after the whole (streamed) response is sent
        finally:
            reset_language(lang)
            reset_workspace(token)
            if scope["method"] != "OPTIONS" and scope["path"] not in OPEN_PATHS:
                await run_in_threadpool(save_workspace, workspace)
