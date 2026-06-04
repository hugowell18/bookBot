import {
  addMinutesToEasyDateTime,
  addMinutesToEasyDateTimeValue,
  normalizeAvailabilityTimes,
  toEasyDateTime,
} from "./datetime.js";

export class EasyAppointmentsClient {
  constructor({ baseUrl, username, password, bearerToken }) {
    this.baseUrl = baseUrl;
    this.username = username;
    this.password = password;
    this.bearerToken = bearerToken;
  }

  async getServices() {
    const data = await this.request("/api/v1/services?sort=name&length=100");
    return normalizeCollection(data).map((service) => ({
      ...service,
      id: String(service.id),
      name: service.name || service.title || `Service ${service.id}`,
      duration: Number(service.duration || service.durationMinutes || 0),
    }));
  }

  async getProviders() {
    const data = await this.request("/api/v1/providers?sort=firstName,lastName&length=100");
    return normalizeCollection(data).map((provider) => ({
      ...provider,
      id: String(provider.id),
      name: providerName(provider),
      services: normalizeIdList(provider.services),
    }));
  }

  async getAvailabilities({ providerId, serviceId, date }) {
    const search = new URLSearchParams({
      providerId: String(providerId),
      serviceId: String(serviceId),
      date,
    });
    const data = await this.request(`/api/v1/availabilities?${search}`);
    return normalizeAvailabilityTimes(data);
  }

  async getAppointmentsForProviderDate({ providerId, date }) {
    const search = new URLSearchParams({
      q: date,
      length: "1000",
    });
    const data = await this.request(`/api/v1/appointments?${search}`);

    return normalizeCollection(data).filter((appointment) => {
      const status = String(appointment.status || "").toLowerCase();
      if (["cancelled", "canceled", "deleted"].includes(status)) {
        return false;
      }

      return (
        String(appointment.providerId) === String(providerId) &&
        String(appointment.start || "").startsWith(date)
      );
    });
  }

  async findOrCreateCustomer(from, { timezone, emailDomain }) {
    const telegramId = String(from.id);
    const username = from.username ? `@${from.username}` : "";
    const firstName = from.first_name || from.username || "Telegram";
    const lastName = from.last_name || "Customer";
    const email = `tg_${telegramId}@${emailDomain}`;

    const existing = await this.findCustomerByEmail(email);
    if (existing) {
      return existing;
    }

    const notes = [
      `Telegram ID: ${telegramId}`,
      username ? `Telegram username: ${username}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return this.request("/api/v1/customers", {
      method: "POST",
      body: {
        firstName,
        lastName,
        email,
        phone: username || telegramId,
        timezone,
        language: "english",
        notes,
      },
    });
  }

  async createAppointment({ service, providerId, customerId, date, time, notes }) {
    const duration = Number(service.duration || 0);
    const start = toEasyDateTime(date, time);
    const end = addMinutesToEasyDateTime(date, time, duration);

    return this.request("/api/v1/appointments", {
      method: "POST",
      body: {
        start,
        end,
        notes,
        customerId: Number(customerId),
        providerId: Number(providerId),
        serviceId: Number(service.id),
      },
    });
  }

  async createBufferUnavailability({ providerId, appointmentEnd, bufferMinutes }) {
    if (!bufferMinutes) {
      return null;
    }

    return this.request("/api/v1/unavailabilities", {
      method: "POST",
      body: {
        start: appointmentEnd,
        end: addMinutesToEasyDateTimeValue(appointmentEnd, bufferMinutes),
        notes: `Automatic booking buffer (${bufferMinutes} minutes)`,
        providerId: Number(providerId),
      },
    });
  }

  async findCustomerByEmail(email) {
    const search = new URLSearchParams({
      q: email,
      fields: "id,firstName,lastName,email,phone,notes",
      length: "10",
    });
    const data = await this.request(`/api/v1/customers?${search}`);
    return normalizeCollection(data).find(
      (customer) => String(customer.email || "").toLowerCase() === email.toLowerCase(),
    );
  }

  async request(path, options = {}) {
    const url = `${this.baseUrl}${path}`;
    const headers = {
      Accept: "application/json",
      ...this.authHeaders(),
      ...(options.headers || {}),
    };

    let body;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    const response = await fetch(url, {
      method: options.method || "GET",
      headers,
      body,
    });

    const text = await response.text();
    const data = text ? parseJson(text, url) : null;

    if (!response.ok) {
      const message = data?.message || data?.error || text || response.statusText;
      throw new Error(`Easy!Appointments ${response.status} ${response.statusText}: ${message}`);
    }

    return data;
  }

  authHeaders() {
    if (this.bearerToken) {
      return { Authorization: `Bearer ${this.bearerToken}` };
    }

    if (this.username && this.password) {
      const token = Buffer.from(`${this.username}:${this.password}`).toString("base64");
      return { Authorization: `Basic ${token}` };
    }

    return {};
  }
}

export function filterProvidersForService(providers, serviceId, pinnedProviderId) {
  if (pinnedProviderId) {
    return providers.filter((provider) => String(provider.id) === String(pinnedProviderId));
  }

  const filtered = providers.filter((provider) => {
    if (!provider.services.length) {
      return true;
    }
    return provider.services.includes(String(serviceId));
  });

  return filtered.length ? filtered : providers;
}

function normalizeCollection(data) {
  if (Array.isArray(data)) {
    return data;
  }

  if (Array.isArray(data?.data)) {
    return data.data;
  }

  if (Array.isArray(data?.items)) {
    return data.items;
  }

  if (Array.isArray(data?.results)) {
    return data.results;
  }

  return [];
}

function normalizeIdList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item) => String(item?.id ?? item));
}

function providerName(provider) {
  const parts = [provider.firstName, provider.lastName].filter(Boolean);
  return parts.length ? parts.join(" ") : provider.name || `Provider ${provider.id}`;
}

function parseJson(text, url) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON response from ${url}: ${text.slice(0, 200)}`);
  }
}
