import { TONE_COLORS } from './trust-score-format'

/** The text colors of X, light and dark. X's own theme can differ from the system's. */
export const X_TEXT = 'light-dark(#0f1419, #e7e9ea)'
const X_MUTED = 'light-dark(rgb(83, 100, 113), rgb(113, 118, 123))'

/** A tone, darker on light and lighter on dark, so small text stays readable. */
export const trustPillColor = (tone: keyof typeof TONE_COLORS): string =>
  `color-mix(in srgb, ${TONE_COLORS[tone]} ${tone === 'misleading' ? 75 : 70}%, ${X_TEXT})`

/**
 * The look of `TrustPill` for the parts that live inside X's page, where the styles of
 * the extension do not reach. Size and margin belong to the place that uses it.
 */
export function trustPillStyle(): string {
  return `
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    border: 1px solid color-mix(in srgb, currentColor 45%, transparent);
    border-radius: 999px;
    background: transparent;
    color: ${X_MUTED};
    font-weight: 600;
    letter-spacing: normal;
    white-space: nowrap;
    text-decoration: none;
    opacity: 1;
  `
}

/** `selector` for each tone, such as `tone => \`.pill.tone-\${tone}\``. */
export function trustPillTones(selector: (tone: string) => string): string {
  return (Object.keys(TONE_COLORS) as (keyof typeof TONE_COLORS)[])
    .map(
      (tone) =>
        `${selector(tone)} { color: ${trustPillColor(tone)}; border-color: currentColor; }`,
    )
    .join('\n')
}
