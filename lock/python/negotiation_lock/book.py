"""The key file a company publishes on its own domain. Follows src/book.js."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .wire import VERSION, Refused, has_names, is_domain, is_text, passkey_key, public_key, sha, strict_bytes, time

PATH = "/.well-known/negotiation-lock.json"


@dataclass(frozen=True)
class Book:
    text: str
    hash: str
    endpoint: str
    keys: dict
    approvers: dict


def _with_stopped(v: Any, names: tuple[str, ...]) -> bool:
    return has_names(v, names) or (has_names(v, (*names, "stopped")) and time(v["stopped"]) is not None)


def _is_key(k: Any) -> bool:
    return _with_stopped(k, ("alg", "x", "from", "until")) and k["alg"] == "Ed25519" and public_key(k["x"]) is not None and time(k["from"]) is not None and time(k["until"]) is not None


def _is_approver(a: Any) -> bool:
    if not _with_stopped(a, ("jwk", "rpId", "origin")) or not is_text(a["origin"], r"https?://[a-z0-9.-]{1,253}(:\d{1,5})?"):
        return False
    host = re.sub(r":\d+$", "", a["origin"].split("//", 1)[1])
    if a["origin"].startswith("http:") and host != "localhost":
        return False
    rp = a["rpId"]
    return isinstance(rp, str) and (rp == host or (is_domain(rp) and host.endswith("." + rp))) and passkey_key(a["jwk"]) is not None


def _is_endpoint(s: Any, domain: str) -> bool:
    if s == "":
        return True
    if not is_text(s, r"https?://[a-z0-9.-]{4,253}(:\d{1,5})?(/[A-Za-z0-9._~-]+)*"):
        return False
    return is_domain(re.split(r"[:/]", s.split("//", 1)[1])[0]) and (s.startswith("https:") or domain.endswith(".localhost"))


def read_book(text: str, domain: str) -> Book | None:
    try:
        b = strict_bytes(text.encode("utf-8", "surrogatepass"))
    except Refused:
        return None
    if not has_names(b, ("version", "company", "endpoint", "keys", "approvers")):
        return None
    if b["version"] != VERSION or b["company"] != domain or not _is_endpoint(b["endpoint"], domain):
        return None
    for entries, good in ((b["keys"], _is_key), (b["approvers"], _is_approver)):
        if not isinstance(entries, dict) or len(entries) > 50 or not all(is_text(i, r"[a-z0-9-]{1,40}") and good(v) for i, v in entries.items()):
            return None
    return Book(text, sha(text), b["endpoint"], b["keys"], b["approvers"])
