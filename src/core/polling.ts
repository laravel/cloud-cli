/**
 * Two clocks, not one, so each can be the right size: a clock showing whole seconds ticks once a
 * second, and a deployment's or a command's status does not move faster than a few seconds. Views
 * redraw at the spinner's 80ms regardless — these are only how often what they draw changes.
 */
export const TICK_MS = 1000
export const STATUS_POLL_MS = 3000

/** A queued deployment waits on provisioning, which takes minutes, not seconds. */
export const QUEUED_POLL_MS = 5000
