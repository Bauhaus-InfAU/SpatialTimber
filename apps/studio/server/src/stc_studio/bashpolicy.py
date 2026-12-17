"""The command policy of the studio's agents: what a Bash call of the chat agent or of a job agent may run.

Claude Code calls this file before every Bash call of an agent (a PreToolUse hook, given with `--settings`; the file is
run by its path with `python -I`, standard library only). It reads the command, decides, and answers allow or deny with
one plain line that names the refused part. The same file decides the Write and Edit tools' paths (the sealed tools).

The boundary it keeps: an agent's commands read and write only inside the agent's own folder (and the folders the
policy file names as readable, the project's `brief/` for the chat agent), write nothing into the sealed `tools/`
folders, start no program that reaches the network and no other interpreter or shell. Inside that boundary it lets the
agent work the way agents work: pipes, `&&`, `;`, redirects, heredocs, `cd` into its own folders, loops over its own
files, `python -c`, `python - <<'EOF'` and helper scripts of its own.

How it decides (`decide`):

1. The command is parsed as shell (`Parser`): words with quotes and escapes, variables, command substitution, pipes,
   lists, subshells and groups, `for`, `while`, `until`, `if`, redirections and heredocs. What the parser does not
   know (`case`, functions, process substitution, `$'..'`, background `&`, `eval` and the like) is refused: the default
   is deny.
2. Every simple command is looked up in the table of allowed programs (`READERS`, `WRITERS`, `SAFE_ARGS`, the shell's
   own harmless builtins, and `python`). A program that is not in the table is refused by name.
3. Every path a command could touch (arguments, option values, redirect targets, `cd` targets) is resolved against
   every directory the command could be in at that point (`cd` is followed), through links and junctions
   (`os.path.realpath`), and must lie inside the allowed folders; a path whose value is not known before the command
   runs (it comes from a command substitution or an unknown variable) is refused where a path is expected.
4. `python` is not the interpreter itself: an allowed command is rewritten so that it starts in the agent's folder
   with the policy's `shim` folder first on the path, where `python` is the guarded launcher
   (`sandbox/agentpy.py`): a sealed tool of the job (`python tools/<tool>.py`, known by its hash) runs as before, any
   other Python code runs behind the launcher's guard (writes only inside the agent's folder, no network, no other
   programs) and may `import stc` read only. Any other spelling of an interpreter (`python.exe`, `py`, a path) is
   refused.

The policy file (JSON): {root, read: [...], deny_write: [...], shim, log}. `root` is the agent's folder (read and
write); `read` further folders or files it may read; `deny_write` paths under the root no command may write (a `*`
stands for one folder name); `shim` the folder put first on the path; `log` a file every decision is appended to.

What it does not do is said in `GAPS`; the tests' table is `tests/unit/test_studio_bashpolicy.py`.
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import sys

FORMAT = "stc-studio-bash-policy@1"
GAPS = (
    "It is a reader of commands, not an operating-system sandbox: a program on the allowed list with a way to write or "
    "run that the table does not know would get through.",
    "It trusts that the agent's folder holds no link or junction that leads outside when a path is matched by a glob "
    "(the commands that make links are refused, and written-out paths are resolved through links).",
    "Reading is confined like writing, but only for paths the command names: a program that reads a fixed place of its "
    "own (a configuration file in the home folder) still does.",
    "Python code runs behind an audit-hook guard (sandbox/agentpy.py), which Python's own documentation calls a guard "
    "and not a sandbox.",
)

READERS = {"cat", "head", "tail", "wc", "cut", "grep", "egrep", "fgrep", "diff", "cmp", "comm", "ls", "dir", "stat", "file",
           "realpath", "readlink", "nl", "tac", "rev", "fold", "paste", "column", "md5sum", "sha256sum", "sha1sum", "cksum",
           "od", "xxd", "hexdump", "strings", "jq", "find", "sed", "awk", "gawk", "sort", "uniq", "tree", "du", "which", "type"}
WRITERS = {"tee", "touch", "mkdir", "cp"}
SAFE_ARGS = {"echo", "printf", "true", "false", "test", "[", ":", "seq", "date", "sleep", "expr", "basename", "dirname", "pwd",
             "tr", "exit", "wait", "unset", "read"}
PYTHON = {"python", "python3", "py"}
# what is refused by name with its own sentence (everything else unknown is refused as "not on the list")
WHY_NOT = {
    "network": ("curl", "wget", "ssh", "scp", "sftp", "ftp", "nc", "ncat", "netcat", "telnet", "ping", "nslookup", "dig", "rsync",
                "git", "gh", "pip", "pip3", "npm", "npx", "pnpm", "yarn", "conda", "uv", "certutil", "bitsadmin", "start", "explorer"),
    "interpreter": ("node", "deno", "bun", "ruby", "perl", "php", "lua", "java", "pythonw", "ipython", "bash", "sh", "zsh",
                    "dash", "ksh", "fish", "pwsh", "powershell", "cmd", "wsl", "mshta", "cscript", "wscript", "rundll32", "regsvr32",
                    "msiexec"),
    "delete": ("rm", "rmdir", "mv", "chmod", "chown", "chgrp", "ln", "dd", "truncate", "shred", "install", "unlink", "attrib",
               "icacls", "takeown", "mklink", "del", "rd", "move", "ren", "tar", "zip", "unzip", "7z", "gzip", "gunzip"),
    "shell": ("eval", "exec", "source", ".", "trap", "alias", "unalias", "command", "builtin", "enable", "declare", "typeset",
              "local", "readonly", "shopt", "env", "printenv", "xargs", "nohup", "timeout", "sudo", "runas", "kill", "pkill",
              "taskkill", "bg", "fg", "jobs", "disown", "ulimit", "umask", "getopts", "mapfile", "readarray", "let", "return",
              "shift", "history", "fc", "bind", "complete", "compgen", "pushd", "popd", "dirs", "exit_", "su", "reg", "sc", "net",
              "schtasks", "wmic", "tasklist", "setx"),
}
WHY_TEXT = {
    "network": "it can reach the network or fetch programs, and an agent's commands stay on this machine",
    "interpreter": "it is another interpreter or shell; use `python` for code of your own",
    "delete": "it deletes, moves or changes files in a way the studio does not allow from a command; write files with the Write tool",
    "shell": "it changes how later commands run or runs text as a command",
}
# options whose next argument is a value, not a path (so `-n 5` or `-d :` are not read as paths)
VALUE_OPTS = {
    "head": {"-n", "-c", "--lines", "--bytes"}, "tail": {"-n", "-c", "--lines", "--bytes"},
    "grep": {"-A", "-B", "-C", "-m", "-e", "--include", "--exclude", "--exclude-dir", "--max-count", "--regexp", "--color", "--colour"},
    "egrep": {"-A", "-B", "-C", "-m", "-e"}, "fgrep": {"-A", "-B", "-C", "-m", "-e"},
    "cut": {"-d", "-f", "-c", "-b", "--delimiter", "--fields", "--output-delimiter"}, "sort": {"-k", "-t", "--key", "--field-separator"},
    "uniq": {"-f", "-s", "-w"}, "column": {"-s", "-c", "-o", "-N", "-R"}, "xxd": {"-l", "-s", "-c", "-g"},
    "od": {"-A", "-t", "-N", "-j", "-w"}, "nl": {"-b", "-n", "-s", "-w", "-v", "-i"}, "fold": {"-w"}, "paste": {"-d"},
    "diff": {"-U", "-C", "-I", "--label"}, "ls": {"-I", "-w", "--ignore", "--sort", "--color"}, "jq": {"--arg", "--argjson", "--indent"},
    "sed": {"-e", "--expression"}, "awk": {"-F", "-v"}, "gawk": {"-F", "-v"}, "wc": set(), "tree": {"-L", "-I", "-P"}, "du": {"-d", "--max-depth"},
    "find": set(), "stat": {"-c", "--format", "--printf"}, "strings": {"-n"}, "tee": set(), "touch": {"-d", "-t"}, "mkdir": {"-m"}, "cp": set(),
    "comm": set(), "cmp": {"-n", "-i"},
}
TWO_VALUE = {("jq", "--arg"), ("jq", "--argjson")}
PATTERN_FIRST = {"grep": ("-e", "-f", "--regexp", "--file"), "egrep": ("-e", "-f"), "fgrep": ("-e", "-f"),
                 "sed": ("-e", "-f", "--expression", "--file"), "awk": ("-f", "--file"), "gawk": ("-f", "--file"), "jq": ("-f", "--from-file")}
FIND_REFUSED = {"-exec", "-execdir", "-ok", "-okdir", "-delete", "-fprint", "-fprint0", "-fprintf", "-fls"}
FIND_PATH_OPTS = {"-newer", "-anewer", "-cnewer", "-samefile"}
ENV_REFUSED = re.compile(r"^(PATH|.*PATH|PYTHON(?!IOENCODING$|UTF8$|UNBUFFERED$|DONTWRITEBYTECODE$).*|LD_.*|DYLD_.*|BASH.*|ENV|IFS|SHELL.*|PS[0-9]|"
                         r"PROMPT_COMMAND|HOME|USERPROFILE|TMP|TEMP|TMPDIR|CDPATH|GLOBIGNORE|HIST.*|COMSPEC|SYSTEMROOT|WINDIR|MSYS.*|"
                         r"CYGWIN|NODE_.*|GIT_.*|EDITOR|VISUAL|PAGER|LESSOPEN|LESSCLOSE)$", re.I)
SED_OK = re.compile(r"^\s*(?:(?:\d+|\$|/(?:[^/\\]|\\.)*/)(?:\s*,\s*(?:\d+|\$|\+\d+|/(?:[^/\\]|\\.)*/))?\s*)?(?:[pdq=]|!d|!p)\s*$")
SED_SUB = re.compile(r"^\s*(?:(?:\d+|\$|/(?:[^/\\]|\\.)*/)(?:\s*,\s*(?:\d+|\$|/(?:[^/\\]|\\.)*/))?\s*)?s([/|#,:@!])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpiI0-9]*\s*$")
AWK_REFUSED = re.compile(r"system\s*\(|getline|\||>|close\s*\(|fflush|@include|@load")
DEVICES = {"/dev/null", "/dev/stdin", "/dev/stdout", "/dev/stderr", "/dev/tty", "/dev/zero"}
WIN_DEVICE = re.compile(r"^(nul|con|prn|aux|com[0-9]|lpt[0-9]|conin\$|conout\$)(\..*)?$", re.I)
OPERATOR_CHARS = "|&;()<>\n"
RESERVED = {"for", "while", "until", "if", "then", "else", "elif", "fi", "do", "done", "{", "}", "!", "time", "case", "esac",
            "function", "select", "[[", "]]", "in", "coproc"}
MAX_COMBOS = 48
MAX_LEN = 20000


class Deny(Exception):
    """The command is refused: `part` is the text that is refused, `why` one plain clause."""

    def __init__(self, part: str, why: str):
        super().__init__(f"{part}: {why}")
        self.part, self.why = part, why


# ----------------------------------------------------------------------------------------------------- the lexer --

class Word:
    """One shell word: `segs` is a list of ("lit", text, quoted) | ("var", name) | ("unknown", what); `raw` its text."""
    __slots__ = ("segs", "raw", "subs")

    def __init__(self, segs, raw, subs=()):
        self.segs, self.raw, self.subs = segs, raw, list(subs)

    def literal(self) -> str | None:
        """The word's text when it is wholly literal, else None."""
        return "".join(s[1] for s in self.segs) if all(s[0] == "lit" for s in self.segs) else None

    def unquoted_literal(self) -> str | None:
        return "".join(s[1] for s in self.segs) if all(s[0] == "lit" and not s[2] for s in self.segs) else None


