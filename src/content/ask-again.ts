const MAX_TRIES = 5
const PAUSE_MS = 1_000

/**
 * Asks again when the background worker gave no answer at all, for example because it
 * was just starting. Otherwise the posts on screen would stay without marks until
 * something else asks about the same person. The pauses get longer, and it gives up.
 */
export class AskAgain {
  readonly #ask: () => void
  #timer: ReturnType<typeof setTimeout> | undefined
  #tries = 0

  constructor(ask: () => void) {
    this.#ask = ask
  }

  failed(): void {
    // Without an id the extension was updated or removed. Nobody will answer.
    if (!chrome.runtime?.id) return
    if (this.#timer !== undefined || this.#tries >= MAX_TRIES) return
    this.#tries += 1
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      this.#ask()
    }, PAUSE_MS * this.#tries)
  }

  answered(): void {
    this.#tries = 0
  }
}
