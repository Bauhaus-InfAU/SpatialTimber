"""An interior without stored measures is left out of the shared rows, never the whole rows file (2026-12-20: a zone
the measure code did not know left meas.m null, and build_rows stopped at the first such record)."""
from __future__ import annotations

import unittest

from stc.archive import interiors as I


def _rec(meas):
    return {"meas": meas, "plan": {"grid": ["ab", "ab"]}, "brief": {"project": "SpatialTimber archive"}}


class RowsGuard(unittest.TestCase):
    def test_no_measures_is_left_out(self):
        self.assertIsNone(I.summary_row("x", _rec(None)))
        self.assertIsNone(I.summary_row("x", {"plan": {"grid": ["a"]}, "brief": {}}))

    def test_measured_row_leaves_it_out(self):
        self.assertIsNone(I.measured_row("x", _rec(None)))

    def test_untyped_still_left_out(self):
        self.assertIsNone(I.summary_row("x", _rec({"apartment": {"type": "office", "area_m2": 50}})))


if __name__ == "__main__":
    unittest.main()