class Lexer:
    """Tokens of a shell command: ("word", Word) | ("op", text) | ("redir", fd, op, Word or None, heredoc body or None)."""

    def __init__(self, text: str):
        self.s, self.i, self.n = text, 0, len(text)
        self.pending_heredocs: list = []
        self.sub_commands: list = []         # the texts of command substitutions, parsed by the caller

    def peek(self, k=0):
        return self.s[self.i + k] if self.i + k < self.n else ""

    def tokens(self) -> list:
        out = []
        while True:
            t = self.next()
            if t is None:
                break
            out.append(t)
        if self.pending_heredocs:
            raise Deny("<<", "the heredoc has no body")
        return out

    def skip_blank(self):
        while self.i < self.n:
            c = self.s[self.i]
            if c in " \t\r":
                self.i += 1
            elif c == "\\" and self.peek(1) == "\n":
                self.i += 2
            elif c == "\\" and self.peek(1) == "\r" and self.peek(2) == "\n":
                self.i += 3
            else:
                break

    def next(self):
        self.skip_blank()
        if self.i >= self.n:
            return None
        c = self.s[self.i]
        if c == "#":                                   # a comment to the end of the line
            while self.i < self.n and self.s[self.i] != "\n":
                self.i += 1
            return self.next()
        if c == "\n":
            self.i += 1
            self.read_heredocs()
            return ("op", "\n")
        two = self.s[self.i:self.i + 2]
        if c.isdigit() or c in "<>&":
            r = self.redirection()
            if r is not None:
                return r
        if two in ("&&", "||", ";;", "|&"):
            self.i += 2
            if two in (";;", "|&"):
                raise Deny(two, "this form is not read by the studio's command policy")
            return ("op", two)
        if c in "|;()":
            self.i += 1
            return ("op", c)
        if c == "&":
            raise Deny("&", "a command is not started in the background")
        return ("word", self.word())

    def redirection(self):
        m = re.compile(r"(\d*)(<<<|<<-?|<&|>&|>>|>\||<>|&>>|&>|<|>)").match(self.s, self.i)
        if not m:
            return None
        if m.group(1) and m.start(2) != self.i + len(m.group(1)):
            return None
        fd, op = m.group(1), m.group(2)
        if self.s[self.i] == "&" and not op.startswith("&"):
            return None
        if op in ("<", ">") and self.s[m.end():m.end() + 1] == "(":
            raise Deny(op + "(", "process substitution is not read by the studio's command policy")
        if op == "<>":
            raise Deny("<>", "this redirection is not read by the studio's command policy")
        self.i = m.end()
        if op in ("<&", ">&"):
            self.skip_blank()
            m2 = re.compile(r"(\d+|-)(?=[\s;|&()<>]|$)").match(self.s, self.i)
            if m2:
                self.i = m2.end()
                return ("redir", fd, op + m2.group(1), None, None)
            if op == "<&":
                raise Deny("<&", "this redirection is not read by the studio's command policy")
            op = "&>"                                   # `>& file` is `&> file`
        self.skip_blank()
        if self.i >= self.n or self.s[self.i] in OPERATOR_CHARS:
            raise Deny(op, "the redirection has no target")
        w = self.word()
        if op.startswith("<<") and op != "<<<":
            delim = w.literal()
            if delim is None:
                raise Deny(w.raw, "the heredoc's end word must be plain text")
            quoted = any(s[2] for s in w.segs)
            entry = ["redir", fd, "<<", w, None]
            self.pending_heredocs.append((delim, quoted, op == "<<-", entry))
            return entry
        return ("redir", fd, op, w, None)

    def read_heredocs(self):
        for delim, quoted, strip, entry in self.pending_heredocs:
            lines = []
            while True:
                if self.i >= self.n:
                    raise Deny("<<" + delim, "the heredoc is not closed by a line with its end word")
                j = self.s.find("\n", self.i)
                line = self.s[self.i:j if j >= 0 else self.n]
                self.i = j + 1 if j >= 0 else self.n
                probe = line.rstrip("\r")
                if (probe.lstrip("\t") if strip else probe) == delim:
                    break
                lines.append(line)
            body = "\n".join(lines)
            if not quoted and ("$(" in body or "`" in body):
                raise Deny("<<" + delim, "the heredoc holds `$(` or a backtick, which the shell would run; quote the end word "
                                         f"(<<'{delim}')")
            entry[4] = body
        self.pending_heredocs = []

    def word(self) -> Word:
        start = self.i
        segs: list = []
        subs: list = []

        def lit(text, quoted):
            if segs and segs[-1][0] == "lit" and segs[-1][2] == quoted:
                segs[-1] = ("lit", segs[-1][1] + text, quoted)
            else:
                segs.append(("lit", text, quoted))
        while self.i < self.n:
            c = self.s[self.i]
            if c in " \t\r\n" or c in OPERATOR_CHARS:
                break
            if c == "'":
                j = self.s.find("'", self.i + 1)
                if j < 0:
                    raise Deny(self.s[start:start + 40], "a quote is not closed")
                lit(self.s[self.i + 1:j], True)
                self.i = j + 1
            elif c == '"':
                self.i += 1
                while True:
                    if self.i >= self.n:
                        raise Deny(self.s[start:start + 40], "a quote is not closed")
                    d = self.s[self.i]
                    if d == '"':
                        self.i += 1
                        break
                    if d == "\\" and self.peek(1) in '"\\$`\n':
                        if self.peek(1) != "\n":
                            lit(self.peek(1), True)
                        self.i += 2
                    elif d == "$":
                        self.dollar(segs, subs, lit, True)
                    elif d == "`":
                        self.backtick(segs, subs)
                    else:
                        lit(d, True)
                        self.i += 1
                if not segs:
                    lit("", True)
            elif c == "\\":
                if self.i + 1 >= self.n:
                    raise Deny("\\", "the command ends in a backslash")
                if self.peek(1) != "\n":
                    lit(self.peek(1), True)
                self.i += 2
            elif c == "$":
                if self.peek(1) in ("'", '"'):
                    raise Deny(self.s[self.i:self.i + 12], "this kind of quoting is not read by the studio's command policy")
                self.dollar(segs, subs, lit, False)
            elif c == "`":
                self.backtick(segs, subs)
            else:
                lit(c, False)
                self.i += 1
        if self.i == start:
            raise Deny(self.s[start:start + 20], "this is not read by the studio's command policy")
        return Word(segs, self.s[start:self.i], subs)

    def backtick(self, segs, subs):
        j = self.s.find("`", self.i + 1)
        if j < 0:
            raise Deny("`", "a backtick is not closed")
        subs.append(self.s[self.i + 1:j])
        segs.append(("unknown", "the output of `" + self.s[self.i + 1:j][:40] + "`"))
        self.i = j + 1

    def dollar(self, segs, subs, lit, quoted):
        s, i = self.s, self.i
        nxt = s[i + 1:i + 2]
        if s[i:i + 3] == "$((":
            j = s.find("))", i + 3)
            body = s[i + 3:j] if j >= 0 else ""
            if j < 0 or not re.fullmatch(r"[\w\s+\-*/%()<>=!&|^~?:,$]*", body) or "$(" in body:
                raise Deny(s[i:i + 30], "this arithmetic is not read by the studio's command policy")
            lit("1", True)
            self.i = j + 2
        elif nxt == "(":
            depth, j, quote = 1, i + 2, ""
            while j < self.n and depth:
                ch = s[j]
                if quote:
                    if ch == "\\" and quote == '"':
                        j += 1
                    elif ch == quote:
                        quote = ""
                elif ch in "'\"":
                    quote = ch
                elif ch == "\\":
                    j += 1
                elif ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
                j += 1
            if depth:
                raise Deny(s[i:i + 30], "a `$(` is not closed")
            subs.append(s[i + 2:j - 1])
            segs.append(("unknown", "the output of $(" + s[i + 2:j - 1][:40] + ")"))
            self.i = j
        elif nxt == "{":
            j = s.find("}", i + 2)
            body = s[i + 2:j] if j >= 0 else ""
            if j < 0 or "$" in body or "`" in body or body.startswith("!"):
                raise Deny(s[i:i + 30], "this expansion is not read by the studio's command policy")
            if re.fullmatch(r"[A-Za-z_]\w*", body):
                segs.append(("var", body))
            elif re.fullmatch(r"#[A-Za-z_]\w*", body):
                lit("1", True)
            else:
                segs.append(("unknown", "${" + body + "}"))
            self.i = j + 1
        else:
            m = re.compile(r"[A-Za-z_]\w*").match(s, i + 1)
            if m:
                segs.append(("var", m.group(0)))
                self.i = m.end()
            elif nxt in ("?", "#", "$") and nxt:
                lit("0", True)
                self.i += 2
            elif nxt and (nxt.isdigit() or nxt in "@*!-"):
                segs.append(("unknown", "$" + nxt))
                self.i += 2
            else:
                lit("$", quoted)
                self.i += 1


