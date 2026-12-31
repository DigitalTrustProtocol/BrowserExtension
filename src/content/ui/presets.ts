import { t } from '../i18n'
import type { XAugmentationFeatures } from '../../shared/x-augmentation'
import {
  detailScoreEnabled,
  detailScoreParts,
} from '../../shared/x-augmentation'
import {
  ensureAuthorNameMetaMount,
  findAuthorNameRow,
  actionStarBeforeBookmark,
  placePostActionStar,
} from '../scanner'
import { trustWarningText } from '../../shared/trust-score-format'
import { openSidePanel, postPanelChrome } from '../open-side-panel'
import { hasLock } from '../post-chrome-bridge'
import { trustDescriptor } from '../trust-helpers'
import type { RatingSummary } from '../rating-summary'
import { formatRatingScore } from '../rating-summary'
import type { TrustSummary } from '../trust-summary'
import { chipToneForSummary } from '../trust-summary'
import type { ArticleTargets } from '../types'
import {
  clearArticlePostSelection,
  createGutterControl,
  ensureArticleOverlay,
  paintPostSelection,
  setSelectedPost,
  type GutterControl,
} from './article-overlay'
import { createTrustChip, type TrustChip } from './chip'
import { createRatingStar, type RatingStar } from './star'
import { readPostHeadline } from './card-title'
import { cloneAuthorVerifiedBadge } from './verified-badge'
import {
  clearArticleSignals,
  authorChipLabel,
  formatTrustScore,
  readDisplayName,
  setAuthorTone,
  setPostTone,
} from './signals'
import { createTrustScoreLabel, type TrustScoreLabel } from './score'
import { attachRatingCard } from './rating-card'
import type { RestCard } from './rest-card'
import { attachScoreCard } from './score-card'
import { openAuthorTrustOrPanel, openPostRatingOrPanel } from './operator-gate'

export {
  anyTrustFilterActive,
  anyXAugmentationFeature,
  DEFAULT_TRUST_FILTERS,
  DEFAULT_X_AUGMENTATION_FEATURES,
  detailScoreEnabled,
  detailScoreParts,
  needsArticleTrustScan,
  normalizeTrustFilters,
  normalizeXAugmentationFeatures,
  TRUST_FILTER_RESOLUTIONS,
  X_AUGMENTATION_FEATURE_KEYS,
  X_AUGMENTATION_FEATURES_KEY,
  X_AUGMENTATION_OPTION_KEYS,
  X_AUGMENTATION_PANEL_KEYS,
  type TrustFilterResolution,
  type TrustFilters,
  type XAugmentationFeatureKey,
  type XAugmentationFeatures,
  type XAugmentationOptionKey,
  type XAugmentationPanelKey,
} from '../../shared/x-augmentation'

export interface PresetSummaries {
  author?: TrustSummary
  post?: RatingSummary
  authorLoading?: boolean
  postLoading?: boolean
  /** Pruned post being reloaded from relays; spinner reads "rebuilding". */
  postRebuilding?: boolean
}

/** Feature-driven article augmenter: mount / update / unmount. */
export interface ArticlePreset {
  readonly features: XAugmentationFeatures
  mount(article: HTMLElement, targets: ArticleTargets): void
  update(
    article: HTMLElement,
    targets: ArticleTargets,
    summaries: PresetSummaries,
  ): void
  unmount(article: HTMLElement): void
  /** After `setSelectedPost`. */
  paintSelection(): void
  /** How many pills and stars should be in the page, and how many are. */
  placedMarks(): Record<'pills' | 'stars', { wanted: number; placed: number }>
  destroy(): void
}

interface ArticleState {
  overlay?: HTMLElement
  gutter?: GutterControl
  authorMetaMount?: HTMLElement
  authorChip?: TrustChip
  authorScore?: TrustScoreLabel
  scoreCard?: RestCard
  postStar?: RatingStar
  ratingCard?: RestCard
  targets: ArticleTargets
}

function openAuthorPath(targets: ArticleTargets): void {
  const descriptor = trustDescriptor(targets.profileTarget)
  if (!descriptor) return
  void openSidePanel({
    subject: descriptor.subject,
    context: descriptor.context,
  }).catch(() => {
    // Compact score stays quiet; Notes / rating popover surface failures.
  })
}

function openCard(
  article: HTMLElement,
  targets: ArticleTargets,
): void {
  const nameRow = findAuthorNameRow(article)
  const displayName = readDisplayName(nameRow ?? article)
  const verifiedBadge = cloneAuthorVerifiedBadge(article)
  openAuthorTrustOrPanel({
    target: targets.profileTarget,
    variant: 'author',
    ...(displayName ? { title: displayName } : {}),
    ...(verifiedBadge ? { verifiedBadge } : {}),
  })
}

