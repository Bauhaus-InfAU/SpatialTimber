"""The names of the criteria sets (`stc.archive.criteria_sets`) in both languages: a page labels a filter with them."""
from stc import text as T
from stc.archive import criteria_sets as CS


def test_every_criteria_set_has_its_name_in_english_and_german():
    en, de = T.names("en")[CS.NAME_KIND], T.names("de")[CS.NAME_KIND]
    assert list(en) == list(de) == CS.ids()
    assert all(s["name_kind"] == CS.NAME_KIND and en[s["name_id"]] and de[s["name_id"]] for s in CS.table())
    assert en == {"standard": "Project standard", "bavaria-wfb-2023": "WFB 2023 (Bavaria)"}
    assert de == {"standard": "Projektstandard", "bavaria-wfb-2023": "WFB 2023 (Bayern)"}
    assert not [m for m in T.missing("de") if CS.NAME_KIND in m]


def test_every_criteria_set_has_a_long_name_for_sentences_and_tooltips():
    en, de = T.names("en")["criteriaset_long"], T.names("de")["criteriaset_long"]
    assert list(en) == list(de) == CS.ids()
    assert en == {"standard": "The project's standard criteria", "bavaria-wfb-2023": "Bavarian housing subsidy rules 2023 (WFB 2023), valid until 31 December 2026"}
    assert de == {"standard": "Standardkriterien des Projekts", "bavaria-wfb-2023": "Wohnraumf\u00f6rderungsbestimmungen 2023 (WFB 2023, Bayern), g\u00fcltig bis 31.12.2026"}
    assert not [m for m in T.missing("de") if "criteriaset_long" in m]