# ---------------------------------------------------------------------------------------------------- the parser --

class Parser:
    """A syntax tree of the command: ("list", [(sep, node)]) | ("pipe", negated, [nodes]) | ("sub", list, redirs) |
    ("group", list, redirs) | ("for", name, words, body) | ("loop", cond, body) | ("if", [(cond, then)], else) |
    ("test", words) | ("simple", assignments, words, redirs)."""

    def __init__(self, text: str):
        if len(text) > MAX_LEN:
            raise Deny(text[:30] + "...", f"the command is longer than {MAX_LEN} characters")
        if "\x00" in text:
            raise Deny("\\0", "the command holds a zero byte")
        self.lex = Lexer(text)
        self.toks = self.lex.tokens()
        self.k = 0

    def peek(self):
        return self.toks[self.k] if self.k < len(self.toks) else None

    def is_op(self, *ops):
        t = self.peek()
        return t is not None and t[0] == "op" and t[1] in ops

    def reserved(self):
        t = self.peek()
        if t is not None and t[0] == "word":
            u = t[1].unquoted_literal()
            if u in RESERVED:
                return u
        return None

    def skip_newlines(self):
        while self.is_op("\n", ";"):
            self.k += 1

    def parse(self):
        node = self.list_(())
        if self.peek() is not None:
            t = self.peek()
            raise Deny(t[1] if t[0] == "op" else t[1].raw if t[0] == "word" else "redirection", "this is not expected here")
        return node

    def list_(self, stop: tuple):
        items = []
        sep = ";"
        while True:
            while self.is_op("\n", ";"):
                self.k += 1
                sep = ";"
            if self.peek() is None or (self.is_op(")") and ")" in stop) or self.reserved() in stop:
                break
            items.append((sep, self.pipeline()))
            if self.is_op("&&", "||"):
                sep = self.peek()[1]
                self.k += 1
                while self.is_op("\n"):
                    self.k += 1
                if self.peek() is None:
                    raise Deny(sep, "nothing follows")
            elif self.is_op(";", "\n"):
                sep = ";"
            elif self.peek() is None or (self.is_op(")") and ")" in stop) or self.reserved() in stop:
                break
            else:
                t = self.peek()
                raise Deny(t[1] if t[0] == "op" else getattr(t[1], "raw", "redirection"), "this is not expected here")
        return ("list", items)

    def pipeline(self):
        neg = False
        while self.reserved() in ("!", "time"):
            neg = neg or self.reserved() == "!"
            self.k += 1
        cmds = [self.command()]
        while self.is_op("|"):
            self.k += 1
            while self.is_op("\n"):
                self.k += 1
            cmds.append(self.command())
        return ("pipe", neg, cmds)

    def expect(self, word):
        if self.reserved() != word:
            t = self.peek()
            got = "the end" if t is None else t[1] if t[0] == "op" else getattr(t[1], "raw", "a redirection")
            raise Deny(str(got), f"`{word}` was expected here")
        self.k += 1

    def redirs(self):
        out = []
        while self.peek() is not None and self.peek()[0] == "redir":
            out.append(self.peek())
            self.k += 1
        return out

    def command(self):
        r = self.reserved()
        if self.is_op("("):
            self.k += 1
            if self.is_op("("):
                raise Deny("((", "an arithmetic command is not read by the studio's command policy")
            body = self.list_((")",))
            if not self.is_op(")"):
                raise Deny("(", "a `(` is not closed")
            self.k += 1
            return ("sub", body, self.redirs())
        if r == "{":
            self.k += 1
            body = self.list_(("}",))
            self.expect("}")
            return ("group", body, self.redirs())
        if r == "for":
            self.k += 1
            t = self.peek()
            name = t[1].unquoted_literal() if t is not None and t[0] == "word" else None
            if not name or not re.fullmatch(r"[A-Za-z_]\w*", name):
                raise Deny("for", "the loop's variable is not a plain name")
            self.k += 1
            words = None
            if self.reserved() == "in":
                self.k += 1
                words = []
                while self.peek() is not None and self.peek()[0] == "word":
                    words.append(self.peek()[1])
                    self.k += 1
            if words is None:
                raise Deny("for " + name, "a loop needs its list (`for x in ...`)")
            self.skip_newlines()
            self.expect("do")
            body = self.list_(("done",))
            self.expect("done")
            return ("for", name, words, body, self.redirs())
        if r in ("while", "until"):
            self.k += 1
            cond = self.list_(("do",))
            self.expect("do")
            body = self.list_(("done",))
            self.expect("done")
            return ("loop", cond, body, self.redirs())
        if r == "if":
            self.k += 1
            arms, other = [], None
            while True:
                cond = self.list_(("then",))
                self.expect("then")
                arms.append((cond, self.list_(("elif", "else", "fi"))))
                if self.reserved() == "elif":
                    self.k += 1
                    continue
                if self.reserved() == "else":
                    self.k += 1
                    other = self.list_(("fi",))
                self.expect("fi")
                break
            return ("if", arms, other, self.redirs())
        if r == "[[":
            self.k += 1
            words = []
            while self.reserved() != "]]":
                t = self.peek()
                if t is None:
                    raise Deny("[[", "a `[[` is not closed")
                if t[0] == "word":
                    words.append(t[1])
                elif not (t[0] == "op" and t[1] in ("&&", "||", "(", ")")) and not (t[0] == "redir" and t[2] in ("<", ">")):
                    raise Deny("[[", "this test is not read by the studio's command policy")
                self.k += 1
            self.k += 1
            return ("test", words)
        if r in ("case", "function", "select", "coproc", "esac", "then", "else", "elif", "fi", "do", "done", "}", "in", "]]"):
            raise Deny(r, "this is not read by the studio's command policy" if r in ("case", "function", "select", "coproc")
                       else "this is not expected here")
        assigns, words, reds = [], [], []
        while True:
            t = self.peek()
            if t is None or t[0] == "op":
                break
            self.k += 1
            if t[0] == "redir":
                reds.append(t)
                continue
            w = t[1]
            if not words:
                m = re.match(r"^([A-Za-z_]\w*)(\+?)=", w.raw)
                first = w.segs[0] if w.segs else None
                if m and first and first[0] == "lit" and not first[2] and first[1].startswith(m.group(0)):
                    rest = [("lit", first[1][len(m.group(0)):], False)] + list(w.segs[1:])
                    assigns.append((m.group(1), Word([s for s in rest if s[0] != "lit" or s[1] != "" or s[2]], w.raw, w.subs),
                                    bool(m.group(2))))
                    continue
            words.append(w)
        if not assigns and not words and not reds:
            t = self.peek()
            raise Deny(t[1] if t is not None and t[0] == "op" else "the command", "a command is missing here")
        if words and self.is_op("("):
            raise Deny(words[0].raw + "()", "a function definition is not read by the studio's command policy")
        return ("simple", assigns, words, reds)


