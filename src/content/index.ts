import {
  BACKGROUND_API_VERSION,
  type XIdentityUpdatedMessage,
} from '../shared/contracts'
import {
  initContentI18n,
  watchXHostLanguage,
} from './i18n'
import {
  decideActiveAccountReport,
  resolveActiveAccount,
  twitterIdFromTwidCookie,
} from './active-account'
import {
  startIdentityBridge,
  type IdentityObservationBatch,
} from './identity-bridge'
import { ensurePageWorldContentPort } from './page-world-port'
import { startBioCandidateBridge } from './bio-candidate-bridge'
import { startProfileBioObserver, type ProfileBioObserver } from './profile-bio-observer'
import { openProfileEditDialog, readXBioOf } from './read-x-bio'
import {
  applyIdentityObservations,
  ArticleScanner,
  identitiesByHandle,
} from './scanner'
import { trustDescriptor } from './trust-helpers'
import { forgetOthers } from './others'
import { descriptorKey, sendMessage, setTrustStoreResolvedHook, trustStore } from './trust-store'
import {
  ratingStore,
  setRatingStoreResolvedHook,
} from './rating-store'
import { summarizeTrust } from './trust-summary'
import { summarizeRating } from './rating-summary'
import type { ArticleTargets } from './types'
import { HoverCardAugmentor } from './ui/hovercard'
import { destroyPopover } from './ui/popover'
import { setSelectedPost } from './ui/article-overlay'
import { PANEL_POST_MESSAGE, type PanelPostMessage } from '../shared/selected-subject'
import {
  createPreset,
  DEFAULT_TRUST_FILTERS,
  DEFAULT_X_AUGMENTATION_FEATURES,
  detailScoreEnabled,
  needsArticleTrustScan,
  normalizeXAugmentationFeatures,
  X_AUGMENTATION_FEATURES_KEY,
  X_AUGMENTATION_PANEL_KEYS,
  type ArticlePreset,
  type XAugmentationFeatures,
} from './ui/presets'
import { UserCellAugmentor } from './ui/connect-people'
import { startXPageColorSchemeSync } from './ui/x-theme-sync'
import { ProfileHeaderAugmentor } from './ui/profile-header'
import { setActionIconsEnabled } from './ui/icons'
import { clearAllSignals, ensureSignalStylesheet } from './ui/signals'
import {
  TRUST_GRAPH_UPDATED_MESSAGE,
  isRatingsOnlyGraphUpdate,
} from '../shared/trust-graph-updated'
import { APP_MODE_CHANGED_MESSAGE } from '../shared/app-mode'
import {
  clearConsentDataset,
  DATA_CONSENT_KEY,
  isDataConsent,
  onDataConsent,
  readConsentDataset,
  writeConsentDataset,
} from '../shared/data-consent'
import { writeViewerDataset } from '../shared/json-trust-filter-messages'
import { keepPageNotes } from '../shared/page-notes'
import { countLinkedPosts, startPageCheck, type PageFacts } from './page-check'
import { WOT_MAX_DEGREE_CHANGED_MESSAGE } from '../shared/wot-max-degree'
import { WOT_FOLLOW_TRUST_THRESHOLD_CHANGED_MESSAGE } from '../shared/wot-follow-trust-threshold'
import { initContentAppMode } from './app-mode'
import { initContentOperatorKey } from './operator-key'
import {
  startJsonTrustFilterBridge,
  type JsonTrustFilterBridge,
} from './json-filter-bridge'
import {
  noteDomPostChrome,
  onPostTrustResolved,
  startPostChromeBridge,
} from './post-chrome-bridge'

export {
  parseArticle,
  selectTwitterId,
  ARTICLE_SELECTOR,
} from './scanner'
export {
  publishValueForVerdict,
  trustDescriptor,
  trustDisplay,
  type TrustDisplay,
} from './trust-helpers'
export type { TrustDescriptor } from './types'

