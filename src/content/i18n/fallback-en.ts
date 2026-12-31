/**
 * Embedded English content-page strings. Used for first paint and as the
 * fallback when a locale JSON is missing keys or fails to load.
 * Keep in sync with `content.*` keys in `public/locales/en.json`.
 */
export const CONTENT_EN: Record<string, string> = {
  'content.checking': 'Checking Nostr…',
  'content.post': 'Post',
  'content.author': 'Author',
  'content.profileUnresolved': 'Waiting for numeric X account ID',
  'content.resolveProfileFirst':
    "X has not given us this account's number yet. Close this and try again in a moment.",
  'content.resolution.trusted': 'Trusted',
  'content.resolution.distrusted': 'Distrusted',
  'content.resolution.mixed': 'Mixed trust',
  'content.resolution.none': 'No trust evidence',
  'content.publishError': 'Could not publish feedback',
  'content.demoMadeUp': 'Demo: made up. Nobody really said this.',
  'content.demoNotice':
    'Demo mode — made up, nobody really said this.\nYour own trust stays on your device and is deleted when you switch to Live.',
  'content.card.trust': 'Trust',
  'content.card.distrust': 'Distrust',
  'content.card.neutral': 'Neutral',
  'content.card.trustHint':
    'Worth your trust. For people, this can expand whose advice you follow.',
  'content.card.distrustHint':
    'Not worth your trust. Does not expand your Web of Trust.',
  'content.card.neutralHint':
    'Neither trust nor distrust. Keeps a record without expanding your Web of Trust.',
  'content.card.delete': 'Retract my statement',
  'content.card.youTrust': 'You trust this',
  'content.card.youDistrust': 'You distrust this',
  'content.card.youNeutral': 'You are Neutral on this',
  'content.card.noConnection': 'No connection',
  'content.card.scorePercent': '{percent}%',
  'content.card.scorePercentEmpty': '—',
  'content.card.scoreTotal': 'Total {count}',
  'content.card.scoreNeutralFootnote':
    'Neutral {count} — not counted in the score',
  'content.card.trustedByYou': 'Trusted by you',
  'content.card.distrustedByYou': 'Distrusted by you',
  'content.card.neutralByYou': 'Neutral by you',
  'content.card.circleHeading':
    'People you trust',
  'content.card.circleNone':
    'No one you trust directly has said anything about this yet.',
  'content.card.warnDistrustedSince':
    '{count} people you trust have distrusted this since you trusted it.',
  'content.card.warnTrustedSince':
    '{count} people you trust have trusted this since you distrusted it.',
  'content.card.authorChipTitle': 'Attention author trust',
  'content.card.postRebuilding': 'Rebuilding web of trust for this post…',
  'content.rating.title': 'Rate this post',
  'content.rating.starTitle': 'Attention post rating',
  'content.rating.starScored': 'Rated {score} of 5 stars',
  'content.rating.stars': 'Star rating',
  'content.rating.starN': '{n} stars',
  'content.rating.starNOne': '1 star',
  'content.rating.claimStars': '{n}★',
  'content.rating.claimsGood': 'Worth reading',
  'content.rating.claimsBad': 'Not worth it',
  'content.rating.labelInsightful': 'Insightful',
  'content.rating.labelGenuine': 'Genuine',
  'content.rating.labelFunny': 'Funny',
  'content.rating.labelAiSlop': 'AI slop',
  'content.rating.labelMisleading': 'Misleading',
  'content.rating.labelSpam': 'Spam',
  'content.rating.commentPlaceholder': 'Optional note (not a reply)',
  'content.notes.you': 'You',
  'content.notes.trust': 'Trust',
  'content.notes.distrust': 'Distrust',
  'content.notes.neutral': 'Neutral',
  'content.notes.without': '+{count} without a note',
  'content.notes.seeAll': 'See all',
  'content.notes.near': 'You trust this person directly',
  'content.notes.far': '{degree} steps away from you',
  'content.rating.pill': 'Rated {score} ★',
  'content.rating.pillOwn': 'Rated by you {score} ★',
  'content.rating.count': '{count} ratings',
  'content.rating.countOne': '1 rating',
  'content.rating.yours': 'Your rating',
  'content.rating.clear': 'Retract my rating',
  'content.rating.openPanelError': 'Could not open the panel',
  'content.rating.demoNotice':
    'Demo mode — these ratings are made up. Yours stays on your device and is not published.',
  'content.card.openPanel': 'Open in the panel',
  'content.gutter.openPost': 'Open this post in the panel',
  'content.dialog.title': 'Trust statement',
  'content.dialog.close': 'Close',
  'content.dialog.noteLabel': 'Optional note',
  'content.dialog.notePlaceholder': 'Why do you trust or distrust this? (optional)',
  'content.dialog.delegate': 'Delegate',
  'content.dialog.delegateHint':
    'Also follow the people they trust. Unchecked stops here.',
  'content.dialog.answer': 'Trust or distrust…',
  'content.dialog.changeAnswer': 'Change your answer…',
  'content.dialog.openNostrUser':
    'Go to the Nostr user',
  'content.dialog.openNostrUserHint':
    'You can trust the key itself there. That is separate from trusting this X user.',
  'content.dialog.postId': 'Post {id}',
  'content.dialog.holdNotice':
    'Everyone can see this. It is published after a short wait, so you can still change your mind.',
  'content.dialog.openOutbox': 'Open Outbox Manager',
  'content.dialog.openOutboxError': 'Could not open the Outbox Manager',
}
