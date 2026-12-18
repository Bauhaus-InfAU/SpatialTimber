"""The command policy of the studio's agents: what a Bash call of the chat agent or of a job agent may run.

Claude Code calls this file before every Bash call of an agent (a PreToolUse hook, given with `--settings`; the file is
run by its path with `python -I`, standard library only). It reads the command, decides, and answers allow or deny with
one plain line that names the refused part. The same file decides the Write and Edit tools' paths (the sealed tools).

The boundary it keeps: an agent's commands read and write only inside the agent's own folder (and the folders the
policy file names as readable, the project's `brief/` for the chat agent), write nothing into the sealed `tools/`
folders, start no program that reaches the network and no other interpreter or shell, and see of the server's
environment only the names of `ENV_KEEP`.

The rule the reader is built on: it accepts only a shell language so small that it never has to predict what the shell
would evaluate. What bash would compute, expand in a second pass or decide at run time is refused, not guessed.

The accepted language (`Lexer`, `Parser`):

1. Words of plain text, '...' and "..." quotes, `\\` escapes; `$NAME` and `${NAME}` (nothing else in braces, `${#NAME}`
   as a number), `$?`, `$#`, `$$`; `$( ... )`, read with the same reader as the command itself. Refused: backticks,
   `$(( ))` and `$[ ]`, every `${...}` operator, `$'..'`, `~`, braces the shell expands, a carriage return or any other
   control character, process substitution, `&`, `case`, functions, `eval` and the like.
2. A variable is set only by a plain assignment, `for`, `read` or `printf -v`, always through `Checker.set_var`: a
   plain name that is not one the shell or a program reads (`PROTECTED`). Its value is followed; used outside quotes it
   must be known and hold only plain characters (no blank, no pattern), so the shell splits and expands nothing the
   reader did not see. Handing a variable to a program (`NAME=x program`, `export`) is for the names of `EXPORT_OK`.
3. Pipes, `&&`, `||`, `;`, `( )`, `{ }`, `for`, `while`, `until`, `if`, redirections and heredocs; `[[ ]]`, `test` and
   `[` only with file tests and text comparisons.
4. Every simple command is looked up in the table of programs (`PROGRAMS`, each with the exact options it may take,
   the shell's own harmless words, and `python`). A program that is not in the table is refused by name; the programs
   that carry a language or write and run by option (`sed`, `awk`, `jq`, `find`, `sort`, `tree`) are not in it: `python`
   does their work behind the guard.
5. Every path a command could touch (arguments, option values, redirect targets, `cd` targets, file tests, patterns)
   is resolved against every folder the command could be in at that point, through links and junctions
   (`os.path.realpath`), and must lie inside the allowed folders; a path that is written holds no pattern. What every
   branch and loop could leave behind is followed to a fixed point (`Checker.loop`).
6. `python` is not the interpreter itself: an allowed command is rewritten (`rewrite`) so that it starts in the
   agent's folder, with the environment cut down to `ENV_KEEP`, the shell's options in a known state, a `cd` that ends
   the command when it fails, and the policy's `shim` folder first on the path, where `python` is the guarded launcher
   (`sandbox/agentpy.py`): a sealed tool of the job (`python tools/<tool>.py`, known by its hash) runs as before, any
   other Python code runs behind the launcher's guard.

The policy file (JSON): {root, read: [...], deny_write: [...], shim, log}. `root` is the agent's folder (read and
write); `read` further folders or files it may read; `deny_write` paths under the root no command may write (a `*`
stands for one folder name); `shim` the folder put first on the path; `log` a file every decision is appended to.

What it does not do is said in `GAPS`; the tests' table is `tests/unit/test_studio_bashpolicy.py`, and
`tests/unit/test_studio_policy_real_shell.py` runs the allowed rows in a real shell and compares what they touched.
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import sys

FORMAT = "stc-studio-bash-policy@1"
GAPS = (
    "This is a guard rail, not the boundary. It keeps an agent that drifts, or follows a simple instruction hidden in "
    "what it reads, inside its folder; two independent reads each found ways around it within an hour, and a search "
    "that finds no more does not prove there are none. The boundary for agents a visitor can influence is the "
    "operating system: a separate Windows account with few rights (no access to the user's profile or to the "
    "project's private folders) and a firewall rule that leaves only 127.0.0.1.",
    "It is a reader of commands, not an operating-system sandbox: the agent's programs run as the studio's user, and "
    "what keeps them in the folder is this reader and the Python guard, nothing below them.",
    "Python code that loads numpy (or the studio's library, shapely, matplotlib, PIL, which load it) can read and write "
    "the memory of its own process through numpy and through `ctypes` data types, and so switch the "
    "Python guard off. Agents are told they may use these packages and the studio's library needs them, so this is "
    "left open and said here; no audit hook can close it.",
    "The fast designer of the shared library (`stc floorplan design`, used for fast design jobs and for filling the "
    "archive) does not run under this policy: its commands are decided by the fixed rules of its run folder's own "
    "settings file. What holds there, and for a job's agent while this policy is off, is less: the tool files are "
    "read-only and checked before every command (`stc.floorplan.toolseal`), a tool's wrapper refuses a path outside "
    "the folder, the environment is the short list, and the rules refuse the programs that write a file by an option.",
    "A program on the list with a way to write, read or run that its list of options does not show would get through; "
    "so would a difference between this reader and the shell that the tests have not found.",
    "It trusts that the agent's folder holds no link, junction or Windows shortcut (`.lnk`, which Git Bash follows as a "
    "link) that leads outside when a path is matched by a pattern or a program walks a folder (`cp -r`, `grep -r`, "
    "`ls -R`, `diff -r`); the commands that make links are refused, no command and no guarded script writes or renames "
    "to a `.lnk` file, and written-out paths are resolved through links and refused when a `.lnk` lies in the way.",
    "Python code runs behind an audit-hook guard (sandbox/agentpy.py), which Python's own documentation calls a guard "
    "and not a sandbox.",
    "A command may run until Claude Code's own time limit (`sleep`, a loop that does not end); nothing outlives it.",
    "The chat agent has the web tools: what it may read can leave the machine through them.",
)

# ---- the programs: each with the exact options it may take ---------------------------------------------------------
# flags: letters that take no value (they may be written together, `-la`); vals: letters that take a value (alone with
# the value as the next word, or first with the value attached, `-n5`); long / longvals: long options by their full
# name. A value's kind: "num" a number, "text" any text, "read" a path that is read, "text?" a value only with `=`.
# pos: what the other arguments are ("read", "write", or a name handled in `Checker.program`).
NUM = re.compile(r"[+-]?[0-9]+[A-Za-z]{0,2}", re.A)


def _spec(flags="", vals=None, long=(), longvals=None, pos="read", digits=False):
    return {"flags": flags, "vals": vals or {}, "long": frozenset(long), "longvals": longvals or {}, "pos": pos, "digits": digits}


PROGRAMS = {
    "cat": _spec("AbeEnstTvu", long=("--number", "--number-nonblank", "--show-all", "--show-ends", "--show-tabs", "--squeeze-blank",
                                     "--show-nonprinting")),
    "head": _spec("qvz", {"n": "num", "c": "num"}, ("--quiet", "--silent", "--verbose"), {"--lines": "num", "--bytes": "num"}, digits=True),
    "tail": _spec("qvz", {"n": "num", "c": "num"}, ("--quiet", "--silent", "--verbose"), {"--lines": "num", "--bytes": "num"}, digits=True),
    "wc": _spec("cmlwL", long=("--bytes", "--chars", "--lines", "--words", "--max-line-length")),
    "cut": _spec("snz", {"d": "text", "f": "text", "c": "text", "b": "text"}, ("--complement", "--only-delimited"),
                 {"--delimiter": "text", "--fields": "text", "--characters": "text", "--bytes": "text", "--output-delimiter": "text"}),
    "grep": _spec("EFGPivwxclLnHhoqsrIabzUT", {"e": "text", "f": "read", "m": "num", "A": "num", "B": "num", "C": "num"},
                  ("--ignore-case", "--invert-match", "--word-regexp", "--line-regexp", "--count", "--files-with-matches",
                   "--files-without-match", "--line-number", "--with-filename", "--no-filename", "--only-matching", "--quiet",
                   "--silent", "--no-messages", "--recursive", "--extended-regexp", "--fixed-strings", "--basic-regexp",
                   "--perl-regexp", "--text", "--null-data", "--line-buffered"),
                  {"--include": "text", "--exclude": "text", "--exclude-dir": "text", "--max-count": "num", "--regexp": "text",
                   "--file": "read", "--color": "text?", "--colour": "text?", "--after-context": "num", "--before-context": "num",
                   "--context": "num"}, pos="grep", digits=True),
    "diff": _spec("qsucyiwbBarNEZtT", {"U": "num", "C": "num", "W": "num", "I": "text", "x": "text"},
                  ("--brief", "--report-identical-files", "--ignore-case", "--ignore-all-space", "--ignore-space-change",
                   "--ignore-blank-lines", "--recursive", "--new-file", "--side-by-side", "--text", "--strip-trailing-cr",
                   "--suppress-common-lines", "--expand-tabs"),
                  {"--unified": "text?", "--context": "text?", "--color": "text?", "--label": "text", "--width": "num", "--exclude": "text"}),
    "ls": _spec("aAlhRrtS1FdpsingoGXUcuCmxkqQNBbvf", {"I": "text", "w": "num", "T": "num"},
                ("--all", "--almost-all", "--human-readable", "--recursive", "--reverse", "--group-directories-first", "--full-time",
                 "--si", "--size", "--classify", "--directory", "--no-group", "--numeric-uid-gid", "--literal", "--escape",
                 "--file-type", "--inode", "--author"),
                {"--color": "text?", "--sort": "text", "--time": "text", "--time-style": "text", "--ignore": "text", "--hide": "text",
                 "--width": "num", "--indicator-style": "text", "--format": "text", "--block-size": "text", "--quoting-style": "text"}),
    "uniq": _spec("cduiDz", {"f": "num", "s": "num", "w": "num"}, ("--count", "--repeated", "--unique", "--ignore-case"),
                  {"--skip-fields": "num", "--skip-chars": "num", "--check-chars": "num", "--all-repeated": "text?", "--group": "text?"},
                  pos="uniq"),
    "md5sum": _spec("bt", long=("--binary", "--text", "--tag")),
    "sha256sum": _spec("bt", long=("--binary", "--text", "--tag")),
    "tee": _spec("ai", long=("--append", "--ignore-interrupts"), pos="write"),
    "touch": _spec("acm", {"d": "text", "t": "num"}, ("--no-create",), {"--date": "text"}, pos="write"),
    "mkdir": _spec("pv", long=("--parents", "--verbose"), pos="write"),
    "cp": _spec("rRpvnuT", long=("--recursive", "--verbose", "--no-clobber", "--update", "--no-target-directory", "--preserve"), pos="cp"),
    "date": _spec("uRI", {"d": "text"}, ("--utc", "--universal", "--rfc-email"), {"--date": "text", "--iso-8601": "text?"},
                  pos="date"),
    "which": _spec(pos="name"),
    "type": _spec(pos="name"),
}
# the shell's own words and small programs that touch no file whatever their arguments are
SAFE_ARGS = {"echo", "true", "false", ":", "seq", "sleep", "expr", "basename", "dirname", "pwd", "tr", "exit"}
# the shell's own words that are harmless only without arguments (an option of theirs can change a variable)
NO_ARGS = {"wait"}
SHELL_WORDS = {"cd", "export", "set", "unset", "read", "printf", "test", "["}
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
              "shift", "history", "fc", "bind", "complete", "compgen", "pushd", "popd", "dirs", "su", "reg", "sc", "net",
              "schtasks", "wmic", "tasklist", "setx", "hash", "break", "continue", "caller", "times", "suspend", "logout"),
    "python": ("sed", "awk", "gawk", "jq", "find", "sort", "tree", "xxd", "od", "hexdump", "strings", "stat", "file", "du", "nl",
               "tac", "rev", "fold", "paste", "column", "comm", "cmp", "cksum", "sha1sum", "realpath", "readlink", "dir", "egrep",
               "fgrep", "less", "more", "vi", "vim", "nano"),
}
WHY_TEXT = {
    "network": "it can reach the network or fetch programs, and an agent's commands stay on this machine",
    "interpreter": "it is another interpreter or shell; use `python` for code of your own",
    "delete": "it deletes, moves or changes files in a way the studio does not allow from a command; write files with the Write tool",
    "shell": "it changes how later commands run or runs text as a command",
    "python": "it is not among the programs of an agent's command; read and search with the Read, Grep and Glob tools or `grep`, "
              "`head`, `tail`, `cat`, change a file with the Edit tool, and compute, sort or list with `python -c \"<code>\"`",
}
# the environment an agent's command and the tools it starts see: these names and every `STC_` name, nothing else
ENV_KEEP = ("PATH", "PWD", "SHLVL", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "OS", "NUMBER_OF_PROCESSORS",
            "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "PROCESSOR_REVISION", "USERPROFILE", "HOMEDRIVE",
            "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMW6432", "COMMONPROGRAMFILES",
            "COMMONPROGRAMW6432", "ALLUSERSPROFILE", "PUBLIC", "USERNAME", "USERDOMAIN", "COMPUTERNAME", "LANG", "LC_ALL", "LC_CTYPE",
            "TZ", "TERM", "MSYSTEM", "PYTHONIOENCODING", "PYTHONUTF8", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE")
ENV_KEEP_PREFIX = "STC_"
# the variables a command may hand to a program (`NAME=x program`, `export NAME=x`)
EXPORT_OK = ("PYTHONIOENCODING", "PYTHONUTF8", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE")
# the names no command sets: what the shell reads or sets by itself, and what is in the environment of its programs
# (`rewrite` makes every name it keeps upper case, so a lower-case `path` or `tmp` is a variable of the command's own)
PROTECTED = re.compile(
    r"^(_|cd|histchars|auto_resume|__stc.*|.*PATH|PATHEXT|PYTHON.*|LD_.*|DYLD_.*|BASH.*|ENV|IFS|SHELL.*|PS[0-9]|PROMPT.*|HOME.*|USER.*|TMP|TEMP|TMPDIR|GLOBIGNORE|"
    r"HIST.*|COMSPEC|SYSTEM.*|WINDIR|MSYS.*|CYGWIN.*|MINGW.*|NODE_.*|GIT_.*|EDITOR|VISUAL|PAGER|LESS.*|REPLY|RANDOM|SRANDOM|SECONDS|"
    r"LINENO|OPTIND|OPTARG|OPTERR|PWD|OLDPWD|PPID|E?UID|GROUPS|FUNCNAME|FUNCNEST|DIRSTACK|PIPESTATUS|HOST.*|MACHTYPE|OSTYPE|OS|"
    r"POSIX.*|EXECIGNORE|FIGNORE|INPUTRC|INSIDE_EMACS|EMACS|MAIL.*|TIMEFORMAT|TMOUT|COLUMNS|LINES|EPOCH.*|COMP_.*|COMPREPLY|COPROC|"
    r"FCEDIT|IGNOREEOF|SHLVL|TERM.*|CHILD_MAX|READLINE.*|MAPFILE|LANG.*|LC_.*|TZ|TEXTDOMAIN.*|STC_.*|CLAUDE.*|"
    r"ANTHROPIC.*|LOGNAME|APPDATA|LOCALAPPDATA|PROGRAM.*|COMMONPROGRAM.*|PROCESSOR_.*|NUMBER_OF_PROCESSORS|COMPUTERNAME|"
    r"ALLUSERSPROFILE|PUBLIC|MPL.*)$", re.A)
NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*", re.A)
SAFE_UNQUOTED = re.compile(r"[A-Za-z0-9_./:@%+=,-]+", re.A)
GLOB_CHARS = "*?["
FILE_TESTS = {"-e", "-f", "-d", "-s", "-r", "-w", "-x", "-L", "-h"}
TEXT_TESTS = {"-n", "-z"}
TEXT_COMPARE = {"=", "==", "!="}
PRINTF_STORES = re.compile(r"%[^%A-Za-z]*[hlLjztq]*n")
DEVICES = {"/dev/null", "/dev/stdin", "/dev/stdout", "/dev/stderr", "/dev/tty", "/dev/zero"}
WIN_DEVICE = re.compile(r"^(nul|con|prn|aux|com[0-9]|lpt[0-9]|conin\$|conout\$)(\..*)?$", re.I)
OPERATOR_CHARS = "|&;()<>\n"
RESERVED = {"for", "while", "until", "if", "then", "else", "elif", "fi", "do", "done", "{", "}", "!", "time", "case", "esac",
            "function", "select", "[[", "]]", "in", "coproc"}
REDIRECTION = re.compile(r"([0-9]*)(<<<|<<-?|<&|>&|>>|>\||<>|&>>|&>|<|>)")
MAX_COMBOS = 48
MAX_LEN = 20000
MAX_NEST = 6
MAX_PASSES = 12
MAX_LOOP_NEST = 3      # loops inside loops: the walk to a fixed point multiplies with every level
MAX_WORK = 4000        # parts of the command walked in all, the repeated walks of loops included
NOT_READ = "this is not read by the studio's command policy"


class Deny(Exception):
    """The command is refused: `part` is the text that is refused, `why` one plain clause."""

    def __init__(self, part: str, why: str):
        super().__init__(f"{part}: {why}")
        self.part, self.why = part, why


# ----------------------------------------------------------------------------------------------------- the lexer --

class Word:
    """One shell word: `segs` is a list of ("lit", text, quoted) | ("var", name, quoted) | ("num", what, quoted) |
    ("unknown", what, quoted); `raw` its text; `subs` the tokens of each `$( )` in it; `seen` whether the checker has
    read it."""
    __slots__ = ("segs", "raw", "subs", "seen")

    def __init__(self, segs, raw, subs=()):
        self.segs, self.raw, self.subs, self.seen = segs, raw, list(subs), False

    def literal(self) -> str | None:
        """The word's text when it is wholly literal, else None."""
        return "".join(s[1] for s in self.segs) if all(s[0] == "lit" for s in self.segs) else None

    def unquoted_literal(self) -> str | None:
        return "".join(s[1] for s in self.segs) if all(s[0] == "lit" and not s[2] for s in self.segs) else None

    def has_pattern(self) -> bool:
        """An unquoted `*`, `?` or `[` that the shell would match against file names."""
        return any(s[0] == "lit" and not s[2] and any(c in s[1] for c in GLOB_CHARS) for s in self.segs)


