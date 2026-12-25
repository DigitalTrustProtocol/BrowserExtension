/**
 * Sideways bind depth for every local walk (`bindings.expand.sideways`).
 *
 * `1`: a signer bound through an avatar in this degree may bind one more
 * avatar in the same degree, and an avatar the walk met unbound waits until a
 * later claim names it. `0` binds only from claims recorded when a degree
 * opens. See docs/binding-resolution.md § In the walk. Cost is the same: a
 * claim wakes the avatar it names, nothing rescans.
 */
export const WOT_BINDING_SIDEWAYS_DEFAULT = 1
