from dataclasses import replace

from assignment.vendor_input import SolverVendor
from datatypes import (
    LocationObject,
    MarketDateObject,
    SectionObject,
    SetupObject,
    TierObject,
    AssignmentOptionObject,
)
from placement_reasons import (
    PlacementOverride,
    PlacementReason,
    orphaned_pins,
    overridden_placements,
    unplaced_dates,
)


DATES = ["2026-08-01", "2026-08-08"]
GOLD = TierObject(id=1, name="Gold")
SILVER = TierObject(id=2, name="Silver")
HALL = LocationObject(name="Main Hall")


def plan(section_counts=((GOLD, 2),), dates=DATES, ceiling=None):
    return SetupObject(
        priority=[],
        market_dates=[MarketDateObject(date=date) for date in dates],
        tiers=[GOLD, SILVER],
        locations=[HALL],
        sections=[
            SectionObject(name=f"Section {tier.name}", location=HALL, tier=tier, count=count)
            for tier, count in section_counts
        ],
        assignment_options=AssignmentOptionObject(max_assignments_per_vendor=ceiling),
    )


def vendor(
    email="nadia@ember.test", available=DATES, tiers=("Gold",), table_choice="full", max_dates=None,
):
    return SolverVendor(
        application_id=f"app-{email}",
        email=email,
        available_dates=frozenset(available),
        max_dates=len(available) if max_dates is None else max_dates,
        accepted_tiers_by_date={date: frozenset(tiers) for date in available},
        table_choice=table_choice,
        table_share_email=None,
        section_ranking=(),
        table_type_ranking=(),
    )


def placement(email, date, table_code, table_choice="Full Table"):
    return {"email": email, "date": date, "table_code": table_code, "table_choice": table_choice}


def reasons(setup, vendors, placements):
    return {(u.email, u.date): u.reason for u in unplaced_dates(setup, vendors, placements)}


class TestTheFourReasons:
    def test_a_date_they_did_not_tick(self):
        result = reasons(plan(), [vendor(available=[DATES[0]])], [])

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.NOT_AVAILABLE

    def test_a_tier_the_plan_gives_no_tables_to(self):
        result = reasons(plan(section_counts=((GOLD, 2),)), [vendor(tiers=("Silver",))], [])

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.NO_TABLE_AT_THEIR_TIER

    def test_every_matching_table_is_occupied(self):
        setup = plan(section_counts=((GOLD, 1),))
        taken = [placement("someone@else.test", DATES[0], "Section Gold 1")]

        result = reasons(setup, [vendor()], taken)

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.TAKEN

    def test_a_section_at_their_tier_with_no_tables_is_no_tables(self):
        result = reasons(plan(section_counts=((GOLD, 0),)), [vendor()], [])

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.NO_TABLE_AT_THEIR_TIER

    def test_a_table_they_would_accept_is_open(self):
        result = reasons(plan(), [vendor()], [])

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.FREE


class TestWhatCountsAsRoom:
    def test_a_half_table_occupant_leaves_a_seat_for_a_half_table_vendor(self):
        setup = plan(section_counts=((GOLD, 1),))
        half = [placement("someone@else.test", DATES[0], "Section Gold 1", "Half Table (Left)")]

        result = reasons(setup, [vendor(table_choice="half")], half)

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.FREE

    def test_but_not_for_one_who_asked_for_a_whole_table(self):
        setup = plan(section_counts=((GOLD, 1),))
        half = [placement("someone@else.test", DATES[0], "Section Gold 1", "Half Table (Left)")]

        result = reasons(setup, [vendor(table_choice="full")], half)

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.TAKEN

    def test_a_full_table_occupant_leaves_nothing(self):
        setup = plan(section_counts=((GOLD, 1),))
        full = [placement("someone@else.test", DATES[0], "Section Gold 1", "Full Table")]

        result = reasons(setup, [vendor(table_choice="half")], full)

        assert result[("nadia@ember.test", DATES[0])] == PlacementReason.TAKEN


