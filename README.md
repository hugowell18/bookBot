# Telegram BookBot

这是一个自托管 Telegram 预约 bot 工程骨架。客户侧不输入命令，不跳外部预约网页，只在 Telegram 里点按钮完成：

```text
选择服务 -> 选择服务者 -> 选择日期 -> 选择时间 -> 确认预约
```

后台预约规则、服务、服务者、可用时间放在 Easy!Appointments。Telegram bot 只做“按钮前台”和 API 适配器。

## 目录结构

```text
.
├─ docker-compose.yml          # 本地启动 Easy!Appointments + MySQL
├─ src/
│  ├─ index.js                 # bot 入口，支持 polling/webhook
│  ├─ booking-flow.js          # Telegram 按钮预约流程
│  ├─ easyappointments-client.js
│  ├─ telegram-client.js
│  ├─ config.js
│  └─ datetime.js
├─ scripts/check-ea.js         # 检查 Easy!Appointments API 连接
└─ test/datetime.test.js
```

## 1. 启动 Easy!Appointments

需要本机已安装 Docker Desktop。

```powershell
cd C:\Workspace\bookBot
docker compose up -d
```

打开：

```text
http://localhost:8080
```

如果要换端口，例如 `8088`，编辑 `.env`：

```text
EA_HTTP_PORT=8088
EA_PUBLIC_BASE_URL=http://你的VPS公网IP:8088
EA_BASE_URL=http://localhost:8088/index.php
```

然后重启：

```powershell
docker compose up -d
```

不要使用 `6666` 这类浏览器封禁端口；即使服务启动成功，Chrome/Edge 也可能直接报 `ERR_UNSAFE_PORT`。

完成 Easy!Appointments 初始化后，在后台创建：

- Services：例如 `A小姐咨询服务`、`B小姐上门服务`
- Providers：例如 `A小姐`、`B小姐`
- Working Plan：每个 provider 的可预约时间
- Admin API 凭据：使用管理员账号密码，或在设置里配置 API Bearer Token

## 跨服务预约间隔

如果同一个服务者的任意两个预约之间都要留缓冲，在 `.env` 设置：

```text
BOOKING_BUFFER_AFTER_MINUTES=15
```

这表示所有服务预约成功后，bot 会额外预留 15 分钟，后续 A 服务、B 服务都会避开这段时间。

也可以按服务 ID 覆盖：

```text
SERVICE_BUFFER_AFTER_MINUTES=1:10,2:30
```

服务 ID 可以用下面命令查看：

```powershell
npm run check:ea
```

这个缓冲由 bot 在展示时间前二次过滤，并在预约成功后通过 Easy!Appointments 的 `unavailabilities` API 写入后台。

## 固定跨天服务

如果某个服务是固定跨天档期，例如 `23:00-次日08:00`，不要把它塞进普通 `13:00-24:00` 工作时间里。先在 Easy!Appointments 后台创建这个服务，并绑定到对应 provider，然后在 `.env` 配：

```text
FIXED_SERVICE_SLOTS=服务ID:2300-0800
```

例如服务 ID 是 `3`：

```text
FIXED_SERVICE_SLOTS=3:2300-0800
```

bot 会对这个服务每天只展示一个时间：

```text
23:00-次日08:00
```

它会绕过 Easy!Appointments 的普通可用时间格子，并在确认预约前检查同一 provider 前一天、当天、后一天的预约冲突。

如果这个夜间服务只应该由某个 provider 提供，在 Easy!Appointments 后台把服务绑定给那个 provider；必要时也可以用：

```text
SERVICE_PROVIDER_MAP=服务ID:providerID
```

例如：

```text
SERVICE_PROVIDER_MAP=3:2
```

Easy!Appointments 的 REST API 支持 Basic Auth，也支持设置 API key 后用 Bearer Token；可用时间接口是：

```text
GET /api/v1/availabilities?providerId=:id&serviceId=:id&date=:date
```

创建预约接口是：

```text
POST /api/v1/appointments
```

## 2. 配置 bot

复制环境变量文件：

```powershell
Copy-Item .env.example .env
```

编辑 `.env`：

```text
TELEGRAM_BOT_TOKEN=BotFather 给你的 token
EA_BASE_URL=http://localhost:8080/index.php
EA_USERNAME=Easy!Appointments 管理员用户名
EA_PASSWORD=Easy!Appointments 管理员密码
```

如果你在 Easy!Appointments 里配置了 API key，也可以不填用户名密码，改用：

```text
EA_BEARER_TOKEN=你的 API key
```

## 3. 检查 API

```powershell
npm run check:ea
```

能看到服务和服务者列表，就说明 Easy!Appointments API 可用。

## 4. 本地运行 Telegram bot

```powershell
npm start
```

默认是 `polling` 模式，适合本地测试，不需要公网域名。

打开 Telegram，给你的 bot 发：

```text
/admin
```

管理员会看到按钮：

```text
今日整体预约
明日整体预约
未来7天整体预约
Provider 专属预约链接
全部服务预约测试
```

客户不要直接发 `/start`，而是使用 provider 专属链接：

```text
https://t.me/你的bot用户名?start=p_1
```

客户会看到对应 provider 的服务按钮：

```text
请选择服务
[A小姐咨询服务]
[B小姐上门服务]
```

后续全程点按钮。

## 5. 获取通知 chat_id

给 bot 私聊发送：

```text
/id
```

或者把 bot 拉进管理群，在群里发送：

```text
/id
```

bot 会回复当前 `chat_id`。把这个 ID 填进 `.env`：

```text
ADMIN_CHAT_IDS=123456789,-1001234567890
```

预约成功后，bot 会自动通知这些 chat。

## 6. VPS 部署思路

本地调通后，VPS 上有两种跑法：

```text
简单版：继续 polling，启动 npm start 即可
正式版：切换 webhook，前面放 Nginx/Caddy HTTPS
```

webhook 环境变量：

```text
BOT_MODE=webhook
PORT=3000
WEBHOOK_URL=https://your-domain.com/telegram
WEBHOOK_SECRET=一串随机密钥
```

## 注意

- 客户不会使用 `/open`、`/close` 这类命令。
- 客户使用 provider 专属链接，例如 `https://t.me/your_bot?start=p_1`。
- Provider 使用 `/mine` 查看自己的预约。
- Admin 使用 `/admin` 查看整体预约和 provider 专属链接。
- 服务、服务者、可用时间在 Easy!Appointments 后台维护。
- bot 每次展示时间前都会从 Easy!Appointments 查询最新可用时间，所以临时插入预约后，按钮会自动按后台可用性刷新。
- 第一版先不做客户标签和知识库。预约跑稳后，再加客户画像、星级、RAG 问答会更清楚。