let augmentationEnabled = true
let features: XAugmentationFeatures = { ...DEFAULT_X_AUGMENTATION_FEATURES }
let preset: ArticlePreset | undefined
let scanner: ArticleScanner | undefined
let jsonFilterBridge: JsonTrustFilterBridge | undefined
let profileBioObserver: ProfileBioObserver | undefined
const hoverCard = new HoverCardAugmentor()
const profileHeader = new ProfileHeaderAugmentor()
const userCells = new UserCellAugmentor()
const mountedArticles = new Map<HTMLElement, ArticleTargets>()
const subscriptions = new Map<HTMLElement, Array<() => void>>()
/** On or near the screen, as last reported by the scanner. */
const visibleArticles = new Set<HTMLElement>()
/** Subjects and descriptors kept per store before unwatched ones are dropped. */
const STORE_LIMIT = 500

function hostAliases(hostname: string): string[] {
  const bare = hostname.replace(/^www\./i, '').toLowerCase()
  return [...new Set([hostname.toLowerCase(), bare, `www.${bare}`])]
}

function listIncludesHost(list: unknown, hostname: string): boolean {
  if (!Array.isArray(list)) return false
  const aliases = new Set(hostAliases(hostname))
  return list.some(
    (entry) => typeof entry === 'string' && aliases.has(entry.toLowerCase()),
  )
}

function isIdentityDisabledForHost(
  disabledSites: unknown,
  hostname = location.hostname,
): boolean {
  return listIncludesHost(disabledSites, hostname)
}

async function readAugmentationEnabled(): Promise<boolean> {
  try {
    const data = await chrome.storage.local.get('identityDisabledSites')
    return !isIdentityDisabledForHost(data.identityDisabledSites)
  } catch {
    return true
  }
}

async function readAugmentationFeatures(): Promise<XAugmentationFeatures> {
  try {
    const data = await chrome.storage.local.get(X_AUGMENTATION_FEATURES_KEY)
    return normalizeXAugmentationFeatures(data[X_AUGMENTATION_FEATURES_KEY])
  } catch {
    return { ...DEFAULT_X_AUGMENTATION_FEATURES }
  }
}

function featuresEqual(
  a: XAugmentationFeatures,
  b: XAugmentationFeatures,
): boolean {
  if (!X_AUGMENTATION_PANEL_KEYS.every((key) => a[key] === b[key])) return false
  return (
    a.trustFilters.trusted === b.trustFilters.trusted &&
    a.trustFilters.mixed === b.trustFilters.mixed &&
    a.trustFilters.distrusted === b.trustFilters.distrusted &&
    a.trustFilters.none === b.trustFilters.none
  )
}

function repaint(article: HTMLElement): void {
  const targets = mountedArticles.get(article)
  if (!targets || !preset) return
  const authorDescriptor = trustDescriptor(targets.profileTarget)
  const postDescriptor = targets.postTarget
    ? trustDescriptor(targets.postTarget)
    : undefined
  const author = authorDescriptor
    ? trustStore.get(descriptorKey(authorDescriptor))
    : undefined
  const post = postDescriptor
    ? ratingStore.get(descriptorKey(postDescriptor))
    : undefined

  const authorKey = authorDescriptor
    ? descriptorKey(authorDescriptor)
    : undefined
  const postKey = postDescriptor ? descriptorKey(postDescriptor) : undefined
  const postRebuilding = postKey !== undefined && ratingStore.isRebuilding(postKey)

  preset.update(article, targets, {
    ...(author ? { author: summarizeTrust(author) } : {}),
    ...(post ? { post: summarizeRating(post) } : {}),
    ...(authorKey && trustStore.isLoading(authorKey)
      ? { authorLoading: true }
      : {}),
    ...((postKey && ratingStore.isLoading(postKey)) || postRebuilding
      ? { postLoading: true }
      : {}),
    ...(postRebuilding ? { postRebuilding: true } : {}),
  })
}

const repaintQueue = new Set<HTMLElement>()
let repaintFrame: number | undefined

