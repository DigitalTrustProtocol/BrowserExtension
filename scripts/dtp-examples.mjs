/**
 * Writes docs/examples/dtp-examples.json: example claims with the right answer.
 *
 * It follows the NIP documents only, and imports nothing from `src`. That way a
 * difference between the documents and the app shows up in dtp-examples.test.ts.
 * The output is the same on every run. Run: node scripts/dtp-examples.mjs
 */
import { writeFileSync } from 'node:fs'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'

const hex = (bytes) => Buffer.from(bytes).toString('hex')
const hash = (text) => sha256(new TextEncoder().encode(text))
const NO_RANDOM = new Uint8Array(32)

const T = 1_760_000_000 // The date of the first claims
const NOW = T + 1_000_000 // When every question is asked
const DAY = 86_400

const people = Object.fromEntries(
  ['anna', 'ben', 'carl', 'nasa'].map((name) => {
    const secret = hash(`DTP example key, never use it: ${name}`)
    return [name, { secret: hex(secret), pubkey: hex(schnorr.getPublicKey(secret)) }]
  }),
)
const key = (name) => people[name].pubkey

/** `material` is the text before the hash. Leave it out to sign a wrong `d` on purpose. */
function claim(author, kind, material, tags, at = T, content = '') {
  const all = [['d', hex(hash(material))], ...tags]
  const pubkey = key(author)
  const id = hash(JSON.stringify([0, pubkey, at, kind, all, content]))
  const sig = schnorr.sign(id, Buffer.from(people[author].secret, 'hex'), NO_RANDOM)
  return { id: hex(id), pubkey, created_at: at, kind, tags: all, content, sig: hex(sig) }
}

const INFO = 'rate:information'
const NASA = 'user:id:11348282'
const POST = 'post:id:2080659774136291424'
const PAGE = 'https://example.com/a'
const BOOK = 'isbn:9780765382030'
const CHANNEL = 'user:id:UC_x5XG1OV2P6uZZ5FSM9Ttw'
const c = (context) => (context ? [['c', context]] : [])
const hop = [['delegate', '1']]

const trustKey = (author, about, v, { context = INFO, extra = [], at } = {}) =>
  claim(author, 32009, `p:${key(about)}:${context}`, [['p', key(about)], ['v', v], ...c(context), ...extra], at)
const trustAccount = (author, id, v, { context = INFO, scope = 'x.com', extra = [], at } = {}) =>
  claim(author, 32010, `${id}:${scope}:${context}`, [['i', id], ['s', scope], ['v', v], ...c(context), ...extra], at)
const bind = (author, id, pubkey, { v = '1', extra = [], at } = {}) =>
  claim(author, 32011, `${id}:x.com`, [['i', id], ['s', 'x.com'], ...(pubkey ? [['p', pubkey]] : []), ['v', v], ...extra], at)
const rate = (author, id, score, { context = '', scope = 'x.com', extra = [], at } = {}) =>
  claim(author, 32014, `${id}:${scope}:${context}`, [['i', id], ['score', score], ['s', scope], ...c(context), ...extra], at)

const good = (name, event, reads) => ({ name, event, valid: true, reads })
const bad = (name, why, event, more = {}) => ({ name, event, valid: false, why, ...more })

