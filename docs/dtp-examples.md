# Example claims

[examples/dtp-examples.json](examples/dtp-examples.json) is a set of signed claims
with the right answer for each. Use it to check that your app reads the Digital
Trust Protocol (DTP) the same way as other apps. You do not need the source code
of Attention.

If your app gives every answer in the file, it can share claims with Attention.

## What is in the file

| Part | Contents |
|------|----------|
| `people` | Four example people with their keys. **The secret keys are public. Never use them for anything else.** |
| `claims` | Single claims. Some are valid, and some are wrong on purpose. |
| `answers` | Small situations: a few claims, one question, and what the person who asks should see. |

### `claims`

| Field | Meaning |
|-------|---------|
| `name` | What the example shows |
| `event` | The signed Nostr event |
| `valid` | Whether an app must accept it |
| `reads` | For a valid claim: what an app must read from it |
| `why` | For an invalid claim: the reason. The words are free, only the rejection counts. |
| `receivedAt` | Only on the claim dated too far ahead: the time at which it arrives |

`reads` uses these names:

| Name | Tag | Kinds |
|------|-----|-------|
| `key` | `p`. On `37911` only when `v` is `1` | `37909`, `37911` |
| `id`, `scope` | `i`, `s` | `37910`, `37911`, `37914` |
| `value`, `delegate` | `v`, `delegate` | `37909`, `37910` |
| `context` | `c`, empty when missing | `37909`, `37910`, `37914` |
| `from`, `until` | `x`, `y` | when present |
| `score`, `labels` | `score`, `l` | `37914` |
| `byOwner` | `key` is the author's own key | `37911` |
| `saysNoKey` | `v` is `0` | `37911` |

### `answers`

`asker` is the person who asks, `now` is the time, and `claims` is everything the
app knows. All the claims are valid.

| Question | Answer |
|----------|--------|
| `account` | `trust`, `distrust`, or `nothing` |
| `rating` | The score, or `null` when nobody the asker trusts has rated it |

These situations have one person at each step, so limits such as "75% must
agree" do not matter. An app may choose such limits itself.

## The rules behind the examples

- A claim is open: [NIP-37909 § Open statement](NIP-37909.md#open-statement).
- Trust in a key: [NIP-37909](NIP-37909.md). Trust in an account:
  [NIP-37910](NIP-37910.md). Account and key: [NIP-37911](NIP-37911.md).
  Ratings: [NIP-37914](NIP-37914.md).
- Which of two claims counts:
  [NIP-37910 § The current statement](NIP-37910.md#the-current-statement).

## Changing the file

Do not edit the JSON. Change [scripts/dtp-examples.mjs](../scripts/dtp-examples.mjs)
and run `node scripts/dtp-examples.mjs`. The script follows the documents and does
not use the code of Attention. The test `src/graph/dtp-examples.test.ts` then
checks that Attention gives every answer. If it fails, the documents and the app
disagree.
