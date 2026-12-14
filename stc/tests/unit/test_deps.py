"""stc.deps: update-check against a throwaway local git repo (no network), stamp()."""
import json
import re
import subprocess

from stc import deps
from stc.deps import check


def git(cwd, *a):
    subprocess.run(["git", "-C", str(cwd), "-c", "user.name=t", "-c", "user.email=t@t", *a], check=True, capture_output=True)


def make_clone(tmp_path):
    up = tmp_path / "up"
    up.mkdir()
    git(up, "init", "-q", "-b", "main")
    (up / "a.txt").write_text("1")
    git(up, "add", "."); git(up, "commit", "-qm", "first")
    pin = subprocess.run(["git", "-C", str(up), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    cl = tmp_path / "clone"
    subprocess.run(["git", "clone", "-q", str(up), str(cl)], check=True, capture_output=True)
    (up / "b.txt").write_text("2")
    git(up, "add", "."); git(up, "commit", "-qm", "second")
    git(cl, "fetch", "-q")  # local fetch from a local folder: no network
    return cl, pin


def lock_for(pin, tmp_path):
    p = tmp_path / "deps.lock.json"
    p.write_text(json.dumps({"external": {"furnisher": {"repo": "x", "commit": pin}}, "machine_paths": {}, "runtime": {"python_packages": {"numpy": "0"}}}))
    return p


def test_update_check_lists_newer_commits(tmp_path):
    cl, pin = make_clone(tmp_path)
    lock = json.loads(lock_for(pin, tmp_path).read_text())
    rec = deps.update_check(lock, clones={"furnisher": cl})[0]
    assert rec["pinned"] == pin and rec["head"] == pin
    assert len(rec["newer"]) == 1 and rec["newer"][0]["subject"] == "second"
    assert any(f.endswith("b.txt") for f in rec["files"])
    assert "b.txt" in deps.format_report([rec])


def test_missing_clone_message(tmp_path):
    lock = {"external": {"furnisher": {"repo": "r", "commit": "abc"}}, "machine_paths": {}}
    rec = deps.update_check(lock, clones={"furnisher": tmp_path / "nope"})[0]
    assert "no local clone" in rec["message"]
    assert "no local clone" in deps.format_report([rec])


def test_stamp(tmp_path):
    cl, pin = make_clone(tmp_path)
    lp = lock_for(pin, tmp_path)
    s = deps.stamp(lp, clones={"furnisher": cl})
    assert re.fullmatch(r"[0-9a-f]{64}", s["lock_sha256"])
    assert s["external"]["furnisher"]["pin"] == pin and s["external"]["furnisher"]["clone_head"] == pin
    assert s["external"]["furnisher"]["clone_dirty"] is False
    assert s["python"].startswith("3.") and "stc" in s["packages"]


def test_real_lock_loads():
    lock = deps.load_lock()
    assert set(lock["external"]) == {"subdivision_app", "furnisher", "fem_surrogate"}
    assert all(check.clone_path(k, lock) for k in lock["external"])
