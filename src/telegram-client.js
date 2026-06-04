export class TelegramClient {
  constructor(token) {
    this.token = token;
    this.baseUrl = `https://api.telegram.org/bot${token}`;
  }

  async sendMessage(chatId, text, extra = {}) {
    return this.call("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...extra,
    });
  }

  async editMessageText(chatId, messageId, text, extra = {}) {
    return this.call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...extra,
    });
  }

  async answerCallbackQuery(callbackQueryId, text = "") {
    return this.call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text,
    });
  }

  async getMe() {
    return this.call("getMe", {});
  }

  async getUpdates({ offset, timeout = 30 }) {
    return this.call("getUpdates", {
      offset,
      timeout,
      allowed_updates: ["message", "callback_query"],
    });
  }

  async deleteWebhook() {
    return this.call("deleteWebhook", { drop_pending_updates: false });
  }

  async setWebhook({ url, secretToken }) {
    const payload = {
      url,
      allowed_updates: ["message", "callback_query"],
    };
    if (secretToken) {
      payload.secret_token = secretToken;
    }
    return this.call("setWebhook", payload);
  }

  async call(method, payload) {
    const response = await fetch(`${this.baseUrl}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok || !data.ok) {
      const description = data.description || response.statusText;
      throw new Error(`Telegram ${method} failed: ${description}`);
    }

    return data.result;
  }
}

export function inlineKeyboard(rows) {
  return {
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}
