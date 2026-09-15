export const EXIT_CODES = {
  success: 0,
  failure: 1,
  usage: 2,
  authRequired: 4,
  validation: 5,
  /** The shell's code for a command that does not exist, which is what a typo is. */
  notFound: 127,
  interrupted: 130,
} as const

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES]