const nasaAccount = { id: NASA, scope: 'x.com' }
const claims = [
  good('Trust in a key, and in whom that person trusts. The last two tags name the X account the author was looking at.',
    trustKey('anna', 'nasa', '1', { extra: [...hop, ['i', NASA], ['s', 'x.com']] }),
    { key: key('nasa'), value: '1', context: INFO, delegate: true }),
  good('Trust in a key, in every area. It does not spread.',
    trustKey('anna', 'ben', '1', { context: '' }), { key: key('ben'), value: '1', context: '', delegate: false }),
  good('An empty context tag means the same as no context tag.',
    trustKey('anna', 'ben', '1', { context: '', extra: [['c', '']] }), { key: key('ben'), value: '1', context: '', delegate: false }),
  good('Distrust of an X account.',
    trustAccount('anna', NASA, '-1'), { ...nasaAccount, value: '-1', context: INFO, delegate: false }),
  good('Neutral on an X account.',
    trustAccount('anna', NASA, '0'), { ...nasaAccount, value: '0', context: INFO, delegate: false }),
  good('Taking back a statement about an X account.',
    trustAccount('anna', NASA, ''), { ...nasaAccount, value: '', context: INFO, delegate: false }),
  good('An account on another platform. The id has letters, and capitals matter.',
    trustAccount('anna', CHANNEL, '1', { scope: 'youtube.com' }), { id: CHANNEL, scope: 'youtube.com', value: '1', context: INFO, delegate: false }),
  good('Delegate is ignored unless the value is 1.',
    trustAccount('anna', NASA, '-1', { extra: hop }), { ...nasaAccount, value: '-1', context: INFO, delegate: false }),
  good('Trust that counts from one date until another.',
    trustAccount('anna', NASA, '1', { extra: [['x', String(T)], ['y', String(T + DAY)]] }),
    { ...nasaAccount, value: '1', context: INFO, delegate: false, from: T, until: T + DAY }),
  good('An X account and its key, said by the owner of the key.',
    bind('nasa', NASA, key('nasa')), { ...nasaAccount, key: key('nasa'), byOwner: true, saysNoKey: false }),
  good('An X account and its key, said by somebody else.',
    bind('anna', NASA, key('nasa')), { ...nasaAccount, key: key('nasa'), byOwner: false, saysNoKey: false }),
  good('Taking back what you said about the key of an account.',
    bind('anna', NASA, '', { v: '' }), { ...nasaAccount, key: '', byOwner: false, saysNoKey: false }),
  good('Saying that an account has no key.',
    bind('anna', NASA, '', { v: '0' }), { ...nasaAccount, key: '', byOwner: false, saysNoKey: true }),
  good('Saying that an account has no key. A key in the claim is ignored then.',
    bind('anna', NASA, key('nasa'), { v: '0' }), { ...nasaAccount, key: '', byOwner: false, saysNoKey: true }),
  good('A rating of an X post with a label. The second i names the account that wrote the post.',
    rate('anna', POST, '80', { extra: [['k', 'post:id'], ['l', 'insightful'], ['i', NASA]] }),
    { id: POST, scope: 'x.com', score: '80', context: '', labels: ['insightful'] }),
  good('Zero is a rating.', rate('anna', POST, '0'), { id: POST, scope: 'x.com', score: '0', context: '', labels: [] }),
  good('A rating with decimals.', rate('anna', POST, '50.598334'), { id: POST, scope: 'x.com', score: '50.598334', context: '', labels: [] }),
  good('Taking back a rating.', rate('anna', POST, ''), { id: POST, scope: 'x.com', score: '', context: '', labels: [] }),
  good('A rating of a web page, with the standard Nostr name.',
    rate('anna', PAGE, '90', { scope: 'web', extra: [['k', 'web']] }), { id: PAGE, scope: 'web', score: '90', context: '', labels: [] }),
  good('A rating of a book, with the standard Nostr name.',
    rate('anna', BOOK, '100', { scope: '*', extra: [['k', 'isbn']] }), { id: BOOK, scope: '*', score: '100', context: '', labels: [] }),
  good('Unknown tags, extra values, and a label that cannot be read are ignored.',
    claim('anna', 32010, `${NASA}:x.com:`, [
      ['i', NASA, 'extra'], ['s', 'x.com', 'extra'], ['v', '1', 'extra'], ['delegate', '1', 'extra'],
      ['l', 'NOT A LABEL'], ['l'], ['future', 'something new'],
    ]), { ...nasaAccount, value: '1', context: '', delegate: true }),

  bad('The d tag does not match.', 'd is not the hash of the subject, scope, and context',
    claim('anna', 32010, 'something else', [['i', NASA], ['s', 'x.com'], ['v', '1']])),
  bad('The signature is wrong.', 'the signature belongs to another claim',
    { ...trustAccount('anna', NASA, '1'), sig: trustAccount('anna', NASA, '-1').sig }),
  bad('No value.', 'v is required', claim('anna', 32010, `${NASA}:x.com:`, [['i', NASA], ['s', 'x.com']])),
  bad('Both trust and distrust.', 'two v tags leave open which one counts', trustAccount('anna', NASA, '1', { extra: [['v', '-1']] })),
  bad('An unknown value.', 'v is 1, 0, -1, or empty', trustAccount('anna', NASA, '2')),
  bad('An account without a platform.', 's is required, or the id means nothing',
    claim('anna', 32010, `${NASA}::`, [['i', NASA], ['v', '1']])),
  bad('An account on every platform.', '* is not a platform', trustAccount('anna', NASA, '1', { scope: '*' })),
  bad('A context with capitals.', 'a context is lowercase', trustAccount('anna', NASA, '1', { context: 'Rate:Information' })),
  bad('It ends before it starts.', 'x is later than y', trustAccount('anna', NASA, '1', { extra: [['x', String(T + DAY)], ['y', String(T)]] })),
  bad('Two keys for one account.', 'd does not cover p, so two leave open which one is meant',
    bind('anna', NASA, key('nasa'), { extra: [['p', key('ben')]] })),
  bad('A key for an account, without a value.', 'v is required',
    claim('anna', 32011, `${NASA}:x.com`, [['i', NASA], ['s', 'x.com'], ['p', key('nasa')]])),
  bad('A value of 1 without a key.', 'v is 1, so p is required', bind('anna', NASA, '')),
  bad('An account that is not a certain key.', '-1 is reserved on this kind', bind('anna', NASA, key('nasa'), { v: '-1' })),
  bad('A rating above 100.', 'a score is 0 to 100', rate('anna', POST, '101')),
  bad('A rating written with a leading zero.', 'a score has one way to be written', rate('anna', POST, '080')),
  bad('The author of the post before the post.', 'the first i is the subject, and d does not match it',
    claim('anna', 32014, `${POST}:x.com:`, [['i', NASA], ['i', POST], ['score', '80'], ['s', 'x.com']])),
  bad('Dated too far ahead.', 'created_at is more than 600 seconds after the time it is received',
    trustAccount('anna', NASA, '1', { at: T + 601 }), { receivedAt: T }),
]