# ---------------------------------------------------------------------------------------------------- the paths --

class Policy:
    def __init__(self, doc: dict):
        self.root = _real(doc["root"])
        self.read = [_real(p) for p in doc.get("read") or []]
        self.deny_write = [str(x).replace("\\", "/").strip("/").lower() for x in doc.get("deny_write") or []]
        self.shim = doc.get("shim")
        self.log = doc.get("log")

    def inside(self, path: str, roots) -> bool:
        return any(path == r or path.startswith(r.rstrip(os.sep) + os.sep) for r in roots)

    def sealed(self, path: str) -> bool:
        """The path is a sealed one, lies inside one, or (a folder) holds one."""
        if not self.inside(path, [self.root]):
            return False
        rel = [x for x in path[len(self.root):].replace("\\", "/").strip("/").lower().split("/") if x]
        for pat in self.deny_write:
            ps = pat.split("/")
            k = min(len(ps), len(rel))
            if k == len(ps) and all(fnmatch.fnmatchcase(b, a) for a, b in zip(ps, rel[:k])):
                return True
        return False

    def holds_sealed(self, path: str) -> bool:
        if not self.inside(path, [self.root]):
            return False
        rel = [x for x in path[len(self.root):].replace("\\", "/").strip("/").lower().split("/") if x]
        for pat in self.deny_write:
            ps = pat.split("/")
            if len(rel) < len(ps) and all(fnmatch.fnmatchcase(b, a) for a, b in zip(ps, rel)):
                return True
        return False


