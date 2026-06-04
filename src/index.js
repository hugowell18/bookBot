import http from "node:http";
import { BookingFlow } from "./booking-flow.js";
import { loadConfig } from "./config.js";
import { EasyAppointmentsClient } from "./easyappointments-client.js";
import { TelegramClient } from "./telegram-client.js";

const config = loadConfig();
const telegram = new TelegramClient(config.telegramBotToken);
const easyAppointments = new EasyAppointmentsClient(config.easyAppointments);
const flow = new BookingFlow({ telegram, easyAppointments, config });

if (config.botMode === "webhook") {
  await startWebhookMode();
} else {
  await startPollingMode();
}

async function startPollingMode() {
  console.log("Starting Telegram bot in polling mode.");
  await telegram.deleteWebhook();

  let offset = 0;
  while (true) {
    try {
      const updates = await telegram.getUpdates({ offset, timeout: 30 });
      for (const update of updates) {
        offset = update.update_id + 1;
        await flow.handleUpdate(update);
      }
    } catch (error) {
      console.error("Polling error:", error);
      await sleep(3000);
    }
  }
}

async function startWebhookMode() {
  if (!config.webhookUrl) {
    throw new Error("WEBHOOK_URL is required when BOT_MODE=webhook");
  }

  await telegram.setWebhook({
    url: config.webhookUrl,
    secretToken: config.webhookSecret,
  });

  const server = http.createServer(async (request, response) => {
    if (request.method !== "POST" || new URL(request.url, "http://localhost").pathname !== "/telegram") {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    if (config.webhookSecret) {
      const actual = request.headers["x-telegram-bot-api-secret-token"];
      if (actual !== config.webhookSecret) {
        response.writeHead(401);
        response.end("Unauthorized");
        return;
      }
    }

    try {
      const update = JSON.parse(await readBody(request));
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      await flow.handleUpdate(update);
    } catch (error) {
      console.error("Webhook error:", error);
      response.writeHead(500);
      response.end("Internal server error");
    }
  });

  server.listen(config.port, () => {
    console.log(`Telegram bot webhook server listening on port ${config.port}.`);
  });
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
