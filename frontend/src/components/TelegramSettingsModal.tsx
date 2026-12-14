"use client";

import { useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Send, X } from "lucide-react";
import type { UserProfile } from "@/types/airdrop";
import { api } from "@/lib/api";

interface TelegramSettingsModalProps {
  user: UserProfile;
  serverTelegramReady: boolean;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
}

export function TelegramSettingsModal({
  user,
  serverTelegramReady,
  onClose,
  onUserUpdated,
}: TelegramSettingsModalProps) {
  const [chatId, setChatId] = useState(user.telegram_chat_id || "");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const isConnected = Boolean(
    user.telegram_chat_id || (user.role === "developer" && serverTelegramReady)
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const updated = await api.updateTelegram(chatId.trim() || null);
      onUserUpdated(updated);
      setStatusMsg({
        type: "success",
        text: updated.telegram_chat_id
          ? "Telegram conectado! Agora clique em 'Testar Alerta' para confirmar."
          : "Chat ID removido da sua conta.",
      });
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar Chat ID.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await api.testTelegram();
      setStatusMsg({
        type: res.sent ? "success" : "error",
        text: res.sent
          ? "Alerta de teste enviado! Verifique o bot no seu Telegram."
          : `Não foi possível enviar: ${res.reason}`,
      });
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao enviar teste.",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-border bg-canvas p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-fg">
              Alertas no Meu Telegram
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-border bg-surface p-1 text-fg-muted hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-2 text-xs">
          <span className="text-fg-secondary">Status da sua conta</span>
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              isConnected
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          >
            {isConnected && <CheckCircle2 className="h-3.5 w-3.5" />}
            {isConnected ? "Conectado" : "Não configurado"}
          </span>
        </div>

        {/* 2-step guide */}
        <div className="mt-3 space-y-2 rounded-xl border border-border bg-surface/60 p-3 text-[11px] text-fg-secondary">
          <p className="font-semibold text-fg">Como conectar em 2 passos:</p>
          <p>
            <strong>1.</strong> Abra o bot{" "}
            <a
              href="https://t.me/fsantanafilm_airdrop_bot"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              @fsantanafilm_airdrop_bot
              <ExternalLink className="h-2.5 w-2.5" />
            </a>{" "}
            no Telegram e clique em <strong>Iniciar (/start)</strong>.
          </p>
          <p>
            <strong>2.</strong> Pegue seu número de Chat ID no{" "}
            <a
              href="https://t.me/userinfobot"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              @userinfobot
              <ExternalLink className="h-2.5 w-2.5" />
            </a>{" "}
            e cole abaixo para receber alertas automáticos apenas dos <strong>seus</strong> projetos.
          </p>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-secondary">
              Seu Telegram Chat ID
            </label>
            <input
              type="text"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              placeholder={
                user.role === "developer" && serverTelegramReady
                  ? "Usando Chat ID padrão do servidor (ou informe outro)"
                  : "Ex: 49967820"
              }
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono-code text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
            />
          </div>

          {statusMsg && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                statusMsg.type === "success"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : statusMsg.type === "error"
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : "border-border bg-surface text-fg-secondary"
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-btn px-4 py-2 text-xs font-semibold text-btn-fg transition hover:opacity-90 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Salvar Chat ID
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !isConnected}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-medium text-fg-secondary transition hover:border-border-strong hover:text-fg disabled:opacity-40"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Testar Alerta
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
