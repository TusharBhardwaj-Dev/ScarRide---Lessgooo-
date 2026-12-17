import type { MapProfile } from '@scarride/geo-core';

export type SkipReason =
  | 'switched-off' // admin kill switch or flags
  | 'not-configured' // no key / no region pack
  | 'budget' // monthly cap reached or not set
  | 'outage' // circuit breaker open
  | 'failed-here'; // the browser reported it failing in this session

export interface ProfileStatus {
  profile: MapProfile;
  enabled: boolean;
  configured: boolean;
  budgetAvailable: boolean;
  breakerAllows: boolean;
}

export interface Selection {
  profile: MapProfile | null;
  skipped: { profile: MapProfile; reason: SkipReason }[];
  /**
   * True when a preferred profile was passed over because it failed or was
   * switched off, so the user sees "Using alternate map". Profiles that are
   * simply not configured do not trigger the notice.
   */
  alternate: boolean;
}

export function selectProfile(
  order: readonly MapProfile[],
  status: (p: MapProfile) => ProfileStatus,
  exclude: readonly MapProfile[] = [],
): Selection {
  const skipped: Selection['skipped'] = [];
  for (const profile of order) {
    const s = status(profile);
    let reason: SkipReason | null = null;
    if (exclude.includes(profile)) reason = 'failed-here';
    else if (!s.configured) reason = 'not-configured';
    else if (!s.enabled) reason = 'switched-off';
    else if (!s.budgetAvailable) reason = 'budget';
    else if (!s.breakerAllows) reason = 'outage';
    if (reason === null) {
      return { profile, skipped, alternate: skipped.some((x) => x.reason !== 'not-configured') };
    }
    skipped.push({ profile, reason });
  }
  return { profile: null, skipped, alternate: skipped.some((x) => x.reason !== 'not-configured') };
}
