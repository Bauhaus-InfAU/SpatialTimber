"""The studio's client of the layout model service (G3; apps/layout/INTERFACE.md, the layout session's service).

The service runs on its own (the launcher starts it; decision H12: the only process that loads the layout model); the
studio only calls it, over HTTP on 127.0.0.1, with the standard library. It lives here and not in `stc` because it is a
call from the studio's server to another app's server, with the studio's own timeouts and words; `stc` holds the tools
that work on plans (the converter `stc.floorplan.generated` turns what this client fetches into a plan).

- `health()`: the service's health, or None when nothing answers (connection refused, timeout, not JSON).
- `prepare(input, units)`: the engine's input of each unit built without the GPU (status, input_sha256, blockers).
- `submit(input, apartments)`: one job for several apartments (`interleave`: the service takes one sample of each in turn).
- `read(job, after, wait)`: the job's state and its results from `after` on (a long poll of at most `wait` seconds).
- `stop(job, key)`: the whole job or one apartment stopped; the sample on the card is finished and returned.

Every call has a timeout and is made once: nothing here retries, so a slow or busy service never gets a second copy of a
job on its queue (a job is submitted once; reading is a GET and may be called again by the caller). A failure raises
`LayoutError` with words for the run (`down` True when the service does not answer at all).

`STC_LAYOUT_URL` (default http://127.0.0.1:8773) points elsewhere, e.g. at the tests' stand-in service.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

URL_ENV = "STC_LAYOUT_URL"
DEFAULT_URL = "http://127.0.0.1:8773"
HEALTH_TIMEOUT_S = 3.0           # the service answers health within 1 s (INTERFACE.md)
CALL_TIMEOUT_S = 30.0            # prepare (well under a second per apartment), submit, stop
WAIT_MAX_S = 30                  # the service's longest long poll
CLIENT = "studio"


class LayoutError(RuntimeError):
    """A call to the layout service failed; `down`: the service did not answer at all."""

    def __init__(self, message: str, down: bool = False, status: int | None = None, code: str | None = None):
        super().__init__(message)
        self.down = down
        self.status = status
        self.code = code


def base_url() -> str:
    return (os.environ.get(URL_ENV) or DEFAULT_URL).rstrip("/")


def _call(method: str, path: str, body=None, timeout: float = CALL_TIMEOUT_S) -> dict:
    url = base_url() + path
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        try:
            err = (json.loads(e.read() or b"{}").get("error") or {})
        except (ValueError, OSError):
            err = {}
        raise LayoutError(f"the layout generator refused {path}: {err.get('message') or e.reason}", status=e.code,
                          code=err.get("code")) from None
    except (urllib.error.URLError, OSError) as e:      # refused, reset, timed out
        why = getattr(e, "reason", e)
        raise LayoutError(f"the layout generator at {base_url()} does not answer ({why})", down=True) from None
    try:
        out = json.loads(raw or b"{}")
    except ValueError:
        raise LayoutError(f"the layout generator answered {path} with something that is not JSON", down=True) from None
    if not isinstance(out, dict):
        raise LayoutError(f"the layout generator answered {path} with something that is not an object", down=True)
    return out


def health(timeout: float = HEALTH_TIMEOUT_S) -> dict | None:
    """The service's health ({ok, model: loading | ready | failed | stopping, engine {checkpoint_sha256}, queue}), or
    None when nothing answers."""
    try:
        return _call("GET", "/api/health", timeout=timeout)
    except LayoutError:
        return None


def prepare(inp: dict, units: list[str]) -> list[dict]:
    """[{key, status READY | BLOCKED, type, bedrooms, input_sha256, blockers}] of `units` on input `inp` (form a or b)."""
    return list(_call("POST", "/api/model/prepare", dict(inp, units=list(units))).get("apartments") or [])


def submit(inp: dict, apartments: list[dict], interleave: bool = True) -> dict:
    """One job: {job, state, position, total, seeds {key: [seed]}, blocked}. `apartments`: [{key, samples, seeds?,
    until?}]. Made once (never repeated here)."""
    return _call("POST", "/api/model/jobs", {"client": CLIENT, "input": inp, "apartments": apartments, "interleave": bool(interleave)})


def read(job: str, after: int = 0, wait: float = 0) -> dict:
    """{job, state, done, total, results [from `after` on], error}; with `wait` the call returns as soon as there is a
    result after `after` or the state changes, at most `wait` seconds (30 at most)."""
    w = max(0, min(WAIT_MAX_S, int(wait)))
    return _call("GET", f"/api/model/jobs/{job}?after={int(after)}&wait={w}", timeout=w + CALL_TIMEOUT_S)


def stop(job: str, key: str | None = None) -> dict:
    """Stop the whole job (`key` None) or one apartment of it."""
    return _call("POST", f"/api/model/jobs/{job}/stop", {} if key is None else {"key": key})
