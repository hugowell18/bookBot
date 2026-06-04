import fs from "node:fs";
import path from "node:path";

export function loadDotEnv(filePath = path.resolve(process.cwd(), ".env")) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const equalsAt = line.indexOf("=");
    if (equalsAt === -1) {
      continue;
    }

    const key = line.slice(0, equalsAt).trim();
    let value = line.slice(equalsAt + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

export function loadConfig() {
  loadDotEnv();

  const required = ["TELEGRAM_BOT_TOKEN", "EA_BASE_URL"];
  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  return {
    botMode: process.env.BOT_MODE || "polling",
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    botUsername: normalizeBotUsername(process.env.BOT_USERNAME),
    easyAppointments: {
      baseUrl: trimTrailingSlash(process.env.EA_BASE_URL),
      username: process.env.EA_USERNAME || "",
      password: process.env.EA_PASSWORD || "",
      bearerToken: process.env.EA_BEARER_TOKEN || "",
    },
    adminChatIds: parseCsv(process.env.ADMIN_CHAT_IDS),
    adminUserIds: new Set(parseCsv(process.env.ADMIN_USER_IDS).map(String)),
    providerTelegramMap: parseProviderTelegramMap(process.env.PROVIDER_TELEGRAM_MAP),
    timezone: process.env.TIMEZONE || "Asia/Shanghai",
    bookingDaysAhead: parsePositiveInt(process.env.BOOKING_DAYS_AHEAD, 7),
    maxSlotsPerDay: parsePositiveInt(process.env.MAX_SLOTS_PER_DAY, 12),
    defaultServiceDurationMinutes: parsePositiveInt(
      process.env.DEFAULT_SERVICE_DURATION_MINUTES,
      40,
    ),
    customerEmailDomain: process.env.CUSTOMER_EMAIL_DOMAIN || "telegram.local",
    bookingBufferAfterMinutes: parseNonNegativeInt(
      process.env.BOOKING_BUFFER_AFTER_MINUTES,
      0,
    ),
    serviceBufferAfterMinutes: parseServiceMinutesMap(
      process.env.SERVICE_BUFFER_AFTER_MINUTES,
    ),
    fixedServiceSlots: parseFixedServiceSlots(process.env.FIXED_SERVICE_SLOTS),
    serviceProviderMap: parseServiceProviderMap(process.env.SERVICE_PROVIDER_MAP),
    port: parsePositiveInt(process.env.PORT, 3000),
    webhookUrl: process.env.WEBHOOK_URL || "",
    webhookSecret: process.env.WEBHOOK_SECRET || "",
  };
}

function trimTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

function normalizeBotUsername(value) {
  return String(value || "").trim().replace(/^@/, "");
}

function parseCsv(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseServiceProviderMap(value) {
  const map = new Map();
  for (const item of parseCsv(value)) {
    const [serviceId, providerId] = item.split(":").map((part) => part.trim());
    if (serviceId && providerId) {
      map.set(String(serviceId), String(providerId));
    }
  }
  return map;
}

function parseServiceMinutesMap(value) {
  const map = new Map();
  for (const item of parseCsv(value)) {
    const [serviceId, minutesValue] = item.split(":").map((part) => part.trim());
    const minutes = Number.parseInt(minutesValue, 10);
    if (serviceId && Number.isFinite(minutes) && minutes >= 0) {
      map.set(String(serviceId), minutes);
    }
  }
  return map;
}

function parseProviderTelegramMap(value) {
  const map = new Map();
  for (const item of parseCsv(value)) {
    const [providerId, telegramUserId] = item.split(":").map((part) => part.trim());
    if (providerId && telegramUserId) {
      map.set(String(providerId), String(telegramUserId));
    }
  }
  return map;
}

function parseFixedServiceSlots(value) {
  const map = new Map();
  for (const item of parseCsv(value)) {
    const [serviceId, range] = item.split(":").map((part) => part.trim());
    const [startValue, endValue] = String(range || "").split("-").map((part) => part.trim());
    if (serviceId && startValue && endValue) {
      map.set(String(serviceId), {
        startTime: normalizeCompactTime(startValue),
        endTime: normalizeCompactTime(endValue),
      });
    }
  }
  return map;
}

function normalizeCompactTime(value) {
  const match = String(value).match(/^(\d{1,2}):?(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid fixed service slot time: ${value}`);
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid fixed service slot time: ${value}`);
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
