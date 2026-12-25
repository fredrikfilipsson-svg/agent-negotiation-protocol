"""The order of a negotiation, and reading a record as a stranger would. Follows src/machine.js and src/record.js."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any

from .book import read_book
from .wire import Refused, body_of, challenge_for, check_person, has_names, is_domain, need, strict_bytes, time, unseal

SKEW = 60


@dataclass(frozen=True)
class State:
    phase: str = "new"
    turn: str = "opener"
    seq: int = 0
    head: str = ""
    offer: tuple | None = None  # name, by, expires
    approved: tuple | None = None  # offer, by, until
    deal: str | None = None


def step(s: State, by: str, body: dict, name: str, t: int) -> State:
    """One message sent by `by` ("opener" or "joiner"), read at time `t`. The view of someone who holds the whole record."""
    need(s.phase not in ("closed", "deal"), "over")
    need(by == s.turn, "not your turn")
    need(int(body["seq"]) == s.seq and body["prev"] == s.head, "not the next message")
    kind, data = body["type"], body["data"]
    after = replace(s, seq=s.seq + 1, head=name, turn="joiner" if by == "opener" else "opener")
    match s.phase, kind:
        case "new", "open":
            return replace(after, phase="opened")
        case "opened", "join":
            return replace(after, phase="talk")
        case ("opened" | "talk" | "half"), "close":
            return replace(after, phase="closed", approved=None)
        case ("talk" | "half"), "offer":
            return replace(after, phase="talk", approved=None, offer=(name, by, time(data["terms"]["expires"])))
        case ("talk" | "half"), "say":
            return replace(after, phase="talk", approved=None)
        case "talk", "approve":
            need(s.offer and data["offer"] == s.offer[0], "not the offer on the table")
            need(s.offer[1] != by, "own offer")
            need(t <= s.offer[2] and t <= time(data["until"]), "too late")
            return replace(after, phase="half", approved=(data["offer"], by, time(data["until"])))
        case "half", "approve":
            need(data["offer"] == s.approved[0], "not the offer that was approved")
            need(t <= s.approved[2] and t <= s.offer[2], "too late")
            return replace(after, phase="both", deal=name)
        case "both", "receipt":
            need(data["deal"] == s.deal, "receipt for something else")
            return replace(after, phase="deal")
    raise Refused(f"{kind} cannot come now")


@dataclass(frozen=True)
class Record:
    result: str
    session: str
    companies: dict
    messages: int
    terms: dict | None
    books: dict = field(repr=False, default_factory=dict)


def read_record(log: Any, books: Any) -> Record:
    """Checks every signature, the order, both people and the times. Raises Refused with the reason."""
    need(isinstance(log, list) and 0 < len(log) <= 205 and isinstance(books, dict), "unreadable")
    read = {d: read_book(text, d) if is_domain(d) and isinstance(text, str) else None for d, text in books.items()}
    state, session, sides, latest, offers, names = State(), "", None, 0, {}, {}

    def listed(d: str) -> dict | None:
        return read[d].keys if read.get(d) else None

    for jws in log:
        need(isinstance(jws, str), "unreadable")
        try:
            claim = body_of(jws)
        except Refused:
            raise Refused("unreadable") from None
        at = time(claim.get("at")) if isinstance(claim, dict) else None
        body, name = unseal(jws, listed, at if at is not None else 0)
        need(at >= latest - SKEW, "time runs backwards")
        latest = max(at, latest)
        company, data = body["from"], body["data"]
        if sides is None:
            need(body["type"] == "open", "no start")
            sides, session = (company, body["to"]), name
        else:
            need(body["session"] == session and company in sides and body["to"] in sides, "another session")
        if body["type"] in ("open", "join"):
            need(data["directory"] == read[company].hash, "the key file is not the one that was signed")
            names[company] = data["party"]
        if body["type"] == "approve":
            check_person(data["person"], challenge_for(session, body["prev"], data["offer"], data["until"], company), read[company].approvers, at)
        if body["type"] == "offer":
            offers[name] = data["terms"]
        state = step(state, "opener" if company == sides[0] else "joiner", body, name, at)
    result = {"deal": "deal", "both": "both approved, no receipt", "closed": "no deal"}.get(state.phase, "open")
    return Record(result, session, names, len(log), offers[state.approved[0]] if state.phase in ("deal", "both") else None, books)


def read_record_file(data: bytes) -> Record:
    try:
        f = strict_bytes(data)
    except Refused:
        raise Refused("unreadable") from None
    need(has_names(f, ("format", "log", "books")) and f["format"] == "negotiation-record", "not a record")
    return read_record(f["log"], f["books"])


def double_signed(a: str, b: str, books: dict) -> bool:
    """Two different messages by one side for one place: proof that it cheated, or lost its memory."""

    def listed(d: str) -> dict | None:
        book = read_book(books[d], d) if d in books else None
        return book.keys if book else None

    try:
        (x, x_name), (y, y_name) = (unseal(j, listed, time(body_of(j)["at"]) or 0) for j in (a, b))
    except (Refused, KeyError, TypeError):
        return False
    return x_name != y_name and x["session"] != "" and all(x[n] == y[n] for n in ("from", "session", "seq"))