function flushRepaints(): void {
  repaintFrame = undefined
  const articles = [...repaintQueue]
  repaintQueue.clear()
  for (const article of articles) repaint(article)
}

/**
 * Store notifications arrive per key; a batch would otherwise repaint the
 * same article twice (author + post) and interleave one article's DOM
 * writes with the next article's layout reads. One rAF per frame instead.
 */
function scheduleRepaint(article: HTMLElement): void {
  if (!mountedArticles.has(article)) return
  repaintQueue.add(article)
  if (repaintFrame !== undefined) return
  repaintFrame = requestAnimationFrame(flushRepaints)
}

function clearRepaintQueue(): void {
  repaintQueue.clear()
  if (repaintFrame !== undefined) cancelAnimationFrame(repaintFrame)
  repaintFrame = undefined
}

function unwatch(article: HTMLElement): void {
  for (const dispose of subscriptions.get(article) ?? []) dispose()
  subscriptions.delete(article)
  repaintQueue.delete(article)
}

/** Requests trust for an article's two subjects and repaints on every result. */
function watch(article: HTMLElement, targets: ArticleTargets): void {
  unwatch(article)
  const disposers: Array<() => void> = []

  for (const target of [targets.profileTarget, targets.postTarget]) {
    if (!target) continue
    const descriptor = trustDescriptor(target)
    if (!descriptor) continue
    const key = descriptorKey(descriptor)
    if (target.type === 'post') {
      disposers.push(ratingStore.subscribe(key, () => scheduleRepaint(article)))
      ratingStore.request(key, descriptor)
    } else {
      disposers.push(trustStore.subscribe(key, () => scheduleRepaint(article)))
      trustStore.request(key, descriptor)
    }
  }

  subscriptions.set(article, disposers)
  repaint(article)
}

function detach(article: HTMLElement): void {
  visibleArticles.delete(article)
  unwatch(article)
  mountedArticles.delete(article)
  preset?.unmount(article)
}

/**
 * Track targets and mount height-safe overlays on discovery.
 * Trust lookups stay visibility-gated via IntersectionObserver.
 */
function onScan(article: HTMLElement, targets: ArticleTargets): void {
  if (!augmentationEnabled || !preset) return
  let previous = mountedArticles.get(article)
  if (previous && !samePost(previous, targets)) {
    // X reused the element for another post.
    unwatch(article)
    preset.unmount(article)
    previous = undefined
  }
  mountedArticles.set(article, targets)
  noteArticleChrome(article, targets)
  if (!previous) preset.mount(article, targets)
  // The observer reports a change of visibility only. A post that is on screen
  // already needs its answer now: chrome was rebuilt, or the author's numeric
  // id arrived after the post did.
  const { twitterId } = targets.profileTarget
  const idArrived =
    twitterId !== undefined && twitterId !== previous?.profileTarget.twitterId
  if ((!previous || idArrived) && visibleArticles.has(article)) {
    watch(article, targets)
  }
}

function samePost(left: ArticleTargets, right: ArticleTargets): boolean {
  return (
    left.postTarget?.id === right.postTarget?.id &&
    (left.postTarget !== undefined ||
      left.profileTarget.handle === right.profileTarget.handle)
  )
}

function noteArticleChrome(article: HTMLElement, targets: ArticleTargets): void {
  if (!targets.postTarget) return
  const { id, twitterId, handle } = targets.profileTarget
  noteDomPostChrome(targets.postTarget.id, article, {
    twitterId: twitterId ?? id,
    ...(handle ? { handle } : {}),
  })
}

function onVisibility(
  article: HTMLElement,
  targets: ArticleTargets,
  visible: boolean,
): void {
  if (visible) visibleArticles.add(article)
  else visibleArticles.delete(article)
  if (!augmentationEnabled || !preset) return
  mountedArticles.set(article, targets)
  if (visible) {
    noteArticleChrome(article, targets)
    preset.mount(article, targets)
    watch(article, targets)
  } else {
    unwatch(article)
  }
}

