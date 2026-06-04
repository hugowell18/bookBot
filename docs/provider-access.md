# Provider Access

## Customer Booking Links

Plain `/start` is not a customer booking entry. Customers should use provider-scoped links:

```text
https://t.me/your_bot_username?start=p_PROVIDER_ID
```

Example:

```text
https://t.me/my_booking_bot?start=p_1
```

This opens provider `1` directly and only shows services linked to that provider in Easy!Appointments.

Find provider IDs:

```bash
npm run check:ea
```

## Admin Dashboard

Get your Telegram user ID by sending this to the bot in a private chat:

```text
/id
```

Then set:

```text
ADMIN_USER_IDS=123456789
```

Multiple admins:

```text
ADMIN_USER_IDS=123456789,987654321
```

Admins use:

```text
/admin
```

The admin dashboard shows:

```text
今日整体预约
明日整体预约
未来7天整体预约
Provider 专属预约链接
全部服务预约测试
```

Plain `/start` only tells admins to use `/admin`. Other users must enter through provider-scoped links such as `?start=p_1`.

## Provider Appointment Dashboard In Telegram

Each provider can see their own appointment overview in Telegram after binding:

```text
PROVIDER_TELEGRAM_MAP=providerId:telegramUserId
```

Example:

```text
PROVIDER_TELEGRAM_MAP=1:123456789,2:987654321
```

The provider sends this in a private chat with the bot:

```text
/mine
```

The bot shows:

```text
今天
明天
未来7天
```

Only the mapped Telegram user can see that provider's appointment dashboard.

## Provider Dashboard In Easy!Appointments

You can also create provider login credentials in Easy!Appointments. Then the provider logs in here:

```text
http://YOUR_SERVER:PORT/index.php/user/login
```

Provider accounts should only see/manage their own calendar depending on the role permissions configured in Easy!Appointments.