/** Anna asks. `answer` is what she should see at the time `now`. */
const known = bind('anna', NASA, key('nasa'))
const about = { account: nasaAccount, context: INFO }
const trustBen = trustKey('anna', 'ben', '1', { extra: hop })
const answers = [
  { name: 'The newest claim counts.', question: about, answer: 'distrust',
    claims: [trustAccount('anna', NASA, '1'), trustAccount('anna', NASA, '-1', { at: T + 1 })] },
  { name: 'Taking back leaves nothing. The older claim does not return.', question: about, answer: 'nothing',
    claims: [trustAccount('anna', NASA, '1'), trustAccount('anna', NASA, '', { at: T + 1 })] },
  { name: 'A claim that has ended does not count.', question: about, answer: 'nothing',
    claims: [trustAccount('anna', NASA, '1', { extra: [['y', String(T + DAY)]] })] },
  { name: 'An account and its key are one person, so trust in the key is trust in the account.', question: about, answer: 'trust',
    claims: [known, trustKey('anna', 'nasa', '1')] },
  { name: 'Of a claim about the key and one about the account, the newest counts.', question: about, answer: 'distrust',
    claims: [known, trustKey('anna', 'nasa', '1'), trustAccount('anna', NASA, '-1', { at: T + 1 })] },
  { name: 'With the same date, the claim about the key counts.', question: about, answer: 'trust',
    claims: [known, trustAccount('anna', NASA, '-1'), trustKey('anna', 'nasa', '1')] },
  { name: 'The most specific context counts, also against a newer general claim.', question: about, answer: 'distrust',
    claims: [known, trustAccount('anna', NASA, '-1'), trustKey('anna', 'nasa', '1', { context: '', at: T + 1 })] },
  { name: 'Without a specific claim, the general one counts.', question: about, answer: 'trust',
    claims: [trustAccount('anna', NASA, '1', { context: '' })] },
  { name: 'Trust with delegate = 1 brings what that person says.', question: about, answer: 'distrust',
    claims: [trustBen, trustAccount('ben', NASA, '-1')] },
  { name: 'Trust without delegate stops at that person.', question: about, answer: 'nothing',
    claims: [trustKey('anna', 'ben', '1'), trustAccount('ben', NASA, '-1')] },
  { name: 'A stranger does not count.', question: about, answer: 'nothing', claims: [trustAccount('carl', NASA, '-1')] },
  { name: 'Your own claim counts before what others say.', question: about, answer: 'trust',
    claims: [trustBen, trustAccount('ben', NASA, '-1', { at: T + 1 }), trustAccount('anna', NASA, '1')] },
  { name: 'Only ratings by people you trust count.', question: { rating: { id: POST, scope: 'x.com' }, context: '' }, answer: 80,
    claims: [trustBen, rate('ben', POST, '80'), rate('carl', POST, '0')] },
  { name: 'A rating by somebody trusted without delegate counts.', question: { rating: { id: POST, scope: 'x.com' }, context: '' }, answer: 80,
    claims: [trustKey('anna', 'ben', '1'), rate('ben', POST, '80')] },
  { name: 'Without delegate, ratings by the people that person trusts do not count.', question: { rating: { id: POST, scope: 'x.com' }, context: '' }, answer: null,
    claims: [trustKey('anna', 'ben', '1'), trustKey('ben', 'carl', '1', { extra: hop }), rate('carl', POST, '80')] },
  { name: 'A rating never makes its author trusted.', question: { rating: { id: POST, scope: 'x.com' }, context: '' }, answer: null,
    claims: [rate('carl', POST, '80')] },
  { name: 'A rating for one purpose does not answer for another.', question: { rating: { id: POST, scope: 'x.com' }, context: '' }, answer: null,
    claims: [trustBen, rate('ben', POST, '80', { context: 'product' })] },
].map((row) => ({ name: row.name, asker: key('anna'), now: NOW, question: row.question, answer: row.answer, claims: row.claims }))

const file = new URL('../docs/examples/dtp-examples.json', import.meta.url)
writeFileSync(file, `${JSON.stringify({
  about: 'Example claims of the Digital Trust Protocol, with the right answer for each. See docs/dtp-examples.md. The keys are public. Never use them.',
  people, claims, answers,
}, null, 2)}\n`)
console.log(`${claims.length} claims and ${answers.length} answers`)
