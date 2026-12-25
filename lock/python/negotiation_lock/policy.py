"""A company's own limits. Follows src/policy.js; the reasons are for people and the log, never for the AI."""

from __future__ import annotations

from typing import Any

from .wire import Refused, clean_text, has_names, is_text, read_terms, sha, units

_NAMES = ("side", "currency", "months", "largest_contract", "offer_days", "step", "refusals", "ai_may_write", "items", "clauses")
_ITEM = ("text", "unit", "per", "quantity", "start", "limit")


def read_policy(p: Any) -> dict:
    """Gives the limits back when they are written correctly, and otherwise says what is wrong."""

    def wrong(what: str, ok: Any) -> None:
        if not ok:
            raise ValueError(f"Your limits: {what}")

    def count(s: Any, most: int) -> bool:
        return is_text(s, r"[1-9]\d{0,2}") and int(s) <= most

    wrong(f"the file must have exactly these names: {', '.join(_NAMES)}", has_names(p, _NAMES))
    wrong("side", p["side"] in ("buy", "sell"))
    wrong("currency", is_text(p["currency"], r"[A-Z]{3}"))
    months = p["months"]
    wrong("months", isinstance(months, list) and len(months) == 2 and all(count(m, 120) for m in months) and int(months[0]) <= int(months[1]))
    wrong("largest_contract", units(p["largest_contract"]))
    wrong("offer_days", count(p["offer_days"], 120))
    wrong("step", 0 < (units(p["step"]) or 0) <= 10_000)
    wrong("refusals", count(p["refusals"], 20))
    wrong("ai_may_write", p["ai_may_write"] in ("yes", "no"))
    wrong("items", isinstance(p["items"], dict) and p["items"])
    for sku, item in p["items"].items():
        wrong(f"item {sku}", clean_text(sku, 80) and has_names(item, _ITEM) and clean_text(item["text"], 300) and clean_text(item["unit"], 40) and item["per"] in ("month", "year", "once"))
        q = item["quantity"]
        wrong(f"item {sku}: quantity", isinstance(q, list) and len(q) == 2 and all(units(x) for x in q) and units(q[0]) <= units(q[1]))
        start, limit = units(item["start"]), units(item["limit"])
        wrong(f"item {sku}: start and limit", start and limit and (start >= limit if p["side"] == "sell" else start <= limit))
    wrong("clauses", isinstance(p["clauses"], dict) and all(clean_text(i, 80) and clean_text(t, 20_000) for i, t in p["clauses"].items()))
    return p


def past_limits(p: dict, terms: Any) -> str | None:
    try:
        contract = read_terms(terms)
    except Refused as e:
        return str(e)
    if terms["currency"] != p["currency"]:
        return "currency"
    if not int(p["months"][0]) <= int(terms["term_months"]) <= int(p["months"][1]):
        return "length"
    if contract > units(p["largest_contract"]) * 10_000:
        return "size of the contract"
    if any(c["id"] not in p["clauses"] or sha(p["clauses"][c["id"]]) != c["hash"] for c in terms["conditions"]):
        return "a clause that is not ours"
    seen = set()
    for line in terms["lines"]:
        item = p["items"].get(line["sku"])
        if item is None or line["sku"] in seen:
            return "not on the list"
        seen.add(line["sku"])
        if any(line[n] != item[n] for n in ("unit", "per", "text")):
            return "unit or wording"
        if not units(item["quantity"][0]) <= units(line["quantity"]) <= units(item["quantity"][1]):
            return "quantity"
        price, limit = units(line["price"]), units(item["limit"])
        if price < limit if p["side"] == "sell" else price > limit:
            return "past the limit"
    return None