def _real(p: str) -> str:
    return os.path.normcase(os.path.realpath(os.path.abspath(str(p))))


def windows_path(text: str, cwd: str) -> str:
    """The path a shell word names, as an absolute Windows path (not yet resolved through links). Raises Deny for the
    forms that cannot lie in the agent's folder: the home folder, a network path, a drive-relative path, the shell's
    own root (`/tmp`, `/usr`, `/etc`)."""
    t = text
    if t in DEVICES:
        return t
    if t.startswith("~"):
        raise Deny(text, "it names the home folder, which is outside your folder")
    if t.startswith("//") or t.startswith("\\\\"):
        raise Deny(text, "a network path is outside your folder")
    m = re.match(r"^/([A-Za-z])(?:/|$)", t)
    if m:
        t = m.group(1).upper() + ":\\" + t[3:]
    elif t.startswith("/"):
        raise Deny(text, "it is outside your folder")
    if re.match(r"^[A-Za-z]:(?![\\/])", t):
        raise Deny(text, "a path relative to a drive is not allowed; write it relative to your folder")
    if not re.match(r"^[A-Za-z]:[\\/]", t):
        t = os.path.join(cwd, t)
    return os.path.normpath(t.replace("/", "\\") if os.name == "nt" else t)


def check_components(text: str, write: bool) -> None:
    if "{" in text and re.search(r"\{[^{}]*(,|\.\.)[^{}]*\}", text):
        raise Deny(text, "braces that the shell expands are not allowed in a path; write the paths out")
    parts = [x for x in re.split(r"[\\/]", text) if x]
    for i, x in enumerate(parts):
        if x in (".", ".."):
            continue
        if x.endswith((".", " ")):
            raise Deny(text, "a name that ends in a dot or a space is not allowed")
        if WIN_DEVICE.match(x):
            raise Deny(text, "it names a device")
        if any(c in x for c in "*?[") and x.startswith("."):
            raise Deny(text, "a pattern that starts with a dot could match `..`")
        if ":" in x and not (i == 0 and re.match(r"[A-Za-z]:", x)) and write:
            raise Deny(text, "a colon in a file name is not allowed")


