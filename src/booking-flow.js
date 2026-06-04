import {
  addDays,
  addMinutesToEasyDateTime,
  bufferedRangesOverlap,
  compactDate,
  compactTime,
  expandCompactDate,
  expandCompactTime,
  formatDateForButton,
  formatSlotRange,
  getTodayInTimezone,
  toEasyDateTime,
} from "./datetime.js";
import { filterProvidersForService } from "./easyappointments-client.js";
import { inlineKeyboard } from "./telegram-client.js";

export class BookingFlow {
  constructor({ telegram, easyAppointments, config }) {
    this.telegram = telegram;
    this.easyAppointments = easyAppointments;
    this.config = config;
  }

  async handleUpdate(update) {
    if (update.message) {
      await this.handleMessage(update.message);
      return;
    }

    if (update.callback_query) {
      await this.handleCallback(update.callback_query);
    }
  }

  async handleMessage(message) {
    const chatId = message.chat.id;
    const text = message.text || "";

    if (text.startsWith("/id")) {
      await this.telegram.sendMessage(chatId, `当前 chat_id：<code>${chatId}</code>`);
      return;
    }

    await this.showServices(chatId);
  }

  async handleCallback(query) {
    const data = query.data || "";
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;
    const editTarget = { chatId, messageId };

    try {
      await this.telegram.answerCallbackQuery(query.id);

      if (data === "menu:services") {
        await this.showServices(chatId, editTarget);
        return;
      }

      if (data.startsWith("svc:")) {
        await this.showProvidersOrDates(data, editTarget);
        return;
      }

      if (data.startsWith("prov:")) {
        await this.showDates(data, editTarget);
        return;
      }

      if (data.startsWith("date:")) {
        await this.showSlots(data, editTarget);
        return;
      }

      if (data.startsWith("slot:")) {
        await this.showConfirmation(data, editTarget);
        return;
      }

      if (data.startsWith("book:")) {
        await this.createBooking(data, query.from, editTarget);
        return;
      }

      await this.respond(editTarget, "这个按钮已经失效，请重新开始。", [
        [{ text: "重新选择服务", callback_data: "menu:services" }],
      ]);
    } catch (error) {
      console.error(error);
      await this.telegram.answerCallbackQuery(query.id, "处理失败，请稍后重试。").catch(() => {});
      await this.respond(editTarget, "刚才处理失败了，请稍后再试，或联系人工协助。", [
        [{ text: "重新开始", callback_data: "menu:services" }],
      ]);
    }
  }

  async showServices(chatId, editTarget = null) {
    const services = await this.easyAppointments.getServices();
    if (!services.length) {
      await this.respond(
        editTarget || { chatId },
        "后台还没有配置服务。请先在 Easy!Appointments 里创建服务。",
      );
      return;
    }

    const rows = services.map((service) => [
      { text: service.name, callback_data: `svc:${service.id}` },
    ]);

    await this.respond(
      editTarget || { chatId },
      "请选择需要预约的服务：",
      rows,
    );
  }

  async showProvidersOrDates(data, editTarget) {
    const [, serviceId] = data.split(":");
    const { service, providers } = await this.loadServiceAndProviders(serviceId);

    if (!providers.length) {
      await this.respond(editTarget, "这个服务还没有可预约服务者。", [
        [{ text: "返回服务列表", callback_data: "menu:services" }],
      ]);
      return;
    }

    if (providers.length === 1) {
      await this.renderDates(editTarget, service, providers[0]);
      return;
    }

    const rows = providers.map((provider) => [
      {
        text: provider.name,
        callback_data: `prov:${service.id}:${provider.id}`,
      },
    ]);
    rows.push([{ text: "返回服务列表", callback_data: "menu:services" }]);

    await this.respond(editTarget, `请选择 ${escapeHtml(service.name)} 的服务者：`, rows);
  }

