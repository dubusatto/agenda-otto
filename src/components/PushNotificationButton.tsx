"use client";

import { useState, useEffect, useRef } from "react";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function PushNotificationButton() {
  const [open, setOpen] = useState(false);
  const [supported, setSupported] = useState(true);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null
  );
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const isPushSupported =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setSupported(isPushSupported);

    if (!isPushSupported) return;

    (async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const existingSub = await reg.pushManager.getSubscription();
        setIsSubscribed(Boolean(existingSub));

        const res = await fetch("/api/push/subscribe");
        if (res.ok) {
          const data = await res.json();
          if (data.vapidPublicKey) {
            setVapidPublicKey(data.vapidPublicKey);
          }
        }
      } catch (err) {
        console.warn("SW check failed:", err);
      }
    })();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const handleSubscribe = async () => {
    setFeedback(null);
    if (!supported) {
      setFeedback("No iPhone, abra a Agenda pelo ícone da Tela de Início para ativar.");
      return;
    }
    if (!vapidPublicKey) {
      setFeedback("Chaves VAPID ainda não configuradas na Vercel.");
      return;
    }

    setLoading(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setFeedback("Permissão negada. Libere em Ajustes → Notificações → Agenda Edu.");
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Erro ao salvar inscrição");
      }

      setIsSubscribed(true);
      setFeedback("Notificações ativadas neste aparelho! Teste abaixo.");
    } catch (err: any) {
      setFeedback(err?.message || "Não foi possível ativar as notificações.");
    } finally {
      setLoading(false);
    }
  };

  const handleUnsubscribe = async () => {
    setFeedback(null);
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const endpoint = sub?.endpoint;
      if (sub) {
        await sub.unsubscribe();
      }
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      setIsSubscribed(false);
      setFeedback("Notificações desativadas neste aparelho.");
    } catch (err: any) {
      setFeedback(err?.message || "Erro ao desativar.");
    } finally {
      setLoading(false);
    }
  };

  const handleSendTest = async () => {
    setFeedback(null);
    setLoading(true);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Erro ao enviar teste");
      }
      if (data.sent > 0) {
        setFeedback(`Teste enviado para ${data.sent} aparelho(s)!`);
      } else {
        setFeedback("Nenhum aparelho inscrito ainda. Clique em Ativar primeiro.");
      }
    } catch (err: any) {
      setFeedback(err?.message || "Falha ao enviar teste.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={isSubscribed ? "Notificações nativas ativas" : "Ativar notificações neste aparelho"}
        className={`relative p-1.5 lg:px-2.5 lg:py-1.5 rounded-full border text-xs font-semibold transition inline-flex items-center gap-1 ${
          isSubscribed
            ? "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"
            : "bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100"
        }`}
      >
        <span>🔔</span>
        {isSubscribed && (
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-2xl shadow-xl p-4 z-50 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-gray-900">Notificações Nativas</span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                isSubscribed
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-gray-100 text-gray-500"
              }`}
            >
              {isSubscribed ? "Ativo" : "Desativado"}
            </span>
          </div>

          <p className="text-xs text-gray-500 leading-relaxed">
            Receba alertas direto na tela bloqueada do iPhone ou computador para tarefas com 🔔 ligado.
          </p>

          {!supported && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
              No iPhone, abra a Agenda pelo ícone da <strong>Tela de Início</strong> para habilitar notificações nativas.
            </p>
          )}

          <div className="flex flex-col gap-2">
            {!isSubscribed ? (
              <button
                type="button"
                disabled={loading}
                onClick={handleSubscribe}
                className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition disabled:opacity-50"
              >
                {loading ? "Ativando..." : "🔔 Ativar neste aparelho"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSendTest}
                  className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition disabled:opacity-50"
                >
                  {loading ? "Enviando..." : "⚡ Enviar notificação de teste"}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleUnsubscribe}
                  className="w-full py-1.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-semibold transition disabled:opacity-50"
                >
                  Desativar neste aparelho
                </button>
              </>
            )}
          </div>

          {feedback && (
            <p className="text-xs text-gray-700 bg-gray-50 border border-gray-200 rounded-lg p-2">
              {feedback}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
