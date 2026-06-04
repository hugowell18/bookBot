import {
  addDays,
  addMinutesToEasyDateTime,
  bufferedRangesOverlap,
  compactDate,
  compactTime,
  expandCompactDate,
  expandCompactTime,
  formatDateForButton,
  formatSlotRangeWithDayHint,
  getTodayInTimezone,
  minutesBetweenTimes,
  toEasyDateTime,
} from "./datetime.js";
import { filterProvidersForService } from "./easyappointments-client.js";
import { inlineKeyboard } from "./telegram-client.js";

export class BookingFlow {
  constructor({ telegram, easyAppointments, config }) {
    this.telegram = telegram;
    this.easyAppointments = easyAppointments;
    this.config = config;
    this.botUsername = null;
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
      await this.telegram.sendMessage(
        chatId,
        `当前 chat_id：<code>${chatId}</code>\n当前 user_id：<code>${message.from.id}</code>`,
      );
      return;
    }

    if (text.startsWith("/mine")) {
      await this.showProviderDashboard(message);
      return;
    }

    if (text.startsWith("/admin")) {
      await this.showAdminDashboard(message);
      return;
    }

    const startPayload = parseStartPayload(text);
    if (startPayload?.type === "provider") {
      await this.showProviderServices(chatId, startPayload.providerId);
      return;
    }

    if (text.startsWith("/start")) {
      if (this.isAdminUser(message.from)) {
        await this.telegram.sendMessage(
          chatId,
          "你是管理员，请使用 /admin 查看整体预约和 provider 专属入口。",
          inlineKeyboard([[{ text: "打开管理面板", callback_data: "admin:home" }]]),
        );
        return;
      }

      const provider = await this.providerForTelegramUser(message.from);
      if (provider) {
        await this.telegram.sendMessage(
          chatId,
          "你已绑定服务者身份，请使用 /mine 查看自己的预约总览。",
          inlineKeyboard([[{ text: "我的预约", callback_data: "mine:home" }]]),
        );
        return;
      }

      await this.telegram.sendMessage(
        chatId,
        "请使用服务者专属预约链接进入。若你是服务者，请联系管理员绑定你的 Telegram user_id。",
      );
      return;
    }

    const provider = await this.providerForTelegramUser(message.from);
    if (provider) {
      await this.telegram.sendMessage(chatId, "服务者请发送 /mine 查看自己的预约总览。");
      return;
    }