function onScanBatchEnd(): void {
  if (!augmentationEnabled) return
  profileHeader.sync()
  userCells.sync()
  trustStore.pruneIfLarge(STORE_LIMIT)
  ratingStore.pruneIfLarge(STORE_LIMIT)
}

function applyFeatures(next: XAugmentationFeatures): void {
  features = next
  jsonFilterBridge?.pushConfig(next.trustFilters)
  setActionIconsEnabled(next.actionIcons)
  // Drop trust subscriptions before tearing down UI to avoid stale repaints.
  for (const article of [...subscriptions.keys()]) unwatch(article)
  clearRepaintQueue()
  preset?.destroy()
  destroyPopover()
  clearAllSignals()
  mountedArticles.clear()

  hoverCard.stop()
  profileHeader.stop()
  userCells.stop()

  if (!augmentationEnabled || !needsArticleTrustScan(next)) {
    preset = undefined
    return
  }

  ensureSignalStylesheet()
  preset = createPreset(next)

  if (next.userCard) hoverCard.start()
  if (next.chip || next.ambient || detailScoreEnabled(next)) {
    profileHeader.start({
      chip: next.chip,
      ambient: next.ambient,
      detailText: next.detailText,
      detailDegree: next.detailDegree,
    })
  }
  if (next.chip || next.ambient || detailScoreEnabled(next)) {
    userCells.start({
      chip: next.chip,
      ambient: next.ambient,
      detailText: next.detailText,
      detailDegree: next.detailDegree,
    })
  }

  scanner?.scan()
}

function enablePageAugmentation(): void {
  if (augmentationEnabled && preset) return
  augmentationEnabled = true
  scanner?.start()
  applyFeatures(features)
  scheduleActiveAccountReport()
}

function disablePageAugmentation(): void {
  augmentationEnabled = false
  for (const article of [...mountedArticles.keys()]) detach(article)
  clearRepaintQueue()
  preset?.destroy()
  preset = undefined
  destroyPopover()
  clearAllSignals()
  hoverCard.stop()
  profileHeader.stop()
  userCells.stop()
  scanner?.stop()
  delete document.documentElement.dataset.attentionxPage
}

async function syncAugmentationFromStorage(
  disabledSites?: unknown,
): Promise<void> {
  const enabled =
    disabledSites === undefined
      ? await readAugmentationEnabled()
      : !isIdentityDisabledForHost(disabledSites)
  if (enabled) enablePageAugmentation()
  else disablePageAugmentation()
}

async function forwardIdentityBatch(
  batch: IdentityObservationBatch,
): Promise<void> {
  const changed = applyIdentityObservations(batch.observations)
  if (changed && document.documentElement) scanner?.schedule()
  if (changed) hoverCard.onIdentities()
  scheduleActiveAccountReport()
  // Profile UserDescription may have been visible before twitterId was known.
  profileBioObserver?.scan()

  await sendMessage<{ ingested: number }>({
    type: 'INGEST_X_IDENTITIES',
    version: BACKGROUND_API_VERSION,
    // Which posts are ads matters on this page only.
    observations: batch.observations.map(({ promoted: _ads, ...observation }) => observation),
  })
}

async function waitForDocumentElement(): Promise<HTMLElement> {
  if (document.documentElement) return document.documentElement

  await new Promise<void>((resolve) => {
    document.addEventListener('DOMContentLoaded', () => resolve(), {
      once: true,
    })
  })
  return document.documentElement
}

let accountChangeTimer: number | undefined
let trustChromeTimer: number | undefined
let trustChromeFull = false
let trustChromeRatings = false

/**
 * Merge trust-graph messages that arrive in the same turn.
 * How often those messages are sent is the Data Synchronization interval.
 */
const TRUST_CHROME_COALESCE_MS = 0

/**
 * The injected UI stays mounted. Visible verdicts are asked for again, and the
 * others are dropped, so the new active Nostr identity is reflected without
 * reloading the host page. The hide filter asks again on the next page.
 */
