import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { findDueTaskReminders } from "@/lib/webPushReminders";
import { sendWebPushToUser } from "@/lib/webPushServer";

function isAuthorized(request: Request): boolean {
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const expected =
    process.env.PUSH_CRON_SECRET ||
    process.env.CRON_SECRET ||
    process.env.ALARM_DAEMON_TOKEN ||
    "otto_daemon_secret_2026";
  return Boolean(token && token === expected);
}

async function handleDispatch(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const tasks = await prisma.scheduledTask.findMany({
    where: { notificationsEnabled: true },
    include: {
      instances: {
        select: {
          id: true,
          instanceDate: true,
          completed: true,
          count: true,
        },
      },
    },
  });

  const dueReminders = findDueTaskReminders(tasks, now, 6);
  if (dueReminders.length === 0) {
    return NextResponse.json({ ok: true, due: 0, sent: 0 });
  }

  const dedupKeys = dueReminders.map((r) => r.dedupKey);
  const alreadySent = await prisma.sentNotification.findMany({
    where: { dedupKey: { in: dedupKeys } },
    select: { dedupKey: true },
  });
  const sentSet = new Set(alreadySent.map((s) => s.dedupKey));

  let totalSent = 0;
  let totalSkipped = 0;

  for (const reminder of dueReminders) {
    if (sentSet.has(reminder.dedupKey)) {
      totalSkipped += 1;
      continue;
    }

    try {
      const res = await sendWebPushToUser(reminder.userEmail, {
        title: `🔔 ${reminder.title}`,
        body: reminder.body,
        url: "/",
        tag: reminder.dedupKey,
      });

      if (res.sent > 0) {
        await prisma.sentNotification
          .create({ data: { dedupKey: reminder.dedupKey } })
          .catch(() => {});
        totalSent += res.sent;
      }
    } catch (err) {
      console.error("Failed dispatching reminder", reminder.dedupKey, err);
    }
  }

  return NextResponse.json({
    ok: true,
    due: dueReminders.length,
    sent: totalSent,
    skipped: totalSkipped,
  });
}

export async function GET(request: Request) {
  return handleDispatch(request);
}

export async function POST(request: Request) {
  return handleDispatch(request);
}
