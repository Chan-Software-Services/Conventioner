"""What the solver actually does, pinned before its input is swapped.

Written for E02/F01/S02. The solver had no behavioural tests of its own: ``assign_market`` is
monkeypatched away in the assignment-statistics tests, and the only module that really runs it
exists to test column mapping, which E02/F04 deletes. So there was nothing to prove the swap
from CSV rows to ``Application`` records preserved placement, and a diff that moves assignment
output with no witness to the old behaviour is unreviewable.

A scenario here is described once, in terms of what a vendor actually wants, and then fed to the
solver through whichever input path is under test. That is the point: the same scenario, the same
assertions, two inputs. Equivalence is then a property the tests can state rather than a claim
the commit message makes.
"""
import pytest

from assignment.assignment import assign_market, describe_stored_assignment
from assignment.invariants import PIN_NOT_KEPT, BrokenAllocationError
from assignment.vendor_input import SolverVendor
import layout as Layout
from datatypes import (
    AssignmentObject,
    AssignmentOptionObject,
    FloorplanObject,
    FloorplanTable,
    LocationObject,
    Market,
    MarketDateObject,
    MarketRole,
    SectionObject,
    SetupObject,
    TierObject,
    VendorAssignmentResult,
)

DATES = ["2025-03-17", "2025-03-18"]
GOLD = "Gold"
SILVER = "Silver"


class VendorWant:
    """One vendor's ask, in the domain's terms rather than any input format's.

    ``available`` is which dates they can attend and ``tiers`` which tiers they accept - the
    split E02 makes explicit and the CSV encoding conflated into one answer per date.

    ``tiers`` may be a flat list, meaning the same tiers on every available date (the common case),
    or a ``{date: [tier]}`` mapping when a test is about tiers differing per day (E01/F05).
    """

    def __init__(self, email, available, tiers, table_choice="full",
                 share_with="", max_days=None, sections=(), share_also=()):
        self.email = email
        self.available = list(available)
        self.tiers = tiers
        self.table_choice = table_choice
        self.share_with = share_with
        self.max_days = max_days
        self.sections = tuple(sections)
        self.share_also = tuple(share_also)

    def tiers_by_date(self):
        """Tier is answered per date. A flat list means the same answer on every available date."""
        if isinstance(self.tiers, dict):
            return {date: frozenset(names) for date, names in self.tiers.items()}
        return {date: frozenset(self.tiers) for date in self.available}

    def as_solver_vendor(self):
        return SolverVendor(
            application_id=f"app-{self.email}",
            email=self.email,
            available_dates=frozenset(self.available),
            max_dates=self.max_days,
            accepted_tiers_by_date=self.tiers_by_date(),
            table_choice=self.table_choice,
            table_share_email=self.share_with or None,
            table_share_also=self.share_also,
            section_ranking=self.sections,
            table_type_ranking=(),
        )


def market_for(wants, *, section_counts=((GOLD, 2), (SILVER, 2)), max_per_vendor=4,
               half_proportion=100, dates=None):
    """A market plan for ``wants``. The plan no longer describes any spreadsheet."""
    dates = list(dates or DATES)
    tiers = {GOLD: TierObject(id=1, name=GOLD), SILVER: TierObject(id=2, name=SILVER)}
    location = LocationObject(name="Main Hall")
    sections = [
        SectionObject(name=f"Section {tier}", location=location, tier=tiers[tier], count=count)
        for tier, count in section_counts
    ]
    setup = SetupObject(
        priority=[],
        market_dates=[MarketDateObject(date=date) for date in dates],
        tiers=list(tiers.values()),
        locations=[location],
        sections=sections,
        assignment_options=AssignmentOptionObject(
            max_assignments_per_vendor=max_per_vendor,
            max_half_table_proportion_per_section=half_proportion,
        ),
    )
    return Market(
        id="market-under-test",
        name="Test Market",
        creation_date="2025-01-01",
        roles={"organizer": MarketRole.OWNER},
        modification_list=[],
        assignment_object=AssignmentObject(),
        setup_object=setup,
    )


def placements(market):
    """Every placement as ``(email, date, table_code, table_choice, section, tier)``."""
    assignment = market.assignment_object
    return [
        (r.email, r.date, r.table_code, r.table_choice, r.section, r.tier)
        for r in (assignment.vendor_assignments or [])
    ]


def assign(wants, pins=(), held=(), **kwargs):
    market = market_for(wants, **kwargs)
    market.assignment_object = AssignmentObject(vendor_assignments=list(pins))
    return assign_market(
        market,
        [want.as_solver_vendor() for want in wants],
        held=[want.as_solver_vendor() for want in held],
    )


def pin(email, date, table_code, table_choice="Full Table",
        section=f"Section {GOLD}", tier=GOLD):
    """A hand-placed row on the market's stored assignment - which is all a pin is."""
    return VendorAssignmentResult(
        email=email,
        date=date,
        table_code=table_code,
        table_choice=table_choice,
        section=section,
        tier=tier,
        location="Main Hall",
        hand_placed=True,
    )


def seat_of(market, email, date):
    """Where one vendor sits on one date, as ``(table_code, table_choice)``, or None."""
    for placement in market.assignment_object.vendor_assignments or []:
        if placement.email == email and placement.date == date:
            return (placement.table_code, placement.table_choice)
    return None


def dates_for(market, email):
    return sorted(p[1] for p in placements(market) if p[0] == email)


SEATS_TAKEN = {
    "Full Table": ("left", "right"),
    "Half Table (Left)": ("left",),
    "Half Table (Right)": ("right",),
}


def seats_held_twice(market):
    """Every seat held by more than one vendor, as ``(date, table_code, seat, [emails])``.

    A whole table holds both of its seats, so a "Full Table" beside a half is a seat held twice.
    """
    holders = {}
    for p in market.assignment_object.vendor_assignments or []:
        for seat in SEATS_TAKEN[p.table_choice]:
            holders.setdefault((p.date, p.table_code, seat), []).append(p.email)
    return sorted(
        (date, code, seat, emails)
        for (date, code, seat), emails in holders.items()
        if len(emails) > 1
    )


