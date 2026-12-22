"""The studio's settings for its agents (`agentset.py`): the defaults, and model and effort per kind of job."""
from __future__ import annotations

import json

import pytest

from stc_studio import agentset as AGS
from stc_studio import effort as EF
from stc_studio import fastdesign as FD

CLAUDE = {"name": "claude-code", "models": ["opus", "fable", "sonnet", "haiku"]}


@pytest.fixture()
def settings(tmp_path, monkeypatch):
    f = tmp_path / "agent_settings.json"
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(f))
    return lambda doc: f.write_text(json.dumps(doc), encoding="utf-8")


def test_the_defaults(settings):
    assert AGS.all_values() == {"adapt.fast": True, "adapt.limit_min": 4.0, "adapt.repair_rounds": 1, "adapt.max_checks": 9,
                                "design.parallel": 2, "design.first_min": 4.0, "design.retry_min": 15.0, "design.retries": 1,
                                "design.max_checks": 5,
                                "chat.view_skip": True, "chat.warm": True, "chat.web": True, "bash.policy": True,
                                "chat.lock_all_agents": False}
    # with nothing set, model and effort are the studio's rule, as before
    assert EF.level("design") == "low" and EF.level("design", retry=True) == "medium" and EF.level("design", walls=True) == "xhigh"
    assert EF.level("chat", text="Hello.") == "low" and EF.level("chat", text="x" * 400) == "medium" and EF.level("research") == "medium"
    assert EF.design_model() == "opus" and EF.model_of("archive", CLAUDE, "opus") == "opus" and EF.model_of("chat", CLAUDE, "opus") == "opus"
    f = FD.settings_of(3)
    assert (f["model"], f["effort"], f["retry_effort"], f["parallel"]) == ("opus", "low", "medium", 2)
    assert (f["soft_min"], f["retry_min"], f["retries"]) == (FD.SOFT_MIN, FD.RETRY_MIN, 1)      # the limits as before the settings
    assert f["max_checks"] == FD.MAX_CHECKS == 5


def test_model_and_effort_per_kind_of_job(settings):
    settings({"effort.design": "medium", "effort.design_retry": "high", "effort.chat": "low", "effort.archive": "high",
              "model.design": "sonnet", "model.chat": "fable", "model.design_walls": "fable", "model.research": "haiku"})
    assert EF.level("design") == "medium" and EF.level("design", retry=True) == "high"
    assert EF.level("design", walls=True) == "xhigh", "the walls case has its own key"
    assert EF.level("chat", text="x" * 400) == "low" and EF.level("archive", apartments=1) == "high" and EF.level("brief", text="x") == "low"
    assert EF.of_job({"kind": "archive", "apartments": [{"id": "a"}]}) == "high"
    assert EF.design_model() == "sonnet"
    assert EF.model_of("chat", CLAUDE, "opus") == "fable" and EF.model_of("research", CLAUDE, "opus") == "haiku"
    assert EF.model_of("design", CLAUDE, "opus", walls=True) == "fable" and EF.model_of("analytics", CLAUDE, "opus") == "opus"
    f = FD.settings_of(3)
    assert (f["model"], f["effort"], f["retry_effort"]) == ("sonnet", "medium", "high")
    v = AGS.all_values()
    assert v["model.chat"] == "fable" and v["effort.design"] == "medium" and "model.archive" not in v


def test_what_cannot_be_used_falls_back(settings):
    settings({"effort.design": "extreme", "effort.nosuchkind": "low", "model.chat": "", "model.archive": 5, "design.parallel": 9,
              "adapt.limit_min": "long", "bash.policy": "yes", "model.research": "gpt-x"})
    assert EF.level("design") == "low" and AGS.effort("nosuchkind") is None
    assert AGS.model("chat") is None and AGS.model("archive") is None
    assert EF.model_of("research", CLAUDE, "opus") == "opus", "a model the adapter does not have is not used"
    assert AGS.get("design.parallel") == 2 and AGS.get("adapt.limit_min") == 4.0 and AGS.get("bash.policy") is True
