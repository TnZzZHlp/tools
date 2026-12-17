export interface DeviceCheckEnv {
  userAgent?: string
  userAgentDataMobile?: boolean
  isCoarseNarrowViewport?: boolean
}

const MOBILE_UA_PATTERN =
  /Android.*Mobile|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Windows Phone|HarmonyOS.*Mobile|\bMobile\b/i

export function isMobileDevice(env?: DeviceCheckEnv): boolean {
  if (typeof env?.userAgentDataMobile === 'boolean') {
    if (env.userAgentDataMobile) return true
  } else if (typeof navigator !== 'undefined') {
    const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } }
    if (nav.userAgentData?.mobile === true) return true
  }

  const ua =
    env?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  if (ua && MOBILE_UA_PATTERN.test(ua)) {
    return true
  }

  if (typeof env?.isCoarseNarrowViewport === 'boolean') {
    return env.isCoarseNarrowViewport
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(max-width: 767px) and (pointer: coarse)').matches
  }

  return false
}