class Lexer:
    """Tokens of a shell command: ("word", Word) | ("op", text) | ("redir", fd, op, Word or None, heredoc body or None).
    `depth` is 0 for the command and counts up inside `$( )`, which is read by a lexer of its own on the same text up to
    the `)` that closes it: there is one reading of the text, the one that is then checked."""

    def __init__(self, text: str, start: int = 0, depth: int = 0, registry: list | None = None):
        self.s, self.i, self.n = text, start, len(text)
        self.depth = depth
        self.registry = registry if registry is not None else []
        self.pending_heredocs: list = []
        self.closed = False

    def peek(self, k=0):
        return self.s[self.i + k] if self.i + k < self.n else ""

    def tokens(self) -> list:
        out, parens = [], 0
        while True:
            t = self.next()
            if t is None:
                break
            if self.depth and t[0] == "op":
                if t[1] == "(":
                    parens += 1
                elif t[1] == ")":
                    if parens == 0:
                        self.closed = True
                        break
                    parens -= 1
            out.append(t)
        if self.pending_heredocs:
            raise Deny("<<", "the heredoc has no body")
        if self.depth and not self.closed:
            raise Deny("$(", "a `$(` is not closed")
        return out

    def skip_blank(self):
        while self.i < self.n:
            c = self.s[self.i]
            if c in " \t":
                self.i += 1
            elif c == "\\" and self.peek(1) == "\n":
                self.i += 2
            else:
                break

    def next(self):
        self.skip_blank()
        if self.i >= self.n:
            return None
        c = self.s[self.i]
        if c == "#":                                   # a comment to the end of the line
            if self.depth:
                raise Deny("#", "a comment inside `$( )` is not read by the studio's command policy")
            while self.i < self.n and self.s[self.i] != "\n":
                self.i += 1
            return self.next()
        if c == "\n":
            self.i += 1
            self.read_heredocs()
            return ("op", "\n")
        two = self.s[self.i:self.i + 2]
        if c in "0123456789<>&":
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
        m = REDIRECTION.match(self.s, self.i)
        if not m:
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
            m2 = re.compile(r"([0-9]+|-)(?=[ \t\n;|&()<>]|$)").match(self.s, self.i)
            if m2:
                self.i = m2.end()
                return ("redir", fd, op + m2.group(1), None, None)
            if op == "<&":
                raise Deny("<&", "this redirection is not read by the studio's command policy")
            op = "&>"                                   # `>& file` is `&> file`
        self.skip_blank()
        if self.i >= self.n or self.s[self.i] in OPERATOR_CHARS or self.s[self.i] == "#":
            raise Deny(op, "the redirection has no target")
        w = self.word()
        if op.startswith("<<") and op != "<<<":
            if self.depth:
                raise Deny("<<", "a heredoc inside `$( )` is not read by the studio's command policy")
            delim = w.literal()
            if delim is None or not delim or "\n" in delim:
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
                if (line.lstrip("\t") if strip else line) == delim:
                    break
                if not quoted and line.endswith("\\"):
                    raise Deny("<<" + delim, "a line of the heredoc ends in a backslash, which the shell joins with the next line; "
                                             f"quote the end word (<<'{delim}')")
                lines.append(line)
            body = "\n".join(lines)
            if not quoted and ("`" in body or "$(" in body or "$[" in body or re.search(r"\$\{(?![A-Za-z_][A-Za-z0-9_]*\})", body)):
                raise Deny("<<" + delim, "the heredoc holds `$(`, a backtick or a `${...}` the shell would work out; quote the "
                                         f"end word (<<'{delim}')")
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
            if c in " \t\n" or c in OPERATOR_CHARS:
                break
            if c == "'":
                j = self.s.find("'", self.i + 1)
                if j < 0:
                    raise Deny(self.s[start:start + 40], "a quote is not closed")
                lit(self.s[self.i + 1:j], True)
                self.i = j + 1
            elif c == '"':
                self.i += 1
                lit("", True)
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
                        raise Deny("`", "backticks are not read by the studio's command policy; write `$( )`")
                    else:
                        lit(d, True)
                        self.i += 1
            elif c == "\\":
                if self.i + 1 >= self.n:
                    raise Deny("\\", "the command ends in a backslash")
                if self.peek(1) != "\n":
                    lit(self.peek(1), True)
                self.i += 2
            elif c == "$":
                self.dollar(segs, subs, lit, False)
            elif c == "`":
                raise Deny("`", "backticks are not read by the studio's command policy; write `$( )`")
            elif c == "~" and (self.i == start or (self.s[self.i - 1] in "=:" and re.match(r"[A-Za-z_][A-Za-z0-9_]*=", self.s[start:self.i]))):
                raise Deny(self.s[start:start + 40], "it names the home folder, which is outside your folder")
            else:
                lit(c, False)
                self.i += 1
        if self.i == start:
            raise Deny(self.s[start:start + 20], NOT_READ)
        bare = "".join(s[1] for s in segs if s[0] == "lit" and not s[2])
        whole = "".join(s[1] for s in segs) if all(s[0] == "lit" and not s[2] for s in segs) else None
        if ("{" in bare or "}" in bare) and whole not in ("{", "}", "{}"):
            raise Deny(self.s[start:self.i][:60], "braces that the shell expands are not allowed; write the words out or quote them")
        w = Word(segs, self.s[start:self.i], subs)
        self.registry.append(w)
        return w

    def dollar(self, segs, subs, lit, quoted):
        s, i = self.s, self.i
        nxt = s[i + 1:i + 2]
        if nxt == "(":
            if s[i + 2:i + 3] == "(":
                raise Deny(s[i:i + 30], "arithmetic is not read by the studio's command policy; compute in `python -c`")
            if self.depth >= MAX_NEST:
                raise Deny(s[i:i + 30], "`$( )` is nested too deeply")
            sub = Lexer(s, i + 2, self.depth + 1, self.registry)
            subs.append(sub.tokens())
            self.i = sub.i
            segs.append(("unknown", "the output of " + s[i:self.i][:44], quoted))
        elif nxt == "{":
            m = re.compile(r"\{(#?)([A-Za-z_][A-Za-z0-9_]*)\}", re.A).match(s, i + 1)
            if not m:
                raise Deny(s[i:i + 30], "only `${NAME}` is read by the studio's command policy; work the value out in `python -c`")
            segs.append(("num", m.group(0), quoted) if m.group(1) else ("var", m.group(2), quoted))
            self.i = m.end()
        elif nxt == "[":
            raise Deny(s[i:i + 30], "arithmetic is not read by the studio's command policy; compute in `python -c`")
        elif nxt in ("'", '"') and nxt and not quoted:
            raise Deny(s[i:i + 12], "this kind of quoting is not read by the studio's command policy")
        else:
            m = NAME.match(s, i + 1)
            if m:
                segs.append(("var", m.group(0), quoted))
                self.i = m.end()
            elif nxt and nxt in "?#$":
                segs.append(("num", "$" + nxt, quoted))
                self.i += 2
            elif nxt and nxt in "@*":
                raise Deny("$" + nxt, "the shell's own arguments are not read by the studio's command policy")
            elif nxt and nxt in "0123456789!-":
                segs.append(("unknown", "$" + nxt, quoted))
                self.i += 2
            else:
                lit("$", quoted)
                self.i += 1


