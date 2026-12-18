"""The command that sets the PIN of the chat's lock (`chatlock`).

    python -m stc_studio.chat_pin set       asks for the PIN twice, without showing it; writes its salted hash
    python -m stc_studio.chat_pin clear     removes the PIN: no lock
    python -m stc_studio.chat_pin status    says whether a PIN is set

The PIN is four digits. It is never an argument (an argument stays in the shell's history): `set` asks for it at the
keyboard, or reads one line when its input is not a keyboard (`echo 1234 | python -m stc_studio.chat_pin set`). The
file is `chat_pin.json` in the studio home (`STC_STUDIO_HOME`, the folder of `agent_settings.json`). A running studio
reads it at every look: a new PIN locks its chat at once, `clear` opens it.
"""
from __future__ import annotations

import argparse
import getpass
import sys

from . import chatlock as CL


def _ask(stdin=None) -> str:
    stdin = sys.stdin if stdin is None else stdin
    if stdin is not None and stdin.isatty():
        pin = getpass.getpass("PIN (four digits): ").strip()
        if not CL.PIN_RE.match(pin):
            raise CL.PinError("the PIN is four digits")
        if getpass.getpass("the same PIN again: ").strip() != pin:
            raise CL.PinError("the two PINs differ; nothing was changed")
        return pin
    return (stdin.readline() if stdin is not None else "").strip()


def main(argv=None, stdin=None) -> int:
    ap = argparse.ArgumentParser(prog="python -m stc_studio.chat_pin", description="The PIN of the chat's lock.")
    ap.add_argument("action", choices=("set", "clear", "status"))
    a = ap.parse_args(argv)
    try:
        if a.action == "set":
            f = CL.write(_ask(stdin))
            print(f"the chat's PIN is set ({f}); the chat is locked whenever the studio starts")
        elif a.action == "clear":
            had = CL.clear()
            print("the chat's PIN is removed: no lock" if had else "no PIN was set: no lock")
        else:
            print(f"a PIN is set ({CL.path()})" if CL.path().is_file() else f"no PIN is set ({CL.path()}): no lock")
    except (CL.PinError, OSError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    except Exception as e:  # noqa: BLE001  (a refusal of the studio home in words)
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
