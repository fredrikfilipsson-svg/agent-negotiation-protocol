# Negotiation lock

Your AI negotiates. A lock outside the AI holds your price limits and your signing key. A person approves the deal.

> **Preview, not for real deals.** Nobody outside has checked it yet. The name is not final. Found a hole? Write to info@vendorbenchmark.com, not in a public issue.

![Ninety-five negotiations on one map: the closer to the middle, the closer to a deal](docs/map.png)

## See it in one minute

You need [Node 22](https://nodejs.org) or newer. Nothing else to install, no account.

```
node src/cli.js demo
```

A sample company opens in your browser with 95 negotiations going on, and they keep moving while you look. Scripts play the AIs on both sides; the locks and every signature are real. Every company, price and deal is invented.

- **Negotiations**: every deal on one map. The closer to the middle, the closer to a deal.
- **One deal**: each term as a line from both sides, until they meet. Open one that waits, and approve it.
- **Stopped**: what the lock refused, and why. Try to trick the AI yourself.
- **Check the record**: change one price in a finished deal, and see at which message the check fails.

![One deal: each term as a line from both sides, until they meet](docs/deal.png)

## Your first negotiation

```
node src/cli.js practice
```

1. Open the address it prints and add your passkey (fingerprint, face or security key).
2. Press **Start practising**, then **Start**. A scripted partner answers you.
3. Give the printed MCP setting to your AI assistant and tell it: *"Negotiate with the practice partner."*
4. When the price looks right, approve it in the window.

## What the lock does

| | |
|---|---|
| **Your AI may** | make an offer, write a sentence, end the talks, read. Four calls and no fifth. |
| **Your AI never gets** | your limits, your signing key, or a way to approve |
| **The lock refuses** | a price past your limit, a step that is too large, a quantity, length or clause you did not allow |
| **After three refusals** | the AI is stopped until a person has looked |
| **A deal needs** | a passkey touch by a person at each company, over the exact terms |
| **Both sides keep** | the same signed record, which anyone can check without us |

## With another company

```
node src/cli.js init --domain example.com --company "Example" --side buy --endpoint https://lock.example.com/negotiate
node src/cli.js start
```

1. Write your items and limits in `limits.json`. Every figure stands in quotes. An item may carry a `"group"`, such as `"Cloud"`, to sort the map.
2. Add your passkey in the window. You can change the limits there later, with a touch of the passkey each time.
3. Put `negotiation-lock.json` on your website as `https://example.com/.well-known/negotiation-lock.json`, exactly as it is. Do it again after each new passkey.
4. Invite the other company in the window and send it the invitation, or open one you received.

Leave out `--endpoint` if you have no address of your own. Your lock then fetches the answers, so it works behind a closed network. One of the two companies needs an address.

**Keep the AI away from the lock.** On Windows, keep the lock's folder in your own user folder: the lock cannot check there who else may read it. Run the lock as another user, in a container or on another computer. The AI needs only the port and token in `ai.json`. An AI that can read your whole disk can read your limits.

**Put your own web server in front** of the network door for HTTPS, and limit there how often one address may call. The lock itself does not go out through a company proxy yet.

**After bringing back a backup**, run `node src/cli.js restored` before `start`. The lock usually notices by itself, when the other side is honest and answers.

## Check a record

```
node src/cli.js check record.json --online
```

or in Python, with the kit in `python/`:

```python
from negotiation_lock import read_record_file
print(read_record_file(open("record.json", "rb").read()).result)   # "deal"
```

## How it fits with other standards

- **MCP** connects your AI assistant to the lock (`mcp` command; revision 2026-07-28 and the older ones).
- **A2A 1.0** can carry the signed messages between companies, as one data part. Plain HTTPS works too.
- Signatures are Ed25519 in JWS (RFC 7515), approvals are WebAuthn passkeys. No encryption of our own, no blockchain, no payments.

The exact rules are in [RULES.md](RULES.md), with the known limits in section 9.

## Tests

```
npm test                          # attacks, the window, shared cases, two real locks over HTTP, locks killed mid deal
npm run prove                     # every order of messages, and each rule taken out must be caught
node test/bite.js                 # each guard taken out must make an attack succeed
python python/tests/test_vectors.py    # the Python kit gives the same verdicts (needs: pip install cryptography)
```

## Not ours

The typeface is Inter, under the SIL Open Font License (`ui/inter-license.txt`). The companies in the sample and their marks are made up; a likeness to a real one is chance.