class TestAPartiallyPlacedVendor:
    def test_the_date_they_were_placed_on_is_not_reported(self):
        setup = plan()
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        result = reasons(setup, [vendor()], placed)

        assert ("nadia@ember.test", DATES[0]) not in result

    def test_the_date_they_were_not_placed_on_gets_a_reason(self):
        setup = plan(section_counts=((GOLD, 1),))
        placed = [
            placement("nadia@ember.test", DATES[0], "Section Gold 1"),
            placement("someone@else.test", DATES[1], "Section Gold 1"),
        ]

        result = reasons(setup, [vendor()], placed)

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.TAKEN


class TestTheLimits:
    def test_a_vendor_with_the_dates_they_asked_for_is_at_their_limit(self):
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        result = reasons(plan(), [vendor(max_dates=1)], placed)

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.AT_THEIR_LIMIT

    def test_a_vendor_the_market_allows_no_more_is_at_the_ceiling(self):
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        result = reasons(plan(ceiling=1), [vendor(max_dates=2)], placed)

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.AT_MARKET_CEILING

    def test_their_own_answer_is_named_when_both_limits_are_reached(self):
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        result = reasons(plan(ceiling=1), [vendor(max_dates=1)], placed)

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.AT_THEIR_LIMIT

    def test_a_vendor_placed_by_hand_past_their_limit_is_still_at_it(self):
        three = DATES + ["2026-08-15"]
        placed = [
            placement("nadia@ember.test", DATES[0], "Section Gold 1"),
            placement("nadia@ember.test", DATES[1], "Section Gold 1"),
        ]

        result = reasons(plan(dates=three), [vendor(available=three, max_dates=1)], placed)

        assert result[("nadia@ember.test", "2026-08-15")] == PlacementReason.AT_THEIR_LIMIT

    def test_a_date_they_did_not_offer_is_still_that_first(self):
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        result = reasons(plan(), [vendor(available=[DATES[0]], max_dates=1)], placed)

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.NOT_AVAILABLE

    def test_under_both_limits_the_tables_decide(self):
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        result = reasons(plan(ceiling=2), [vendor(max_dates=2)], placed)

        assert result[("nadia@ember.test", DATES[1])] == PlacementReason.FREE

    def test_no_limit_and_no_ceiling_is_no_limit(self):
        unasked = SolverVendor(
            application_id="app-1",
            email="nadia@ember.test",
            available_dates=frozenset(DATES),
            max_dates=None,
            accepted_tiers_by_date={},
            table_choice="full",
            table_share_email=None,
            section_ranking=(),
            table_type_ranking=(),
        )
        placed = [placement("nadia@ember.test", DATES[0], "Section Gold 1")]

        assert reasons(plan(), [unasked], placed)[(unasked.email, DATES[1])] == PlacementReason.FREE


class TestComputedRatherThanRecorded:
    def test_unplacing_a_neighbour_flips_taken_to_free(self):
        setup = plan(section_counts=((GOLD, 1),))
        me = vendor()
        occupied = [placement("someone@else.test", DATES[0], "Section Gold 1")]

        assert reasons(setup, [me], occupied)[(me.email, DATES[0])] == PlacementReason.TAKEN

        assert reasons(setup, [me], [])[(me.email, DATES[0])] == PlacementReason.FREE

    def test_adding_a_section_at_their_tier_flips_no_table_to_free(self):
        me = vendor(tiers=("Silver",))

        without = reasons(plan(section_counts=((GOLD, 2),)), [me], [])
        with_one = reasons(plan(section_counts=((GOLD, 2), (SILVER, 1))), [me], [])

        assert without[(me.email, DATES[0])] == PlacementReason.NO_TABLE_AT_THEIR_TIER
        assert with_one[(me.email, DATES[0])] == PlacementReason.FREE


