import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { sendWebPushToUser } from "@/lib/webPushServer";

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sendWebPushToUser(session.user.email, {
      title: "🔔 Teste — Agenda Edu",
      body: "Notificações nativas funcionando perfeitamente neste aparelho!",
      url: "/",
      tag: `test-${Date.now()}`,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to send test push" },
      { status: 500 }
    );
  }
}
