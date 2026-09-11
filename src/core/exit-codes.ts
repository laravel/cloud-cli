/**
 * Exit codes. 0/1/2 match what the PHP CLI returns today; the rest are additions that let a
 * caller distinguish failure kinds without parsing the message, per AI_CLI_DESIGN_PRINCIPLES §8.
 */
export const EXIT_CODES = {
  success: 0,
  failure: 1,
  usage: 2,
  authRequired: 4,
  validation: 5,
  interrupted: 130,
} as const

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES]
