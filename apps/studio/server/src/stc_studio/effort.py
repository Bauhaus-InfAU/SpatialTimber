"""The effort of every agent the studio starts, chosen by the studio (the architect's review R9, handover H270): nobody picks a
model or an effort on the page any more. One rule, by the kind of the task and its size:

    design      one apartment per agent (the archive batch's setup, IN47): low, medium on the one retry;
                a design job that may move walls (one agent judges the walls and designs every apartment): xhigh
    archive     an agent adapts stored interiors: low up to 2 apartments, medium for more
    brief       low when the instructions are short (under 600 characters), else medium
    research    medium; high with more than 2 documents or reports to read or instructions over 1,500 characters
    chat        the studio agent's turn: low for a choice on a card or a message under 300 characters, else medium
    the rest    analytics and the archive check low, a change of the studio's code high

`level(kind, ...)` is the one place that says it; `jobs.job_effort` and `chat.send` ask it. The design step's model is
`DESIGN_MODEL` (Claude Opus, as the batch). A level the agent does not take falls back to the agent's own default
(`jobs.default_effort`).
"""
from __future__ import annotations

DESIGN_MODEL = "opus"           # the batch's designer (IN47; docs/integration/DESIGNER_SETUP_of_the_archive_batch.md 1)
DESIGN_EFFORT = "low"           # the first attempt of one apartment
RETRY_EFFORT = "medium"         # the one retry after a miss
WALLS_EFFORT = "xhigh"          # one agent judges the walls and designs every apartment of the job (STEP3.md 1)
SHORT_BRIEF = 600               # characters of instructions below which a brief edit is a small task
LONG_RESEARCH = 1500            # characters of instructions above which a research task is a large one
MANY_DOCS = 2                   # documents and reports above which a research task is a large one
SHORT_CHAT = 300                # characters of a message below which the studio agent's turn is a small task

BASE = {"design": DESIGN_EFFORT, "archive": "low", "brief": "low", "research": "medium", "analytics": "low",
        "archive_check": "low", "studio": "high", "chat": "medium", "check": "medium"}
"""The level of each kind for its smallest case (what the agent list shows as `effort_by_kind`)."""


def level(kind, *, apartments: int = 1, walls: bool = False, retry: bool = False, text: str = "", docs: int = 0,
          auto: bool = False) -> str | None:
    """The effort of one agent run of a task of `kind` (the module's rule). `apartments`: the apartments the agent
    designs or adapts; `walls`: a design job that may move walls; `retry`: the second attempt of a design; `text`: the
    task's instructions or the message; `docs`: the uploads and research reports the task reads; `auto`: a chat turn
    made by a choice on a card. None for a kind the rule does not know (the agent's default). A level set for the kind in
    the studio's agent settings (`agentset`: `effort.<kind>`, with `design_walls` and `design_retry` for those two cases
    of a design job) is used in place of the rule."""
    from . import agentset as AGS
    key = ("design_walls" if walls else "design_retry" if retry else "design") if kind == "design" else kind
    fixed = AGS.effort(key) if isinstance(key, str) else None
    if fixed:
        return fixed
    n = len(text or "")
    if kind == "design":
        return WALLS_EFFORT if walls else (RETRY_EFFORT if retry else DESIGN_EFFORT)
    if kind == "archive":
        return "low" if apartments <= 2 else "medium"
    if kind == "brief":
        return "low" if n < SHORT_BRIEF else "medium"
    if kind == "research":
        return "high" if docs > MANY_DOCS or n > LONG_RESEARCH else "medium"
    if kind == "chat":
        return "low" if auto or n < SHORT_CHAT else "medium"
    return BASE.get(kind)


def design_model() -> str:
    """The model of the design step: `DESIGN_MODEL`, or the one set in the studio's agent settings (`model.design`)."""
    from . import agentset as AGS
    return AGS.model("design") or DESIGN_MODEL


def model_of(kind: str, ad: dict, model: str | None, walls: bool = False) -> str | None:
    """`model` for a run of `kind` on adapter `ad`, or the one the studio's agent settings name for the kind
    (`model.<kind>`; `design_walls` for a design job that may move walls) when the adapter has that model."""
    from . import agentset as AGS
    want = AGS.model("design_walls" if walls and kind == "design" else kind)
    return want if want and want in (ad.get("models") or []) else model


def of_job(job: dict, *, retry: bool = False) -> str | None:
    """`level` for a job record or a validated proposal (its kind, apartments, walls, instructions and documents)."""
    kind = job.get("kind")
    text = " ".join(str(job.get(k) or "") for k in ("instructions", "summary")).strip()
    docs = len(job.get("uploads") or []) + len(job.get("research") or [])
    return level(kind, apartments=len(job.get("apartments") or []), walls=job.get("walls") is True and kind == "design",
                 retry=retry, text=text, docs=docs)
