"""A design's row carries two shares of its stored measures for the Options cards (the page's Daylight and Efficiency):
the dark share of its floor and the hall's share, read as they were measured, None where there is no number."""
from stc_studio import jobs as J


def test_a_share_is_read_from_the_stored_measures():
    m = {"measures": {"daylight-depth": {"depth_m": 3.75, "dark_share": 0.2411}, "hall-share": {"hall_area_m2": 3.27, "share": 0.1021}}}
    assert J._measure_share(m, "daylight-depth", "dark_share") == 0.2411
    assert J._measure_share(m, "hall-share", "share") == 0.1021
    assert J._measure_share({"measures": {"hall-share": {"share": 0}}}, "hall-share", "share") == 0.0


def test_no_number_gives_none_never_a_made_up_value():
    assert J._measure_share(None, "hall-share", "share") is None
    assert J._measure_share({}, "hall-share", "share") is None
    assert J._measure_share({"measures": {"hall-share": {}}}, "hall-share", "share") is None
    assert J._measure_share({"measures": {"hall-share": {"share": "n/a"}}}, "hall-share", "share") is None
    assert J._measure_share({"measures": {"hall-share": {"share": True}}}, "hall-share", "share") is None
    assert J._measure_share({"measures": {"hall-share": {"share": 1.4}}}, "hall-share", "share") is None, "not a share"
    assert J._measure_share({"measures": {"hall-share": "broken"}}, "hall-share", "share") is None