function redrawTrustChrome(): void {
  forgetOthers()
  trustStore.refreshSubscribed()
  redrawRatingChrome()
}

function redrawRatingChrome(): void {
  forgetOthers()
  ratingStore.refreshSubscribed()
  jsonFilterBridge?.resetResolutions()
}

/**
 * Live sync can store many events per second. Each one used to clear every
 * chip and query the worker again, which froze X's main thread.
 */
function scheduleTrustChrome(message?: unknown): void {
  if (isRatingsOnlyGraphUpdate(message)) trustChromeRatings = true
  else trustChromeFull = true
  if (trustChromeTimer !== undefined) return
  trustChromeTimer = window.setTimeout(() => {
    trustChromeTimer = undefined
    const full = trustChromeFull
    const ratings = trustChromeRatings
    trustChromeFull = false
    trustChromeRatings = false
    if (full) redrawTrustChrome()
    else if (ratings) redrawRatingChrome()
  }, TRUST_CHROME_COALESCE_MS)
}

function isPageTrustGraphUpdate(message: unknown): boolean {
  return (
    typeof message === 'object' &&
    message !== null &&
    'forPage' in message &&
    message.forPage === true
  )
}

function onActiveNostrAccountChanged(): void {
  if (!augmentationEnabled) return
  window.clearTimeout(accountChangeTimer)
  accountChangeTimer = window.setTimeout(() => {
    redrawTrustChrome()
  }, 50)
}

function refreshLocaleUi(): void {
  destroyPopover()
  for (const article of mountedArticles.keys()) repaint(article)
  profileHeader.sync()
  userCells.sync()
}

async function initializeUi(): Promise<void> {
  // Embedded English is available immediately; JSON may swap strings later.
  const localeReady = initContentI18n()
  void initContentAppMode().then(() => {
    void initContentOperatorKey()
  })

  await waitForDocumentElement()
  features = await readAugmentationFeatures()
  jsonFilterBridge?.pushConfig(features.trustFilters)
  scanner = new ArticleScanner({
    onScan,
    onVisibility,
    onRemoved: detach,
    onPageChange: () => {
      profileHeader.sync()
      userCells.sync()
    },
    onScanBatchEnd,
  })

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return
    if (changes.activeAccountId) onActiveNostrAccountChanged()
    if (changes.identityDisabledSites) {
      void syncAugmentationFromStorage(changes.identityDisabledSites.newValue)
    }
    const featureChange = changes[X_AUGMENTATION_FEATURES_KEY]
    if (featureChange) {
      const next = normalizeXAugmentationFeatures(featureChange.newValue)
      if (!featuresEqual(next, features)) applyFeatures(next)
    }
  })
  pageServices.push(watchXHostLanguage(refreshLocaleUi))
  chrome.runtime.onMessage.addListener((message: { type?: string }) => {
    if (message?.type === 'NOSTR_ACCOUNT_CHANGED') {
      onActiveNostrAccountChanged()
    }
    if (message?.type === 'X_IDENTITY_UPDATED') {
      // Only identity-link changes touch trust overlays. Me-profile chrome
      // / lastSeen pings must not clear the trust cache (chip spinner flash).
      const updated = message as XIdentityUpdatedMessage
      if (updated.identityLinkChanged === true) {
        redrawTrustChrome()
      }
    }
    if (message?.type === TRUST_GRAPH_UPDATED_MESSAGE) {
      // Popup hears every ingest. The page waits for the coalesced tab message.
      if (!isPageTrustGraphUpdate(message)) return
      scheduleTrustChrome(message)
    }
    if (message?.type === PANEL_POST_MESSAGE) {
      const { postId } = message as PanelPostMessage
      setSelectedPost(typeof postId === 'string' ? postId : undefined)
      preset?.paintSelection()
    }
    if (message?.type === APP_MODE_CHANGED_MESSAGE) {
      redrawTrustChrome()
    }
    if (message?.type === WOT_MAX_DEGREE_CHANGED_MESSAGE) {
      redrawTrustChrome()
    }
    if (message?.type === WOT_FOLLOW_TRUST_THRESHOLD_CHANGED_MESSAGE) {
      redrawTrustChrome()
    }
  })

  await syncAugmentationFromStorage()
  const pageCheck = startPageCheck({
    facts: pageFacts,
    report(result) {
      void sendMessage({
        type: 'REPORT_PAGE_CHECK',
        version: BACKGROUND_API_VERSION,
        result,
      }).catch(() => undefined)
    },
  })
  pageServices.push(() => pageCheck.stop())
  if (await localeReady) refreshLocaleUi()
  scheduleActiveAccountReport()
  const interval = window.setInterval(() => {
    if (extensionContextGone()) {
      window.clearInterval(interval)
      shutDown()
      return
    }
    scheduleActiveAccountReport()
  }, 4_000)
}

