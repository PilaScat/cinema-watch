const ADS_MINUTES = 35;
const UNKNOWN_LENGTH_MINUTES = 3 * 60;

export function showMinutes(durationMinutes: number | null): number {
  return durationMinutes === null || durationMinutes <= 0 ? UNKNOWN_LENGTH_MINUTES : durationMinutes + ADS_MINUTES;
}
