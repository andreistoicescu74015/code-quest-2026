// Dates as the interface shows and reads them: day, month, year, then hour:minute, as in
// "12 Dec 2026, 17:00", in the time of the device. The names of the months are written here,
// so the phone and the browser show the same text whatever language the device is set to.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (value: number): string => String(value).padStart(2, '0');

export function formatDateTime(time: number): string {
  const date = new Date(time);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A time for a place with little room: hour and minute for something of today, the whole date and time otherwise. */
export function formatTime(time: number): string {
  const date = new Date(time);
  if (date.toDateString() !== new Date().toDateString()) return formatDateTime(time);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Reads "12 Dec 2026, 17:00", with or without the comma. Returns null for anything that is not a real date in that form. */
export function parseDateTime(text: string): number | null {
  const parts = /^(\d{1,2})\s+([a-z]{3})\s+(\d{4}),?\s+(\d{1,2}):(\d{2})$/i.exec(text.trim());
  if (!parts) return null;
  const month = MONTHS.findIndex((name) => name.toLowerCase() === parts[2].toLowerCase());
  if (month < 0) return null;
  const [day, year, hour, minute] = [parts[1], parts[3], parts[4], parts[5]].map(Number);
  const date = new Date(year, month, day, hour, minute);
  const real = date.getFullYear() === year && date.getMonth() === month && date.getDate() === day && date.getHours() === hour && date.getMinutes() === minute;
  return real ? date.getTime() : null;
}

/** A time some days from now, at a given hour, for the shortcuts of the deadline field. */
export function daysFromNow(days: number, hour: number): number {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}