function pageFacts(): PageFacts | undefined {
  if (!augmentationEnabled || !preset) return undefined
  let withAuthor = 0
  for (const { profileTarget } of mountedArticles.values()) {
    if (profileTarget.twitterId) withAuthor += 1
  }
  return {
    posts: mountedArticles.size,
    withAuthor,
    ...preset.placedMarks(),
    linkedPosts: () => countLinkedPosts(document),
  }
}

/** The extension was updated, reloaded or removed while this tab stayed open. */
function extensionContextGone(): boolean {
  return !chrome.runtime?.id
}

/**
 * No request can be answered any more, so nothing may keep running on X's main
 * thread. The page keeps its posts: the hide filter is switched off.
 */
function shutDown(): void {
  window.clearTimeout(activeAccountTimer)
  window.clearTimeout(accountChangeTimer)
  window.clearTimeout(trustChromeTimer)
  jsonFilterBridge?.pushConfig(DEFAULT_TRUST_FILTERS)
  disablePageAugmentation()
  while (pageServices.length > 0) pageServices.pop()?.()
}

/** Stops for what `bootstrap` starts and keeps for the life of the page. */
const pageServices: Array<() => void> = []
let activeAccountTimer: number | undefined
let lastReportedAccountKey = ''
let handleMissingSince: number | undefined
/** X draws its menu within this time. */
const HANDLE_WAIT_MS = 3_000

function scheduleActiveAccountReport(): void {
  if (!augmentationEnabled) return
  window.clearTimeout(activeAccountTimer)
  activeAccountTimer = window.setTimeout(() => {
    void reportActiveAccount()
  }, 250)
}

async function reportActiveAccount(): Promise<void> {
  const twid = twitterIdFromTwidCookie()
  let account = resolveActiveAccount(identitiesByHandle)
  if (!account && twid && lastReportedAccountKey === '') {
    // A narrow page never shows the handle. The numeric ID is enough.
    handleMissingSince ??= Date.now()
    if (Date.now() - handleMissingSince >= HANDLE_WAIT_MS) {
      account = { handle: '', twitterId: twid, detectedAt: Date.now() }
    }
  }
  writeViewerDataset(document, twid)
  const { decision, nextKey } = decideActiveAccountReport({
    account: account ?? null,
    twid,
    lastReportedKey: lastReportedAccountKey,
  })
  if (decision.action === 'none') return
  lastReportedAccountKey = nextKey
  try {
    await sendMessage({
      type: 'REPORT_ACTIVE_X_ACCOUNT',
      version: BACKGROUND_API_VERSION,
      account: decision.action === 'logout' ? null : decision.account,
    })
  } catch (error) {
    if (decision.action !== 'logout') {
      console.info('Attention active account report failed', error)
    }
  }
}

