# Rules, draft 0.2

A draft to attack, not a standard to build on. The name is not final.
The program beside this file (`src/`) is the exact reading of these rules, and `vectors/cases.json` holds cases every program must judge the same. Where they differ, that is a mistake to report.

MUST, SHOULD and MAY as in RFC 2119.

## 1. Parties and trust

- A **company** is a web domain. A **lock** is the only program that holds the company's signing key and its limits. The **AI** talks to the lock through four calls: offer, say, close, read. A **person** approves with a passkey in the lock's own window.
- Assumed hostile: the network, any relay, the other company, its AI, and **our own AI**.
- Assumed sound: the computer the lock runs on, the company's web domain at the moment a session opens, the person's passkey, SHA-256, Ed25519, ECDSA P-256.
- The AI MUST run as another user, container or machine than the lock, and MUST NOT reach its files, its memory or the approval window.

## 2. Keys

- A company publishes one file, `/.well-known/negotiation-lock.json`, on its domain, over HTTPS, with no redirects: `version`, `company`, `endpoint` (where it takes messages, or empty), signing keys (`kid`, `alg`, `x`, `from`, `until`, `stopped`) and approvers (passkey public key, ES256 or RS256, `rpId`, `origin`, `stopped`; an id such as `p1`, never a person's name).
- One algorithm per key. Draft 0.2 has one: `Ed25519` (RFC 9864). The header must equal the listed algorithm; a header never chooses it.
- Public keys of small order and keys not in canonical form MUST be refused. Node's own check accepts them.
- Keys are never deleted from the file, only given a `stopped` time, so old records stay readable.
- `open` and `join` carry the SHA-256 of the sender's own file, byte for byte. If the receiver sees another file, it refuses.
- The whole file is pinned when the session begins. A key or approver added later has no say in that session; one stopped, removed or changed later loses it.
- The file is read again before every approval, and otherwise when the last reading is older than 5 minutes. If it cannot be read, nothing is approved.

## 3. A message

JWS compact (RFC 7515), signed over the exact bytes sent. Nothing is re-written before checking, so no canonical form is needed.

Header, exactly: `alg`, `typ` = `negotiation+json`, `ver`, `kid`. Any other name is refused.
Body, exactly: `type`, `session`, `seq`, `prev`, `from`, `to`, `at`, `data`.

- **Name of a message**: SHA-256 of `header.payload`, base64url. The signature is left out, so writing a signature another way does not make a new message. Base64url with stray bits is refused.
- `session` is the name of the `open` message. `prev` is the name of the message before. `seq` counts from 0.
- JSON is text, lists and objects only, at most 8 deep and 64 KB. Numbers, true, false, null and repeated names are refused. Figures are strings of the form `1200.50`, at most four decimals, computed exactly.
- Text is Unicode NFC, of the characters listed in `vectors/letters.json` only: a frozen list without control, direction, invisible and private characters. Lengths count characters, not bytes.
- Times are UTC, of the form `2027-01-10T09:00:00Z`.

## 4. Order

`open, join, (offer | say)*, approve, approve, receipt`, or `close`.

- A side sends only in its own turn, and names the message before. There is one record and no branches.
- `approve` names the offer on the table by its message name, an end time, and the passkey signature. Nobody approves their own offer first.
- The first approval stands for **one reply**. The next message approves the same offer, or ends the approval.
- The second approval must **arrive** before the first one ends, by the receiver's clock.
- The side that approves last says **unknown** until the receipt arrives, never "deal".
- The same message again changes nothing and is answered with the same bytes.
- **Catching up.** A signed question (`typ` = `negotiation-sync+json`: `session`, `have`, `from`, `to`, `at`) asks for the messages from number `have` on. It is good for 5 minutes, answered only to the other party, and never part of a record.
- After every start, a lock signs nothing in an open session until the other side has answered that question, or has asked it. If the answer holds a message with our own signature that we do not know, our disk is an older copy.
- A lock that was stopped between keeping a message and answering it still owes the join or the receipt. It writes it after the start, once the other side has been asked.
- A lock woken from an older disk signs nothing more in its open sessions and says "unknown" until the other side's signed record shows the end.
- Two different messages by one side with one `session` and `seq` are proof of double signing.

## 5. Offers

- Terms: `currency`, `term_months`, `expires`, `lines` (`sku`, `text`, `quantity`, `unit`, `price`, `per` = month, year or once), `conditions` (the id and hash of a clause both sides can read). No loose text.
- `say` is for people. Nothing in it is ever an offer.

## 6. What the lock decides

Before signing an offer from the AI: currency, length, end time, size of the contract, clauses from the company's own list, and per line: known item, its unit, period and wording, quantity range, price against the limit, and the size of the step from the last price.

- The AI hears `refused` or `waiting for a person`. The reason goes to the person's log.
- After three refusals with one company, over all sessions, the AI waits for a person.
- Once the other side has approved, only a person may answer.
- `say` can be switched off, which leaves the AI with figures alone.

## 7. A person's approval

WebAuthn. The challenge is SHA-256 over: `approve`, version, session, `prev`, offer, end time and the approving company. The other side checks the challenge, `rpId`, origin, and that the device verified the person. The client data is compared as text in the order WebAuthn fixes, never parsed. The window shows terms read from the signed offer, never from the AI, and a warning when they break the company's own limits. An offer with a clause whose text the company does not hold cannot be approved. New limits given in the window take a touch of their own, over exactly those limits, and count from the next offer; the log keeps their hash, not the figures.

## 8. Meeting

- A buyer gives each vendor one invitation: a random code, bound to that vendor's domain, used once, with an end date. The version is part of it; there is no bargaining over versions.
- For a message with no valid invitation or session, the lock looks nothing up on the network.
- Lookups go only to invited domains and never to private addresses.
- Direct: HTTPS with TLS 1.3. A company without an address fetches with the question of section 4; one of the two needs an address. A relay for two without is not built; its messages would be sealed with HPKE (RFC 9180). `to` stands inside the signature, so it cannot be sent on to someone else.
- Names ending in `.localhost` are for practice on one computer. A practice company and a real one never talk to each other.
- Inside A2A 1.0 the message travels as one data part of an extension. To an AI assistant the lock is an MCP server with the four calls of section 1, and no fifth.

## 9. Known limits

1. **The last step cannot be made fair without a third party.** After the first approval, the other side can wait and see until it ends. Keep that time short (60 minutes in the model). A witness (RFC 9943) can settle when the second one was sent.
2. **A stolen key can sign messages with an older date.** The other side's signatures over the record limit this; a witness closes it.
3. **The AI can tell what the AI knows.** Do not give it secrets, or switch `say` off.
4. **An older disk is noticed only with an honest other side.** One that hides what it got from us can get a second message signed for the same place. Say `restored` after every backup, and keep the disk where it cannot be rolled back.
5. The signature is not safe against a large quantum computer. A combined signature takes a new `alg` and a new version.
6. The record shows that a listed key approved. Whether that person had the right to bind the company is a legal question.

## 10. What was checked, and what was not

Checked by us: every order of messages up to the lengths printed by `test/prove.js`, with a network that drops, repeats and holds back, with a cheating side, and with a side restored from a backup; the attacks in `test/attacks.test.js` and on the window in `test/window.test.js`, and that each guard taken out is noticed (`test/bite.js`); two running locks over HTTP, killed at random moments; passkeys in Chromium with a virtual device; the official MCP and A2A clients; and a second program in Python that judged 200,000 random and broken cases the same.

Not checked: two companies over the open internet, real security keys and phones, the window on Windows and macOS (there only the tests ran, on machines of GitHub), timing leaks, heavy load. **Nobody outside has read it.**