class TestTheEdges:
    def test_a_market_with_no_plan_reports_nothing(self):
        assert unplaced_dates(None, [vendor()], []) == []

    def test_a_market_with_no_dates_reports_nothing(self):
        assert unplaced_dates(plan(dates=[]), [vendor()], []) == []

    def test_an_address_is_matched_however_it_was_capitalized(self):
        setup = plan()
        placed = [placement("Nadia@Ember.Test", DATES[0], "Section Gold 1")]

        result = reasons(setup, [vendor(email="nadia@ember.test")], placed)

        assert (
            "nadia@ember.test",
            DATES[0],
        ) not in result, "a placement and a vendor are the same person whatever the case"

    def test_a_fully_placed_vendor_appears_nowhere(self):
        setup = plan()
        placed = [
            placement("nadia@ember.test", DATES[0], "Section Gold 1"),
            placement("nadia@ember.test", DATES[1], "Section Gold 1"),
        ]

        assert unplaced_dates(setup, [vendor()], placed) == []


def pinned(email, date, table_code, table_choice="Full Table", tier="Gold"):
    return {
        "email": email,
        "date": date,
        "table_code": table_code,
        "table_choice": table_choice,
        "tier": tier,
        "hand_placed": True,
    }


class TestAPinThatOverridesTheVendorsAnswer:
    def test_a_tier_they_did_not_accept_is_marked(self):
        result = overridden_placements(
            [vendor(tiers=("Silver",))],
            [pinned("nadia@ember.test", DATES[0], "Section Gold 1", tier="Gold")],
        )

        assert [(o.email, o.overrides) for o in result] == [
            ("nadia@ember.test", (PlacementOverride.TIER,))
        ]

    def test_a_date_they_did_not_offer_is_marked(self):
        result = overridden_placements(
            [vendor(available=[DATES[0]])],
            [pinned("nadia@ember.test", DATES[1], "Section Gold 1")],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.DATE,)]

    def test_a_whole_table_for_someone_who_asked_to_share_is_marked(self):
        result = overridden_placements(
            [vendor(table_choice="half")],
            [pinned("nadia@ember.test", DATES[0], "Section Gold 1", "Full Table")],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.TABLE_CHOICE,)]

    def test_half_a_table_for_someone_who_asked_for_a_whole_one_is_marked(self):
        result = overridden_placements(
            [vendor(table_choice="full")],
            [pinned("nadia@ember.test", DATES[0], "Section Gold 1", "Half Table (Left)")],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.TABLE_CHOICE,)]

    def test_either_is_never_an_override(self):
        result = overridden_placements(
            [vendor(table_choice="either")],
            [pinned("nadia@ember.test", DATES[0], "Section Gold 1", "Half Table (Left)")],
        )

        assert result == []

    def test_a_solver_placement_is_never_marked(self):
        result = overridden_placements(
            [vendor(tiers=("Silver",))],
            [placement("nadia@ember.test", DATES[0], "Section Gold 1")],
        )

        assert result == []

    def test_every_contradiction_is_reported_not_just_the_first(self):
        result = overridden_placements(
            [vendor(available=DATES, tiers=("Silver",), table_choice="half")],
            [pinned("nadia@ember.test", DATES[0], "Section Gold 1", "Full Table")],
        )

        assert set(result[0].overrides) == {
            PlacementOverride.TIER,
            PlacementOverride.TABLE_CHOICE,
        }

    def test_a_date_they_never_offered_carries_no_tier_answer_to_contradict(self):
        result = overridden_placements(
            [vendor(available=[DATES[0]], tiers=("Silver",))],
            [pinned("nadia@ember.test", DATES[1], "Section Gold 1", tier="Gold")],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.DATE,)]