class Checker:
    """Walks the syntax tree with what is known at each point: the folders the command could be in (`cwds`) and the
    possible values of each variable (`vars`: name -> set of texts, or None when not known)."""

    def __init__(self, policy: Policy):
        self.P = policy
        self.cwds = {policy.root}
        self.vars: dict = {}
        self.uses_python = False

    # ---- values
    def values(self, w: Word, loop: bool = False):
        """The texts the word can stand for (a set), or None when it is not known before the command runs."""
        for sub in w.subs:
            self.sub_command(sub)
        out = [""]
        for s in w.segs:
            if s[0] == "lit":
                out = [a + s[1] for a in out]
            elif s[0] == "var":
                v = self.vars.get(s[1], None) if s[1] in self.vars else None
                if v is None:
                    return None
                out = [a + b for a in out for b in v]
                if len(out) > MAX_COMBOS:
                    return None
            else:
                return None
        return set(out)

    def sub_command(self, text: str):
        """A command substitution runs like any command (in a subshell): it must be allowed itself."""
        saved = (set(self.cwds), dict(self.vars))
        self.walk(Parser(text).parse(), certain=True)
        self.cwds, self.vars = saved                  # a subshell: its `cd` and its variables end with it

    # ---- paths
    def path(self, text: str, write: bool, what: str = "") -> None:
        """`text` as a path from every folder the command could be in: inside the readable folders, and for a write
        inside the agent's folder and outside the sealed ones."""
        if text == "" or text == "-":
            return
        if text in DEVICES:
            return
        check_components(text, write)
        for cwd in sorted(self.cwds):
            full = _real(windows_path(text, cwd))
            if write:
                if not self.P.inside(full, [self.P.root]):
                    raise Deny(text, "it is outside your folder; a command writes only inside it")
                if self.P.sealed(full):
                    raise Deny(text, "the job's sealed tools and their settings are not written")
            elif not self.P.inside(full, [self.P.root] + self.P.read):
                raise Deny(text, "it is outside your folder; a command reads only inside it" + (f" ({what})" if what else ""))

    def word_path(self, w: Word, write: bool, what: str = "") -> None:
        vals = self.values(w)
        if vals is None:
            raise Deny(w.raw, "its value is not known before the command runs; write the path out")
        for v in vals:
            self.path(v, write, what)

    # ---- the tree
    def walk(self, node, certain: bool = True) -> None:
        kind = node[0]
        if kind == "list":
            for sep, child in node[1]:
                self.walk(child, certain and sep == ";")
        elif kind == "pipe":
            cmds = node[2]
            if len(cmds) == 1:
                self.walk(cmds[0], certain)
            for c in cmds if len(cmds) > 1 else ():   # each part of a pipe is a subshell: what it sets ends with it
                saved = (set(self.cwds), dict(self.vars))
                self.walk(c, True)
                self.cwds, self.vars = saved
        elif kind == "sub":
            saved = (set(self.cwds), dict(self.vars))
            self.walk(node[1], True)
            self.redirs(node[2])
            self.cwds, self.vars = saved
        elif kind == "group":
            self.walk(node[1], certain)
            self.redirs(node[2])
        elif kind == "for":
            _, name, words, body, reds = node
            vals: set | None = set()
            for w in words:
                v = self.values(w)
                if v is None:
                    vals = None
                    break
                vals |= v
            self.vars[name] = vals
            for _ in range(2):                    # twice: what the body sets is known to its own start
                self.walk(body, False)
            self.redirs(reds)
        elif kind == "loop":
            for _ in range(2):
                self.walk(node[1], False)
                self.walk(node[2], False)
            self.redirs(node[3])
        elif kind == "if":
            for cond, then in node[1]:
                self.walk(cond, False)
                self.walk(then, False)
            if node[2] is not None:
                self.walk(node[2], False)
            self.redirs(node[3])
        elif kind == "test":
            for w in node[1]:
                self.values(w)
        elif kind == "simple":
            self.simple(node, certain)
        else:   # pragma: no cover
            raise Deny(kind, "this is not read by the studio's command policy")

    def redirs(self, reds) -> None:
        for r in reds:
            _, fd, op, w, body = r
            if w is None or op == "<<":
                continue
            if op == "<<<":
                self.values(w)
                continue
            self.word_path(w, write=op != "<", what="a redirection")

    def assign(self, name: str, w: Word, append: bool, certain: bool, in_loop_guard: bool = True) -> None:
        if ENV_REFUSED.match(name):
            raise Deny(name + "=", "this variable changes how programs are found or run and is not set by a command")
        vals = self.values(w)
        if append or (not certain and any(s[0] != "lit" for s in w.segs)):
            vals = None                            # appended to, or set from another value where it may run again: not known
        if certain:
            self.vars[name] = vals
        elif name in self.vars:                    # it may or may not have run: either value
            old = self.vars[name]
            self.vars[name] = None if vals is None or old is None else old | vals
        else:
            self.vars[name] = None

    def simple(self, node, certain: bool) -> None:
        _, assigns, words, reds = node
        if not words:
            for name, w, app in assigns:
                self.assign(name, w, app, certain)
            self.redirs(reds)
            return
        for name, w, app in assigns:
            if ENV_REFUSED.match(name):
                raise Deny(name + "=", "this variable changes how programs are found or run and is not set by a command")
            self.values(w)
        cmd_vals = self.values(words[0])
        if cmd_vals is None or len(cmd_vals) != 1:
            raise Deny(words[0].raw, "the program's name must be written out")
        cmd = next(iter(cmd_vals))
        args = words[1:]
        self.redirs(reds)
        name = cmd[:-4] if cmd.lower().endswith(".exe") else cmd
        if "/" in cmd or "\\" in cmd:
            raise Deny(cmd, "a program is started by its name, not by a path; for a script of your own use `python <script>`")
        if cmd.lower() != name.lower() and name.lower() in PYTHON:
            raise Deny(cmd, "start Python as `python`")
        low = name.lower()
        for group, names in WHY_NOT.items():
            if low in names:
                raise Deny(cmd, WHY_TEXT[group])
        if re.fullmatch(r"python[0-9.]+", low) and low not in PYTHON:
            raise Deny(cmd, "start Python as `python`")
        if name in PYTHON:
            return self.python(args)
        if name == "cd":
            return self.cd(args, certain)
        if name == "export":
            for w in args:
                m = re.match(r"^([A-Za-z_]\w*)=", w.raw)
                if m:
                    lit0 = w.segs[0]
                    rest = [("lit", lit0[1][len(m.group(0)):], lit0[2])] + list(w.segs[1:]) if lit0[0] == "lit" else list(w.segs)
                    self.assign(m.group(1), Word(rest, w.raw, w.subs), False, certain)
                elif w.literal() is None or ENV_REFUSED.match(w.literal() or "") or (w.literal() or "").startswith("-"):
                    raise Deny(w.raw, "this is not exported by a command")
            return None
        if name == "set":
            for w in args:
                if not re.fullmatch(r"[-+][euxo]+|pipefail|errexit|nounset|xtrace", w.literal() or ""):
                    raise Deny("set " + w.raw, "only `set -e`, `-u`, `-x` and `-o pipefail` are allowed")
            return None
        if name == "unset":
            for w in args:
                if w.literal() in self.vars:
                    self.vars[w.literal()] = None
        if name == "read":
            for w in args:
                v = w.literal()
                if v and re.fullmatch(r"[A-Za-z_]\w*", v):
                    if ENV_REFUSED.match(v):
                        raise Deny(v, "this variable changes how programs are found or run and is not set by a command")
                    self.vars[v] = None
        if name == "printf" and args and args[0].literal() == "-v":
            v = args[1].literal() if len(args) > 1 else None
            if not v or ENV_REFUSED.match(v):
                raise Deny("printf -v", "this variable is not set by a command")
            self.vars[v] = None
        if name in SAFE_ARGS or name in ("set", "export"):
            for w in args:
                self.values(w)
            return None
        if name in READERS or name in WRITERS:
            return self.program(name, args)
        raise Deny(cmd, "it is not on the list of programs an agent's command may start (" + allowed_words() + ")")

    def cd(self, args, certain: bool) -> None:
        args = [a for a in args if a.literal() != "--"]
        if len(args) != 1:
            raise Deny("cd", "`cd` needs one folder inside your folder")
        vals = self.values(args[0])
        if vals is None:
            raise Deny(args[0].raw, "its value is not known before the command runs; write the folder out")
        new = set()
        for v in vals:
            if v in ("-", ""):
                raise Deny("cd " + v, "`cd` needs one folder inside your folder")
            check_components(v, False)
            for cwd in self.cwds:
                full = _real(windows_path(v, cwd))
                if not self.P.inside(full, [self.P.root] + [r for r in self.P.read if os.path.isdir(r)]):
                    raise Deny(v, "it is outside your folder; `cd` only into your own folders")
                new.add(full)
        self.cwds = new if certain else self.cwds | new

    def python(self, args) -> None:
        """`python ...`: the launcher on the path decides at run time what the code may do; here only its form."""
        self.uses_python = True
        i = 0
        while i < len(args):
            a = args[i].literal()
            if a is None:
                raise Deny(args[i].raw, "write Python's options and the script's path out")
            if a == "-c":
                if i + 1 >= len(args):
                    raise Deny("python -c", "the code is missing")
                self.values(args[i + 1])
                for w in args[i + 2:]:
                    self.values(w)
                return
            if a == "-m":
                if i + 1 >= len(args) or not re.fullmatch(r"[A-Za-z_][\w.]*", args[i + 1].literal() or ""):
                    raise Deny("python -m", "the module's name must be written out")
                for w in args[i + 2:]:
                    self.values(w)
                return
            if a == "-":
                for w in args[i + 1:]:
                    self.values(w)
                return
            if a in ("-X", "-W"):
                i += 2
                continue
            if a.startswith("-"):
                if not re.fullmatch(r"-[uBqOsSEIPbdv]+|--version|-V|-h|--help", a):
                    raise Deny("python " + a, "this option of Python is not allowed")
                i += 1
                continue
            self.path(a, write=False, what="the script")
            for w in args[i + 1:]:
                self.values(w)
            return

    def program(self, name: str, args) -> None:
        vals = [self.values(w) for w in args]
        value_opts = VALUE_OPTS.get(name, set())
        lits = [next(iter(v)) if v is not None and len(v) == 1 else None for v in vals]
        sed_in_place = False
        if name == "sed":
            sed_in_place = self.sed(args, lits)
        elif name in ("awk", "gawk"):
            self.awk(args, lits)
        elif name == "find":
            return self.find(args, vals)
        elif name == "sort":
            for x in lits:
                if x and x.startswith("--compress-program"):
                    raise Deny(x, "this option starts another program")
        elif name in ("grep", "egrep", "fgrep") and any(x and re.fullmatch(r"-[A-Za-z]*P[A-Za-z]*|--perl-regexp", x) for x in lits):
            pass
        elif name == "cp":
            for x in lits:
                if x and (re.fullmatch(r"-[A-Za-z]*f[A-Za-z]*", x) or x in ("--force", "--remove-destination")
                          or re.fullmatch(r"-[A-Za-z]*[sl][A-Za-z]*", x) or x in ("--symbolic-link", "--link")):
                    raise Deny("cp " + x, "copying with force or as a link is not allowed")
        elif name == "jq" and any(x in ("-i", "--in-place") for x in lits if x):
            raise Deny("jq -i", "this option is not allowed")
        elif name == "tee" and not args:
            return
        positional = []
        has_pattern_opt = any(x in PATTERN_FIRST.get(name, ()) for x in lits if x)
        skip = 0
        dashdash = False
        for w, v, x in zip(args, vals, lits):
            if skip:
                skip -= 1
                continue
            if x is not None and not dashdash and x == "--":
                dashdash = True
                continue
            if x is not None and not dashdash and x.startswith("-") and x != "-":
                if x in value_opts:
                    skip = 2 if (name, x) in TWO_VALUE else 1
                    continue
                self.option(name, w, x)
                continue
            positional.append((w, v))
        if name in PATTERN_FIRST and not has_pattern_opt and positional:
            self.values(positional[0][0])
            positional = positional[1:]
        if name in ("which", "type"):
            return
        write_all = name in ("tee", "touch", "mkdir")
        for k, (w, v) in enumerate(positional):
            if v is None:
                raise Deny(w.raw, "its value is not known before the command runs; write the path out")
            write = write_all or sed_in_place or (name == "cp" and k == len(positional) - 1) or (name == "uniq" and k == 1) \
                or (name == "xxd" and k == 1)
            for t in v:
                self.path(t, write)
                if name == "cp" and write:
                    for cwd in self.cwds:
                        if self.P.holds_sealed(_real(windows_path(t, cwd))):
                            raise Deny(t, "copying into a folder that holds the job's sealed tools is not allowed")

    def option(self, name: str, w: Word, x: str) -> None:
        """An option with its value attached (`--file=x`, `-ofile`): the value is a path when it looks like one."""
        if name == "sort" and (x == "-o" or x.startswith("-o") or x.startswith("--output")):
            val = x.split("=", 1)[1] if "=" in x else x[2:] if x.startswith("-o") and not x.startswith("--") else ""
            if not val:
                raise Deny("sort -o", "write the output with `>` inside your folder")
            return self.path(val, True)
        if name == "cp" and (x.startswith("-t") or x.startswith("--target-directory")):
            raise Deny("cp " + x, "give the target as the last argument")
        if "=" in x:
            val = x.split("=", 1)[1]
            if re.search(r"[\\/]|\.\.|^~", val):
                self.path(val, name in WRITERS)
            return None
        val = x[2:] if not x.startswith("--") else ""
        if re.search(r"[\\/]|\.\.|~", val):
            self.path(val, name in WRITERS)
        return None

    def sed(self, args, lits) -> bool:
        """sed's options and script; returns whether it changes its files in place (they are then checked as written)."""
        scripts, i, first, in_place = [], 0, True, False
        explicit = any(x in ("-e", "--expression", "-f", "--file") for x in lits if x)
        while i < len(args):
            x = lits[i]
            if x is None:
                raise Deny(args[i].raw, "write sed's script and files out")
            if x in ("-e", "--expression"):
                scripts.append(lits[i + 1] if i + 1 < len(lits) else None)
                i += 2
                continue
            if x in ("-f", "--file") or x.startswith("--file="):
                raise Deny("sed " + x, "a script file for sed is not allowed; give the script on the command")
            if x.startswith("-") and x != "-":
                if re.fullmatch(r"-[nEr]*i(\.\w+)?|--in-place(=\.\w+)?", x):
                    in_place = True
                elif not re.fullmatch(r"-[nEruzs]+|--quiet|--silent|--regexp-extended", x):
                    raise Deny("sed " + x, "this option of sed is not allowed")
            elif first and not explicit:
                scripts.append(x)
                first = False
            i += 1
        for s in scripts:
            if s is None:
                raise Deny("sed", "write sed's script out")
            if SED_OK.match(s) or SED_SUB.match(s):
                continue
            for piece in [p for p in re.split(r";|\n", s) if p.strip()]:
                if not (SED_OK.match(piece) or SED_SUB.match(piece)):
                    raise Deny("sed '" + s[:40] + "'", "only printing or deleting line ranges and simple substitutions are read "
                                                       "by the studio's command policy")
        return in_place

    def awk(self, args, lits) -> None:
        prog = None
        i = 0
        while i < len(args):
            x = lits[i]
            if x is None:
                raise Deny(args[i].raw, "write awk's program and files out")
            if x in ("-F", "-v"):
                i += 2
                continue
            if x.startswith("-") and x != "-":
                if not re.fullmatch(r"-F.+|-v.+", x):
                    raise Deny("awk " + x, "this option of awk is not allowed")
            elif prog is None:
                prog = x
            i += 1
        if prog is None or AWK_REFUSED.search(prog):
            raise Deny("awk", "an awk program that writes files, reads other input or starts programs is not allowed "
                              "(`>`, `|`, `getline`, `system`); use `python` for that")

    def find(self, args, vals) -> None:
        in_expr = False
        skip_path = False
        for w, v in zip(args, vals):
            x = next(iter(v)) if v is not None and len(v) == 1 else None
            if skip_path:
                skip_path = False
                if v is None:
                    raise Deny(w.raw, "its value is not known before the command runs; write the path out")
                for t in v:
                    self.path(t, False)
                continue
            if x is not None and (x.startswith("-") or x in ("(", ")", "!")) and x != "-":
                in_expr = True
                if x in FIND_REFUSED:
                    raise Deny("find " + x, "find may only list; it does not run, delete or write")
                if x in FIND_PATH_OPTS:
                    skip_path = True
                continue
            if in_expr:
                continue
            if v is None:
                raise Deny(w.raw, "its value is not known before the command runs; write the path out")
            for t in v:
                self.path(t, False)