# ---------------------------------------------------------------------------------------------------- the parser --

def lex(text: str) -> tuple[list, list]:
    """The command's tokens and every word in it (the words inside `$( )` too)."""
    if len(text) > MAX_LEN:
        raise Deny(text[:30] + "...", f"the command is longer than {MAX_LEN} characters")
    for c in text:
        if (c < " " and c not in "\n\t") or c == "\x7f":
            raise Deny("\\r" if c == "\r" else "\\x%02x" % ord(c),
                       "the command holds a carriage return or another control character; write it with plain line ends")
    lx = Lexer(text)
    return lx.tokens(), lx.registry


class Parser:
    """A syntax tree of the tokens: ("list", [(sep, node)]) | ("pipe", negated, [nodes]) | ("sub", list, redirs) |
    ("group", list, redirs) | ("for", name, words, body, redirs) | ("loop", cond, body, redirs) |
    ("if", [(cond, then)], else, redirs) | ("test", items) | ("simple", assignments, words, redirs)."""

    def __init__(self, toks: list):
        self.toks = toks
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

    @staticmethod
    def show(t) -> str:
        return "the end" if t is None else t[1] if t[0] == "op" else t[1].raw if t[0] == "word" else "a redirection"

    def parse(self):
        node = self.list_(())
        if self.peek() is not None:
            raise Deny(self.show(self.peek()), "this is not expected here")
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
                raise Deny(self.show(self.peek()), "this is not expected here")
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
            raise Deny(str(self.show(self.peek())), f"`{word}` was expected here")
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
            if not name or not NAME.fullmatch(name):
                raise Deny("for", "the loop's variable is not a plain name")
            t[1].seen = True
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
            items = []
            while self.reserved() != "]]":
                t = self.peek()
                if t is None:
                    raise Deny("[[", "a `[[` is not closed")
                if t[0] == "word":
                    items.append(t[1])
                elif t[0] == "op" and t[1] in ("&&", "||"):
                    items.append(t[1])
                else:
                    raise Deny("[[", "only file tests (`-f`, `-d`, `-e`, `-s`), `-n`, `-z`, `=` and `!=` are read in a test; "
                                     "compare anything else in `python -c`")
                self.k += 1
            self.k += 1
            return ("test", items)
        if r in ("case", "function", "select", "coproc", "esac", "then", "else", "elif", "fi", "do", "done", "}", "in", "]]"):
            raise Deny(r, NOT_READ if r in ("case", "function", "select", "coproc") else "this is not expected here")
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
                m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)(\+?)=", w.raw, re.A)
                first = w.segs[0] if w.segs else None
                if m and first and first[0] == "lit" and not first[2] and first[1].startswith(m.group(0)):
                    if m.group(2):
                        raise Deny(m.group(0), "adding to a variable is not read by the studio's command policy; set it in one piece")
                    rest = [("lit", first[1][len(m.group(0)):], False)] + list(w.segs[1:])
                    value = Word([s for s in rest if s[0] != "lit" or s[1] != "" or s[2]], w.raw, w.subs)
                    w.seen = True                      # its parts are read through `value`
                    assigns.append((m.group(1), value))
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
        if any(c in x for c in GLOB_CHARS) and x.startswith("."):
            raise Deny(text, "a pattern that starts with a dot could match `..`")
        if ":" in x and not (i == 0 and re.match(r"[A-Za-z]:", x)) and write:
            raise Deny(text, "a colon in a file name is not allowed")


