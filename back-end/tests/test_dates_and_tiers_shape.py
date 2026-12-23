from essential_fields import reconciled_dates_and_tiers


class TestAFlatTierAnswer:
    def test_becomes_those_tiers_on_every_date_the_vendor_is_available(self):
        tiers, dates = reconciled_dates_and_tiers(["Gold", "Silver"], ["2026-11-17", "2026-11-21"])

        assert tiers == {
            "2026-11-17": ["Gold", "Silver"],
            "2026-11-21": ["Gold", "Silver"],
        }
        assert dates == ["2026-11-17", "2026-11-21"]

    def test_with_no_dates_names_no_days(self):
        assert reconciled_dates_and_tiers(["Gold"], []) == ({}, [])

    def test_does_not_share_one_list_between_dates(self):
        tiers, _ = reconciled_dates_and_tiers(["Gold"], ["2026-11-17", "2026-11-21"])
        tiers["2026-11-17"].append("Silver")

        assert tiers["2026-11-21"] == ["Gold"]


class TestAPerDateGrid:
    def test_answers_availability_too_when_nothing_else_does(self):
        tiers, dates = reconciled_dates_and_tiers(
            {"2026-11-17": ["Gold"], "2026-11-21": [], "2026-11-22": ["Silver"]}, []
        )

        assert tiers == {"2026-11-17": ["Gold"], "2026-11-21": [], "2026-11-22": ["Silver"]}
        assert dates == ["2026-11-17", "2026-11-22"]

    def test_leaves_an_availability_answer_that_was_given_alone(self):
        tiers, dates = reconciled_dates_and_tiers(
            {"2026-11-17": ["Gold"]}, ["2026-11-17", "2026-11-21"]
        )

        assert dates == ["2026-11-17", "2026-11-21"]
        assert tiers == {"2026-11-17": ["Gold"]}


class TestAnythingElse:
    def test_is_carried_through_untouched(self):
        assert reconciled_dates_and_tiers(None, ["2026-11-17"]) == (None, ["2026-11-17"])
        assert reconciled_dates_and_tiers("Gold", []) == ("Gold", [])