def allowed_words() -> str:
    return "python, " + ", ".join(sorted(x for x in (READERS | WRITERS | {"echo", "printf", "test", "cd"}) if x not in ("gawk", "egrep", "fgrep", "dir")))


# -------------------------------------------------------------------------------------------------- the decision --

def decide(command: str, policy: Policy) -> tuple[bool, str, bool]:
    """(allowed, the one line why not, the command uses python). Anything the reader cannot follow is refused."""
    try:
        if not isinstance(command, str) or not command.strip():
            raise Deny("(empty)", "there is no command")
        ck = Checker(policy)
        ck.walk(Parser(command).parse())
        return True, "", ck.uses_python
    except Deny as e:
        return False, f"Not run: `{e.part}`: {e.why}.", False
    except RecursionError:
        return False, "Not run: the command is nested too deeply for the studio's command policy.", False
    except Exception as e:   # noqa: BLE001  (what the reader cannot follow is refused)
        return False, f"Not run: the studio's command policy could not read this command ({type(e).__name__}).", False


def sh_quote(s: str) -> str:
    return "'" + s.replace("'", "'\\''") + "'"


def msys_path(p: str) -> str:
    """`D:\\a b\\c` as Git Bash writes it (`/d/a b/c`)."""
    p = os.path.abspath(p)
    m = re.match(r"^([A-Za-z]):[\\/](.*)$", p)
    return "/" + m.group(1).lower() + "/" + m.group(2).replace("\\", "/") if m else p.replace("\\", "/")