class TestAPinForSomeoneNotApproved:
    def test_it_is_marked_not_approved(self):
        result = overridden_placements(
            [], [pinned("nadia@ember.test", DATES[0], "Section Gold 1")],
            not_approved=[vendor()],
        )

        assert [(o.email, o.overrides) for o in result] == [
            ("nadia@ember.test", (PlacementOverride.NOT_APPROVED,))
        ]

    def test_it_is_marked_with_every_answer_it_crosses_too(self):
        result = overridden_placements(
            [], [pinned("nadia@ember.test", DATES[0], "Section Gold 1", tier="Gold")],
            not_approved=[vendor(tiers=("Silver",))],
        )

        assert result[0].overrides == (PlacementOverride.NOT_APPROVED, PlacementOverride.TIER)

    def test_an_approved_vendor_is_never_marked_not_approved(self):
        result = overridden_placements(
            [vendor()], [pinned("nadia@ember.test", DATES[0], "Section Gold 1")],
        )

        assert result == []


class TestAHandPlacementPastTheDatesTheyAskedFor:
    def test_every_hand_placement_of_a_vendor_holding_more_is_marked(self):
        result = overridden_placements(
            [vendor(max_dates=1)],
            [
                pinned("nadia@ember.test", DATES[0], "Section Gold 1"),
                pinned("nadia@ember.test", DATES[1], "Section Gold 1"),
            ],
        )

        assert [(o.date, o.overrides) for o in result] == [
            (DATES[0], (PlacementOverride.MAX_DATES,)),
            (DATES[1], (PlacementOverride.MAX_DATES,)),
        ]

    def test_a_date_the_run_gave_them_counts_and_is_not_marked(self):
        result = overridden_placements(
            [vendor(max_dates=1)],
            [
                placement("nadia@ember.test", DATES[0], "Section Gold 1"),
                pinned("nadia@ember.test", DATES[1], "Section Gold 1"),
            ],
        )

        assert [(o.date, o.overrides) for o in result] == [
            (DATES[1], (PlacementOverride.MAX_DATES,)),
        ]

    def test_their_dates_are_counted_however_the_address_was_written(self):
        result = overridden_placements(
            [vendor(max_dates=1)],
            [
                placement(" Nadia@Ember.Test ", DATES[0], "Section Gold 1"),
                pinned("nadia@ember.test", DATES[1], "Section Gold 1"),
            ],
        )

        assert [(o.date, o.overrides) for o in result] == [
            (DATES[1], (PlacementOverride.MAX_DATES,)),
        ]

    def test_as_many_dates_as_they_asked_for_is_not_marked(self):
        result = overridden_placements(
            [vendor(max_dates=2)],
            [
                pinned("nadia@ember.test", DATES[0], "Section Gold 1"),
                pinned("nadia@ember.test", DATES[1], "Section Gold 1"),
            ],
        )

        assert result == []

    def test_a_vendor_who_set_no_limit_is_not_marked(self):
        result = overridden_placements(
            [replace(vendor(), max_dates=None)],
            [
                pinned("nadia@ember.test", DATES[0], "Section Gold 1"),
                pinned("nadia@ember.test", DATES[1], "Section Gold 1"),
            ],
        )

        assert result == []

    def test_another_vendors_dates_are_not_counted_as_theirs(self):
        result = overridden_placements(
            [vendor(max_dates=1), vendor(email="someone@else.test", max_dates=1)],
            [
                pinned("nadia@ember.test", DATES[0], "Section Gold 1"),
                pinned("someone@else.test", DATES[1], "Section Gold 1"),
            ],
        )

        assert result == []

    def test_it_is_named_after_the_tier_they_did_not_accept(self):
        result = overridden_placements(
            [vendor(tiers=("Silver",), max_dates=1)],
            [
                pinned("nadia@ember.test", DATES[0], "Section Gold 1", tier="Gold"),
                pinned("nadia@ember.test", DATES[1], "Section Silver 1", tier="Silver"),
            ],
        )

        assert [(o.date, o.overrides) for o in result] == [
            (DATES[0], (PlacementOverride.TIER, PlacementOverride.MAX_DATES)),
            (DATES[1], (PlacementOverride.MAX_DATES,)),
        ]

    def test_for_someone_not_approved_it_is_named_last_and_not_approved_first(self):
        result = overridden_placements(
            [],
            [
                pinned("nadia@ember.test", DATES[0], "Section Gold 1", tier="Gold"),
                pinned("nadia@ember.test", DATES[1], "Section Silver 1", tier="Silver"),
            ],
            not_approved=[vendor(tiers=("Silver",), max_dates=1)],
        )

        assert [(o.date, o.overrides) for o in result] == [
            (
                DATES[0],
                (
                    PlacementOverride.NOT_APPROVED,
                    PlacementOverride.TIER,
                    PlacementOverride.MAX_DATES,
                ),
            ),
            (DATES[1], (PlacementOverride.NOT_APPROVED, PlacementOverride.MAX_DATES)),
        ]

    def test_the_mark_is_served_as_max_dates(self):
        assert PlacementOverride.MAX_DATES.value == "max_dates"


