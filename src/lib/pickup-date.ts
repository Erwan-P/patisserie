const parisDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
});

export function pickupDayStart(day: unknown) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const start = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(start.getTime()) || pickupDayKey(start) !== day ? null : start;
}

// Checkout stores the shop's chosen wall time in the UTC fields of pickupDate.
export function pickupDayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function shiftPickupDay(day: Date, offset: number) {
  const shifted = new Date(day);
  shifted.setUTCDate(shifted.getUTCDate() + offset);
  return shifted;
}

export function currentPickupDay(now = new Date()) {
  return new Date(`${parisDate.format(now)}T00:00:00Z`);
}