    await this.telegram.sendMessage(chatId, "请使用服务者专属预约链接进入。");
  }

  async handleCallback(query) {
    const data = query.data || "";
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;
    const editTarget = { chatId, messageId };

    try {
      await this.telegram.answerCallbackQuery(query.id);

      if (data === "admin:home") {
        await this.showAdminDashboard(query, editTarget);
        return;
      }

      if (data.startsWith("admin:appointments:")) {
        await this.showAdminAppointments(query, editTarget, data.split(":")[2]);
        return;
      }

      if (data === "admin:links") {
        await this.showAdminProviderLinks(query, editTarget);
        return;
      }

      if (data === "admin:book") {
        if (!this.isAdminUser(query.from)) {
          await this.respond(editTarget, "只有管理员可以使用全部服务预约测试入口。");
          return;
        }

        await this.showServices(chatId, editTarget);
        return;
      }

      if (data === "menu:services") {
        if (!this.isAdminUser(query.from)) {
          await this.respond(editTarget, "只有管理员可以查看全部服务。请使用服务者专属预约链接。");
          return;
        }

        await this.showServices(chatId, editTarget);
        return;
      }

      if (data === "mine:home") {
        await this.showProviderDashboard(query, editTarget);
        return;
      }

      if (data.startsWith("mine:")) {
        await this.showProviderAppointments(query, editTarget, data.split(":")[1]);
        return;
      }

      if (data.startsWith("menu:provider:")) {
        await this.showProviderServices(chatId, data.split(":")[2], editTarget);
        return;
      }

      if (data.startsWith("svc:")) {
        await this.showProvidersOrDates(data, editTarget);
        return;
      }

      if (data.startsWith("psvc:")) {
        await this.showProviderServiceDates(data, editTarget);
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

      if (data.startsWith("pdate:")) {
        await this.showProviderSlots(data, editTarget);
        return;
      }

      if (data.startsWith("slot:")) {
        await this.showConfirmation(data, editTarget);
        return;
      }

      if (data.startsWith("pslot:")) {
        await this.showProviderConfirmation(data, editTarget);
        return;
      }

      if (data.startsWith("book:")) {
        await this.createBooking(data, query.from, editTarget);
        return;
      }

      if (data.startsWith("pbook:")) {
        await this.createProviderBooking(data, query.from, editTarget);
        return;
      }

      await this.respond(editTarget, "这个按钮已经失效，请重新开始。", [
        [{ text: "管理面板", callback_data: "admin:home" }],
      ]);
    } catch (error) {
      console.error(error);
      await this.telegram.answerCallbackQuery(query.id, "处理失败，请稍后重试。").catch(() => {});
      await this.respond(editTarget, "刚才处理失败了，请稍后再试，或联系人工协助。", [
        [{ text: "重新开始", callback_data: "admin:home" }],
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

  async showProviderServices(chatId, providerId, editTarget = null) {
    const provider = await this.loadProvider(providerId);
    const services = await this.loadServicesForProvider(provider);

    if (!services.length) {
      await this.respond(
        editTarget || { chatId },
        `${escapeHtml(provider.name)} 还没有绑定可预约服务。请先在 Easy!Appointments 后台给这个 provider 绑定服务。`,
      );
      return;
    }

    const rows = services.map((service) => [
      { text: service.name, callback_data: `psvc:${provider.id}:${service.id}` },
    ]);

    await this.respond(
      editTarget || { chatId },
      `请选择 ${escapeHtml(provider.name)} 的服务：`,
      rows,
    );
  }

  async showAdminDashboard(messageOrQuery, editTarget = null) {
    const from = messageOrQuery.from;
    const chat = messageOrQuery.chat || messageOrQuery.message?.chat;

    if (!this.isAdminUser(from)) {
      await this.telegram.sendMessage(chat.id, "只有管理员可以使用 /admin。");
      return;
    }

    if (chat?.type && chat.type !== "private") {
      await this.telegram.sendMessage(chat.id, "整体预约涉及客户信息，请私聊我发送 /admin 查看。");
      return;
    }

    await this.respond(
      editTarget || { chatId: chat.id },
      "管理面板",
      [
        [{ text: "今日整体预约", callback_data: "admin:appointments:today" }],
        [{ text: "明日整体预约", callback_data: "admin:appointments:tomorrow" }],
        [{ text: "未来7天整体预约", callback_data: "admin:appointments:week" }],
        [{ text: "Provider 专属预约链接", callback_data: "admin:links" }],
        [{ text: "全部服务预约测试", callback_data: "admin:book" }],
      ],
    );
  }

  async showAdminAppointments(query, editTarget, range) {
    if (!this.isAdminUser(query.from)) {
      await this.respond(editTarget, "只有管理员可以查看整体预约。");
      return;
    }

    const today = getTodayInTimezone(this.config.timezone);
    const dates =
      range === "week"
        ? Array.from({ length: 7 }, (_, index) => addDays(today, index))
        : [range === "tomorrow" ? addDays(today, 1) : today];

    const [services, providers] = await Promise.all([
      this.easyAppointments.getServices(),
      this.easyAppointments.getProviders(),
    ]);
    const serviceNames = new Map(services.map((service) => [String(service.id), service.name]));

    const lines = ["整体预约总览", ""];
    for (const date of dates) {
      lines.push(`${formatDateForButton(date)}：`);
      const dateAppointments = [];

      for (const provider of providers) {
        const appointments = await this.easyAppointments.getAppointmentsForProviderDate({
          providerId: provider.id,
          date,
        });
        for (const appointment of appointments) {
          dateAppointments.push({ appointment, provider });
        }
      }

      dateAppointments.sort((left, right) =>
        String(left.appointment.start).localeCompare(String(right.appointment.start)),
      );

      if (!dateAppointments.length) {
        lines.push("暂无预约");
      } else {
        for (const { appointment, provider } of dateAppointments) {
          const serviceName =
            serviceNames.get(String(appointment.serviceId)) || `服务 #${appointment.serviceId}`;
          lines.push(formatAdminAppointmentLine(appointment, provider, serviceName));
        }
      }

      lines.push("");
    }

    await this.respond(editTarget, lines.join("\n").trim(), [
      [{ text: "今天", callback_data: "admin:appointments:today" }],
      [{ text: "明天", callback_data: "admin:appointments:tomorrow" }],
      [{ text: "未来7天", callback_data: "admin:appointments:week" }],
      [{ text: "返回管理面板", callback_data: "admin:home" }],
    ]);
  }

  async showAdminProviderLinks(query, editTarget) {
    if (!this.isAdminUser(query.from)) {
      await this.respond(editTarget, "只有管理员可以查看 provider 专属预约链接。");
      return;
    }

    const providers = await this.easyAppointments.getProviders();
    const username = await this.getBotUsername();

    const lines = ["Provider 专属预约链接", ""];
    if (!providers.length) {
      lines.push("后台还没有配置 provider。");
    } else {
      for (const provider of providers) {
        const url = `https://t.me/${username}?start=p_${provider.id}`;
        lines.push(`${escapeHtml(provider.name)}：`);
        lines.push(`<code>${url}</code>`);
        lines.push("");
      }
    }

    await this.respond(editTarget, lines.join("\n").trim(), [
      [{ text: "返回管理面板", callback_data: "admin:home" }],
    ]);
  }

  async showProviderDashboard(messageOrQuery, editTarget = null) {
    const from = messageOrQuery.from;
    const chat = messageOrQuery.chat || messageOrQuery.message?.chat;

    if (chat?.type && chat.type !== "private") {
      await this.telegram.sendMessage(chat.id, "预约总览涉及客户信息，请私聊我发送 /mine 查看。");
      return;
    }

    const provider = await this.providerForTelegramUser(from);
    if (!provider) {
      await this.telegram.sendMessage(
        chat.id,
        "你还没有绑定 provider 身份。请先把 /id 里的 user_id 发给管理员配置 PROVIDER_TELEGRAM_MAP。",
      );
      return;
    }

    await this.respond(
      editTarget || { chatId: chat.id },
      `${escapeHtml(provider.name)} 的预约总览`,
      [
        [{ text: "今天", callback_data: "mine:today" }],
        [{ text: "明天", callback_data: "mine:tomorrow" }],
        [{ text: "未来7天", callback_data: "mine:week" }],
      ],
    );
  }

  async showProviderAppointments(query, editTarget, range) {
    const provider = await this.providerForTelegramUser(query.from);
    if (!provider) {
      await this.respond(editTarget, "你还没有绑定 provider 身份。");
      return;
    }

    const today = getTodayInTimezone(this.config.timezone);
    const dates =
      range === "week"
        ? Array.from({ length: 7 }, (_, index) => addDays(today, index))
        : [range === "tomorrow" ? addDays(today, 1) : today];

    const services = await this.easyAppointments.getServices();
    const serviceNames = new Map(services.map((service) => [String(service.id), service.name]));
    const appointmentsByDate = [];

    for (const date of dates) {
      const appointments = await this.easyAppointments.getAppointmentsForProviderDate({
        providerId: provider.id,
        date,
      });
      appointments.sort((left, right) => String(left.start).localeCompare(String(right.start)));
      appointmentsByDate.push({ date, appointments });
    }

    const lines = [`${escapeHtml(provider.name)} 的预约总览`, ""];
    for (const { date, appointments } of appointmentsByDate) {
      lines.push(`${formatDateForButton(date)}：`);
      if (!appointments.length) {
        lines.push("暂无预约");
      } else {
        for (const appointment of appointments) {
          const serviceName =
            serviceNames.get(String(appointment.serviceId)) || `服务 #${appointment.serviceId}`;
          lines.push(formatAppointmentLine(appointment, serviceName));
        }
      }
      lines.push("");
    }

    await this.respond(editTarget, lines.join("\n").trim(), [
      [{ text: "今天", callback_data: "mine:today" }],
      [{ text: "明天", callback_data: "mine:tomorrow" }],
      [{ text: "未来7天", callback_data: "mine:week" }],
    ]);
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

  async showProviderServiceDates(data, editTarget) {
    const [, providerId, serviceId] = data.split(":");
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);
    await this.renderDates(editTarget, service, provider, { providerScoped: true });
  }

  async showDates(data, editTarget) {
    const [, serviceId, providerId] = data.split(":");
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);
    await this.renderDates(editTarget, service, provider);
  }

  async renderDates(editTarget, service, provider, options = {}) {
    const today = getTodayInTimezone(this.config.timezone);
    const rows = [];
    const returnCallbackData = options.providerScoped
      ? `menu:provider:${provider.id}`
      : "menu:services";

    for (let i = 0; i < this.config.bookingDaysAhead; i += 1) {
      const date = addDays(today, i);
      rows.push([
        {
          text: formatDateForButton(date),
          callback_data: options.providerScoped
            ? `pdate:${provider.id}:${service.id}:${compactDate(date)}`
            : `date:${service.id}:${provider.id}:${compactDate(date)}`,
        },
      ]);
    }

    rows.push([{ text: "返回服务列表", callback_data: returnCallbackData }]);

    await this.respond(
      editTarget,
      `服务：${escapeHtml(service.name)}\n服务者：${escapeHtml(provider.name)}\n\n请选择日期：`,
      rows,
    );
  }

  async showSlots(data, editTarget) {
    const [, serviceId, providerId, compactDay] = data.split(":");
    await this.renderSlots({ serviceId, providerId, compactDay, editTarget });
  }

  async showProviderSlots(data, editTarget) {
    const [, providerId, serviceId, compactDay] = data.split(":");
    await this.renderSlots({
      serviceId,
      providerId,
      compactDay,
      editTarget,
      providerScoped: true,
    });
  }

  async renderSlots({ serviceId, providerId, compactDay, editTarget, providerScoped = false }) {
    const date = expandCompactDate(compactDay);
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);
    const changeDateCallbackData = providerScoped
      ? `psvc:${provider.id}:${service.id}`
      : `prov:${service.id}:${provider.id}`;
    const returnCallbackData = providerScoped
      ? `menu:provider:${provider.id}`
      : "menu:services";
    const times = await this.getCandidateTimes({
      service,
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
          [{ text: "换个日期", callback_data: changeDateCallbackData }],
          [{ text: "返回服务列表", callback_data: returnCallbackData }],
        ],
      );
      return;
    }

    const shownTimes = filteredTimes.slice(0, this.config.maxSlotsPerDay);
    const rows = chunk(
      shownTimes.map((time) => ({
        text: this.formatSlotRange(date, time, service),
        callback_data: providerScoped
          ? `pslot:${provider.id}:${service.id}:${compactDay}:${compactTime(time)}`
          : `slot:${service.id}:${provider.id}:${compactDay}:${compactTime(time)}`,
      })),
      2,
    );

    if (filteredTimes.length > shownTimes.length) {
      rows.push([
        {
          text: `还有 ${filteredTimes.length - shownTimes.length} 个时间，换天查看`,
          callback_data: changeDateCallbackData,
        },
      ]);
    }
    rows.push([{ text: "换个日期", callback_data: changeDateCallbackData }]);
    rows.push([{ text: "返回服务列表", callback_data: returnCallbackData }]);

    await this.respond(
      editTarget,
      `服务：${escapeHtml(service.name)}\n服务者：${escapeHtml(provider.name)}\n日期：${formatDateForButton(date)}\n\n请选择时间：`,
      rows,
    );
  }

  async showConfirmation(data, editTarget) {
    const [, serviceId, providerId, compactDay, compactHour] = data.split(":");
    await this.renderConfirmation({
      serviceId,
      providerId,
      compactDay,
      compactHour,
      editTarget,
    });
  }

  async showProviderConfirmation(data, editTarget) {
    const [, providerId, serviceId, compactDay, compactHour] = data.split(":");
    await this.renderConfirmation({
      serviceId,
      providerId,
      compactDay,
      compactHour,
      editTarget,
      providerScoped: true,
    });
  }

  async renderConfirmation({
    serviceId,
    providerId,
    compactDay,
    compactHour,
    editTarget,
    providerScoped = false,
  }) {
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
        `时间：${this.formatSlotRange(date, time, service)}`,
        bufferAfterMinutes ? `预约后预留：${bufferAfterMinutes} 分钟` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      [
        [
          {
            text: "确认预约",
            callback_data: providerScoped
              ? `pbook:${provider.id}:${service.id}:${compactDay}:${compactHour}`
              : `book:${service.id}:${provider.id}:${compactDay}:${compactHour}`,
          },
        ],
        [
          {
            text: "重新选时间",
            callback_data: providerScoped
              ? `pdate:${provider.id}:${service.id}:${compactDay}`
              : `date:${service.id}:${provider.id}:${compactDay}`,
          },
        ],
      ],
    );
  }

  async createBooking(data, from, editTarget) {
    const [, serviceId, providerId, compactDay, compactHour] = data.split(":");
    await this.createBookingFromSelection({
      serviceId,
      providerId,
      compactDay,
      compactHour,
      from,
      editTarget,
    });
  }

  async createProviderBooking(data, from, editTarget) {
    const [, providerId, serviceId, compactDay, compactHour] = data.split(":");
    await this.createBookingFromSelection({
      serviceId,
      providerId,
      compactDay,
      compactHour,
      from,
      editTarget,
      providerScoped: true,
    });
  }

  async createBookingFromSelection({
    serviceId,
    providerId,
    compactDay,
    compactHour,
    from,
    editTarget,
    providerScoped = false,
  }) {
    const date = expandCompactDate(compactDay);
    const time = expandCompactTime(compactHour);
    const service = await this.loadService(serviceId);
    const provider = await this.loadProvider(providerId);

    const freshTimes = await this.getCandidateTimes({
      service,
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
          [
            {
              text: "重新选时间",
              callback_data: providerScoped
                ? `pdate:${provider.id}:${service.id}:${compactDay}`
                : `date:${service.id}:${provider.id}:${compactDay}`,
            },
          ],
          [
            {
              text: "返回服务列表",
              callback_data: providerScoped ? `menu:provider:${provider.id}` : "menu:services",
            },
          ],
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
      `时间：${this.formatSlotRange(date, time, service)}`,
      bufferAfterMinutes ? `已预留缓冲：${bufferAfterMinutes} 分钟` : "",
    ]
      .filter(Boolean)
      .join("\n");

    await this.respond(editTarget, message, [
      [
        {
          text: "再次预约",
          callback_data: providerScoped ? `menu:provider:${provider.id}` : "menu:services",
        },
      ],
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
      `时间：${this.formatSlotRange(date, time, service)}`,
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

  async loadServicesForProvider(provider) {
    const services = await this.easyAppointments.getServices();
    if (provider.services.length) {
      const serviceIds = new Set(provider.services.map(String));
      return services.filter((service) => serviceIds.has(String(service.id)));
    }

    const mappedServiceIds = [];
    for (const [serviceId, providerId] of this.config.serviceProviderMap.entries()) {
      if (String(providerId) === String(provider.id)) {
        mappedServiceIds.push(String(serviceId));
      }
    }

    if (mappedServiceIds.length) {
      const serviceIds = new Set(mappedServiceIds);
      return services.filter((service) => serviceIds.has(String(service.id)));
    }

    return services;
  }

  async getCandidateTimes({ service, serviceId, providerId, date }) {
    const fixedSlot = this.fixedSlotForService(service.id);
    if (fixedSlot) {
      return [fixedSlot.startTime];
    }

    return this.easyAppointments.getAvailabilities({
      serviceId,
      providerId,
      date,
    });
  }

  isAdminUser(from) {
    return this.config.adminUserIds.has(String(from.id));
  }

  async getBotUsername() {
    if (this.config.botUsername) {
      return this.config.botUsername;
    }

    if (!this.botUsername) {
      const me = await this.telegram.getMe();
      this.botUsername = me.username;
    }

    if (!this.botUsername) {
      throw new Error("Telegram bot username is unavailable. Set BOT_USERNAME in .env.");
    }

    return this.botUsername;
  }

  async providerForTelegramUser(from) {
    const telegramUserId = String(from.id);
    let matchedProviderId = null;

    for (const [providerId, mappedTelegramUserId] of this.config.providerTelegramMap.entries()) {
      if (String(mappedTelegramUserId) === telegramUserId) {
        matchedProviderId = providerId;
        break;
      }
    }

    if (!matchedProviderId) {
      return null;
    }

    return this.loadProvider(matchedProviderId);
  }

  async filterTimesByBuffers({ times, service, providerId, date }) {
    const candidateBufferAfterMinutes = this.bufferAfterForService(service.id);
    const needsManualConflictCheck =
      candidateBufferAfterMinutes ||
      this.config.serviceBufferAfterMinutes.size ||
      this.config.fixedServiceSlots.size;

    if (!needsManualConflictCheck) {
      return times;
    }

    const appointments = await this.getNearbyAppointmentsForProviderDate({ providerId, date });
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

  fixedSlotForService(serviceId) {
    return this.config.fixedServiceSlots.get(String(serviceId)) || null;
  }

  async getNearbyAppointmentsForProviderDate({ providerId, date }) {
    const dates = [addDays(date, -1), date, addDays(date, 1)];
    const appointments = [];
    const seen = new Set();

    for (const dateToCheck of dates) {
      const dayAppointments = await this.easyAppointments.getAppointmentsForProviderDate({
        providerId,
        date: dateToCheck,
      });
      for (const appointment of dayAppointments) {
        const key = String(appointment.id || `${appointment.start}-${appointment.end}`);
        if (!seen.has(key)) {
          seen.add(key);
          appointments.push(appointment);
        }
      }
    }

    return appointments;
  }

  formatSlotRange(date, time, service) {
    return formatSlotRangeWithDayHint(date, time, service.duration);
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

    const fixedSlot = this.fixedSlotForService(service.id);
    if (fixedSlot) {
      service.duration = minutesBetweenTimes(fixedSlot.startTime, fixedSlot.endTime);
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

function parseStartPayload(text) {
  const match = String(text || "").trim().match(/^\/start(?:@\w+)?(?:\s+(.+))?$/);
  if (!match?.[1]) {
    return null;
  }

  const payload = match[1].trim();
  const providerMatch = payload.match(/^(?:p|provider)_(\d+)$/i);
  if (providerMatch) {
    return { type: "provider", providerId: providerMatch[1] };
  }

  return null;
}

function formatAppointmentLine(appointment, serviceName) {
  const start = String(appointment.start || "").slice(11, 16) || "--:--";
  const end = String(appointment.end || "").slice(11, 16) || "--:--";
  const customer =
    appointment.customerName ||
    [appointment.customer?.firstName, appointment.customer?.lastName].filter(Boolean).join(" ") ||
    (appointment.customerId ? `客户 #${appointment.customerId}` : "客户信息未返回");

  return `- ${start}-${end} ${escapeHtml(serviceName)} / ${escapeHtml(customer)} / #${escapeHtml(
    appointment.id || "",
  )}`;
}

function formatAdminAppointmentLine(appointment, provider, serviceName) {
  const start = String(appointment.start || "").slice(11, 16) || "--:--";
  const end = String(appointment.end || "").slice(11, 16) || "--:--";
  const customer =
    appointment.customerName ||
    [appointment.customer?.firstName, appointment.customer?.lastName].filter(Boolean).join(" ") ||
    (appointment.customerId ? `客户 #${appointment.customerId}` : "客户信息未返回");

  return `- ${start}-${end} ${escapeHtml(provider.name)} / ${escapeHtml(
    serviceName,
  )} / ${escapeHtml(customer)} / #${escapeHtml(appointment.id || "")}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
