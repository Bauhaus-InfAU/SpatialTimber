"""Dependency lock reading, `stc deps update-check` and the provenance version stamp (T011)."""
from .check import clone_path, load_lock, update_check, format_report, stamp, stamp_cached, stamp_sha256

__all__ = ["clone_path", "load_lock", "update_check", "format_report", "stamp", "stamp_cached", "stamp_sha256"]
