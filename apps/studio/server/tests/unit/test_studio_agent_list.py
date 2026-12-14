"""The agents the page offers on a job card (jobs.agent_list): a studio change card offers Claude Code (it builds studio
changes alone) and nothing else; seen on 2026-10-20, when J18's card showed an empty choice and Confirm stayed off."""
from stc_studio import jobs as J


def test_a_studio_change_card_offers_claude_code_only():
    agents = {a["name"]: a for a in J.agent_list()}
    assert "studio" in agents["claude-code"]["kinds"]
    assert all("studio" not in a["kinds"] for n, a in agents.items() if n != "claude-code")


def test_the_other_kinds_stay_as_they_were():
    agents = {a["name"]: a for a in J.agent_list()}
    for k in J.KINDS:
        assert k in agents["claude-code"]["kinds"]
    assert agents["codex"]["kinds"] == ["design", "archive"]
    assert agents["placer"]["kinds"] == ["archive"]
