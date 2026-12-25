"""Every case must get the same verdict here as in the Node program: `python tests/test_vectors.py [file]`."""

import json
import sys
import unittest
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402

from negotiation_lock import Refused, past_limits, read_book, read_record, seal, unseal  # noqa: E402
from negotiation_lock.wire import b64, clean_text, public_key, strict_json, time  # noqa: E402

VECTORS = HERE.parent.parent / "vectors"


def judge(case, world):
    kind, value = case["kind"], case["value"]
    try:
        if kind == "text":
            return "ok" if clean_text(value, 300) else "no"
        if kind == "json":
            strict_json(value)
            return "ok"
        if kind == "time":
            t = time(value)
            return "no" if t is None else str(t)
        if kind == "key":
            return "ok" if public_key(value) else "no"
        if kind == "message":
            def keys_of(d):
                book = read_book(world["books"].get(d, ""), d)
                return book.keys if book else None
            unseal(value, keys_of, int(case["now"]))
            return "ok"
        if kind == "book":
            book = read_book(value, "contoso.example")
            return book.hash if book else "no"
        if kind == "limits":
            return past_limits(world["limits"], value) or "ok"
        if kind == "record":
            return read_record(value, case.get("books", world["books"])).result
    except Refused as e:
        return str(e)
    raise ValueError(kind)


def compare(world):
    differ = []
    for case in world["cases"]:
        got = judge(case, world)
        if got != case["verdict"]:
            differ.append((case["kind"], str(case["value"])[:300], case["verdict"], got))
    return differ


class Vectors(unittest.TestCase):
    def test_same_verdicts(self):
        world = json.loads((VECTORS / "cases.json").read_text())
        self.assertGreater(len(world["cases"]), 400)
        self.assertEqual(compare(world), [])

    def test_same_letters(self):
        self.assertEqual((VECTORS / "letters.json").read_bytes(), (HERE.parent / "negotiation_lock" / "letters.json").read_bytes())

    def test_own_messages(self):
        key = Ed25519PrivateKey.generate()
        entry = {"alg": "Ed25519", "x": b64(key.public_key().public_bytes_raw()), "from": "2027-01-01T00:00:00Z", "until": "2028-01-01T00:00:00Z"}
        body = {"type": "say", "session": "A" * 43, "seq": "2", "prev": "A" * 43, "from": "contoso.example", "to": "fabrikam.example", "at": "2027-01-10T09:00:00Z", "data": {"text": "Größe"}}
        read, _ = unseal(seal(body, "k1", key), lambda d: {"k1": entry}, time(body["at"]), me="fabrikam.example")
        self.assertEqual(read, body)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        given = json.loads(Path(sys.argv[1]).read_text())
        wrong = compare(given)
        for w in wrong[:10]:
            print(w)
        print(f"{len(given['cases'])} cases, {len(wrong)} judged differently;", dict(Counter(f"{c['kind']} {'accepted' if c['verdict'] in ('ok', 'deal') else 'refused'}" for c in given["cases"])))
        sys.exit(bool(wrong))
    unittest.main()