function openRating(
  article: HTMLElement,
  targets: ArticleTargets,
  anchor: HTMLElement,
  onCommitted?: () => void,
): void {
  if (!targets.postTarget) return
  const nameRow = findAuthorNameRow(article)
  const displayName = readDisplayName(nameRow ?? article)
  const title = readPostHeadline(article, targets.postTarget.id)
  openPostRatingOrPanel({
    target: targets.postTarget,
    anchor,
    locked: hasLock(article),
    ...(title ? { title } : displayName ? { title: displayName } : {}),
    ...(onCommitted ? { onCommitted } : {}),
  })
}

function openPostPath(article: HTMLElement, targets: ArticleTargets): void {
  if (!targets.postTarget) return
  const descriptor = trustDescriptor(targets.postTarget)
  if (!descriptor) return
  const chrome = postPanelChrome(
    targets.postTarget,
    readPostHeadline(article, targets.postTarget.id),
    hasLock(article),
  )
  void openSidePanel({
    subject: descriptor.subject,
    context: descriptor.context,
    ...(chrome ? { postChrome: chrome } : {}),
  }).catch(() => {
    // Gutter stays quiet; rating popover surfaces panel failures.
  })
}

export function createPreset(features: XAugmentationFeatures): ArticlePreset {
  const states = new Map<HTMLElement, ArticleState>()
  const scoreParts = detailScoreParts(features)
  const showAuthorDetail = detailScoreEnabled(features)

  function tearDown(article: HTMLElement): void {
    const state = states.get(article)
    if (!state) return
    state.gutter?.destroy()
    state.authorChip?.destroy()
    state.scoreCard?.destroy()
    state.authorScore?.destroy()
    state.authorMetaMount?.remove()
    state.ratingCard?.destroy()
    state.postStar?.destroy()
    state.overlay?.remove()
    clearArticlePostSelection(article)
    states.delete(article)
    clearArticleSignals(article)
  }

  function paintSelection(): void {
    for (const [article, state] of states) {
      state.gutter?.setSelected(paintPostSelection(article, state.targets.postTarget?.id))
    }
  }

  /** The mark is there at once. The panel tells later when it shows something else. */
  function openPost(article: HTMLElement, targets: ArticleTargets): void {
    openPostPath(article, targets)
    setSelectedPost(targets.postTarget?.id)
    paintSelection()
  }

  return {
    features,

    placedMarks() {
      const pills = { wanted: 0, placed: 0 }
      const stars = { wanted: 0, placed: 0 }
      for (const state of states.values()) {
        if (showAuthorDetail || features.chip) {
          pills.wanted += 1
          if (state.authorMetaMount?.isConnected) pills.placed += 1
        }
        if (state.postStar) {
          stars.wanted += 1
          if (state.postStar.host.isConnected) stars.placed += 1
        }
      }
      return { pills, stars }
    },

    mount(article, targets) {
      const existing = states.get(article)
      if (existing) {
        existing.targets = targets
        // Visibility re-entries land here. Repair-only: re-place mounts X
        // churned out of the DOM. When everything is intact, do nothing —
        // no name-row query, no computed-style read, no layout pass, and no
        // paint. The star check is two attribute reads on the next sibling.
        const needsMeta = showAuthorDetail || features.chip
        const metaGone =
          needsMeta && !existing.authorMetaMount?.isConnected
        const overlayGone = Boolean(
          existing.overlay && !article.contains(existing.overlay),
        )
        const starHost = existing.postStar?.host
        const starNeedsPlace = Boolean(
          features.star &&
            starHost &&
            (!starHost.isConnected || !actionStarBeforeBookmark(starHost)),
        )
        if (!metaGone && !overlayGone && !starNeedsPlace) return
        if (metaGone) {
          const metaMount = ensureAuthorNameMetaMount(article)
          if (metaMount) {
            if (existing.authorScore) metaMount.append(existing.authorScore.host)
            if (existing.authorChip) metaMount.append(existing.authorChip.host)
            existing.authorMetaMount = metaMount
          }
        }
        if (existing.overlay && !article.contains(existing.overlay)) {
          article.append(existing.overlay)
        }
        if (starNeedsPlace && existing.postStar) {
          placePostActionStar(article, existing.postStar.host)
        }
        return
      }
      const state: ArticleState = { targets }
      states.set(article, state)

      const overlay = ensureArticleOverlay(article)
      state.overlay = overlay
      state.gutter = createGutterControl({
        onClick: () => {
          openPost(article, state.targets)
        },
      })
      overlay.append(state.gutter.host)

      // UserAuthor only: last on the tweet User-Name row after handle / time.
      // Do not use UserRail/UserHero display-name placement here. Overlay
      // hosts gutter + star so X's name row keeps native alignment.
      const needsAuthorHeadline = showAuthorDetail || features.chip
      if (needsAuthorHeadline) {
        const metaMount = ensureAuthorNameMetaMount(article)
        if (metaMount) {
          state.authorMetaMount = metaMount
          if (showAuthorDetail) {
            state.authorScore = createTrustScoreLabel({
              compact: true,
              hoverCard: true,
            })
            const scoreCard = attachScoreCard(state.authorScore.host, {
              target: () => state.targets.profileTarget,
              onTrust: () => openCard(article, state.targets),
            })
            state.scoreCard = scoreCard
            state.authorScore.setOnOpenPath(() => {
              scoreCard.close()
              openAuthorPath(state.targets)
            })
            metaMount.append(state.authorScore.host)
          }
          if (features.chip) {
            state.authorChip = createTrustChip({
              title: t('content.card.authorChipTitle'),
              role: 'author',
              variant: 'inline',
              compact: true,
              onClick: () => openCard(article, state.targets),
            })
            metaMount.append(state.authorChip.host)
          }
        }
      }

      if (features.star && targets.postTarget) {
        state.postStar = createRatingStar({
          title: t('content.rating.starTitle'),
          hoverCard: true,
          onClick: (anchor) => {
            state.ratingCard?.close()
            openRating(article, state.targets, anchor, () => {
              state.postStar?.flashConfirm()
            })
          },
          onScoreClick: () => {
            state.ratingCard?.close()
            openPost(article, state.targets)
          },
        })
        // On the host, not on the star itself: that is the anchor of the window to rate,
        // which stays open when the pointer leaves.
        state.ratingCard = attachRatingCard(state.postStar.host, {
          target: () => state.targets.postTarget,
          onOpenPanel: () => openPost(article, state.targets),
        })
        placePostActionStar(article, state.postStar.host)
      }
    },

    update(article, targets, summaries) {
      const state = states.get(article)
      if (!state) return
      state.targets = targets

      if (showAuthorDetail || features.chip) {
        const metaMount = ensureAuthorNameMetaMount(article)
        if (metaMount && metaMount !== state.authorMetaMount) {
          if (state.authorScore) metaMount.append(state.authorScore.host)
          if (state.authorChip) metaMount.append(state.authorChip.host)
          state.authorMetaMount?.remove()
          state.authorMetaMount = metaMount
        }
      }

      if (features.ambient) {
        // While trust is still loading, keep the last ambient tone — do not
        // flash/clear to neutral on every scan/repaint gap.
        if (summaries.author) {
          setAuthorTone(article, summaries.author.tone)
        } else if (!summaries.authorLoading) {
          setAuthorTone(article, 'neutral')
        }
        if (summaries.post) {
          setPostTone(article, summaries.post.tone)
          state.gutter?.setTone(summaries.post.tone)
        } else if (!summaries.postLoading) {
          setPostTone(article, 'neutral')
          state.gutter?.setTone('neutral')
        }
      } else {
        clearArticleSignals(article)
        state.gutter?.setTone('neutral')
      }

      state.gutter?.setSelected(paintPostSelection(article, targets.postTarget?.id))

      if (features.chip) {
        const authorChipTone = summaries.author
          ? chipToneForSummary(summaries.author)
          : 'neutral'
        state.authorChip?.setLoading(Boolean(summaries.authorLoading))
        state.authorChip?.setTone(authorChipTone)
        state.authorChip?.setWarning(
          summaries.author ? trustWarningText(summaries.author, t) : undefined,
        )
        state.authorChip?.setLabel(
          authorChipLabel(summaries.author, scoreParts),
        )
      }

      if (features.star) {
        state.postStar?.setLoading(
          Boolean(summaries.postLoading),
          summaries.postRebuilding ? t('content.card.postRebuilding') : undefined,
        )
        const ratingLabel =
          summaries.post && summaries.post.averageScore !== null
            ? t('content.rating.starScored', {
                score: formatRatingScore(summaries.post) ?? '',
              })
            : t('content.rating.starTitle')
        state.postStar?.setLabel(ratingLabel)
        state.postStar?.setScore(summaries.post?.averageScore ?? null)
        state.postStar?.setTone(summaries.post?.tone ?? 'neutral')
      }

      if (showAuthorDetail) {
        if (summaries.author) {
          state.authorScore?.set(
            formatTrustScore(summaries.author, scoreParts),
            summaries.author.tone,
          )
        } else if (!summaries.authorLoading) {
          state.authorScore?.set(undefined, 'neutral')
        }
      }

      if (state.overlay && !article.contains(state.overlay)) {
        article.append(state.overlay)
      }
      if (
        state.postStar &&
        (!state.postStar.host.isConnected ||
          !actionStarBeforeBookmark(state.postStar.host))
      ) {
        placePostActionStar(article, state.postStar.host)
      }
    },

    unmount(article) {
      tearDown(article)
    },

    paintSelection,

    destroy() {
      for (const article of [...states.keys()]) tearDown(article)
    },
  }
}