def no_shortcut(text: str, roots, *paths: str) -> None:
    """Git Bash follows a Windows shortcut (`name.lnk`) as a link called `name`; Windows itself does not, so
    `os.path.realpath` would call a path through one inside. No path names a `.lnk` file, and no part of a path below
    the allowed folders (`roots`) has a `.lnk` file beside it."""
    tops = {os.path.normcase(r) for r in roots}
    for p in paths:
        if p in DEVICES:
            continue
        cur = p
        while True:
            head, tail = os.path.split(cur)
            if not tail or os.path.normcase(cur) in tops:
                break
            if tail.lower().endswith(".lnk"):
                raise Deny(text, "a shortcut file (`.lnk`) is not read, written or passed through by a command")
            if os.path.lexists(cur + ".lnk"):
                raise Deny(text, "a shortcut file (`.lnk`) with this name lies in the way; a command does not pass through one")
            cur = head


class Checker:
    """Walks the syntax tree with what is known at each point: the folders the command could be in (`cwds`) and the
    possible values of each variable (`vars`: name -> set of texts, or None when not known; a name that is not there
    was never set by the command and is not known either). Where the command may or may not have run a part (`&&`,
    `||`, `if`, a loop), what holds after it is the union of both (`merge`)."""

    def __init__(self, policy: Policy):
        self.P = policy
        self.cwds = {policy.root}
        self.vars: dict = {}
        self.uses_python = False
        self.programs: set = set()                    # the name of every program and shell word the command starts
        self.writes: set = set()                      # every path the command itself may write (resolved)
        self.work = 0                                 # parts walked so far (`MAX_WORK`)
        self.loops = 0                                # loops the walk is inside of (`MAX_LOOP_NEST`)

    # ---- what is known
    def snap(self):
        return set(self.cwds), dict(self.vars)

    def put(self, state) -> None:
        self.cwds, self.vars = set(state[0]), dict(state[1])

    @staticmethod
    def merge(a, b):
        """What holds when either `a` or `b` is the case."""
        out = {}
        for name in set(a[1]) | set(b[1]):
            x, y = a[1].get(name), b[1].get(name)
            out[name] = None if name not in a[1] or name not in b[1] or x is None or y is None else x | y
            if out[name] is not None and len(out[name]) > MAX_COMBOS:
                out[name] = None
        return a[0] | b[0], out

    # ---- values
    def values(self, w: Word, split: bool = True):
        """The texts the word can stand for (a set), or None when it is not known before the command runs. Every
        `$( )` in the word is checked as a command of its own. `split`: the word is one the shell splits and matches
        against file names after it has put the values in (an argument, a redirect target, a loop's list): a variable
        outside quotes must then be known and plain, and a pattern must stay inside the readable folders."""
        w.seen = True
        for toks in w.subs:
            self.sub_command(toks)
        out = [""]
        known = True
        for s in w.segs:
            if s[0] == "lit":
                out = [a + s[1] for a in out]
                continue
            v = self.vars.get(s[1]) if s[0] == "var" else None
            if split and not s[2] and s[0] != "num":
                if v is None:
                    raise Deny(w.raw, "its value is not known before the command runs and it stands outside quotes; put it in "
                                      "double quotes")
                if not all(SAFE_UNQUOTED.fullmatch(x) for x in v):
                    raise Deny(w.raw, "its value is empty or holds a blank or a pattern and it stands outside quotes; put it in "
                                      "double quotes")
            if v is None:
                known = False
                continue
            out = [a + b for a in out for b in v]
            if len(out) > MAX_COMBOS:
                known = False
        vals = set(out) if known else None
        if split and w.has_pattern():
            if vals is None:
                raise Deny(w.raw, "a pattern next to a value that is not known before the command runs; write the path out")
            for v in vals:
                self.path(v, False, "a pattern")
        return vals

    def sub_command(self, toks: list):
        """A command substitution runs like any command (in a subshell): it must be allowed itself."""
        saved = self.snap()
        self.walk(Parser(toks).parse())
        self.put(saved)                               # a subshell: its `cd` and its variables end with it

    def set_var(self, name: str, vals) -> None:
        """The one place a variable is set (an assignment, `for`, `read`, `printf -v`, `unset`): a plain name that is
        not one the shell or a program reads."""
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise Deny(str(name)[:40], "a variable needs a plain name (letters, digits, `_`)")
        if PROTECTED.match(name):
            raise Deny(name + "=", "this variable changes how programs are found or run and is not set by a command")
        self.vars[name] = vals

    # ---- paths
    def path(self, text: str, write: bool, what: str = "") -> None:
        """`text` as a path from every folder the command could be in: inside the readable folders, and for a write
        inside the agent's folder and outside the sealed ones."""
        if text == "":
            raise Deny('""', "an empty path")
        if text == "-" and not write:
            return
        if text in DEVICES:
            return
        if write and any(c in text for c in GLOB_CHARS):
            raise Deny(text, "a path that is written holds no pattern (`*`, `?`, `[`); write the path out")
        check_components(text, write)
        for cwd in sorted(self.cwds):
            plain = windows_path(text, cwd)
            full = _real(plain)
            no_shortcut(text, [self.P.root] + self.P.read, plain, full)
            if write:
                if not self.P.inside(full, [self.P.root]):
                    raise Deny(text, "it is outside your folder; a command writes only inside it")
                if self.P.sealed(full):
                    raise Deny(text, "the job's sealed tools and their settings are not written")
                self.writes.add(full)
            elif not self.P.inside(full, [self.P.root] + self.P.read):
                raise Deny(text, "it is outside your folder; a command reads only inside it" + (f" ({what})" if what else ""))

    def paths(self, w: Word, vals, write: bool, what: str = "") -> None:
        if vals is None:
            raise Deny(w.raw, "its value is not known before the command runs; write the path out")
        for v in vals:
            self.path(v, write, what)

    # ---- the tree
    def walk(self, node) -> None:
        kind = node[0]
        self.work += 1
        if self.work > MAX_WORK:
            raise Deny("the command", "it is too long or too deeply nested for the studio's command policy; split it into several commands")
        reds = node[-1] if kind in ("group", "for", "loop", "if", "simple") else ()
        if any(self.may_fail(r) for r in reds):
            # a redirection that cannot be opened (no such file, no such folder) and the command it belongs to is not
            # run at all: what held before it holds after it too
            before = self.snap()
            self.walk_one(node)
            self.put(self.merge(before, self.snap()))
            return
        self.walk_one(node)

    @staticmethod
    def may_fail(red) -> bool:
        _, fd, op, w, body = red
        return w is not None and op not in ("<<", "<<<") and w.literal() != "/dev/null"

    def walk_one(self, node) -> None:
        kind = node[0]
        if kind == "list":
            before = None
            for sep, child in node[1]:
                if sep == ";":
                    self.walk(child)
                else:                                 # after `&&` or `||` the part may or may not run
                    before = self.snap()
                    self.walk(child)
                    self.put(self.merge(before, self.snap()))
        elif kind == "pipe":
            cmds = node[2]
            if len(cmds) == 1:
                self.walk(cmds[0])
            for c in cmds if len(cmds) > 1 else ():   # each part of a pipe is a subshell: what it sets ends with it
                saved = self.snap()
                self.walk(c)
                self.put(saved)
        elif kind == "sub":
            saved = self.snap()
            self.redirs(node[2])                      # a redirection is opened before the part it belongs to runs
            self.walk(node[1])
            self.put(saved)
        elif kind == "group":
            self.redirs(node[2])
            self.walk(node[1])
        elif kind == "for":
            _, name, words, body, reds = node
            self.redirs(reds)
            vals: set | None = set()
            for w in words:
                v = self.values(w)
                vals = None if v is None or vals is None else vals | v
            self.set_var(name, self.vars.get(name))
            before = self.snap()

            def once():
                self.set_var(name, vals)
                self.walk(body)
            self.loop(once)
            self.put(self.merge(before, self.snap()))
        elif kind == "loop":
            self.redirs(node[3])

            def once():
                self.walk(node[1])
                self.walk(node[2])
            self.walk(node[1])
            self.loop(once)
        elif kind == "if":
            self.redirs(node[3])
            ends = []
            for cond, then in node[1]:
                self.walk(cond)
                after_cond = self.snap()
                self.walk(then)
                ends.append(self.snap())
                self.put(after_cond)
            if node[2] is not None:
                self.walk(node[2])
            state = self.snap()
            for e in ends:
                state = self.merge(state, e)
            self.put(state)
        elif kind == "test":
            self.test([(x, None if isinstance(x, str) else self.values(x, split=False)) for x in node[1]], "[[")
        elif kind == "simple":
            self.simple(node)
        else:   # pragma: no cover
            raise Deny(kind, NOT_READ)

    def loop(self, once) -> None:
        """What holds after a part that may run any number of times: it is walked until nothing new comes of it. What
        still changes after a few rounds is taken as not known; a loop that never settles (a `cd` deeper every round)
        is refused."""
        if self.loops >= MAX_LOOP_NEST:
            raise Deny("the loop", f"loops are nested more than {MAX_LOOP_NEST} deep; do the work in `python -c` or split the command")
        self.loops += 1
        try:
            return self._loop(once)
        finally:
            self.loops -= 1

    def _loop(self, once) -> None:
        for k in range(MAX_PASSES):
            before = self.snap()
            once()
            after = self.merge(before, self.snap())
            if after == before:
                self.put(after)
                return
            if k >= 3:
                for name, v in after[1].items():
                    if before[1].get(name, "absent") != v:
                        after[1][name] = None
            self.put(after)
        raise Deny("the loop", "what it changes from round to round does not settle; change into a folder outside the loop")

    def redirs(self, reds) -> None:
        for r in reds:
            _, fd, op, w, body = r
            if w is None:
                continue
            if op == "<<":
                w.seen = True
                continue
            if op == "<<<":
                self.values(w, split=False)
                continue
            self.paths(w, self.values(w), write=op != "<", what="a redirection")

    def test(self, items: list, form: str) -> None:
        """`[[ ... ]]`, `test ...`, `[ ... ]`: file tests on paths inside the readable folders and comparisons of text;
        `items` is a list of (word or the text of `&&` / `||`, its values)."""
        def op(k):
            x = items[k][0]
            return x if isinstance(x, str) else x.literal()
        joins = ("&&", "||") if form == "[[" else ("-a", "-o")
        why = ("only file tests (`-f`, `-d`, `-e`, `-s`), `-n`, `-z`, `=` and `!=` are read in a test; compare numbers and "
               "anything else in `python -c`")
        i, n = 0, len(items)
        if n == 0:
            raise Deny(form, why)
        while i < n:
            while i < n and op(i) == "!":
                i += 1
            if i >= n or isinstance(items[i][0], str):
                raise Deny(form, why)
            x = op(i)
            if x in FILE_TESTS or x in TEXT_TESTS:
                if i + 1 >= n or isinstance(items[i + 1][0], str):
                    raise Deny(form + " " + x, why)
                if x in FILE_TESTS:
                    self.paths(items[i + 1][0], items[i + 1][1], False, "a file test")
                i += 2
            elif i + 1 < n and op(i + 1) in TEXT_COMPARE:
                if i + 2 >= n or isinstance(items[i + 2][0], str):
                    raise Deny(form, why)
                i += 3
            else:
                if x is not None and x.startswith("-") and len(x) > 1:
                    raise Deny(form + " " + x, why)
                i += 1
            if i < n:
                if op(i) not in joins or i + 1 >= n:
                    raise Deny(form + " " + str(op(i) or items[i][0].raw), why)
                i += 1

    def simple(self, node) -> None:
        _, assigns, words, reds = node
        if not words:
            for name, w in assigns:
                self.set_var(name, self.values(w, split=False))
            self.redirs(reds)
            return
        cmd_vals = self.values(words[0], split=False)
        if cmd_vals is None or len(cmd_vals) != 1:
            raise Deny(words[0].raw, "the program's name must be written out")
        cmd = next(iter(cmd_vals))
        args = words[1:]
        vals = [self.values(w) for w in args]          # every word of the command is read here, whatever the program is
        name = cmd[:-4] if cmd.lower().endswith(".exe") else cmd      # only to say why not: a program is named without `.exe`
        for var, w in assigns:
            v = self.values(w, split=False)
            if var == "IFS" and name == "read" and v == {""}:
                continue                               # `IFS= read -r line`: for this one `read` only
            if PROTECTED.match(var) and var not in EXPORT_OK:
                raise Deny(var + "=", "this variable changes how programs are found or run and is not set by a command")
            if var not in EXPORT_OK:
                raise Deny(var + "=", "a variable is not handed to a program this way (only " + ", ".join(EXPORT_OK) + "); set it "
                                      "on a line of its own and give its value as an argument")
        self.redirs(reds)
        if "/" in cmd or "\\" in cmd:
            raise Deny(cmd, "a program is started by its name, not by a path; for a script of your own use `python <script>`")
        if any(c in cmd for c in GLOB_CHARS) and cmd != "[":
            raise Deny(cmd, "the program's name must be written out")
        if cmd.lower() != name.lower() and name.lower() in PYTHON:
            raise Deny(cmd, "start Python as `python`")
        low = name.lower()
        for group, names in WHY_NOT.items():
            if low in names:
                raise Deny(cmd, WHY_TEXT[group])
        if re.fullmatch(r"python[0-9.]+", low) and low not in PYTHON:
            raise Deny(cmd, "start Python as `python`")
        if name != cmd:
            raise Deny(cmd, "write the program's name without `.exe`")
        self.programs.add(name)
        if name in PYTHON:
            return self.python(args, vals)
        if name == "cd":
            return self.cd(args, vals)
        if name == "export":
            return self.export(args)
        if name == "set":
            for w in args:
                if not re.fullmatch(r"[-+][eux]+|[-+]o|[-+][eux]+o|pipefail|errexit|nounset|xtrace", w.literal() or ""):
                    raise Deny("set " + w.raw, "only `set -e`, `-u`, `-x` and `-o pipefail` are allowed")
            return None
        if name == "unset":
            for w in args:
                self.set_var(w.literal(), {""})
            return None
        if name == "read":
            names = [w for w in args if w.literal() != "-r"]
            if not names:
                raise Deny("read", "`read` needs the name of the variable it fills (`read -r line`)")
            for w in names:
                self.set_var(w.literal(), None)
            return None
        if name == "printf":
            return self.printf(args, vals)
        if name in ("test", "["):
            items = list(zip(args, vals))
            if name == "[":
                if not args or args[-1].literal() != "]":
                    raise Deny("[", "a `[` is not closed")
                items = items[:-1]
            return self.test(items, name)
        if name in NO_ARGS:
            if args:
                raise Deny(name + " " + args[0].raw[:40], f"`{name}` is run without arguments")
            return None
        if name in SAFE_ARGS:
            return None
        if name in PROGRAMS:
            return self.program(name, args, vals)
        raise Deny(cmd, "it is not on the list of programs an agent's command may start (" + allowed_words() + ")")

    def export(self, args) -> None:
        for w in args:
            m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)(=|$)", w.raw, re.A)
            first = w.segs[0] if w.segs else None
            if not m or not first or first[0] != "lit" or first[2] or not first[1].startswith(m.group(1)):
                raise Deny(w.raw, "this is not exported by a command")
            if m.group(1) not in EXPORT_OK:
                if PROTECTED.match(m.group(1)):
                    raise Deny(m.group(1) + "=", "this variable changes how programs are found or run and is not set by a command")
                raise Deny(w.raw, "this is not exported by a command (only " + ", ".join(EXPORT_OK) + ")")

    def printf(self, args, vals) -> None:
        k = 0
        first = args[0].literal() if args else None
        if first == "-v":
            if len(args) < 2:
                raise Deny("printf -v", "the variable's name is missing")
            self.set_var(args[1].literal(), None)
            k = 2
            if len(args) > 2 and args[2].literal() == "--":
                k = 3
        elif first == "--":
            k = 1
        elif first is None or first.startswith("-"):
            if not args:
                raise Deny("printf", "the format is missing")
            if first is not None or (vals[0] is None or any(v.startswith("-") for v in vals[0])):
                raise Deny("printf " + args[0].raw, "write printf's format out; of its options only `-v NAME` is read")
        if k >= len(args):
            raise Deny("printf", "the format is missing")
        if vals[k] is None:
            raise Deny("printf " + args[k].raw, "write printf's format out")
        for fmt in vals[k]:
            if fmt.startswith("-") and args[k - 1].literal() != "--" if k else fmt.startswith("-"):
                raise Deny("printf " + args[k].raw[:40], "a format that starts with `-` could be read as an option; write `--` before it")
            if PRINTF_STORES.search(fmt):
                raise Deny("printf " + args[k].raw[:40], "a format that stores into a variable (`%n`) is not allowed")

    def cd(self, args, vals) -> None:
        pairs = [(a, v) for a, v in zip(args, vals) if a.literal() != "--"]
        if len(pairs) != 1:
            raise Deny("cd", "`cd` needs one folder inside your folder")
        w, vs = pairs[0]
        if vs is None:
            raise Deny(w.raw, "its value is not known before the command runs; write the folder out")
        new = set()
        for v in vs:
            if v == "" or v.startswith("-"):
                raise Deny("cd " + v, "`cd` needs one folder inside your folder")
            if any(c in v for c in GLOB_CHARS):
                raise Deny(v, "a folder that is changed into holds no pattern; write it out")
            check_components(v, False)
            for cwd in self.cwds:
                plain = windows_path(v, cwd)
                full = _real(plain)
                no_shortcut(v, [self.P.root] + self.P.read, plain, full)
                if not self.P.inside(full, [self.P.root] + [r for r in self.P.read if os.path.isdir(r)]):
                    raise Deny(v, "it is outside your folder; `cd` only into your own folders")
                new.add(full)
        self.cwds = new                               # a `cd` that fails ends the command (`rewrite`)

    def python(self, args, vals) -> None:
        """`python ...`: the launcher on the path decides at run time what the code may do; here only its form."""
        self.uses_python = True
        for i, w in enumerate(args):
            a = w.literal()
            if a is None:
                raise Deny(w.raw, "write Python's options and the script's path out")
            if a == "-c":
                if i + 1 >= len(args):
                    raise Deny("python -c", "the code is missing")
                return
            if a == "-m":
                if i + 1 >= len(args) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*", args[i + 1].literal() or "", re.A):
                    raise Deny("python -m", "the module's name must be written out")
                return
            if a == "-":
                return
            if a.startswith("-"):
                if not re.fullmatch(r"-[uBqOsSEIPbdv]+|--version|-V", a):
                    raise Deny("python " + a, "this option of Python is not allowed")
                continue
            self.paths(w, vals[i], write=False, what="the script")
            return

    def kind(self, name: str, opt: str, kind: str, w: Word | None, vals) -> None:
        """An option's value: a number, any text, or a path that is read."""
        if kind.startswith("num"):
            if vals is None or not all(NUM.fullmatch(v) for v in vals):
                raise Deny(f"{name} {opt}", "this option takes a number; write it out")
        elif kind == "read":
            if vals is None:
                raise Deny(f"{name} {opt}", "its value is not known before the command runs; write the path out")
            for v in vals:
                self.path(v, False)

    def program(self, name: str, args, vals) -> None:
        spec = PROGRAMS[name]
        not_on_list = "this option is not on the list for `" + name + "` in the studio's command policy; do it in `python -c`"
        positional, has_pattern_opt, dashdash = [], False, False
        i, n = 0, len(args)
        while i < n:
            w, v = args[i], vals[i]
            x = next(iter(v)) if v is not None and len(v) == 1 else None
            i += 1
            if not dashdash:
                if v is None:
                    first = w.segs[0] if w.segs else None
                    if not (first and first[0] == "lit" and first[1] and not first[1].startswith("-")):
                        raise Deny(w.raw, "its value is not known before the command runs and could be read as an option; give "
                                          "it after `--`")
                elif x is None and any(t.startswith("-") and t != "-" for t in v):
                    raise Deny(w.raw, "it could be an option or a file; write it out")
            if dashdash or x is None or not x.startswith("-") or x == "-":
                positional.append((w, v))
                continue
            if x == "--":
                dashdash = True
                continue
            if x.startswith("--"):
                opt, eq, val = x.partition("=")
                if opt in spec["long"] and not eq:
                    continue
                kind = spec["longvals"].get(opt)
                if kind is None:
                    raise Deny(f"{name} {opt}", not_on_list)
                if eq:
                    self.kind(name, opt, kind, w, {val})
                elif not kind.endswith("?"):
                    if i >= n:
                        raise Deny(f"{name} {opt}", "its value is missing")
                    self.kind(name, opt, kind, args[i], vals[i])
                    i += 1
                has_pattern_opt = has_pattern_opt or opt in ("--regexp", "--file")
                continue
            body = x[1:]
            if spec["digits"] and body.isascii() and body.isdigit():
                continue
            if body[0] in spec["vals"]:
                kind = spec["vals"][body[0]]
                if len(body) > 1:
                    self.kind(name, "-" + body[0], kind, w, {body[1:]})
                else:
                    if i >= n:
                        raise Deny(f"{name} -{body[0]}", "its value is missing")
                    self.kind(name, "-" + body[0], kind, args[i], vals[i])
                    i += 1
                has_pattern_opt = has_pattern_opt or (name == "grep" and body[0] in "ef")
                continue
            if all(c in spec["flags"] for c in body):
                continue
            raise Deny(f"{name} {x}", not_on_list)
        pos = spec["pos"]
        if pos == "grep" and not has_pattern_opt and positional:
            positional = positional[1:]
        if pos == "name":
            for w, v in positional:
                if v is None or not all(re.fullmatch(r"[A-Za-z0-9_.+-]+", t, re.A) for t in v):
                    raise Deny(w.raw, "write the program's name out")
            return
        if pos == "date":
            for w, v in positional:
                if v is None or not all(t.startswith("+") for t in v):
                    raise Deny("date " + w.raw, "`date` takes only a format (`date +%H:%M`)")
            return
        for k, (w, v) in enumerate(positional):
            if v is None:
                raise Deny(w.raw, "its value is not known before the command runs; write the path out")
            write = pos == "write" or (pos == "cp" and k == len(positional) - 1) or (pos == "uniq" and k == 1)
            for t in v:
                if t[:1] in GLOB_CHARS and t[:1]:
                    raise Deny(t, "a pattern at the start of a path could match a name that starts with `-`; write `./` before it")
                self.path(t, write)
                if pos == "cp" and write:
                    for cwd in self.cwds:
                        if self.P.holds_sealed(_real(windows_path(t, cwd))):
                            raise Deny(t, "copying into a folder that holds the job's sealed tools is not allowed")


