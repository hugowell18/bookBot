const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function getTodayInTimezone(timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function addDays(dateIso, days) {
  const date = parseDateIsoAsUtc(dateIso);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateIso(date);
}

export function formatDateForButton(dateIso) {
  const date = parseDateIsoAsUtc(dateIso);
  const weekday = WEEKDAY_LABELS[date.getUTCDay()];
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return `${month}月${day}日 ${weekday}`;
}

export function compactDate(dateIso) {
  return dateIso.replaceAll("-", "");
}

export function expandCompactDate(value) {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

export function compactTime(time) {
  return normalizeTime(time).replace(":", "");
}

export function expandCompactTime(value) {
  return `${value.slice(0, 2)}:${value.slice(2, 4)}`;
}

export function normalizeTime(value) {
  const match = String(value).match(/(\d{1,2}):(\d{2})/);
  if (!match) {
    throw new Error(`Invalid time value: ${value}`);
  }

  return `${pad2(match[1])}:${match[2]}`;
}

export function minutesBetweenTimes(startTime, endTime) {
  const start = timeToMinutes(startTime);
  let end = timeToMinutes(endTime);
  if (end <= start) {
    end += 24 * 60;
  }
  return end - start;
}

export function normalizeAvailabilityTimes(payload) {
  if (!Array.isArray(payload)) {
    return [];
  }

  return payload
    .map((item) => {
      if (typeof item === "string") {
        return normalizeTime(item);
      }

      if (item && typeof item === "object") {
        return normalizeTime(item.start || item.time || item.value);
      }

      return null;
    })
    .filter(Boolean);
}

export function toEasyDateTime(dateIso, time) {
  return `${dateIso} ${normalizeTime(time)}:00`;
}

export function addMinutesToEasyDateTime(dateIso, time, minutes) {
  const [year, month, day] = dateIso.split("-").map(Number);
  const [hour, minute] = normalizeTime(time).split(":").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  date.setUTCMinutes(date.getUTCMinutes() + minutes);
  return `${formatDateIso(date)} ${pad2(date.getUTCHours())}:${pad2(
    date.getUTCMinutes(),
  )}:00`;
}

export function addMinutesToEasyDateTimeValue(value, minutes) {
  const date = parseEasyDateTime(value);
  date.setUTCMinutes(date.getUTCMinutes() + minutes);
  return `${formatDateIso(date)} ${pad2(date.getUTCHours())}:${pad2(
    date.getUTCMinutes(),
  )}:00`;
}

export function parseEasyDateTime(value) {
  const match = String(value).match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/,
  );
  if (!match) {
    throw new Error(`Invalid Easy!Appointments datetime: ${value}`);
  }

  const [, year, month, day, hour, minute, second = "0"] = match;
  return new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    ),
  );
}

export function bufferedRangesOverlap({
  candidateStart,
  candidateEnd,
  candidateBufferAfterMinutes,
  existingStart,
  existingEnd,
  existingBufferAfterMinutes,
}) {
  const candidateStartMs = parseEasyDateTime(candidateStart).getTime();
  const candidateEndMs =
    parseEasyDateTime(candidateEnd).getTime() + candidateBufferAfterMinutes * 60_000;
  const existingStartMs = parseEasyDateTime(existingStart).getTime();
  const existingEndMs =
    parseEasyDateTime(existingEnd).getTime() + existingBufferAfterMinutes * 60_000;

  return candidateStartMs < existingEndMs && candidateEndMs > existingStartMs;
}

export function formatSlotRange(dateIso, time, durationMinutes) {
  const start = normalizeTime(time);
  const end = addMinutesToEasyDateTime(dateIso, start, durationMinutes).slice(11, 16);
  return `${start}-${end}`;
}

export function formatSlotRangeWithDayHint(dateIso, time, durationMinutes) {
  const start = normalizeTime(time);
  const endDateTime = addMinutesToEasyDateTime(dateIso, start, durationMinutes);
  const endDate = endDateTime.slice(0, 10);
  const endTime = endDateTime.slice(11, 16);
  return endDate === dateIso ? `${start}-${endTime}` : `${start}-次日${endTime}`;
}

function timeToMinutes(value) {
  const [hour, minute] = normalizeTime(value).split(":").map(Number);
  return hour * 60 + minute;
}

function parseDateIsoAsUtc(dateIso) {
  const [year, month, day] = dateIso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDateIso(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate(),
  )}`;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}