def unanswered(email="walk.in@example.com"):
    return replace(vendor(email=email, available=(), table_choice=None), max_dates=None)


class TestAHandPlacementOfAVendorAddedByHand:
    def test_one_past_the_dates_they_asked_for_is_marked(self):
        result = overridden_placements(
            [],
            [
                pinned("walk.in@example.com", DATES[0], "Section Gold 1"),
                pinned("walk.in@example.com", DATES[1], "Section Gold 1"),
            ],
            added_by_hand=[replace(unanswered(), max_dates=1)],
        )

        assert [(o.email, o.date, o.overrides) for o in result] == [
            ("walk.in@example.com", DATES[0], (PlacementOverride.MAX_DATES,)),
            ("walk.in@example.com", DATES[1], (PlacementOverride.MAX_DATES,)),
        ]

    def test_one_at_a_tier_they_did_not_accept_is_marked(self):
        result = overridden_placements(
            [], [pinned("walk.in@example.com", DATES[0], "Section Gold 1", tier="Gold")],
            added_by_hand=[vendor(email="walk.in@example.com", tiers=("Silver",))],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.TIER,)]

    def test_one_at_a_table_size_they_did_not_ask_for_is_marked(self):
        result = overridden_placements(
            [],
            [pinned("walk.in@example.com", DATES[0], "Section Gold 1", "Half Table (Left)")],
            added_by_hand=[vendor(email="walk.in@example.com", table_choice="full")],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.TABLE_CHOICE,)]

    def test_one_on_a_date_they_did_not_offer_is_marked_when_they_offered_another(self):
        result = overridden_placements(
            [], [pinned("walk.in@example.com", DATES[1], "Section Gold 1")],
            added_by_hand=[vendor(email="walk.in@example.com", available=DATES[:1])],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.DATE,)]

    def test_one_that_crosses_nothing_they_answered_is_not_marked(self):
        result = overridden_placements(
            [], [pinned("walk.in@example.com", DATES[0], "Section Gold 1")],
            added_by_hand=[vendor(email="walk.in@example.com")],
        )

        assert result == []

    def test_one_who_gave_no_answers_is_not_marked(self):
        result = overridden_placements(
            [],
            [
                pinned("walk.in@example.com", DATES[0], "Section Gold 1"),
                pinned("walk.in@example.com", DATES[1], "Section Gold 2", "Half Table (Left)"),
            ],
            added_by_hand=[unanswered()],
        )

        assert result == []

    def test_one_who_offered_no_date_is_marked_for_a_table_size_they_did_not_ask_for(self):
        result = overridden_placements(
            [],
            [pinned("walk.in@example.com", DATES[0], "Section Gold 1", "Half Table (Left)")],
            added_by_hand=[replace(unanswered(), table_choice="full")],
        )

        assert [o.overrides for o in result] == [(PlacementOverride.TABLE_CHOICE,)]

    def test_one_who_offered_no_date_is_not_marked_at_the_table_size_they_asked_for(self):
        result = overridden_placements(
            [], [pinned("walk.in@example.com", DATES[0], "Section Gold 1", tier="Gold")],
            added_by_hand=[replace(unanswered(), table_choice="full")],
        )

        assert result == []

    def test_one_the_review_rejected_who_offered_no_date_is_marked_for_no_date(self):
        rejected = replace(unanswered(), table_choice="full")

        result = overridden_placements(
            [],
            [pinned("walk.in@example.com", DATES[0], "Section Gold 1", "Half Table (Left)")],
            not_approved=[rejected], added_by_hand=[rejected],
        )

        assert [o.overrides for o in result] == [
            (PlacementOverride.NOT_APPROVED, PlacementOverride.TABLE_CHOICE)]

    def test_they_are_never_marked_not_approved(self):
        result = overridden_placements(
            [], [pinned("walk.in@example.com", DATES[0], "Section Gold 1", tier="Gold")],
            added_by_hand=[vendor(email="walk.in@example.com", tiers=("Silver",))],
        )

        assert PlacementOverride.NOT_APPROVED not in result[0].overrides

    def test_one_the_review_rejected_is_marked_not_approved_first(self):
        rejected = replace(unanswered(), max_dates=1)

        result = overridden_placements(
            [],
            [
                pinned("walk.in@example.com", DATES[0], "Section Gold 1"),
                pinned("walk.in@example.com", DATES[1], "Section Gold 1"),
            ],
            not_approved=[rejected], added_by_hand=[rejected],
        )

        assert [(o.date, o.overrides) for o in result] == [
            (DATES[0], (PlacementOverride.NOT_APPROVED, PlacementOverride.MAX_DATES)),
            (DATES[1], (PlacementOverride.NOT_APPROVED, PlacementOverride.MAX_DATES)),
        ]

    def test_a_seat_the_run_gave_is_never_marked(self):
        result = overridden_placements(
            [], [placement("walk.in@example.com", DATES[0], "Section Gold 1")],
            added_by_hand=[vendor(email="walk.in@example.com", tiers=("Silver",))],
        )

        assert result == []

    def test_their_address_is_matched_however_it_was_written(self):
        result = overridden_placements(
            [], [pinned(" Walk.In@Example.com ", DATES[0], "Section Gold 1", tier="Gold")],
            added_by_hand=[vendor(email="walk.in@example.com", tiers=("Silver",))],
        )

        assert [(o.email, o.overrides) for o in result] == [
            ("walk.in@example.com", (PlacementOverride.TIER,))]

    def test_anyone_else_outside_the_run_is_still_never_marked(self):
        result = overridden_placements(
            [], [pinned("stranger@example.com", DATES[0], "Section Gold 1")],
            added_by_hand=[vendor(email="walk.in@example.com")],
        )

        assert result == []