class TestAVendorOnlyGetsWhatTheyAskedFor:
    def test_a_vendor_is_never_placed_on_a_date_they_are_unavailable(self):
        market = assign([
            VendorWant("mon@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("both@example.com", available=DATES, tiers=[GOLD]),
        ])

        assert dates_for(market, "mon@example.com") == [DATES[0]]

    def test_a_vendor_is_never_placed_at_a_tier_they_did_not_accept(self):
        market = assign([
            VendorWant("gold@example.com", available=DATES, tiers=[GOLD]),
            VendorWant("silver@example.com", available=DATES, tiers=[SILVER]),
        ])

        placed = placements(market)
        assert placed, "a vacuous pass would prove nothing here"
        for email, _, _, _, _, tier in placed:
            expected = GOLD if email == "gold@example.com" else SILVER
            assert tier == expected

    def test_a_vendor_accepting_both_tiers_may_be_placed_at_either(self):
        market = assign([
            VendorWant("either@example.com", available=DATES, tiers=[GOLD, SILVER]),
        ])

        assert placements(market)

    def test_a_vendor_is_placed_at_most_once_per_date(self):
        market = assign([
            VendorWant("greedy@example.com", available=DATES, tiers=[GOLD, SILVER]),
        ])

        dates = [p[1] for p in placements(market) if p[0] == "greedy@example.com"]
        assert len(dates) == len(set(dates))


class TestTierIsAFilterOnlyWhenAsked:
    """A plan whose sections have no tier failed every run with a 500, and a market that added a
    tier after its form froze placed nobody (bug 23)."""

    @staticmethod
    def _untiered(wants):
        market = market_for(wants)
        market.setup_object.tiers = []
        for section in market.setup_object.sections:
            section.tier = None
            section.location = None
        market.assignment_object = AssignmentObject()
        return assign_market(market, [want.as_solver_vendor() for want in wants])

    def test_a_plan_without_tiers_or_locations_assigns(self):
        market = self._untiered([VendorWant("a@example.com", available=DATES, tiers={})])

        placed = placements(market)
        assert len(placed) == len(DATES)
        assert {(p[5], market.assignment_object.vendor_assignments[0].location) for p in placed} \
            == {("", "")}
        assert "" not in (market.assignment_object.assignment_statistics.assignments_per_tier or {})

    def test_a_vendor_never_asked_about_tiers_takes_any_tier(self):
        """Their answer is empty because the form froze before the market had tiers."""
        market = assign([VendorWant("unasked@example.com", available=DATES, tiers={})])

        assert len(dates_for(market, "unasked@example.com")) == len(DATES)

    def test_a_vendor_asked_still_takes_only_the_tiers_they_accept(self):
        market = assign([VendorWant("silver@example.com", available=DATES, tiers=[SILVER])])

        assert {p[5] for p in placements(market)} == {SILVER}


class TestTheCapOnHowManyDates:
    def test_a_vendor_never_exceeds_the_dates_they_asked_for(self):
        market = assign([
            VendorWant("one@example.com", available=DATES, tiers=[GOLD], max_days=1),
        ])

        assert len(dates_for(market, "one@example.com")) == 1

    def test_a_vendor_who_named_no_cap_may_take_every_date_they_can(self):
        market = assign([
            VendorWant("all@example.com", available=DATES, tiers=[GOLD]),
        ])

        assert dates_for(market, "all@example.com") == sorted(DATES)


class TestHowATableIsOccupied:
    def test_a_full_table_vendor_holds_a_whole_table(self):
        market = assign([
            VendorWant("full@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="full"),
        ])

        assert placements(market)
        choices = {p[3] for p in placements(market)}
        assert choices == {"Full Table"}

    def test_two_half_table_vendors_share_one_table(self):
        market = assign([
            VendorWant("left@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("right@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        first_date = [p for p in placements(market) if p[1] == DATES[0]]
        codes = {p[2] for p in first_date}
        assert len(first_date) == 2
        assert len(codes) == 1, "both halves belong to one table"
        assert {p[3] for p in first_date} == {"Half Table (Left)", "Half Table (Right)"}

    def test_a_named_partner_is_seated_at_the_same_table(self):
        market = assign([
            VendorWant("asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="partner@example.com"),
            VendorWant("filler@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("partner@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        by_email = {p[0]: p[2] for p in placements(market) if p[1] == DATES[0]}
        assert by_email["asker@example.com"] == by_email["partner@example.com"]

    def test_a_vendor_given_a_whole_table_holds_both_seats(self):
        """A Half chooser nobody may share with is given the whole table, and sits there alone.

        Ana comes first and finds nobody free to share with, since Ben is promised to Cal, so she
        is given the one table whole. That table used to be recorded as holding one vendor, so its
        "free" half went to Ben, beside a vendor holding the whole table, and Ben's pair with Cal
        was split (T253). Ben and Cal are now left unassigned together.
        """
        wants = [
            VendorWant("ana@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("ben@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="cal@example.com"),
            VendorWant("cal@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ]
        plan = {"section_counts": ((GOLD, 1),), "dates": [DATES[0]]}

        market = assign(wants, **plan)

        assert placements(market) == [
            ("ana@example.com", DATES[0], f"Section {GOLD} 1", "Full Table", f"Section {GOLD}", GOLD),
        ]
        assert seats_held_twice(market) == []
        statistics = market.assignment_object.assignment_statistics
        assert sorted(statistics.unassigned_vendors) == ["ben@example.com", "cal@example.com"]

        stored = market_for(wants, **plan)
        stored.assignment_object = AssignmentObject(
            vendor_assignments=list(market.assignment_object.vendor_assignments)
        )
        described = describe_stored_assignment(
            stored, [want.as_solver_vendor() for want in wants]
        )
        assert placements(described) == placements(market)
        assert described.assignment_object.assignment_statistics == statistics

    def test_no_table_holds_more_than_two_vendors(self):
        market = assign([
            VendorWant(f"v{i}@example.com", available=DATES, tiers=[GOLD, SILVER],
                       table_choice="half")
            for i in range(8)
        ])

        assert placements(market)
        assert seats_held_twice(market) == []


class TestATableShareRequest:
    """Who sits with whom, by the rule decided in the November 2026 dry-run map, ticket 08.

    A pair needs both applicants to exist and both to accept a half table. One-way is enough, and a
    person's own request outranks someone else's request about them. With no other rule, the
    solver reaches vendors in address order, which these scenarios name to set who goes first.
    """

    def test_a_partner_who_wants_a_whole_table_is_never_put_on_half_of_one(self):
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="b-full@example.com"),
            VendorWant("b-full@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="full"),
            VendorWant("c-half@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        assert seat_of(market, "b-full@example.com", DATES[0])[1] == "Full Table"
        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "c-half@example.com", DATES[0])[0])

    def test_one_way_is_enough_even_when_the_named_partner_is_reached_first(self):
        """The partner named nobody and is placed before the one who asked for them."""
        market = assign([
            VendorWant("a-named@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("b-filler@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("c-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="a-named@example.com"),
        ])

        assert (seat_of(market, "a-named@example.com", DATES[0])[0]
                == seat_of(market, "c-asker@example.com", DATES[0])[0])

    def test_someone_who_wants_a_whole_table_is_not_paired_by_their_own_request(self):
        market = assign([
            VendorWant("a-named@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("b-filler@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("c-full@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="full", share_with="a-named@example.com"),
        ])

        assert seat_of(market, "c-full@example.com", DATES[0])[1] == "Full Table"
        assert (seat_of(market, "a-named@example.com", DATES[0])[0]
                == seat_of(market, "b-filler@example.com", DATES[0])[0])

    def test_a_persons_own_request_outranks_a_request_about_them(self):
        """A names B and B names C: B sits with C, and A is matched as any half table is."""
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="b-named@example.com"),
            VendorWant("b-named@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="c-chosen@example.com"),
            VendorWant("c-chosen@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("d-filler@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        assert (seat_of(market, "b-named@example.com", DATES[0])[0]
                == seat_of(market, "c-chosen@example.com", DATES[0])[0])
        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "d-filler@example.com", DATES[0])[0])

    def test_an_address_that_is_no_applicants_leaves_an_ordinary_half_table_request(self):
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="nobody@example.com"),
            VendorWant("b-half@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "b-half@example.com", DATES[0])[0])

    def test_a_pair_is_seated_at_a_tier_both_of_them_accept(self):
        """The asker would take Gold, the one named only Silver: they meet at Silver."""
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       table_choice="half", share_with="b-named@example.com"),
            VendorWant("b-named@example.com", available=[DATES[0]], tiers=[SILVER],
                       table_choice="half"),
            VendorWant("c-gold@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "b-named@example.com", DATES[0])[0])
        assert all(p[5] == SILVER for p in placements(market) if p[0] != "c-gold@example.com")

    def test_a_pair_never_puts_either_of_them_where_their_own_answers_rule_out(self):
        """Paired on the date both can come; on the date only one can, the other is not dragged in."""
        market = assign([
            VendorWant("a-asker@example.com", available=DATES, tiers=[GOLD],
                       table_choice="half", share_with="b-named@example.com"),
            VendorWant("b-named@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", max_days=1),
        ])

        assert dates_for(market, "b-named@example.com") == [DATES[0]]
        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "b-named@example.com", DATES[0])[0])

    def test_a_pair_sits_together_on_every_date_both_are_placed(self):
        market = assign([
            VendorWant("a-asker@example.com", available=DATES, tiers=[GOLD],
                       table_choice="half", share_with="b-named@example.com"),
            VendorWant("b-named@example.com", available=DATES, tiers=[GOLD], table_choice="half"),
            VendorWant("c-filler@example.com", available=DATES, tiers=[GOLD], table_choice="half"),
        ])

        for date in DATES:
            assert (seat_of(market, "a-asker@example.com", date)[0]
                    == seat_of(market, "b-named@example.com", date)[0])

    def test_the_open_half_of_a_pinned_table_does_not_split_a_pair(self):
        """A stranger is pinned to half a table; the pair takes a table of their own."""
        market = assign(
            [
                VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half", share_with="b-named@example.com"),
                VendorWant("b-named@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half"),
                VendorWant("z-pinned@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half"),
            ],
            pins=[pin("z-pinned@example.com", DATES[0], "Section Gold 1",
                      table_choice="Half Table (Left)")],
        )

        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "b-named@example.com", DATES[0])[0])

    def test_a_request_stands_when_the_one_it_names_cannot_have_their_own(self):
        """A names B, B names C, C names D: C's stands, so B's cannot, so A's does."""
        market = assign([
            VendorWant(f"{a}@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with=f"{b}@example.com" if b else "")
            # "aa" is reached right after "a": a stranger who would take the open half.
            for a, b in (("a", "b"), ("aa", ""), ("b", "c"), ("c", "d"), ("d", ""))
        ], section_counts=((GOLD, 3),))

        assert seat_of(market, "a@example.com", DATES[0])[0] == seat_of(market, "b@example.com", DATES[0])[0]
        assert seat_of(market, "c@example.com", DATES[0])[0] == seat_of(market, "d@example.com", DATES[0])[0]

    def test_three_who_name_each_other_in_a_ring_still_seat_one_pair(self):
        market = assign([
            VendorWant(f"{a}@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with=f"{b}@example.com")
            for a, b in (("a", "b"), ("b", "c"), ("c", "a"))
        ], section_counts=((GOLD, 2),))

        tables = [seat_of(market, f"{x}@example.com", DATES[0])[0] for x in "abc"]
        assert len(set(tables)) == 2, "two of the three share a table"

    def test_two_who_name_the_same_person_do_not_take_turns_with_them(self):
        """Whoever sits with B on one date sits with B on every date."""
        market = assign([
            VendorWant("a-asker@example.com", available=DATES, tiers=[GOLD],
                       table_choice="half", share_with="b-named@example.com"),
            VendorWant("b-named@example.com", available=DATES, tiers=[GOLD], table_choice="half"),
            VendorWant("c-asker@example.com", available=DATES, tiers=[GOLD],
                       table_choice="half", share_with="b-named@example.com"),
        ], section_counts=((GOLD, 3),))

        partners = set()
        for date in DATES:
            table = seat_of(market, "b-named@example.com", date)[0]
            partners |= {p[0] for p in placements(market)
                         if p[1] == date and p[2] == table and p[0] != "b-named@example.com"}
        assert len(partners) == 1

    def test_of_several_addresses_the_first_that_belongs_to_an_applicant_is_the_partner(self):
        """A personal address nobody applied with, then the partner's own: the partner is found."""
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="personal@example.com",
                       share_also=["c-named@example.com"]),
            VendorWant("b-filler@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("c-named@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ])

        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "c-named@example.com", DATES[0])[0])

    def test_when_two_applicants_are_named_the_first_is_the_partner(self):
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="d-first@example.com",
                       share_also=["b-second@example.com"]),
            VendorWant("b-second@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
            VendorWant("d-first@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half"),
        ], section_counts=((GOLD, 2),))

        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "d-first@example.com", DATES[0])[0])

    def test_a_pair_of_either_choosers_shares_in_a_section_still_under_the_half_table_share(self):
        """Found on the November 2026 rehearsal: Gold had used its half tables, so the first of the
        pair took a whole Gold table and the second ended up beside a stranger."""
        market = assign([
            VendorWant("a-half@example.com", available=[DATES[0]], tiers=[GOLD], table_choice="half"),
            VendorWant("b-half@example.com", available=[DATES[0]], tiers=[GOLD], table_choice="half"),
            VendorWant("c-either@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       table_choice="either", share_with="d-either@example.com"),
            VendorWant("d-either@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       table_choice="either", share_with="c-either@example.com"),
        ], section_counts=((GOLD, 3), (SILVER, 3)), half_proportion=30)

        assert (seat_of(market, "c-either@example.com", DATES[0])[0]
                == seat_of(market, "d-either@example.com", DATES[0])[0])

    def test_a_half_chooser_and_the_either_chooser_they_named_share_whoever_is_reached_first(self):
        """Found on the November 2026 rehearsal. A half chooser is always seated on a half, so their
        table is split whatever the half-table share says; reaching the either chooser first must
        not give them a whole table and leave the half chooser beside a stranger."""
        market = assign([
            VendorWant("a-half@example.com", available=[DATES[0]], tiers=[GOLD], table_choice="half"),
            VendorWant("b-half@example.com", available=[DATES[0]], tiers=[GOLD], table_choice="half"),
            VendorWant("c-either@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="either"),
            VendorWant("d-half@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="half", share_with="c-either@example.com"),
            VendorWant("e-half@example.com", available=[DATES[0]], tiers=[GOLD], table_choice="half"),
        ], section_counts=((GOLD, 3),), half_proportion=30)

        assert (seat_of(market, "c-either@example.com", DATES[0])[0]
                == seat_of(market, "d-half@example.com", DATES[0])[0])

    def test_the_half_table_share_never_stops_a_pair_from_sharing(self):
        """A pair is an exception to the share (the user's ruling during the November 2026
        rehearsal): with no half tables allowed at all, two who asked to share still do."""
        market = assign([
            VendorWant("a-asker@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="either", share_with="b-named@example.com"),
            VendorWant("b-named@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="either"),
            VendorWant("c-either@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="either"),
            VendorWant("d-either@example.com", available=[DATES[0]], tiers=[GOLD],
                       table_choice="either"),
        ], section_counts=((GOLD, 3),), half_proportion=0)

        assert (seat_of(market, "a-asker@example.com", DATES[0])[0]
                == seat_of(market, "b-named@example.com", DATES[0])[0])
        # Everyone else still keeps to it.
        assert seat_of(market, "c-either@example.com", DATES[0])[1] == "Full Table"
        assert seat_of(market, "d-either@example.com", DATES[0])[1] == "Full Table"


class TestCapacity:
    def test_no_more_vendors_are_placed_than_there_are_tables(self):
        market = assign(
            [
                VendorWant(f"v{i}@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="full")
                for i in range(5)
            ],
            section_counts=((GOLD, 2),),
        )

        first_date = [p for p in placements(market) if p[1] == DATES[0]]
        assert len(first_date) == 2

    def test_a_vendor_who_accepts_no_offered_tier_is_left_unassigned(self):
        market = assign(
            [VendorWant("nobody@example.com", available=DATES, tiers=[SILVER])],
            section_counts=((GOLD, 2),),
        )

        assert placements(market) == []

    def test_every_placement_names_a_real_section_and_tier(self):
        market = assign([
            VendorWant("a@example.com", available=DATES, tiers=[GOLD, SILVER]),
            VendorWant("b@example.com", available=DATES, tiers=[GOLD, SILVER]),
        ])

        placed = placements(market)
        assert placed
        for _, _, _, _, section, tier in placed:
            assert section in {f"Section {GOLD}", f"Section {SILVER}"}
            assert tier in {GOLD, SILVER}


class TestALaidOutMarket:
    """A laid-out location's sections count its layout's tables (T257): the plan write stores the
    counts ``layout.derive_counts`` gives, and the solver seats exactly those, by name, as ever."""

    def _laid_out(self, wants, gold_tables, typed_gold=13):
        market = market_for(wants, section_counts=((GOLD, typed_gold), (SILVER, 2)))
        setup = market.setup_object
        gold = next(section for section in setup.sections if section.tier.name == GOLD)
        layout = FloorplanObject(
            location_id=setup.locations[0].id,
            image_width=800, image_height=600, scale_px_per_unit=800 / 30_000,
            tables=[
                FloorplanTable(section_id=gold.id, number=n, table_type_id="tt-six",
                               x_mm=1000.0 * n, y_mm=1000.0)
                for n in range(1, gold_tables + 1)
            ],
        )
        market.setup_object = Layout.derive_counts(
            setup.model_copy(update={"floorplans": [layout]}))
        market.assignment_object = AssignmentObject()
        return assign_market(market, [want.as_solver_vendor() for want in wants], held=[])

    def test_the_solver_seats_the_layouts_tables_not_the_typed_count(self):
        market = self._laid_out(
            [VendorWant(f"v{i}@example.com", available=[DATES[0]], tiers=[GOLD]) for i in range(5)],
            gold_tables=3,
        )

        seated = sorted(p[2] for p in placements(market) if p[1] == DATES[0])
        assert seated == [f"Section {GOLD} 1", f"Section {GOLD} 2", f"Section {GOLD} 3"]

    def test_the_statistics_count_the_layouts_tables(self):
        """Silver is in the same hall with no table on its layout, so it counts none."""
        market = self._laid_out([VendorWant("a@example.com", available=DATES, tiers=[GOLD])],
                                gold_tables=3)

        assert market.assignment_object.assignment_statistics.total_tables == 3 * len(DATES)


class TestTheStatisticsTheOrganizerSees:
    def test_an_unplaced_vendor_is_reported_as_unassigned(self):
        market = assign(
            [
                VendorWant("placed@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="full"),
                VendorWant("unplaced@example.com", available=[DATES[0]], tiers=[SILVER],
                           table_choice="full"),
            ],
            section_counts=((GOLD, 1),),
        )

        statistics = market.assignment_object.assignment_statistics
        assert "unplaced@example.com" in statistics.unassigned_vendors

    def test_the_statistics_count_the_placements_that_happened(self):
        market = assign([
            VendorWant("a@example.com", available=DATES, tiers=[GOLD]),
        ])

        statistics = market.assignment_object.assignment_statistics
        assert statistics.total_vendors == 1

    def test_a_tier_that_took_nobody_is_reported_at_zero(self):
        """The row that explains a failed run was the row that was missing.

        "Silver: 0" says the run placed nobody who wanted Silver; no Silver row at all says
        nothing, and the organizer cannot tell it from a market with no Silver in it.
        """
        market = assign([VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD])])

        statistics = market.assignment_object.assignment_statistics
        assert statistics.assignments_per_tier[SILVER] == 0
        assert statistics.assignments_per_tier[GOLD] == 1

    def test_a_section_that_took_nobody_is_reported_at_zero(self):
        market = assign([VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD])])

        statistics = market.assignment_object.assignment_statistics
        assert statistics.assignments_per_section[f"Section {SILVER}"] == 0

    def test_a_date_that_took_nobody_is_reported_at_zero(self):
        market = assign([VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD])])

        statistics = market.assignment_object.assignment_statistics
        assert statistics.assignments_per_date[DATES[1]] == 0

    def test_the_counts_are_of_the_plan_not_of_what_landed(self):
        """Every tier and section the plan declares appears, whatever the run did."""
        market = assign([VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD])])

        statistics = market.assignment_object.assignment_statistics
        assert set(statistics.assignments_per_tier) == {GOLD, SILVER}
        assert set(statistics.assignments_per_section) == {f"Section {GOLD}", f"Section {SILVER}"}


class TestTheSatisfactionScore:
    """How much of what the vendors asked for they got.

    It used to be 0.0 when there was nobody to score, so an empty run reported "0.0%" - which
    reads as a run that satisfied nobody rather than a run with nothing to satisfy.
    """

    def test_a_vendor_who_got_everything_they_asked_for_scores_one(self):
        market = assign([VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD])])

        assert market.assignment_object.assignment_statistics.satisfaction_score == 1.0

    def test_a_vendor_who_got_half_of_what_they_asked_for_scores_a_half(self):
        market = assign(
            [
                VendorWant("a@example.com", available=DATES, tiers=[GOLD]),
                VendorWant("b@example.com", available=[DATES[0]], tiers=[GOLD]),
                VendorWant("c@example.com", available=[DATES[0]], tiers=[GOLD]),
            ],
            section_counts=((GOLD, 1),),
        )

        # One Gold table per date. On DATES[0] one of the three is placed; on DATES[1] only "a"
        # is available, so "a" takes it.
        assert 0 < market.assignment_object.assignment_statistics.satisfaction_score < 1

    def test_a_run_with_no_vendors_has_no_score_rather_than_a_score_of_zero(self):
        market = assign([])

        assert market.assignment_object.assignment_statistics.satisfaction_score is None

    def test_a_vendor_who_could_attend_no_date_is_left_out_of_the_average(self):
        """They asked for nothing this market could give, so the solver neither satisfied nor
        failed them. Counting them as a zero understated every real run they appeared in."""
        market = assign([
            VendorWant("placed@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("elsewhere@example.com", available=["2099-01-01"], tiers=[GOLD]),
        ])

        assert market.assignment_object.assignment_statistics.satisfaction_score == 1.0

    def test_a_run_where_nobody_could_be_scored_has_no_score(self):
        market = assign([VendorWant("elsewhere@example.com", available=["2099-01-01"], tiers=[GOLD])])

        assert market.assignment_object.assignment_statistics.satisfaction_score is None


class TestAssigningFromTheMarketsOwnApplications:
    """The end of the facade: a market reaches assignment through its applications.

    Nothing fetches a spreadsheet first, which is what makes an application-intake market
    assignable at all.
    """

    def _approve(self, applications, market, wants):
        import essential_fields as EF
        from datatypes import Application, ApplicationStatus

        for want in wants:
            application = Application(
                id=f"app-{want.email}",
                market_id=market.id,
                applicant_email=want.email,
                status=ApplicationStatus.REVIEWER_APPROVED,
                form_data={
                    EF.AVAILABLE_DATES_KEY: want.available,
                    EF.MAX_DATES_KEY: want.max_days or len(DATES),
                    # Stored per date (E01/F05); a flat `tiers` means the same answer every day.
                    EF.TIER_PREFERENCE_KEY: {d: list(t) for d, t in want.tiers_by_date().items()},
                    EF.TABLE_CHOICE_KEY: want.table_choice,
                    EF.TABLE_SHARE_EMAIL_KEY: want.share_with,
                    EF.SECTION_RANKING_KEY: [
                        section.name for section in market.setup_object.sections
                    ],
                    EF.TABLE_TYPE_RANKING_KEY: [],
                },
            )
            applications.documents.append(application.model_dump(mode="json"))

    def test_a_market_is_assigned_from_its_approved_applications(self, applications):
        market = market_for([])
        wants = [
            VendorWant("a@example.com", available=DATES, tiers=[GOLD]),
            VendorWant("b@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        self._approve(applications, market, wants)

        assigned = assign_market(market)

        assert {p[0] for p in placements(assigned)} == {"a@example.com", "b@example.com"}

    def test_an_application_awaiting_review_is_not_assigned(self, applications):
        from datatypes import ApplicationStatus

        market = market_for([])
        self._approve(
            applications, market,
            [VendorWant("pending@example.com", available=DATES, tiers=[GOLD])],
        )
        applications.documents[0]["status"] = ApplicationStatus.OPEN.value

        assigned = assign_market(market)

        assert placements(assigned) == []

    def test_a_placement_is_dated_by_the_market_date_itself(self, applications):
        market = market_for([])
        self._approve(
            applications, market,
            [VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD])],
        )

        assigned = assign_market(market)

        assert {p[1] for p in placements(assigned)} == {DATES[0]}


class TestNoVendorIsStrandedBehindATableTheyCouldNotTake:
    """The defect the loop inversion fixes.

    The table-driven loop broke out the moment one table could not be filled, but validity is
    answered per table: a vendor who accepts only Silver is not valid for a Gold table. An
    unfillable table early in the list therefore ended the date and left every later table empty,
    stranding everyone whose tier sorted second.

    Pinned as a known defect by E02/F01/S02 so the input swap's diff stayed free of placement
    changes. Fixed here.
    """

    def test_a_vendor_is_placed_at_a_table_further_down_the_list(self):
        market = assign([
            VendorWant("gold@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("silver@example.com", available=[DATES[0]], tiers=[SILVER]),
        ])

        placed = {p[0] for p in placements(market)}
        assert placed == {"gold@example.com", "silver@example.com"}

    def test_a_whole_tier_of_vendors_is_not_lost_to_one_unfillable_table(self):
        market = assign(
            [
                VendorWant(f"silver{i}@example.com", available=[DATES[0]], tiers=[SILVER])
                for i in range(2)
            ]
            + [VendorWant("gold@example.com", available=[DATES[0]], tiers=[GOLD])],
        )

        assert len({p[0] for p in placements(market)}) == 3


class TestAnIncompleteApplicationStopsTheRun:
    """Refusing the whole run is the design, not a limitation.

    Skipping the offending vendors would hand back an assignment that looks complete with
    someone silently missing from it, and nobody would have any reason to look.
    """

    def _store_incomplete(self, applications, market, email):
        import essential_fields as EF
        from datatypes import Application, ApplicationStatus

        applications.documents.append(
            Application(
                id=f"app-{email}",
                market_id=market.id,
                applicant_email=email,
                status=ApplicationStatus.REVIEWER_APPROVED,
                form_data={
                    EF.AVAILABLE_DATES_KEY: [],
                    EF.MAX_DATES_KEY: None,
                    EF.TIER_PREFERENCE_KEY: {date: [GOLD] for date in DATES},
                    EF.TABLE_CHOICE_KEY: "full",
                    EF.TABLE_SHARE_EMAIL_KEY: "",
                    EF.SECTION_RANKING_KEY: [],
                    EF.TABLE_TYPE_RANKING_KEY: [],
                },
            ).model_dump(mode="json")
        )

    def test_assignment_is_refused_rather_than_run_without_them(self, applications):
        from assignment.assignment import IncompleteApplicationsError

        market = market_for([])
        self._store_incomplete(applications, market, "broken@example.com")

        with pytest.raises(IncompleteApplicationsError):
            assign_market(market)

    def test_the_refusal_names_the_applicant(self, applications):
        from assignment.assignment import IncompleteApplicationsError

        market = market_for([])
        self._store_incomplete(applications, market, "broken@example.com")

        with pytest.raises(IncompleteApplicationsError) as raised:
            assign_market(market)

        assert "broken@example.com" in str(raised.value)

    def test_the_refusal_counts_in_words_and_says_where_each_one_is(self, applications):
        """"1 approved application(s)" read as a form letter, and a name with nothing to follow
        left the organizer to go and find it (bug 42). Each applicant comes back with the id the
        page links to, and what their application lacks."""
        from assignment.assignment import IncompleteApplicationsError

        market = market_for([])
        self._store_incomplete(applications, market, "broken@example.com")

        with pytest.raises(IncompleteApplicationsError) as raised:
            assign_market(market)

        assert str(raised.value).startswith(
            "1 approved application cannot be assigned until its answers are complete"
        )
        [one] = raised.value.applicants()
        assert one["applicantEmail"] == "broken@example.com"
        assert one["applicationId"]
        assert one["missing"]

        self._store_incomplete(applications, market, "also-broken@example.com")
        with pytest.raises(IncompleteApplicationsError) as raised:
            assign_market(market)
        assert str(raised.value).startswith(
            "2 approved applications cannot be assigned until their answers are complete"
        )

    def test_no_partial_assignment_is_produced(self, applications):
        from assignment.assignment import IncompleteApplicationsError

        market = market_for([])
        TestAssigningFromTheMarketsOwnApplications()._approve(
            applications, market,
            [VendorWant("fine@example.com", available=DATES, tiers=[GOLD])],
        )
        self._store_incomplete(applications, market, "broken@example.com")

        with pytest.raises(IncompleteApplicationsError):
            assign_market(market)
        assert market.assignment_object.vendor_assignments in ([], None)


MANY_DATES = [f"2025-04-{day:02d}" for day in range(1, 7)]


class TestTheOrganizersCapOnAssignmentsPerVendor:
    """The setting existed, was rendered, was clamped, was persisted - and was never read.

    An organizer could set it to six, watch it save, and get four, because a hard-coded
    four-day constant won everywhere. This is not new configuration; it is connecting a control
    that was lying.
    """

    def test_a_vendor_may_take_more_than_four_dates_when_the_organizer_allows_it(self):
        market = assign(
            [VendorWant("keen@example.com", available=MANY_DATES, tiers=[GOLD], max_days=6)],
            dates=MANY_DATES,
            max_per_vendor=6,
        )

        assert len(dates_for(market, "keen@example.com")) == 6

    def test_the_market_cap_bounds_a_vendor_who_asked_for_more(self):
        market = assign(
            [VendorWant("keen@example.com", available=MANY_DATES, tiers=[GOLD], max_days=6)],
            dates=MANY_DATES,
            max_per_vendor=2,
        )

        assert len(dates_for(market, "keen@example.com")) == 2

    def test_the_vendors_own_answer_bounds_them_below_the_market_cap(self):
        market = assign(
            [VendorWant("modest@example.com", available=MANY_DATES, tiers=[GOLD], max_days=1)],
            dates=MANY_DATES,
            max_per_vendor=6,
        )

        assert len(dates_for(market, "modest@example.com")) == 1

    def test_the_lower_of_the_two_wins_whichever_it_is(self):
        market = assign(
            [
                VendorWant("capped@example.com", available=MANY_DATES, tiers=[GOLD],
                           max_days=5),
                VendorWant("modest@example.com", available=MANY_DATES, tiers=[GOLD],
                           max_days=2),
            ],
            dates=MANY_DATES,
            max_per_vendor=3,
        )

        assert len(dates_for(market, "capped@example.com")) == 3
        assert len(dates_for(market, "modest@example.com")) == 2

    def test_an_unset_cap_leaves_the_vendors_own_answer_to_bound_them(self):
        """Documented, not accidental: no setting means the organizer set no ceiling."""
        market = assign(
            [VendorWant("keen@example.com", available=MANY_DATES, tiers=[GOLD], max_days=6)],
            dates=MANY_DATES,
            max_per_vendor=None,
        )

        assert len(dates_for(market, "keen@example.com")) == 6

    def test_no_personal_limit_is_bounded_by_the_market_cap(self):
        """An applicant imported from a form that never asked how many dates (bug 24)."""
        market = assign(
            [VendorWant("imported@example.com", available=MANY_DATES, tiers=[GOLD])],
            dates=MANY_DATES,
            max_per_vendor=3,
        )

        assert len(dates_for(market, "imported@example.com")) == 3

    def test_no_personal_limit_and_no_cap_is_every_date_they_can_attend(self):
        available = MANY_DATES[:4]
        market = assign(
            [VendorWant("imported@example.com", available=available, tiers=[GOLD])],
            dates=MANY_DATES,
            max_per_vendor=None,
        )

        assert dates_for(market, "imported@example.com") == sorted(available)

    def test_a_vendor_wanting_twelve_dates_is_not_capped_at_one(self):
        """The CSV era read one character of the answer, so twelve became one."""
        market = assign(
            [VendorWant("twelve@example.com", available=MANY_DATES, tiers=[GOLD], max_days=12)],
            dates=MANY_DATES,
            max_per_vendor=6,
        )

        assert len(dates_for(market, "twelve@example.com")) == 6


class TestFewestDatesSoFarGoFirst:
    """The dates are shared out before anyone gets a second one, above the organizer's own rules.

    The solver's first ordering key: a vendor with fewer dates so far is placed first, so the
    organizer's rule decides who is placed first among vendors with the same number of dates, and
    never gives one vendor every date while another has none.
    """

    def test_a_second_date_goes_to_whoever_has_none_yet(self):
        from datatypes import PriorityObject

        wants = [
            VendorWant("returning@example.com", available=DATES, tiers=[GOLD]),
            VendorWant("newcomer@example.com", available=DATES, tiers=[GOLD]),
        ]
        answers = {"returning@example.com": "yes", "newcomer@example.com": "no"}
        market = market_for(wants, section_counts=((GOLD, 1),))
        market.setup_object.priority = [
            PriorityObject(id=1, target="returning_vendor", ordering=["yes", "no"]),
        ]
        vendors = []
        for want in wants:
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(
                    **{
                        **vendor.__dict__,
                        "custom_answers": {"returning_vendor": answers[want.email]},
                    }
                )
            )

        market = assign_market(market, vendors)

        assert dates_for(market, "returning@example.com") == [DATES[0]]
        assert dates_for(market, "newcomer@example.com") == [DATES[1]]


class TestTheOrganizersPriorityRules:
    """A rule an organizer configures actually changes who is placed first.

    The old scheme scored on one case only: an enumerated ordering looked up by column index.
    Anything else - a rule marked as a number, ascending - scored every vendor identically and
    did nothing, with no error and no warning. These tests would fail under that behaviour.
    """

    def _one_table_market(self, wants, rules):
        from datatypes import PriorityObject

        market = market_for(wants, section_counts=((GOLD, 1),), dates=[DATES[0]])
        market.setup_object.priority = [
            PriorityObject(id=index, target=target, ordering=ordering)
            for index, (target, ordering) in enumerate(rules)
        ]
        return market

    def _assign_with(self, wants, rules, answers):
        market = self._one_table_market(wants, rules)
        vendors = []
        for want in wants:
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(
                    **{
                        **vendor.__dict__,
                        "custom_answers": answers[want.email],
                    }
                )
            )
        return assign_market(market, vendors)

    def _contenders(self):
        return [
            VendorWant("returning@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("newcomer@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]

    def test_the_higher_ranked_answer_takes_the_only_table(self):
        market = self._assign_with(
            self._contenders(),
            [("returning_vendor", ["yes", "no"])],
            {
                "returning@example.com": {"returning_vendor": "yes"},
                "newcomer@example.com": {"returning_vendor": "no"},
            },
        )

        assert [p[0] for p in placements(market)] == ["returning@example.com"]

    def test_reversing_the_ordering_reverses_who_is_placed(self):
        """The sharpest proof the rule is read: only the ordering differs between the two runs."""
        market = self._assign_with(
            self._contenders(),
            [("returning_vendor", ["no", "yes"])],
            {
                "returning@example.com": {"returning_vendor": "yes"},
                "newcomer@example.com": {"returning_vendor": "no"},
            },
        )

        assert [p[0] for p in placements(market)] == ["newcomer@example.com"]

    def test_an_answer_the_organizer_did_not_place_falls_to_all_others(self):
        market = self._assign_with(
            self._contenders(),
            [("category", ["Food", "<All others>", "Vintage"])],
            {
                "returning@example.com": {"category": "Ceramics"},
                "newcomer@example.com": {"category": "Vintage"},
            },
        )

        assert [p[0] for p in placements(market)] == ["returning@example.com"]

    def test_an_unplaced_answer_sorts_last_when_there_is_no_all_others_token(self):
        market = self._assign_with(
            self._contenders(),
            [("category", ["Food", "Vintage"])],
            {
                "returning@example.com": {"category": "Ceramics"},
                "newcomer@example.com": {"category": "Vintage"},
            },
        )

        assert [p[0] for p in placements(market)] == ["newcomer@example.com"]

    def test_a_later_rule_only_breaks_a_tie_the_earlier_one_left(self):
        market = self._assign_with(
            self._contenders(),
            [("returning_vendor", ["yes", "no"]), ("category", ["Food", "Vintage"])],
            {
                "returning@example.com": {"returning_vendor": "yes", "category": "Vintage"},
                "newcomer@example.com": {"returning_vendor": "no", "category": "Food"},
            },
        )

        assert [p[0] for p in placements(market)] == ["returning@example.com"], (
            "the first rule decides; the second must not overturn it"
        )

    def test_a_tie_on_the_first_rule_is_broken_by_the_second(self):
        market = self._assign_with(
            self._contenders(),
            [("returning_vendor", ["yes", "no"]), ("category", ["Food", "Vintage"])],
            {
                "returning@example.com": {"returning_vendor": "yes", "category": "Vintage"},
                "newcomer@example.com": {"returning_vendor": "yes", "category": "Food"},
            },
        )

        assert [p[0] for p in placements(market)] == ["newcomer@example.com"]

    def test_a_half_built_rule_does_not_break_the_run(self):
        """An organizer mid-edit has a rule with no target yet. That is not an error."""
        market = self._assign_with(
            self._contenders(),
            [(None, [])],
            {
                "returning@example.com": {},
                "newcomer@example.com": {},
            },
        )

        assert len(placements(market)) == 1

    # The real market's clubs question (E34/F05/S01): a multi-select, and one answer that means none.
    CLUBS = ["Club A", "<All others>", "I am not part of any of these clubs"]

    def test_a_multi_select_answer_is_placed_by_its_best_choice(self):
        """It was scored by the first choice the applicant ticked, so "Club B, Club A" ranked as
        Club B - an "All others" - level with every vendor in no listed club at all."""
        market = self._assign_with(
            self._contenders(),
            [("clubs", self.CLUBS)],
            {
                "returning@example.com": {"clubs": ["Club B", "Club A"]},
                "newcomer@example.com": {"clubs": ["Club B"]},
            },
        )

        # Against the tie-breaks, which favour the newcomer: only the best choice can decide it.
        assert [p[0] for p in placements(market)] == ["returning@example.com"]

    def test_a_blank_answer_sorts_behind_every_placed_one_all_others_included(self):
        """A blank joined "All others", so on the clubs rule an applicant who answered nothing ranked
        level with every club member, and ahead of one who said they belonged to none."""
        market = self._assign_with(
            self._contenders(),
            [("clubs", ["<All others>", "I am not part of any of these clubs"])],
            {
                "returning@example.com": {"clubs": ["I am not part of any of these clubs"]},
                "newcomer@example.com": {"clubs": []},
            },
        )

        assert [p[0] for p in placements(market)] == ["returning@example.com"]

    def test_a_blank_single_answer_sorts_last_too(self):
        market = self._assign_with(
            self._contenders(),
            [("category", ["Food", "<All others>"])],
            {
                "returning@example.com": {"category": "Ceramics"},
                "newcomer@example.com": {"category": ""},
            },
        )

        assert [p[0] for p in placements(market)] == ["returning@example.com"]


class TestPrioritisingByWhenTheApplicationArrived:
    """First come, first served: probably the most common tiebreaker there is.

    No form question can supply it - it lives on the application itself - so a field-only design
    would have forced organizers to fake it with a "what time is it" question.
    """

    def _race(self, rules, attributes):
        from datatypes import PriorityObject

        wants = [
            VendorWant("early@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("late@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        market = market_for(wants, section_counts=((GOLD, 1),), dates=[DATES[0]])
        market.setup_object.priority = [
            PriorityObject(id=index, **rule) for index, rule in enumerate(rules)
        ]
        vendors = []
        for want in wants:
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(**{**vendor.__dict__, **attributes[want.email]})
            )
        return assign_market(market, vendors)

    def test_the_earlier_application_takes_the_only_table(self):
        market = self._race(
            [{"target": "application.submitted_at", "direction": "ascending"}],
            {
                "early@example.com": {"submitted_at": "2025-01-05T09:00:00"},
                "late@example.com": {"submitted_at": "2025-02-20T09:00:00"},
            },
        )

        assert [p[0] for p in placements(market)] == ["early@example.com"]

    def test_descending_gives_it_to_the_later_application_instead(self):
        """Only the direction differs from the previous test."""
        market = self._race(
            [{"target": "application.submitted_at", "direction": "descending"}],
            {
                "early@example.com": {"submitted_at": "2025-01-05T09:00:00"},
                "late@example.com": {"submitted_at": "2025-02-20T09:00:00"},
            },
        )

        assert [p[0] for p in placements(market)] == ["late@example.com"]

    def test_an_application_with_no_recorded_time_sorts_last_rather_than_first(self):
        market = self._race(
            [{"target": "application.submitted_at", "direction": "ascending"}],
            {
                "early@example.com": {"submitted_at": None},
                "late@example.com": {"submitted_at": "2025-02-20T09:00:00"},
            },
        )

        assert [p[0] for p in placements(market)] == ["late@example.com"], (
            "an absent answer is not evidence of anything, so it must not win by default"
        )

    def test_every_applicant_sharing_one_timestamp_leaves_the_rule_deciding_nothing(self):
        """The trap behind the constraint that submission time be REAL, not import time."""
        market = self._race(
            [{"target": "application.submitted_at", "direction": "ascending"}],
            {
                "early@example.com": {"submitted_at": "2025-03-01T10:00:00"},
                "late@example.com": {"submitted_at": "2025-03-01T10:00:00"},
            },
        )

        assert len(placements(market)) == 1

    def test_the_application_type_is_selectable_as_a_target(self):
        market = self._race(
            [{"target": "application.application_type", "ordering": ["waitlist", "main"]}],
            {
                "early@example.com": {"application_type": "main"},
                "late@example.com": {"application_type": "waitlist"},
            },
        )

        assert [p[0] for p in placements(market)] == ["late@example.com"]


class TestTheMostConstrainedGoFirstAmongEquals:
    """After the organizer's rules, the vendor with fewer choices is placed first: fewer available
    days, then fewer tiers across those days (Gold and Silver on three days is 6; Gold on one day
    is 1). Decided with the user after the November 2026 rehearsal, where Gold-only vendors were
    left out while vendors who would also take Silver held Gold and Silver tables sat empty.
    """

    def test_of_two_otherwise_equal_vendors_the_one_with_fewer_tiers_is_placed_first(self):
        """One Gold table and one Silver: placing the Gold-only vendor first seats both."""
        market = assign([
            VendorWant("a-flexible@example.com", available=[DATES[0]], tiers=[GOLD, SILVER]),
            VendorWant("b-gold-only@example.com", available=[DATES[0]], tiers=[GOLD]),
        ], section_counts=((GOLD, 1), (SILVER, 1)))

        assert seat_of(market, "b-gold-only@example.com", DATES[0])[0] == f"Section {GOLD} 1"
        assert seat_of(market, "a-flexible@example.com", DATES[0])[0] == f"Section {SILVER} 1"

    def test_tiers_are_counted_across_the_days_they_were_chosen_for(self):
        """Gold on both days (2) goes before Gold and Silver on one day (also 2)? No: days come
        first, so the one-day vendor leads; tiers only separate vendors with as many days."""
        market = assign([
            VendorWant("a-two-days@example.com", available=DATES, tiers=[GOLD], max_days=1),
            VendorWant("b-one-day@example.com", available=[DATES[0]], tiers=[GOLD, SILVER]),
        ], section_counts=((GOLD, 1),))

        assert seat_of(market, "b-one-day@example.com", DATES[0]) is not None

    def test_the_organizers_rules_still_come_first(self):
        """The tie-break only separates vendors the rules leave equal: a later rule is still a rule."""
        from dataclasses import replace
        from datatypes import PriorityObject

        wants = [
            VendorWant("a-flexible@example.com", available=[DATES[0]], tiers=[GOLD, SILVER]),
            VendorWant("b-gold-only@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        market = market_for(wants, section_counts=((GOLD, 1),), dates=[DATES[0]])
        market.setup_object.priority = [
            PriorityObject(id=1, target="application.submitted_at", direction="ascending"),
        ]
        arrived = {"a-flexible@example.com": "2026-09-01T00:00:00",
                   "b-gold-only@example.com": "2026-09-02T00:00:00"}
        market = assign_market(market, [
            replace(want.as_solver_vendor(), submitted_at=arrived[want.email]) for want in wants
        ])

        assert [p[0] for p in placements(market)] == ["a-flexible@example.com"]


class TestOrderingByMagnitude:
    def _two(self, rule, answers):
        from datatypes import PriorityObject

        wants = [
            VendorWant("first@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("second@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        market = market_for(wants, section_counts=((GOLD, 1),), dates=[DATES[0]])
        market.setup_object.priority = [PriorityObject(id=1, **rule)]
        vendors = []
        for want in wants:
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(
                    **{**vendor.__dict__, "custom_answers": {"answer": answers[want.email]}}
                )
            )
        return assign_market(market, vendors)

    def test_a_number_orders_ascending(self):
        market = self._two(
            {"target": "answer", "direction": "ascending"},
            {"first@example.com": 2, "second@example.com": 9},
        )

        assert [p[0] for p in placements(market)] == ["first@example.com"]

    def test_a_number_orders_descending(self):
        market = self._two(
            {"target": "answer", "direction": "descending"},
            {"first@example.com": 2, "second@example.com": 9},
        )

        assert [p[0] for p in placements(market)] == ["second@example.com"]

    def test_a_numeric_zero_is_zero_and_not_a_word_that_looks_false(self):
        market = self._two(
            {"target": "answer", "direction": "ascending"},
            {"first@example.com": 0, "second@example.com": 1},
        )

        assert [p[0] for p in placements(market)] == ["first@example.com"]

    def test_a_yes_no_answer_puts_yes_first_when_ascending(self):
        market = self._two(
            {"target": "answer", "direction": "ascending"},
            {"first@example.com": False, "second@example.com": True},
        )

        assert [p[0] for p in placements(market)] == ["second@example.com"]

    def test_a_date_orders_earliest_first_when_ascending(self):
        market = self._two(
            {"target": "answer", "direction": "ascending"},
            {"first@example.com": "2024-07-01", "second@example.com": "2020-01-01"},
        )

        assert [p[0] for p in placements(market)] == ["second@example.com"]

    def test_an_arranged_rule_and_a_magnitude_rule_combine_in_order(self):
        from datatypes import PriorityObject

        wants = [
            VendorWant("a@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("b@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        market = market_for(wants, section_counts=((GOLD, 1),), dates=[DATES[0]])
        market.setup_object.priority = [
            PriorityObject(id=1, target="tier_answer", ordering=["gold", "bronze"]),
            PriorityObject(id=2, target="application.submitted_at", direction="ascending"),
        ]
        vendors = []
        for want, tier_answer, submitted in (
            (wants[0], "bronze", "2025-01-01T00:00:00"),
            (wants[1], "gold", "2025-06-01T00:00:00"),
        ):
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(
                    **{
                        **vendor.__dict__,
                        "custom_answers": {"tier_answer": tier_answer},
                        "submitted_at": submitted,
                    }
                )
            )
        assigned = assign_market(market, vendors)

        assert [p[0] for p in placements(assigned)] == ["b@example.com"], (
            "the first rule decides; arriving earlier must not overturn it"
        )


class TestSectionPreference:
    """A vendor's ranked section preference decides which table they reach.

    Honoured as a placement preference: not an optimisation objective, and not a tie-break. A
    ranking is a permutation of the whole offering, so it excludes nothing and cannot act as a
    filter - which is what separates it from tier, a hard filter, where the tier decides what the
    applicant pays.
    """

    SECTIONS = (f"Section {GOLD}", f"Section {SILVER}")

    def test_a_vendor_gets_the_section_they_ranked_first(self):
        market = assign([
            VendorWant("picky@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       sections=(f"Section {SILVER}", f"Section {GOLD}")),
        ])

        assert [p[4] for p in placements(market)] == [f"Section {SILVER}"]

    def test_the_opposite_ranking_sends_them_to_the_other_section(self):
        """Only the ranking differs between this and the previous test."""
        market = assign([
            VendorWant("picky@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       sections=(f"Section {GOLD}", f"Section {SILVER}")),
        ])

        assert [p[4] for p in placements(market)] == [f"Section {GOLD}"]

    def test_a_vendor_whose_top_section_is_full_still_gets_their_next_best(self):
        wants = [
            VendorWant(f"first{i}@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       sections=(f"Section {GOLD}", f"Section {SILVER}"))
            for i in range(3)
        ]
        market = assign(wants)

        placed_sections = [p[4] for p in placements(market)]
        assert placed_sections.count(f"Section {GOLD}") == 2
        assert placed_sections.count(f"Section {SILVER}") == 1

    def test_no_vendor_is_left_unassigned_because_a_preferred_section_filled_up(self):
        wants = [
            VendorWant(f"v{i}@example.com", available=[DATES[0]], tiers=[GOLD, SILVER],
                       sections=(f"Section {GOLD}", f"Section {SILVER}"))
            for i in range(4)
        ]
        market = assign(wants)

        assert len({p[0] for p in placements(market)}) == 4

    def test_preference_never_overrides_tier(self):
        market = assign([
            VendorWant("gold_only@example.com", available=[DATES[0]], tiers=[GOLD],
                       sections=(f"Section {SILVER}", f"Section {GOLD}")),
        ])

        assert [p[5] for p in placements(market)] == [GOLD], (
            "a preferred section at a tier they refused is not an option"
        )

    def test_preference_never_overrides_priority_order(self):
        from datatypes import PriorityObject

        wants = [
            VendorWant("low@example.com", available=[DATES[0]], tiers=[GOLD],
                       sections=(f"Section {GOLD}",)),
            VendorWant("high@example.com", available=[DATES[0]], tiers=[GOLD],
                       sections=(f"Section {GOLD}",)),
        ]
        market = market_for(wants, section_counts=((GOLD, 1),), dates=[DATES[0]])
        market.setup_object.priority = [
            PriorityObject(id=1, target="rank", ordering=["first", "second"])
        ]
        vendors = []
        for want, rank in ((wants[0], "second"), (wants[1], "first")):
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(**{**vendor.__dict__, "custom_answers": {"rank": rank}})
            )
        assigned = assign_market(market, vendors)

        assert [p[0] for p in placements(assigned)] == ["high@example.com"]

    def test_a_vendor_who_ranked_nothing_is_still_placed(self):
        market = assign([
            VendorWant("nopref@example.com", available=[DATES[0]], tiers=[GOLD, SILVER]),
        ])

        assert len(placements(market)) == 1


class TestTheSameMarketAssignsTheSameWayTwice:
    """Determinism matters to an organizer who re-runs assignment and compares.

    Vendor order used to fall through to whatever the database returned once priority and
    flexibility had nothing left to say.
    """

    def _contenders(self):
        return [
            VendorWant("later@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("earlier@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]

    def _assign_one_table(self, order, submitted):
        market = market_for(order, section_counts=((GOLD, 1),), dates=[DATES[0]])
        vendors = []
        for want in order:
            vendor = want.as_solver_vendor()
            vendors.append(
                type(vendor)(**{**vendor.__dict__, "submitted_at": submitted[want.email]})
            )
        return assign_market(market, vendors)

    def test_the_earlier_application_wins_a_tie_nothing_else_separates(self):
        submitted = {
            "earlier@example.com": "2025-01-01T09:00:00",
            "later@example.com": "2025-02-01T09:00:00",
        }

        market = self._assign_one_table(self._contenders(), submitted)

        assert [p[0] for p in placements(market)] == ["earlier@example.com"]

    def test_the_input_order_does_not_decide_it(self):
        """The same two vendors, handed over in the opposite order, place the same person."""
        submitted = {
            "earlier@example.com": "2025-01-01T09:00:00",
            "later@example.com": "2025-02-01T09:00:00",
        }
        forwards = self._assign_one_table(self._contenders(), submitted)
        backwards = self._assign_one_table(list(reversed(self._contenders())), submitted)

        assert [p[0] for p in placements(forwards)] == [p[0] for p in placements(backwards)]

    def test_vendors_with_no_recorded_time_are_still_ordered_reproducibly(self):
        submitted = {"earlier@example.com": None, "later@example.com": None}

        forwards = self._assign_one_table(self._contenders(), submitted)
        backwards = self._assign_one_table(list(reversed(self._contenders())), submitted)

        assert [p[0] for p in placements(forwards)] == [p[0] for p in placements(backwards)]


class TestTheSolverWorksAroundPins:
    """A pin is a guarantee, not a preference (E11/F02/S01).

    A hand-placed row survives a re-run untouched, and everyone else is placed around it as
    though that seat were simply occupied.
    """

    def test_a_pinned_placement_survives_a_re_run_unchanged(self):
        market = assign(
            [
                VendorWant("pinned@example.com", available=DATES, tiers=[GOLD]),
                VendorWant("other@example.com", available=DATES, tiers=[GOLD]),
            ],
            pins=[pin("pinned@example.com", DATES[0], f"Section {GOLD} 2")],
        )

        assert seat_of(market, "pinned@example.com", DATES[0]) == (
            f"Section {GOLD} 2",
            "Full Table",
        )

    def test_a_pin_is_still_a_pin_after_the_run(self):
        """The flag has to survive, or the next re-run treats the seat as the solver's to move."""
        market = assign(
            [VendorWant("pinned@example.com", available=DATES, tiers=[GOLD])],
            pins=[pin("pinned@example.com", DATES[0], f"Section {GOLD} 1")],
        )

        pinned_rows = [
            row
            for row in market.assignment_object.vendor_assignments
            if row.hand_placed
        ]
        assert [(row.email, row.date) for row in pinned_rows] == [
            ("pinned@example.com", DATES[0])
        ]

    def test_nobody_else_is_given_the_pinned_seat(self):
        """Two vendors, one Gold table on the day: the pin takes it and the other goes elsewhere."""
        market = assign(
            [
                VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD]),
                VendorWant("other@example.com", available=[DATES[0]], tiers=[GOLD, SILVER]),
            ],
            pins=[pin("pinned@example.com", DATES[0], f"Section {GOLD} 1")],
            section_counts=((GOLD, 1), (SILVER, 1)),
        )

        assert seat_of(market, "pinned@example.com", DATES[0]) == (
            f"Section {GOLD} 1",
            "Full Table",
        )
        assert seat_of(market, "other@example.com", DATES[0]) == (
            f"Section {SILVER} 1",
            "Full Table",
        )

    def test_everyone_else_is_placed_as_if_the_seat_were_simply_occupied(self):
        """The pin's only effect is availability - no special case beyond that.

        Pinning the vendor the solver would have placed there anyway must produce exactly the
        assignment the solver produces on its own.
        """
        wants = [
            VendorWant("a@example.com", available=DATES, tiers=[GOLD, SILVER]),
            VendorWant("b@example.com", available=DATES, tiers=[GOLD, SILVER]),
            VendorWant("c@example.com", available=DATES, tiers=[GOLD, SILVER]),
        ]
        unpinned = assign(wants)
        seat = seat_of(unpinned, "a@example.com", DATES[0])
        assert seat is not None

        pinned = assign(
            wants,
            pins=[
                pin("a@example.com", DATES[0], seat[0], seat[1],
                    section=f"Section {GOLD}", tier=GOLD)
            ],
        )

        assert sorted(placements(pinned)) == sorted(placements(unpinned))

    def test_a_pinned_vendor_counts_against_their_own_ceiling(self):
        """The pinned date is a date they took, so a one-date ceiling is already spent."""
        market = assign(
            [VendorWant("pinned@example.com", available=DATES, tiers=[GOLD], max_days=1)],
            pins=[pin("pinned@example.com", DATES[0], f"Section {GOLD} 1")],
        )

        assert dates_for(market, "pinned@example.com") == [DATES[0]]

    def test_a_half_table_pin_counts_against_the_sections_half_table_proportion(self):
        """A pinned half is a real half on a real date, so the cap has to see it.

        Three tables at a 30% share: the pinned half alone is a third of them, so the cap is met.
        The first "either" vendor takes the pin's open half, which splits no new table; the other
        two would share a table under a looser cap, and here each gets a whole one.
        """
        market = assign(
            [
                VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half"),
                *(VendorWant(f"either-{n}@example.com", available=[DATES[0]], tiers=[GOLD],
                             table_choice="either") for n in (1, 2, 3)),
            ],
            pins=[
                pin("pinned@example.com", DATES[0], f"Section {GOLD} 1", "Half Table (Left)")
            ],
            section_counts=((GOLD, 3),),
            half_proportion=30,
        )

        assert seat_of(market, "pinned@example.com", DATES[0]) == (
            f"Section {GOLD} 1",
            "Half Table (Left)",
        )
        assert seat_of(market, "either-1@example.com", DATES[0])[0] == f"Section {GOLD} 1"
        assert seat_of(market, "either-2@example.com", DATES[0])[1] == "Full Table"
        assert seat_of(market, "either-3@example.com", DATES[0])[1] == "Full Table"

    def test_the_open_half_of_a_pinned_table_can_still_be_filled(self):
        """A pin takes one seat, not the table. The other half must stay usable.

        The ordinary loop fills both halves of a table in one step, so before pins existed a
        half-occupied table never occurred; leaving it out of consideration would strand the
        open half of every half-table pin for the whole run.
        """
        market = assign(
            [
                VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half"),
                VendorWant("sharer@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half"),
            ],
            pins=[
                pin("pinned@example.com", DATES[0], f"Section {GOLD} 1", "Half Table (Left)")
            ],
            section_counts=((GOLD, 2),),
        )

        assert seat_of(market, "sharer@example.com", DATES[0]) == (
            f"Section {GOLD} 1",
            "Half Table (Right)",
        )

    def test_a_full_table_vendor_is_not_squeezed_into_a_pinned_half(self):
        market = assign(
            [
                VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="half"),
                VendorWant("whole@example.com", available=[DATES[0]], tiers=[GOLD],
                           table_choice="full"),
            ],
            pins=[
                pin("pinned@example.com", DATES[0], f"Section {GOLD} 1", "Half Table (Left)")
            ],
            section_counts=((GOLD, 2),),
        )

        assert seat_of(market, "whole@example.com", DATES[0]) == (
            f"Section {GOLD} 2",
            "Full Table",
        )

    def test_pinning_before_any_solver_run_produces_a_valid_assignment(self):
        """Pinning with nothing assigned yet is just writing a row early - no extra machinery."""
        market = assign(
            [
                VendorWant("early@example.com", available=[DATES[0]], tiers=[GOLD]),
                VendorWant("later@example.com", available=[DATES[0]], tiers=[GOLD]),
            ],
            pins=[pin("early@example.com", DATES[0], f"Section {GOLD} 2")],
            section_counts=((GOLD, 2),),
        )

        assert sorted(placements(market)) == sorted([
            ("early@example.com", DATES[0], f"Section {GOLD} 2", "Full Table",
             f"Section {GOLD}", GOLD),
            ("later@example.com", DATES[0], f"Section {GOLD} 1", "Full Table",
             f"Section {GOLD}", GOLD),
        ])

    def test_a_pin_the_plan_can_no_longer_hold_is_kept_rather_than_dropped(self):
        """Dropping the section a pin sits in orphans it; it is not deleted (E11/F02/S02)."""
        market = assign(
            [VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD])],
            pins=[pin("pinned@example.com", DATES[0], f"Section {GOLD} 9")],
            section_counts=((GOLD, 1),),
        )

        assert seat_of(market, "pinned@example.com", DATES[0]) == (
            f"Section {GOLD} 9",
            "Full Table",
        )

    def test_a_vendor_whose_pin_is_orphaned_is_not_quietly_moved_elsewhere(self):
        """One date, one row. Re-placing them would answer the orphan's question by itself."""
        market = assign(
            [VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD])],
            pins=[pin("pinned@example.com", DATES[0], f"Section {GOLD} 9")],
            section_counts=((GOLD, 1),),
        )

        rows = [p for p in placements(market) if p[0] == "pinned@example.com"]
        assert len(rows) == 1

    def test_a_pin_for_a_vendor_this_market_no_longer_has_is_still_kept(self):
        market = assign(
            [VendorWant("still-here@example.com", available=[DATES[0]], tiers=[GOLD])],
            pins=[pin("withdrawn@example.com", DATES[0], f"Section {GOLD} 1")],
            section_counts=((GOLD, 2),),
        )

        assert seat_of(market, "withdrawn@example.com", DATES[0]) == (
            f"Section {GOLD} 1",
            "Full Table",
        )

    def test_two_pins_for_one_vendor_on_one_date_refuse_the_run(self):
        """The one contradiction among pins the run refuses (T253): a vendor holds one seat a
        date, so the solver keeps one of the two pins and the check finds the other lost. No
        placement write makes such a pair, since a second placement on a date moves the
        vendor; before the check, the first pin vanished in silence."""
        with pytest.raises(BrokenAllocationError) as refused:
            assign(
                [VendorWant("pinned@example.com", available=[DATES[0]], tiers=[GOLD])],
                pins=[
                    pin("pinned@example.com", DATES[0], f"Section {GOLD} 1"),
                    pin("pinned@example.com", DATES[0], f"Section {GOLD} 2"),
                ],
                section_counts=((GOLD, 2),),
            )

        assert [breach.rule for breach in refused.value.breaches] == [PIN_NOT_KEPT]


class TestASeatHeldByHand:
    """An applicant outside the run, seated by hand (E36/F02/S02): a rejected one, or a vendor added
    on the day. Their pin is a seat they hold, so nobody else is put in it, and the run places
    them nowhere else - the review and the rules govern the run, never the organizer's hand."""

    def test_they_keep_the_seat_and_nobody_else_is_put_in_it(self):
        market = assign(
            [VendorWant("approved@example.com", available=[DATES[0]], tiers=[GOLD])],
            pins=[pin("rejected@example.com", DATES[0], f"Section {GOLD} 1")],
            held=[VendorWant("rejected@example.com", available=[DATES[0]], tiers=[GOLD])],
            section_counts=((GOLD, 1),),
        )

        assert seat_of(market, "rejected@example.com", DATES[0]) == (
            f"Section {GOLD} 1", "Full Table")
        assert seat_of(market, "approved@example.com", DATES[0]) is None

    def test_they_are_placed_nowhere_beyond_their_pins(self):
        market = assign(
            [],
            pins=[pin("rejected@example.com", DATES[0], f"Section {GOLD} 1")],
            held=[VendorWant("rejected@example.com", available=[DATES[0], DATES[1]],
                             tiers=[GOLD])],
            section_counts=((GOLD, 2),),
        )

        assert dates_for(market, "rejected@example.com") == [DATES[0]]

    def test_they_are_not_counted_among_the_runs_vendors(self):
        market = assign(
            [VendorWant("approved@example.com", available=[DATES[0]], tiers=[GOLD])],
            pins=[pin("rejected@example.com", DATES[0], f"Section {GOLD} 1")],
            held=[VendorWant("rejected@example.com", available=[DATES[0]], tiers=[GOLD])],
            section_counts=((GOLD, 2),),
        )

        statistics = market.assignment_object.assignment_statistics
        assert statistics.total_vendors == 1
        assert seat_of(market, "approved@example.com", DATES[0]) == (
            f"Section {GOLD} 2", "Full Table")


class TestDescribingWhatIsStored:
    """Read-only views describe the STORED assignment, never a fresh run (E11/F03/S01).

    Every one of them used to run the solver again. That was harmless while the browser stored
    whatever it had been handed; it is not harmless once an organizer edits one seat at a time,
    because a grid drawn from a fresh run is a picture of what WOULD happen if they pressed
    Assign, and every seat they moved a vendor into would be a seat they had never seen.
    """

    def _market_with(self, wants, placements, **kwargs):
        market = market_for(wants, **kwargs)
        market.assignment_object = AssignmentObject(vendor_assignments=list(placements))
        return market

    def test_the_stored_rows_are_what_comes_back(self):
        wants = [VendorWant("ana@example.com", available=DATES, tiers=[GOLD])]
        stored = pin("ana@example.com", DATES[0], f"Section {GOLD} 2")
        market = self._market_with(wants, [stored])

        described = describe_stored_assignment(
            market, [want.as_solver_vendor() for want in wants]
        )

        assert described.assignment_object.vendor_assignments == [stored]

    def test_the_solver_is_not_run(self):
        """A vendor the solver would have placed stays unplaced if the stored run did not."""
        wants = [
            VendorWant("ana@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("ben@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        market = self._market_with(wants, [pin("ana@example.com", DATES[0], f"Section {GOLD} 1")])

        described = describe_stored_assignment(
            market, [want.as_solver_vendor() for want in wants]
        )

        assert [p[0] for p in placements(described)] == ["ana@example.com"]

    def test_the_statistics_describe_the_stored_rows(self):
        wants = [
            VendorWant("ana@example.com", available=[DATES[0]], tiers=[GOLD]),
            VendorWant("ben@example.com", available=[DATES[0]], tiers=[GOLD]),
        ]
        market = self._market_with(
            wants,
            [pin("ana@example.com", DATES[0], f"Section {GOLD} 1")],
            dates=[DATES[0]],
        )

        stats = describe_stored_assignment(
            market, [want.as_solver_vendor() for want in wants]
        ).assignment_object.assignment_statistics

        assert stats.total_assignments == 1
        assert stats.total_assigned_vendors == 1
        assert stats.unassigned_vendors == ["ben@example.com"]

    def test_with_nothing_stored_nothing_is_shown_as_assigned(self):
        """E31/F03/S05: Result and Vendors drew the solver's unstored preview as the result - "197 of
        197 vendors assigned" before anyone had pressed Assign. With nothing stored, nobody is."""
        import api.markets as MarketsApi

        wants = [VendorWant("ana@example.com", available=[DATES[0]], tiers=[GOLD])]
        market = self._market_with(wants, [], dates=[DATES[0]])

        shown = MarketsApi.assignment_to_show(market, [want.as_solver_vendor() for want in wants])

        assert placements(shown) == []
        stats = shown.assignment_object.assignment_statistics
        assert stats.total_assigned_vendors == 0
        assert stats.unassigned_vendors == ["ana@example.com"]

    def test_a_stored_assignment_survives_a_plan_that_shrank_under_it(self):
        """Shrinking the plan does not unassign anybody: only assigning again does that."""
        wants = [VendorWant("ana@example.com", available=[DATES[0]], tiers=[GOLD])]
        stored = pin("ana@example.com", DATES[0], f"Section {GOLD} 2")
        market = self._market_with(
            wants, [stored], section_counts=((GOLD, 1),), dates=[DATES[0]]
        )

        described = describe_stored_assignment(
            market, [want.as_solver_vendor() for want in wants]
        )

        assert described.assignment_object.vendor_assignments == [stored]