  async showDates(data, editTarget) {
    const [, serviceId, providerId] = data.split(":");
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);
    await this.renderDates(editTarget, service, provider);
  }

  async renderDates(editTarget, service, provider) {
    const today = getTodayInTimezone(this.config.timezone);
    const rows = [];

    for (let i = 0; i < this.config.bookingDaysAhead; i += 1) {
      const date = addDays(today, i);
      rows.push([
        {
          text: formatDateForButton(date),
          callback_data: `date:${service.id}:${provider.id}:${compactDate(date)}`,
        },
      ]);
    }

    rows.push([{ text: "返回服务列表", callback_data: "menu:services" }]);

    await this.respond(
      editTarget,
      `服务：${escapeHtml(service.name)}\n服务者：${escapeHtml(provider.name)}\n\n请选择日期：`,
      rows,
    );
  }

  async showSlots(data, editTarget) {
    const [, serviceId, providerId, compactDay] = data.split(":");
    const date = expandCompactDate(compactDay);
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);
    const times = await this.easyAppointments.getAvailabilities({
      serviceId,
      providerId,
      date,
    });
    const filteredTimes = await this.filterTimesByBuffers({
      times,
      service,
      providerId,
      date,
    });

    if (!filteredTimes.length) {
      await this.respond(
        editTarget,
        `服务：${escapeHtml(service.name)}\n日期：${formatDateForButton(date)}\n\n这一天暂时没有可预约时间。`,
        [
          [{ text: "换个日期", callback_data: `prov:${service.id}:${provider.id}` }],
          [{ text: "返回服务列表", callback_data: "menu:services" }],
        ],
      );
      return;
    }

    const shownTimes = filteredTimes.slice(0, this.config.maxSlotsPerDay);
    const rows = chunk(
      shownTimes.map((time) => ({
        text: formatSlotRange(date, time, service.duration),
        callback_data: `slot:${service.id}:${provider.id}:${compactDay}:${compactTime(time)}`,
      })),
      2,
    );

    if (filteredTimes.length > shownTimes.length) {
      rows.push([
        {
          text: `还有 ${filteredTimes.length - shownTimes.length} 个时间，换天查看`,
          callback_data: `prov:${service.id}:${provider.id}`,
        },
      ]);
    }
    rows.push([{ text: "换个日期", callback_data: `prov:${service.id}:${provider.id}` }]);
    rows.push([{ text: "返回服务列表", callback_data: "menu:services" }]);

    await this.respond(
      editTarget,
      `服务：${escapeHtml(service.name)}\n服务者：${escapeHtml(provider.name)}\n日期：${formatDateForButton(date)}\n\n请选择时间：`,
      rows,
    );
  }

  async showConfirmation(data, editTarget) {
    const [, serviceId, providerId, compactDay, compactHour] = data.split(":");
    const date = expandCompactDate(compactDay);
    const time = expandCompactTime(compactHour);
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);
    const bufferAfterMinutes = this.bufferAfterForService(service.id);

    await this.respond(
      editTarget,
      [
        "请确认预约：",
        "",
        `服务：${escapeHtml(service.name)}`,
        `服务者：${escapeHtml(provider.name)}`,
        `日期：${formatDateForButton(date)}`,
        `时间：${formatSlotRange(date, time, service.duration)}`,
        bufferAfterMinutes ? `预约后预留：${bufferAfterMinutes} 分钟` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      [
        [
          {
            text: "确认预约",
            callback_data: `book:${service.id}:${provider.id}:${compactDay}:${compactHour}`,
          },
        ],
        [{ text: "重新选时间", callback_data: `date:${service.id}:${provider.id}:${compactDay}` }],
      ],
    );
  }

  async createBooking(data, from, editTarget) {
    const [, serviceId, providerId, compactDay, compactHour] = data.split(":");
    const date = expandCompactDate(compactDay);
    const time = expandCompactTime(compactHour);
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);

    const freshTimes = await this.easyAppointments.getAvailabilities({
      serviceId,
      providerId,
      date,
    });
    const filteredFreshTimes = await this.filterTimesByBuffers({
      times: freshTimes,
      service,
      providerId,
      date,
    });

    if (!filteredFreshTimes.includes(time)) {
      await this.respond(
        editTarget,
        "这个时间刚刚被占用了，请重新选择一个可用时间。",
        [
          [{ text: "重新选时间", callback_data: `date:${service.id}:${provider.id}:${compactDay}` }],
          [{ text: "返回服务列表", callback_data: "menu:services" }],
        ],
      );
      return;
    }

    const customer = await this.easyAppointments.findOrCreateCustomer(from, {
      timezone: this.config.timezone,
      emailDomain: this.config.customerEmailDomain,
    });

    const notes = [
      "Created by Telegram BookBot",
      `Telegram ID: ${from.id}`,
      from.username ? `Telegram username: @${from.username}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const appointment = await this.easyAppointments.createAppointment({
      service,
      providerId,
      customerId: customer.id,
      date,
      time,
      notes,
    });
    const bufferAfterMinutes = this.bufferAfterForService(service.id);
    if (bufferAfterMinutes) {
      const appointmentEnd = addMinutesToEasyDateTime(date, time, service.duration);
      await this.easyAppointments
        .createBufferUnavailability({
          providerId,
          appointmentEnd,
          bufferMinutes: bufferAfterMinutes,
        })
        .catch((error) => {
          console.error("Failed to create buffer unavailability:", error);
        });
    }

    const message = [
      "预约成功。",
      "",
      `服务：${escapeHtml(service.name)}`,
      `服务者：${escapeHtml(provider.name)}`,
      `日期：${formatDateForButton(date)}`,
      `时间：${formatSlotRange(date, time, service.duration)}`,
      bufferAfterMinutes ? `已预留缓冲：${bufferAfterMinutes} 分钟` : "",
    ]
      .filter(Boolean)
      .join("\n");

    await this.respond(editTarget, message, [
      [{ text: "再次预约", callback_data: "menu:services" }],
    ]);

    await this.notifyAdmins({ from, service, provider, date, time, appointment });
  }

  async notifyAdmins({ from, service, provider, date, time, appointment }) {
    if (!this.config.adminChatIds.length) {
      return;
    }

    const customerLabel = [
      from.first_name,
      from.last_name,
      from.username ? `(@${from.username})` : "",
    ]
      .filter(Boolean)
      .join(" ");

    const text = [
      "新预约通知",
      "",
      `客户：${escapeHtml(customerLabel || String(from.id))}`,
      `服务：${escapeHtml(service.name)}`,
      `服务者：${escapeHtml(provider.name)}`,
      `日期：${formatDateForButton(date)}`,
      `时间：${formatSlotRange(date, time, service.duration)}`,
      this.bufferAfterForService(service.id)
        ? `缓冲：${this.bufferAfterForService(service.id)} 分钟`
        : "",
      `预约ID：${escapeHtml(String(appointment?.id || "未知"))}`,
    ]
      .filter(Boolean)
      .join("\n");

    for (const chatId of this.config.adminChatIds) {
      await this.telegram.sendMessage(chatId, text).catch((error) => {
        console.error(`Failed to notify admin chat ${chatId}:`, error);
      });
    }
  }

  async loadServiceAndProviders(serviceId) {
    const service = await this.loadService(serviceId);
    const providers = await this.easyAppointments.getProviders();
    const pinnedProviderId = this.config.serviceProviderMap.get(String(serviceId));
    return {
      service,
      providers: filterProvidersForService(providers, serviceId, pinnedProviderId),
    };
  }

  async filterTimesByBuffers({ times, service, providerId, date }) {
    const candidateBufferAfterMinutes = this.bufferAfterForService(service.id);
    if (!candidateBufferAfterMinutes && !this.config.serviceBufferAfterMinutes.size) {
      return times;
    }

    const appointments = await this.easyAppointments.getAppointmentsForProviderDate({
      providerId,
      date,
    });
    if (!appointments.length) {
      return times;
    }

    return times.filter((time) => {
      const candidateStart = toEasyDateTime(date, time);
      const candidateEnd = addMinutesToEasyDateTime(date, time, service.duration);

      return !appointments.some((appointment) =>
        bufferedRangesOverlap({
          candidateStart,
          candidateEnd,
          candidateBufferAfterMinutes,
          existingStart: appointment.start,
          existingEnd: appointment.end,
          existingBufferAfterMinutes: this.bufferAfterForService(appointment.serviceId),
        }),
      );
    });
  }

  bufferAfterForService(serviceId) {
    return (
      this.config.serviceBufferAfterMinutes.get(String(serviceId)) ??
      this.config.bookingBufferAfterMinutes
    );
  }

  async loadService(serviceId) {
    const services = await this.easyAppointments.getServices();
    const service = services.find((item) => String(item.id) === String(serviceId));
    if (!service) {
      throw new Error(`Service not found: ${serviceId}`);
    }

    if (!service.duration) {
      service.duration = this.config.defaultServiceDurationMinutes;
    }

    return service;
  }

  async loadProvider(providerId) {
    const providers = await this.easyAppointments.getProviders();
    const provider = providers.find((item) => String(item.id) === String(providerId));
    if (!provider) {
      throw new Error(`Provider not found: ${providerId}`);
    }
    return provider;
  }

  async respond(target, text, rows = null) {
    const extra = rows ? inlineKeyboard(rows) : {};
    if (target.messageId) {
      try {
        await this.telegram.editMessageText(target.chatId, target.messageId, text, extra);
        return;
      } catch (error) {
        console.error("editMessageText failed, sending a new message instead:", error.message);
      }
    }

    await this.telegram.sendMessage(target.chatId, text, extra);
  }
}

function chunk(items, size) {
  const rows = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