class TestAPinThePlanNoLongerHolds:
    def test_a_seat_the_plan_still_has_is_not_an_orphan(self):
        assert orphaned_pins(
            plan(), [pinned("nadia@ember.test", DATES[0], "Section Gold 1")]
        ) == []

    def test_a_table_number_beyond_the_sections_count_is_an_orphan(self):
        orphans = orphaned_pins(
            plan(section_counts=((GOLD, 1),)),
            [pinned("nadia@ember.test", DATES[0], "Section Gold 2")],
        )

        assert [p["table_code"] for p in orphans] == ["Section Gold 2"]

    def test_a_deleted_section_leaves_its_pins_behind(self):
        orphans = orphaned_pins(
            plan(section_counts=((GOLD, 2),)),
            [pinned("nadia@ember.test", DATES[0], "Section Silver 1")],
        )

        assert len(orphans) == 1

    def test_a_date_the_plan_no_longer_runs_is_an_orphan(self):
        orphans = orphaned_pins(
            plan(dates=[DATES[0]]),
            [pinned("nadia@ember.test", DATES[1], "Section Gold 1")],
        )

        assert len(orphans) == 1

    def test_a_solver_placement_is_never_an_orphan(self):
        assert orphaned_pins(
            plan(section_counts=((GOLD, 1),)),
            [placement("nadia@ember.test", DATES[0], "Section Gold 9")],
        ) == []
