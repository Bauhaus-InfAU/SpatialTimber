# Fixtures of the round runner tests (H193)

Two agent records of round 1 of the model trial (T021, handover H179), shortened so they stay small, for `test_rounds_h193.py`:

- `claude_A1-1r_sonnet.designer.log`: the stream of Claude Sonnet on A1-1r (`scratch/H179/runs/A1-1r/sonnet/logs/designer.log`), with every event of type system, assistant, user, result and rate_limit_event kept in order and with its time stamp; long texts (tool results, tool inputs, the agent's text) cut to a few hundred characters, thinking blocks emptied. It holds the three refused calls of that run.
- `codex_A1-1r_gpt-6.1-terra.rollout.jsonl`: the Codex session rollout of GPT-6.1 Terra on A1-1r with every text, tool input and output and encrypted reasoning replaced by "(cut)"; the record types, time stamps, call ids, token counts and rate limits kept.

The clone path is replaced by `C:/clone` and the user name by `user`. Nothing else is changed.