def allowed_words() -> str:
    return "python, " + ", ".join(sorted(set(PROGRAMS) | {"echo", "printf", "test", "cd", "tr"}))


# -------------------------------------------------------------------------------------------------- the decision --

def check(command: str, policy: Policy) -> Checker:
    """The checker after it has read the whole command; raises `Deny` for a command that is refused."""
    if not isinstance(command, str) or not command.strip():
        raise Deny("(empty)", "there is no command")
    toks, words = lex(command)
    ck = Checker(policy)
    ck.walk(Parser(toks).parse())
    for w in words:                                   # nothing the shell would work out may have gone unread
        if w.subs and not w.seen:
            raise Deny(w.raw[:40], NOT_READ)
    return ck


def expected(command: str, policy: Policy) -> dict:
    """What the policy expects an allowed command to do, for the test that runs it in a real shell and compares:
    {programs: the names it starts, writes: the paths it may write itself, python: whether `python` runs (the guard
    then bounds what is written)}. Raises `Deny` for a refused command."""
    ck = check(command, policy)
    return {"programs": sorted(ck.programs), "writes": sorted(ck.writes), "python": ck.uses_python}


def decide(command: str, policy: Policy) -> tuple[bool, str, bool]:
    """(allowed, the one line why not, the command uses python). Anything the reader cannot follow is refused."""
    try:
        return True, "", check(command, policy).uses_python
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
    """The allowed command as it is run. Before it, in this order: into the agent's folder; the environment cut down
    to `ENV_KEEP` and the `STC_` names, each under its upper-case name (the shell ends if it cannot list its
    environment); no function and no alias of
    the user's shell start files; the shell's options that change how a command is read in their known state; the
    policy's `shim` folder first on the path (so `python` is the guarded launcher); and a `cd` that ends the shell
    when it fails, so a command after it never runs in another folder than the one the policy checked."""
    keep = "|".join(ENV_KEEP) + "|" + ENV_KEEP_PREFIX + "*"
    upper = "[ \"$__stc_v\" = \"${__stc_v^^}\" ] || { export \"${__stc_v^^}=${!__stc_v}\"; unset \"$__stc_v\"; }"
    head = [
        f"cd {sh_quote(msys_path(policy.root))} || exit 97",
        "IFS=$' \\t\\n'; __stc_e=$(compgen -e) || exit 98",
        f"for __stc_v in $__stc_e; do case \"${{__stc_v^^}}\" in {keep}) {upper} ;; *) unset \"$__stc_v\" 2>/dev/null ;; esac; done",
        "for __stc_v in $(compgen -A function); do unset -f \"$__stc_v\" 2>/dev/null; done",
        "unset __stc_e __stc_v; unalias -a 2>/dev/null; set +a +k +f +o posix; PS4='+ '",
        "shopt -u lastpipe extglob nullglob failglob dotglob globstar nocaseglob nocasematch 2>/dev/null",
    ]
    if policy.shim:
        head.append(f"export PATH={sh_quote(msys_path(policy.shim))}:\"$PATH\"")
    head.append("cd() { builtin cd \"$@\" || exit 97; }; readonly -f cd")
    return "\n".join(head) + "\n" + command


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
