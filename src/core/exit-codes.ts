export const EXIT_CODES = {
  success: 0,
  failure: 1,
  usage: 2,
  authRequired: 4,
  validation: 5,
  interrupted: 130,
} as const

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES]
