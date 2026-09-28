import { isSensitiveKey, maskSensitiveKeys } from '@laravel/nib/contract'

/** A connection's URL carries its password, so Cloud masks URLs on top of nib's secret names. */
const isConnectionSecret = (key: string): boolean => isSensitiveKey(key) || /url|uri/i.test(key)

/** A cache's or database cluster's connection details, masked by key and recursively. */
export const maskConnection = <T>(connection: T, reveal: boolean): T =>
  maskSensitiveKeys(connection, reveal, isConnectionSecret)
