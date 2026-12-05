import { currentPickupDay, pickupDayKey, pickupDayStart, shiftPickupDay } from "./pickup-date";

type StoreHours = {
  hoursSunday: string;
  hoursMonday: string;
  hoursTuesday: string;
  hoursWednesday: string;
  hoursThursday: string;
  hoursFriday: string;
  hoursSaturday: string;
};

const parisTime = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function parseOpeningHours(schedule: string) {
  if (schedule === "Fermé") return [];
  const intervals: { opening: number; closing: number }[] = [];
  for (const range of schedule.split(",")) {
    const match = range.trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)$/);
    if (!match) return [];
    const opening = Number(match[1]) * 60 + Number(match[2]);
    const closing = Number(match[3]) * 60 + Number(match[4]);
    if (closing <= opening || intervals.some((interval) => interval.closing > opening)) return [];
    intervals.push({ opening, closing });
  }
  return intervals;
}

export function pickupSlots(hours: StoreHours | null, day: unknown, now = new Date()) {
  const date = pickupDayStart(day);
  if (!hours || !date) return [];
  const today = currentPickupDay(now);
  if (date < shiftPickupDay(today, 1) || date > shiftPickupDay(today, 14)) return [];
  const earliest = new Date(now.getTime() + 2 * 60 * 60_000);
  const cutoff = `${pickupDayKey(currentPickupDay(earliest))}T${parisTime.format(earliest)}`;
  const schedule = [hours.hoursSunday, hours.hoursMonday, hours.hoursTuesday, hours.hoursWednesday,
    hours.hoursThursday, hours.hoursFriday, hours.hoursSaturday][date.getUTCDay()];

  const slots = new Set<string>();
  for (const { opening, closing } of parseOpeningHours(schedule)) {
    for (let minutes = opening; minutes <= closing; minutes += 30) {
      const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      if (`${pickupDayKey(date)}T${time}:00` >= cutoff) slots.add(time);
    }
  }
  return [...slots];
}
