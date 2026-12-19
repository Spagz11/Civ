/**
 * Game calendar. One day lasts 10 real minutes at 1x speed.
 * 5 days per month, 3 months per season, 4 seasons per year.
 */
export const DAY_SECONDS = 600;
export const DAYS_PER_MONTH = 5;
export const MONTHS_PER_SEASON = 3;
export const SEASONS_PER_YEAR = 4;
export const DAYS_PER_SEASON = DAYS_PER_MONTH * MONTHS_PER_SEASON;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS_PER_YEAR;

export enum Season {
  Spring = 0,
  Summer = 1,
  Autumn = 2,
  Winter = 3,
}
export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export const SPEEDS = [0, 1, 2, 3, 5, 10] as const;

/** Sunrise and sunset as fractions of a day; daylight is 60% of it. */
export const SUNRISE = 0.2;
export const SUNSET = 0.8;

export interface CalendarDate {
  year: number; // from 1
  season: Season;
  month: number; // 1..12 within the year
  monthOfSeason: number; // 1..3
  dayOfMonth: number; // 1..5
  dayOfYear: number; // 0..59
  timeOfDay: number; // 0..1
  totalDays: number;
}

export class GameClock {
  /** Game time in seconds, as if always played at 1x. */
  seconds: number;
  speed = 1;
  private lastNonZeroSpeed = 1;

  constructor(startSeconds = DAY_SECONDS * 0.3) {
    this.seconds = startSeconds;
  }

  /** Advances by real elapsed seconds; returns how many game seconds passed. */
  advance(realDt: number): number {
    const dt = realDt * this.speed;
    this.seconds += dt;
    return dt;
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    if (speed > 0) this.lastNonZeroSpeed = speed;
  }

  togglePause(): void {
    this.setSpeed(this.speed === 0 ? this.lastNonZeroSpeed : 0);
  }

  get date(): CalendarDate {
    const totalDays = Math.floor(this.seconds / DAY_SECONDS);
    const timeOfDay = (this.seconds % DAY_SECONDS) / DAY_SECONDS;
    const dayOfYear = totalDays % DAYS_PER_YEAR;
    const year = Math.floor(totalDays / DAYS_PER_YEAR) + 1;
    const season = Math.floor(dayOfYear / DAYS_PER_SEASON) as Season;
    const monthIndex = Math.floor(dayOfYear / DAYS_PER_MONTH);
    return {
      year,
      season,
      month: monthIndex + 1,
      monthOfSeason: (monthIndex % MONTHS_PER_SEASON) + 1,
      dayOfMonth: (dayOfYear % DAYS_PER_MONTH) + 1,
      dayOfYear,
      timeOfDay,
      totalDays,
    };
  }
}

/** Clock text such as "07:30" for a fraction of a day. */
export function formatTimeOfDay(t: number): string {
  const minutes = Math.floor(t * 24 * 60);
  const h = Math.floor(minutes / 60);
  const m = Math.floor((minutes % 60) / 10) * 10;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
