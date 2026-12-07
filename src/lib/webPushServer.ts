import * as webpush from "web-push";
import { prisma } from "@/lib/db";

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

let vapidConfigured = false;

export function ensureVapidConfigured(): { ok: boolean; error?: string } {
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:admin@agenda-otto.app").trim();

  if (!publicKey || !privateKey) {
    return {
      ok: false,
      error: "Chaves VAPID (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) não configuradas.",
    };
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }

  return { ok: true };
}

export async function sendWebPushToUser(
  userEmail: string,
  payload: WebPushPayload
): Promise<{ sent: number; failed: number; pruned: number }> {
  const check = ensureVapidConfigured();
  if (!check.ok) {
    throw new Error(check.error);
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userEmail },
  });

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  const serialized = JSON.stringify(payload);

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          serialized
        );
        sent += 1;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          pruned += 1;
        } else {
          failed += 1;
          console.error("Web Push delivery error:", statusCode, err?.message);
        }
      }
    })
  );

  return { sent, failed, pruned };
}
