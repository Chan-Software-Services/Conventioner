"""The connector's tool table (T847).

A tool is a row: its name, what it says to the AI, the scope it needs, its annotations, the app's own
requests it makes (``routes``, as ``(method, rule)`` pairs) and the function that makes them and
answers the projection of what came back.
The row is the one place a tool lives: ``connector`` registers every row with the MCP server, the
scope challenge asks a row whether it writes, and ``app.a_request_loader`` signs a connection in only
for a route some row lists.

A tool's function takes ``app``, the connection's own way of asking the app (``in_process.Asker``),
then the tool's typed arguments, which become its input schema; it answers a dict, or raises
``ToolRefused`` with the sentence the AI is told.
Nothing of an applicant is in any answer: each is built by naming the fields it keeps.
"""
import functools
import inspect
import json
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Tuple

from connected_apps import config


class ToolRefused(Exception):
    """A tool's answer that is a refusal; ``sentence`` is what the AI reads."""

    def __init__(self, sentence: str):
        super().__init__(sentence)
        self.sentence = sentence


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    scope: str
    read_only: bool
    run: Callable[..., Dict[str, Any]]
    routes: Tuple[Tuple[str, str], ...]
    destructive: bool = False
    idempotent: bool = False

    @property
    def writes(self) -> bool:
        return self.scope == config.WRITE_SCOPE


def list_markets(app) -> Dict[str, Any]:
    """Each market the organizer can see, as the market list serves it, by its allowlisted fields."""
    answer = app.get("/markets")
    if answer.status != 200:
        raise ToolRefused(answer.sentence())
    markets: List[Dict[str, Any]] = []
    for entry in answer.body.get("markets", []):
        dates = (entry.get("setupObject") or {}).get("marketDates") or []
        markets.append({
            "id": entry.get("_id"),
            "name": entry.get("name"),
            "organization": entry.get("organization_name"),
            "phase": entry.get("phase"),
            "marketDates": [d.get("date") for d in dates if isinstance(d, dict)],
        })
    return {"markets": markets}


TOOLS: Tuple[Tool, ...] = (
    Tool(
        name="list_markets",
        description=(
            "List the markets the organizer can see: each one's id, name, organization, phase and "
            "market dates. Use an id from here for every other tool."),
        scope=config.READ_SCOPE,
        read_only=True,
        run=list_markets,
        routes=(("GET", "/markets"),),
    ),
)


def tool_named(name: Any) -> Tool | None:
    """The row of the table called ``name``, or None; read at call time, so a test may swap the table."""
    for tool in TOOLS:
        if tool.name == name:
            return tool
    return None


def the_routes_a_tool_may_ask() -> frozenset:
    """Every ``(method, rule)`` some row makes, the request loader's whole list."""
    return frozenset(route for tool in TOOLS for route in tool.routes)


def as_a_result(tool: Tool, connection: Dict[str, Any]):
    """The function the MCP server runs for ``tool``: it makes the tool's requests as ``connection``."""
    from mcp.types import CallToolResult, TextContent

    from connected_apps import in_process

    handler = tool.run

    @functools.wraps(handler)
    def call(**arguments: Any) -> CallToolResult:
        asker = in_process.Asker(connection())
        try:
            answer = handler(asker, **arguments)
        except ToolRefused as refused:
            return CallToolResult(
                content=[TextContent(type="text", text=refused.sentence)], is_error=True)
        return CallToolResult(
            content=[TextContent(type="text", text=json.dumps(answer))], structured_content=answer)

    parameters = list(inspect.signature(handler).parameters.values())[1:]
    call.__signature__ = inspect.Signature(  # type: ignore[attr-defined]
        parameters, return_annotation=CallToolResult)
    call.__annotations__ = {
        p.name: p.annotation for p in parameters if p.annotation is not inspect.Parameter.empty}
    call.__annotations__["return"] = CallToolResult
    return call
