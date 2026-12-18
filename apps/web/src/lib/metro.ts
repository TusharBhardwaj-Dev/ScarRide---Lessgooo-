import type { PackStations, StationGuide } from '@scarride/config';

/** Station guide as the API sends it: without the stop ids used to match trips. */
export type GuideStation = Omit<StationGuide, 'platforms'>;
export interface GuideRegion extends Pick<PackStations, 'source' | 'attribution' | 'feedDate'> {
  id: string;
  name: { en: string; hi: string };
  stations: GuideStation[];
}
