import { applyPageColorScheme } from './theme'

const POPOVER_STYLE = `
  :host {
    color-scheme: inherit;
  }
  .shell {
    position: fixed;
    display: none;
    pointer-events: auto;
    max-width: 340px;
    filter: drop-shadow(0 8px 24px rgba(0, 0, 0, .28));
  }
`

const MARGIN = 8

let host: HTMLElement | undefined
let shell: HTMLElement | undefined
let panel: HTMLElement | undefined
let teardown: (() => void) | undefined
let currentAnchor: HTMLElement | undefined
/** See `pinPopover`. */
let pinned = false
let outsideCloseTimer: ReturnType<typeof setTimeout> | undefined

/**
 * X has single-letter shortcuts on the page (L likes, R replies). Keys typed in
 * our own fields must not reach them. Our window listeners run before this.
 */
export function keepKeysInside(element: HTMLElement): void {
  for (const type of ['keydown', 'keypress', 'keyup']) {
    element.addEventListener(type, (event) => event.stopPropagation())
  }
}

function ensureHost(): void {
  if (host?.isConnected && shell && panel) {
    applyPageColorScheme(host)
    return
  }
  host = document.createElement('div')
  host.dataset.attentionxPopover = 'true'
  // Avoid `all: initial` — it forces color-scheme: initial (light) and fights X dark mode.
  host.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:2147483646;display:block;margin:0;padding:0;border:0;background:transparent;'
  applyPageColorScheme(host)
  keepKeysInside(host)
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `
    <style>${POPOVER_STYLE}</style>
    <div class="shell"><div class="panel"></div></div>
  `
  shell = root.querySelector('.shell') as HTMLElement
  panel = root.querySelector('.panel') as HTMLElement
  document.documentElement.append(host)
}

function place(anchor: HTMLElement): void {
  if (!shell) return
  const rect = anchor.getBoundingClientRect()
  shell.style.display = 'block'
  shell.style.left = `${Math.max(MARGIN, rect.left)}px`
  shell.style.top = `${rect.bottom + MARGIN}px`

  requestAnimationFrame(() => {
    if (!shell) return
    const box = shell.getBoundingClientRect()
    if (box.right > window.innerWidth - MARGIN) {
      shell.style.left = `${Math.max(MARGIN, window.innerWidth - box.width - MARGIN)}px`
    }
    if (box.bottom > window.innerHeight - MARGIN) {
      shell.style.top = `${Math.max(MARGIN, rect.top - box.height - MARGIN)}px`
    }
  })
}

/**
 * More came into the popover after it opened. It grows downwards, and one that stands
 * above its anchor must not cover it.
 */
export function popoverGrew(): void {
  if (!shell || !currentAnchor) return
  const rect = currentAnchor.getBoundingClientRect()
  const { height } = shell.getBoundingClientRect()
  const below = rect.bottom + MARGIN
  shell.style.top = `${
    below + height <= window.innerHeight - MARGIN
      ? below
      : Math.max(MARGIN, rect.top - height - MARGIN)
  }px`
}

/** A smaller window must not leave the popover outside. */
function moveInside(): void {
  if (!shell) return
  const box = shell.getBoundingClientRect()
  if (box.right > window.innerWidth - MARGIN) {
    shell.style.left = `${Math.max(MARGIN, window.innerWidth - box.width - MARGIN)}px`
  }
  if (box.bottom > window.innerHeight - MARGIN) {
    shell.style.top = `${Math.max(MARGIN, window.innerHeight - box.height - MARGIN)}px`
  }
}

/**
 * The user goes on in the panel and comes back to this popover. It stays until a click
 * elsewhere on the page or Escape: also when the pointer leaves it, and when the panel
 * makes the page narrower.
 */
export function pinPopover(): void {
  pinned = currentAnchor !== undefined
}

export function isPopoverPinned(): boolean {
  return pinned
}

/**
 * Opens the single shared popover anchored to `anchorEl`. `mount` may return a
 * cleanup function that runs when the popover closes. While `keepOpen` says so,
 * scrolling and resizing do not close it, and it keeps its place on the screen.
 */
export function openPopover(
  anchorEl: HTMLElement,
  mount: (container: HTMLElement) => void | (() => void),
  keepOpen: () => boolean = () => false,
): void {
  if (currentAnchor === anchorEl && teardown) {
    closePopover()
    return
  }
  closePopover()
  ensureHost()
  if (!panel || !host) return
  applyPageColorScheme(host)

  const cleanup = mount(panel)
  currentAnchor = anchorEl
  place(anchorEl)
  // With the focus left on the post, the next letter is a shortcut of X.
  panel.querySelector('textarea')?.focus({ preventScroll: true })

  const onPointerDown = (event: Event) => {
    const path = event.composedPath()
    if (shell && path.includes(shell)) return
    if (path.includes(anchorEl)) return
    closePopover()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closePopover()
  }
  const onScroll = () => {
    if (!pinned && !keepOpen()) closePopover()
  }
  const onResize = () => {
    if (pinned && anchorEl.isConnected) place(anchorEl)
    else if (pinned || keepOpen()) moveInside()
    else closePopover()
  }

  // Defer outside-close so the opening gesture cannot immediately dismiss.
  outsideCloseTimer = setTimeout(() => {
    outsideCloseTimer = undefined
    window.addEventListener('pointerdown', onPointerDown, true)
  }, 0)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onResize)

  teardown = () => {
    if (outsideCloseTimer !== undefined) {
      clearTimeout(outsideCloseTimer)
      outsideCloseTimer = undefined
    }
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', onResize)
    if (typeof cleanup === 'function') cleanup()
  }
}

/** The element the open popover belongs to, if one is open. */
export function popoverAnchor(): HTMLElement | undefined {
  return currentAnchor
}

export function closePopover(): void {
  teardown?.()
  teardown = undefined
  currentAnchor = undefined
  pinned = false
  panel?.replaceChildren()
  if (shell) shell.style.display = 'none'
}

export function destroyPopover(): void {
  closePopover()
  host?.remove()
  host = undefined
  shell = undefined
  panel = undefined
}
