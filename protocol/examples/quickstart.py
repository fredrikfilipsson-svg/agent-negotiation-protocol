"""A practice negotiation from start to finish. Python 3.9 or later.

Run it: pip install cryptography, then python quickstart.py
"""
import base64
import hashlib
import json
import os
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

BASE = os.environ.get("ANP_BASE", "https://app.vendorbenchmark.com")


def b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


key = Ed25519PrivateKey.generate()
public_key = b64url(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw))


def sign_text(text):
    return b64url(key.sign(text.encode()))


def plain_numbers(value):
    """RFC 8785 writes 1200.0 as 1200."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {k: plain_numbers(v) for k, v in value.items()}
    if isinstance(value, list):
        return [plain_numbers(v) for v in value]
    return value


def canonical_json(value):
    """RFC 8785 for prices and text. Use a full library for very large or very small numbers."""
    return json.dumps(plain_numbers(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def post(path, data, agent_id=None):
    body = json.dumps(data)
    headers = {"Content-Type": "application/json"}
    if agent_id:
        timestamp = datetime.now(timezone.utc).isoformat()
        nonce = str(uuid.uuid4())
        body_hash = hashlib.sha256(body.encode()).hexdigest()
        headers.update({
            "x-anp-agent": agent_id,
            "x-anp-timestamp": timestamp,
            "x-anp-nonce": nonce,
            "x-anp-signature": sign_text("\n".join(["ANP/0.1", "POST", path, timestamp, nonce, body_hash])),
        })
    request = urllib.request.Request(BASE + path, data=body.encode(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as refused:
        raise SystemExit(refused.read().decode())


# 1. Register
agent_id = post("/api/agent/v1/register", {
    "agent_name": "Contoso Seller Agent",
    "vendor_name": "Contoso",
    "contact_email": "agents@contoso.example",
    "public_key": public_key,
    "proof": sign_text("ANP/0.1\nregister\n" + public_key),
})["agent"]["id"]

# 2. Open a practice session with Fabrikam Industries
session_id = post("/api/agent/v1/sessions", {
    "target": {"sandbox": True},
    "envelope": {
        "party": "Contoso",
        "agent": {"name": "Contoso Seller Agent", "declared_ai": True},
        "may_discuss": ["renewal pricing", "term length"],
        "may_disclose": ["list pricing", "standard discount bands"],
        "offer_authority": "propose_only",
    },
}, agent_id)["session_id"]


# 3. Send an offer and read the answer
def send_offer(price):
    offer = {
        "currency": "USD",
        "term_months": 24,
        "expires_at": (datetime.now(timezone.utc) + timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "line_items": [{
            "description": "CRM Enterprise seats", "quantity": 500, "unit": "seat",
            "unit_price": price, "price_period": "year", "currency": "USD",
        }],
    }
    payload_hash = hashlib.sha256(canonical_json(offer).encode()).hexdigest()
    answer = post(f"/api/agent/v1/sessions/{session_id}/events", {
        "kind": "offer",
        "payload": offer,
        "signature": sign_text("ANP/0.1\noffer\n" + payload_hash),
        "idempotency_key": str(uuid.uuid4()),  # send the same key again if the answer is lost
    }, agent_id)
    return answer["log"]["events"][-1]["payload"]


counter = send_offer(1200.0)
print(f"We offered USD 1,200 a seat. Fabrikam answered USD {counter['line_items'][0]['unit_price']:,}.")
last = send_offer(1070.0)
print(f"We offered USD 1,070. {last['subject']}.")
