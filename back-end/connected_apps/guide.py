"""What the connector tells the AI about setting up a market (T847).

``INSTRUCTIONS`` is the server's ``instructions``, sent at discovery.
``set_up_a_market`` is the one prompt, which walks the steps in the order the app does.
Each step is worded as the market guide words it (``front-end/src/utils/marketGuide.ts``), so the AI
and the app say the same thing: the Draft row, the form steps ("Essential questions", "Your
questions", "Review setup") and the blockers' own sentence for what is left.
"""
from typing import Optional

INSTRUCTIONS = (
    "Conventioner runs vendor markets. You act as the signed-in organizer, with exactly their "
    "rights. To set up a market, follow the prompt set_up_a_market. Read a market before changing "
    "it and send back the planRevision or formRevision you read. Never ask the organizer to paste "
    "applicants' data; a Google Form market's responses are imported in Conventioner itself."
)

PROMPT_NAME = "set_up_a_market"
PROMPT_DESCRIPTION = (
    "Walk the organizer through setting up a market, step by step, in the order Conventioner does.")

_STEPS = (
    "Choose or create the market. Call list_organizations, then list_markets to see the markets "
    "the organizer already has. To start a new one, ask for its organization and name, and call "
    "create_market.",

    "How vendors apply. Ask whether vendors apply on the market's page, or from the organizer's own "
    "Google Form's responses, which the organizer imports. Call choose_how_vendors_apply. It can be "
    "chosen only while the market is a draft.",

    "Dates. Ask which days the market runs, and save them with save_market_plan.",

    "Tiers. Ask what the tiers are, and save them with save_market_plan.",

    "Locations. Ask where the market is held, and save them with save_market_plan.",

    "Sections and their table counts. Ask for each section of a location and how many tables it "
    "holds, and save them with save_market_plan.",

    "Prices. Ask what a table costs in each tier, and save them with save_market_plan.",

    "Table types. Ask which kinds of table the market offers, and save them with save_table_types.",

    "The application form. Your form asks only the essential questions so far: read them with "
    "get_application_form, and add any of the organizer's own on Your questions, then decide what "
    "reviewers read first on Review setup. Save the form with save_application_form, sending back "
    "the formRevision you read.",

    "Review highlights. Ask what reviewers should read first on each application, or whether "
    "nothing should lead the card, and save it with save_review_highlights.",

    "Automatic rejections. Ask which answers should reject an application on their own, or whether "
    "there should be no automatic rejections, and save it with save_automatic_rejections.",

    "Read whatIsLeft from get_market_setup and fix each thing it names. It is empty when nothing "
    "stands between the market and opening applications.",

    "Open applications. When the market's vendors apply on its page, ask the organizer whether to "
    "open applications now, and only then call open_applications. When they apply from a Google "
    "Form, do not open anything: tell the organizer to import the responses in Conventioner, at "
    "/markets/<id>/import, which begins review.",
)


def set_up_a_market(market_id: Optional[str] = None) -> str:
    """The prompt's text: the steps in order, for the market named or for one not chosen yet."""
    if market_id:
        opening = (
            f"Help the organizer set up the market {market_id}. Read it first with "
            "get_market_setup, and begin at the first step it has not finished.")
    else:
        opening = "Help the organizer set up a market, beginning with the first step."
    lines = [
        opening,
        "A market whose vendors apply on its page is planned with its application form, then "
        "applications are opened. A market from a Google Form is planned from the form's responses "
        "or by hand, then the responses are imported.",
        "Ask for each step's answers in the organizer's words, one step at a time, and read the "
        "market again before you change it.",
        "",
    ]
    lines.extend(f"{number}. {step}" for number, step in enumerate(_STEPS, start=1))
    return "\n".join(lines)