def rewrite(command: str, policy: Policy) -> str:
    """The allowed command as it is run: from the agent's folder, with the policy's `shim` folder first on the path
    (so `python` is the guarded launcher whatever the shell's own start files put there)."""
    head = f"cd {sh_quote(msys_path(policy.root))} || exit 97\n"
    if policy.shim:
        head += f"export PATH={sh_quote(msys_path(policy.shim))}:\"$PATH\"\n"
    return head + command


def file_tool(tool: str, tool_input: dict, policy: Policy) -> tuple[bool, str]:
    """The Write and Edit tools: no file of the sealed tools is written (the folder itself is Claude Code's bound)."""
    p = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
    if not isinstance(p, str) or not p:
        return True, ""
    full = _real(p if os.path.isabs(p) else os.path.join(policy.root, p))
    if policy.sealed(full):
        return False, f"Not written: `{p}`: the job's sealed tools and their settings are not written."
    return True, ""


def answer(allow: bool, reason: str, updated: dict | None = None) -> dict:
    out = {"hookEventName": "PreToolUse", "permissionDecision": "allow" if allow else "deny",
           "permissionDecisionReason": reason or "allowed by the studio's command policy"}
    if allow and updated is not None:
        out["updatedInput"] = updated
    return {"hookSpecificOutput": out}


def _log(policy: Policy | None, row: dict) -> None:
    if policy is None or not policy.log:
        return
    try:
        with open(policy.log, "a", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    except OSError:
        pass


def main(argv=None) -> int:
    """The hook: the policy file as the one argument, Claude Code's event as JSON on the input, the answer on the output."""
    argv = list(sys.argv[1:] if argv is None else argv)
    policy = None
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        ev = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
        with open(argv[0], encoding="utf-8") as fh:
            policy = Policy(json.load(fh))
        tool, inp = ev.get("tool_name"), ev.get("tool_input") or {}
        if tool == "Bash":
            cmd = inp.get("command")
            ok, why, _py = decide(cmd, policy)
            if ok and inp.get("run_in_background"):
                ok, why = False, "Not run: a command is not started in the background."
            _log(policy, {"tool": "Bash", "allow": ok, "why": why, "command": cmd})
            out = answer(ok, why, dict(inp, command=rewrite(cmd, policy)) if ok else None)
        elif tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
            ok, why = file_tool(tool, inp, policy)
            if ok:
                return 0                          # nothing to say: Claude Code's own rules decide
            _log(policy, {"tool": tool, "allow": False, "why": why, "path": inp.get("file_path")})
            out = answer(False, why)
        else:
            return 0
    except Exception as e:   # noqa: BLE001  (a policy that cannot decide refuses)
        out = answer(False, f"Not run: the studio's command policy could not decide ({type(e).__name__}: {e}).")
        _log(policy, {"allow": False, "why": out["hookSpecificOutput"]["permissionDecisionReason"]})
    sys.stdout.write(json.dumps(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
