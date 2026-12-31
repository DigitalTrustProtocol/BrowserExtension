/**
 * The score card: what the trust text on a post means, and what people wrote about
 * the author. Opens on hover over that text. Same score board as in X's user card.
 */

import { loadOthers } from '../others'
import { trustDescriptor } from '../trust-helpers'
import type { Target } from '../types'
import { createTrustStrip, trustStripCss } from './hovercard'
import { attachRestCard, type RestCard } from './rest-card'

export function attachScoreCard(
  anchor: HTMLElement,
  options: { target: () => Target; onTrust: () => void },
): RestCard {
  return attachRestCard(anchor, {
    prepare() {
      const descriptor = trustDescriptor(options.target())
      if (descriptor) void loadOthers(descriptor)
    },
    mount(container, close) {
      const style = document.createElement('style')
      style.textContent = trustStripCss()
      const strip = createTrustStrip(
        options.target(),
        () => {
          close()
          options.onTrust()
        },
        { says: true },
      )
      strip.host.style.cssText = 'margin:0;width:300px;color:CanvasText;'
      container.append(style, strip.host)
      return () => strip.destroy()
    },
  })
}
