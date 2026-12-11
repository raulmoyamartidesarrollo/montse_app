import type {
  GetAdminHomeV2Response,
} from '../types/adminHome';

interface AdminHomeCacheEntry {
  uid: string;
  data: GetAdminHomeV2Response;
}

let entry: AdminHomeCacheEntry | null = null;

let generation = 0;

export function getAdminHomeCacheGeneration(): number {

  return generation;
}

export function readAdminHomeCache(
  uid: string,
  dateISO: string
): GetAdminHomeV2Response | null {

  if (
    !entry ||
    entry.uid !== uid ||
    entry.data.dateISO !== dateISO
  ) {
    return null;
  }

  return entry.data;
}

export function writeAdminHomeCache(
  uid: string,
  data: GetAdminHomeV2Response,
  requestGeneration = generation
): boolean {

  if (requestGeneration !== generation) {
    return false;
  }

  entry = {
    uid,
    data,
  };

  return true;
}

export function clearAdminHomeCache(): void {

  entry = null;

  generation += 1;
}