/** Everything Attention does on X. Only after the user has agreed to it. */
function bootstrap(savedFeatures: Promise<unknown>): void {
  // Keep Graph / extension pages aware of X light vs dark chrome.
  pageServices.push(startXPageColorSchemeSync())
  pageServices.push(keepPageNotes(document))

  const identityBridge = startIdentityBridge({
    forwardBatch: forwardIdentityBatch,
    onForwardError(error) {
      console.info('Attention identity observation forwarding failed', error)
    },
  })
  profileBioObserver = startProfileBioObserver()
  for (const service of [
    identityBridge,
    startPostChromeBridge(),
    startBioCandidateBridge(),
    profileBioObserver,
  ]) {
    pageServices.push(() => service.stop())
  }
  setTrustStoreResolvedHook((descriptor, result) => {
    if (descriptor.subject.type !== 'i') return
    if (!descriptor.subject.value.startsWith('post:id:')) return
    if (result.resolution === 'none' && result.direct?.value !== 1 && result.direct?.value !== -1) {
      return
    }
    const postId = descriptor.subject.value.slice('post:id:'.length)
    onPostTrustResolved(postId)
  })
  setRatingStoreResolvedHook((descriptor, result) => {
    if (descriptor.subject.type !== 'i') return
    if (!descriptor.subject.value.startsWith('post:id:')) return
    if (result.claimCount === 0) return
    const postId = descriptor.subject.value.slice('post:id:'.length)
    onPostTrustResolved(postId)
  })
  jsonFilterBridge = startJsonTrustFilterBridge()
  writeViewerDataset(document, twitterIdFromTwidCookie())
  pageServices.push(() => jsonFilterBridge?.stop())
  // Push filters ASAP so page-world can rewrite the first HomeTimeline fetch.
  void savedFeatures.then((saved) => {
    const next = normalizeXAugmentationFeatures(saved)
    jsonFilterBridge?.pushConfig(next.trustFilters)
  })
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'ATTENTIONX_REACTIVATE') {
      void syncAugmentationFromStorage().then(() => {
        sendResponse({ ok: true, enabled: augmentationEnabled })
      })
      return true
    }
    if (message?.type === 'GET_ACTIVE_X_ACCOUNT') {
      try {
        const account = resolveActiveAccount(identitiesByHandle)
        const twitterId = twitterIdFromTwidCookie()
        sendResponse({
          account:
            account ??
            (twitterId ? { handle: '', twitterId, detectedAt: Date.now() } : null),
        })
      } catch {
        sendResponse({ account: null })
      }
      return
    }
    if (message?.type === 'READ_ACTIVE_X_BIO') {
      try {
        const savedOnly = message.savedBioOnly === true
        const bio = readXBioOf(message.handle, { savedOnly })
        sendResponse(
          bio === undefined ? { found: false } : { found: true, bio },
        )
      } catch {
        sendResponse({ found: false })
      }
      return
    }
    if (message?.type === 'OPEN_X_PROFILE_EDIT') {
      try {
        sendResponse({ status: openProfileEditDialog() })
      } catch {
        sendResponse({ status: 'not-found' })
      }
      return
    }
    return
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    // "Delete all" also takes the user's yes back. After a new one the page starts over.
    if (area !== 'local' || !changes[DATA_CONSENT_KEY]) return
    if (isDataConsent(changes[DATA_CONSENT_KEY].newValue)) {
      if (!readConsentDataset(document)) location.reload()
      return
    }
    clearConsentDataset(document)
    shutDown()
  })
  // Last: the bridges above must be there for what the page script reads.
  writeConsentDataset(document)
  void initializeUi()
}

if (typeof window !== 'undefined' && typeof chrome !== 'undefined') {
  // The page script asks for this port only while the page loads.
  ensurePageWorldContentPort()
  // Asked for together with the user's yes, not after it. X's first page is filtered
  // when it arrives: one more wait, and it can be there before the hide settings.
  const savedFeatures = chrome.storage.local
    .get(X_AUGMENTATION_FEATURES_KEY)
    .then((data) => data[X_AUGMENTATION_FEATURES_KEY], () => undefined)
  onDataConsent(() => bootstrap(savedFeatures))
}
