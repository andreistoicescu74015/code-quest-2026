// Dates as the interface shows and reads them: day.month.year hour:minute, in the time of the device.

const two = (value: number): string => String(value).padStart(2, '0');

export function formatDateTime(time: number): string {
  const date = new Date(time);
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A time for a place with little room: hour and minute for something of today, the whole date and time otherwise. */
export function formatTime(time: number): string {
  const date = new Date(time);
  if (date.toDateString() !== new Date().toDateString()) return formatDateTime(time);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Reads "12.12.2026 17:00". Returns null for anything that is not a real date in that form. */
export function parseDateTime(text: string): number | null {
  const parts = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const [day, month, year, hour, minute] = parts.slice(1).map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  const real = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour && date.getMinutes() === minute;
  return real ? date.getTime() : null;
}

/** A time some days from now, at a given hour, for the shortcuts of the deadline field. */
export function daysFromNow(days: number, hour: number): number {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}
