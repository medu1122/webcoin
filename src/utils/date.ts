import moment from 'moment';

/**
 * Convert Unix timestamp (seconds) to UTC Date
 */
export function unixToDate(unix: number): Date {
  return new Date(unix * 1000);
}

/**
 * Convert Date to Unix timestamp (seconds)
 */
export function dateToUnix(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

/**
 * Get current UTC date
 */
export function nowUTC(): Date {
  return new Date();
}

/**
 * Get UTC date string in ISO format
 */
export function toUTCString(date: Date): string {
  return date.toISOString();
}

/**
 * Parse ISO string to Date
 */
export function fromUTCString(isoString: string): Date {
  return new Date(isoString);
}

/**
 * Get start of day in UTC
 */
export function startOfDay(date: Date): Date {
  return moment.utc(date).startOf('day').toDate();
}

/**
 * Get start of hour in UTC
 */
export function startOfHour(date: Date): Date {
  return moment.utc(date).startOf('hour').toDate();
}

/**
 * Get start of minute in UTC
 */
export function startOfMinute(date: Date): Date {
  return moment.utc(date).startOf('minute').toDate();
}

/**
 * Add days to date
 */
export function addDays(date: Date, days: number): Date {
  return moment.utc(date).add(days, 'days').toDate();
}

/**
 * Add hours to date
 */
export function addHours(date: Date, hours: number): Date {
  return moment.utc(date).add(hours, 'hours').toDate();
}

/**
 * Add months to date
 */
export function addMonths(date: Date, months: number): Date {
  return moment.utc(date).add(months, 'months').toDate();
}

/**
 * Add years to date
 */
export function addYears(date: Date, years: number): Date {
  return moment.utc(date).add(years, 'years').toDate();
}

/**
 * Subtract days from date
 */
export function subtractDays(date: Date, days: number): Date {
  return moment.utc(date).subtract(days, 'days').toDate();
}

/**
 * Subtract months from date
 */
export function subtractMonths(date: Date, months: number): Date {
  return moment.utc(date).subtract(months, 'months').toDate();
}

/**
 * Subtract minutes from date
 */
export function subtractMinutes(date: Date, minutes: number): Date {
  return moment.utc(date).subtract(minutes, 'minutes').toDate();
}

/**
 * Subtract years from date
 */
export function subtractYears(date: Date, years: number): Date {
  return moment.utc(date).subtract(years, 'years').toDate();
}

/**
 * Create date ranges for backfill
 */
export function createDateRanges(
  startDate: Date, 
  endDate: Date, 
  windowDays: number
): Array<{ from: Date; to: Date }> {
  const ranges: Array<{ from: Date; to: Date }> = [];
  let current = new Date(startDate);
  
  while (current < endDate) {
    const rangeEnd = new Date(Math.min(
      addDays(current, windowDays).getTime(),
      endDate.getTime()
    ));
    
    ranges.push({
      from: new Date(current),
      to: rangeEnd
    });
    
    current = addDays(current, windowDays);
  }
  
  return ranges;
}