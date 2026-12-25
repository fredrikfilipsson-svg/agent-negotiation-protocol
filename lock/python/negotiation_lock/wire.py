"""One signed message, read strictly. Follows src/wire.js rule for rule; test vectors hold the two together."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import unicodedata
from bisect import bisect_right
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.hashes import SHA256

VERSION = "draft-0.2"
TYPES = ("open", "join", "offer", "say", "approve", "receipt", "close")
REASONS = ("no_deal", "later", "wrong_party", "error")
MAX_BYTES = 64 * 1024
MAX_LINES = 100
MAX_DEPTH = 8


class Refused(Exception):
    """The reason is the same short text the Node program gives."""


def need(ok: Any, why: str) -> None:
    if not ok:
        raise Refused(why)


def sha(data: str | bytes) -> str:
    return b64(hashlib.sha256(data.encode() if isinstance(data, str) else data).digest())


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def canon_b64(s: Any) -> bytes | None:
    if not isinstance(s, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", s) or len(s) % 4 == 1:
        return None
    data = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    return data if b64(data) == s else None


def is_hash(s: Any) -> bool:
    data = canon_b64(s)
    return data is not None and len(data) == 32


# ---- Text ----

_RANGES = [[int(h, 16) for h in r.split("-")] for r in json.loads((Path(__file__).parent / "letters.json").read_text())["ranges"].split(" ")]
_FIRST = [r[0] for r in _RANGES]


def _is_letter(code: int) -> bool:
    i = bisect_right(_FIRST, code) - 1
    return i >= 0 and code <= _RANGES[i][-1]


def clean_text(s: Any, most: int) -> bool:
    return isinstance(s, str) and 0 < len(s) <= most and all(_is_letter(ord(c)) for c in s) and unicodedata.is_normalized("NFC", s)


_STRING = re.compile(r'"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"')


def strict_json(text: str) -> Any:
    """JSON of text, lists and objects only. Everything else, repeated names and deep nesting are refused."""
    i = 0

    def space() -> None:
        nonlocal i
        while i < len(text) and text[i] in " \n\r\t":
            i += 1

    def take(options: str) -> str:
        nonlocal i
        need(i < len(text) and text[i] in options, "json")
        i += 1
        return text[i - 1]

    def string() -> str:
        nonlocal i
        hit = _STRING.match(text, i)
        need(hit, "json")
        i = hit.end()
        return json.loads(hit.group())

    def value(depth: int) -> Any:
        nonlocal i
        need(depth <= MAX_DEPTH, "json")
        space()
        c = text[i : i + 1]
        out: Any
        if c == '"':
            out = string()
        elif c == "[":
            out = []
            i += 1
            space()
            if text[i : i + 1] == "]":
                i += 1
            else:
                while True:
                    out.append(value(depth + 1))
                    if take(",]") == "]":
                        break
        elif c == "{":
            out = {}
            i += 1
            space()
            if text[i : i + 1] == "}":
                i += 1
            else:
                while True:
                    space()
                    name = string()
                    need(name not in out, "json")
                    space()
                    take(":")
                    out[name] = value(depth + 1)
                    if take(",}") == "}":
                        break
        else:
            raise Refused("json")
        space()
        return out

    result = value(0)
    need(i == len(text), "json")
    return result


def strict_bytes(data: bytes) -> Any:
    try:
        return strict_json(data.decode("utf-8", "strict"))
    except UnicodeDecodeError:
        raise Refused("json") from None


def has_names(v: Any, names: tuple[str, ...]) -> bool:
    return isinstance(v, dict) and len(v) == len(names) and all(n in v for n in names)


def is_text(v: Any, pattern: str) -> bool:
    return isinstance(v, str) and re.fullmatch(pattern, v, re.ASCII) is not None


def time(s: Any) -> int | None:
    """"2027-01-10T09:00:00Z" as seconds, or None."""
    if not is_text(s, r"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ"):
        return None
    try:
        return int(datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()) if s[17:19] < "60" else None
    except ValueError:
        return None


def iso(t: int) -> str:
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def is_domain(s: Any) -> bool:
    return isinstance(s, str) and 4 <= len(s) <= 253 and is_text(s, r"([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])")


def units(s: Any) -> int | None:
    """"1200.50" as ten-thousandths, exactly."""
    if not is_text(s, r"(0|[1-9]\d{0,11})(\.\d{1,4})?"):
        return None
    whole, _, part = s.partition(".")
    return int(whole) * 10_000 + int(part.ljust(4, "0"))


# ---- What a message may say ----


def read_terms(t: Any) -> int:
    """The size of the whole contract, in 10^-8 of its currency."""
    need(has_names(t, ("currency", "term_months", "lines", "conditions", "expires")), "terms: names")
    need(is_text(t["currency"], r"[A-Z]{3}"), "terms: currency")
    need(is_text(t["term_months"], r"[1-9]|[1-9]\d|1[01]\d|120"), "terms: length")
    need(time(t["expires"]) is not None, "terms: expiry")
    need(isinstance(t["lines"], list) and 0 < len(t["lines"]) <= MAX_LINES, "terms: lines")
    yearly = once = 0
    for line in t["lines"]:
        need(has_names(line, ("sku", "text", "quantity", "unit", "price", "per")), "line: names")
        need(clean_text(line["sku"], 80) and clean_text(line["text"], 300) and clean_text(line["unit"], 40), "line: text")
        quantity, price = units(line["quantity"]), units(line["price"])
        need(quantity and price is not None, "line: figure")
        need(isinstance(line["per"], str) and line["per"] in ("month", "year", "once"), "line: per")
        if line["per"] == "once":
            once += quantity * price
        else:
            yearly += quantity * price * (12 if line["per"] == "month" else 1)
    c = t["conditions"]
    need(isinstance(c, list) and len(c) <= 40 and all(has_names(x, ("id", "hash")) and clean_text(x["id"], 80) and is_hash(x["hash"]) for x in c), "terms: conditions")
    return yearly * int(t["term_months"]) // 12 + once


def _data(kind: str, d: Any) -> bool:
    if kind == "open":
        return has_names(d, ("invite", "nonce", "party", "ai", "directory")) and is_hash(d["invite"]) and is_hash(d["nonce"]) and clean_text(d["party"], 160) and d["ai"] == "yes" and is_hash(d["directory"])
    if kind == "join":
        return has_names(d, ("party", "ai", "directory")) and clean_text(d["party"], 160) and d["ai"] == "yes" and is_hash(d["directory"])
    if kind == "offer":
        if not has_names(d, ("terms",)):
            return False
        try:
            read_terms(d["terms"])
        except Refused:
            return False
        return True
    if kind == "say":
        return has_names(d, ("text",)) and clean_text(d["text"], 4000)
    if kind == "approve":
        return has_names(d, ("offer", "until", "person")) and is_hash(d["offer"]) and time(d["until"]) is not None and isinstance(d["person"], dict)
    if kind == "receipt":
        return has_names(d, ("deal",)) and is_hash(d["deal"])
    return has_names(d, ("reason",)) and isinstance(d["reason"], str) and d["reason"] in REASONS


def read_body(b: Any) -> None:
    need(has_names(b, ("type", "session", "seq", "prev", "from", "to", "at", "data")), "body: names")
    need(isinstance(b["type"], str) and b["type"] in TYPES, "body: type")
    need(is_text(b["seq"], r"0|[1-9]\d{0,2}"), "body: seq")
    first = b["seq"] == "0" and b["session"] == "" and b["prev"] == ""
    later = b["seq"] != "0" and is_hash(b["session"]) and is_hash(b["prev"])
    need(first if b["type"] == "open" else later, "body: place")
    need(is_domain(b["from"]) and is_domain(b["to"]) and b["from"] != b["to"], "body: parties")
    need(time(b["at"]) is not None, "body: time")
    need(_data(b["type"], b["data"]), "body: data")


# ---- Signatures ----

_P = 2**255 - 19
_SMALL_ORDER = {0, 1, _P - 1, 2707385501144840649318225287225658788936804267575313519463743609750303402022, 55188659117513257062467267217118295137698188065244968500265048394206261417927}


def public_key(raw: Any) -> Ed25519PublicKey | None:
    data = canon_b64(raw)
    if data is None or len(data) != 32:
        return None
    y = int.from_bytes(data, "little") & ((1 << 255) - 1)
    return None if y >= _P or y in _SMALL_ORDER else Ed25519PublicKey.from_public_bytes(data)


def name_of(jws: str) -> str:
    return sha(jws[: jws.rindex(".")])


def body_of(jws: str) -> Any:
    parts = jws.split(".")
    data = canon_b64(parts[1]) if len(parts) > 1 else None
    need(data, "encoding")
    return strict_bytes(data)


def seal(body: dict, kid: str, key: Ed25519PrivateKey) -> str:
    read_body(body)

    def encode(v: Any) -> str:
        return b64(json.dumps(v, ensure_ascii=False, separators=(",", ":")).encode())

    text = f"{encode({'alg': 'Ed25519', 'typ': 'negotiation+json', 'ver': VERSION, 'kid': kid})}.{encode(body)}"
    return f"{text}.{b64(key.sign(text.encode()))}"


def unseal(jws: Any, keys_of: Callable[[str], dict | None], now: int, me: str | None = None) -> tuple[dict, str]:
    """The body and the name of a message, or Refused. `keys_of(domain)` gives the keys that company lists."""
    need(isinstance(jws, str) and len(jws) <= MAX_BYTES, "size")
    parts = jws.split(".")
    need(len(parts) == 3, "shape")
    head_bytes, body_bytes, signature = map(canon_b64, parts)
    need(head_bytes and body_bytes and signature, "encoding")
    head, body = strict_bytes(head_bytes), strict_bytes(body_bytes)
    need(has_names(head, ("alg", "typ", "ver", "kid")) and head["typ"] == "negotiation+json", "header")
    need(head["ver"] == VERSION, "version")
    read_body(body)
    need(me is None or body["to"] == me, "not for us")
    entry = (keys_of(body["from"]) or {}).get(head["kid"]) if isinstance(head["kid"], str) else None
    need(entry, "unknown key")
    need(time(entry["from"]) <= now <= time(entry["until"]) and not ("stopped" in entry and now >= time(entry["stopped"])), "key not in force")
    need(entry["alg"] == head["alg"] == "Ed25519", "algorithm")
    key = public_key(entry["x"])
    need(key, "weak key")
    try:
        key.verify(signature, f"{parts[0]}.{parts[1]}".encode())
    except InvalidSignature:
        raise Refused("signature") from None
    return body, name_of(jws)


# ---- A person's approval ----


def challenge_for(session: str, prev: str, offer: str, until: str, company: str) -> str:
    return sha("\n".join(("approve", VERSION, session, prev, offer, until, company)))


def passkey_key(jwk: Any) -> ec.EllipticCurvePublicKey | rsa.RSAPublicKey | None:
    try:
        if has_names(jwk, ("kty", "crv", "x", "y")) and jwk["kty"] == "EC" and jwk["crv"] == "P-256" and is_hash(jwk["x"]) and is_hash(jwk["y"]):
            return ec.EllipticCurvePublicNumbers(int.from_bytes(canon_b64(jwk["x"])), int.from_bytes(canon_b64(jwk["y"])), ec.SECP256R1()).public_key()
        if has_names(jwk, ("kty", "n", "e")) and jwk["kty"] == "RSA" and jwk["e"] == "AQAB":
            n = canon_b64(jwk["n"])
            if n and 256 <= len(n) <= 512:
                return rsa.RSAPublicNumbers(65537, int.from_bytes(n)).public_key()
    except ValueError:
        pass
    return None


def check_person(person: Any, challenge: str, approvers: dict, at: int) -> None:
    need(has_names(person, ("key", "auth", "client", "sig")), "person: names")
    a = approvers.get(person["key"]) if isinstance(person["key"], str) else None
    need(a and not ("stopped" in a and at >= time(a["stopped"])), "person: unknown key")
    auth, client, sig = (canon_b64(person[n]) for n in ("auth", "client", "sig"))
    need(auth and client and sig and len(auth) >= 37 and len(client) <= 4096, "person: encoding")
    text = client.decode("latin1")
    start = f'{{"type":"webauthn.get","challenge":"{challenge}","origin":"{a["origin"]}"'
    rest = text[len(start) :] if text.startswith(start) else ""
    need(rest == "}" or re.match(r',"crossOrigin":false[,}]', rest), "person: approved something else")
    need(auth[:32] == hashlib.sha256(a["rpId"].encode()).digest(), "person: other site")
    need(auth[32] & 0x05 == 0x05, "person: not verified by the device")
    key = passkey_key(a["jwk"])
    need(key, "person: weak key")
    signed = auth + hashlib.sha256(client).digest()
    try:
        if isinstance(key, ec.EllipticCurvePublicKey):
            key.verify(sig, signed, ec.ECDSA(SHA256()))
        else:
            key.verify(sig, signed, padding.PKCS1v15(), SHA256())
    except InvalidSignature:
        raise Refused("person: signature") from None
