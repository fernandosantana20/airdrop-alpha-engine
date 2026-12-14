"use client";

import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, X } from "lucide-react";
import type { UserProfile } from "@/types/airdrop";
import { api } from "@/lib/api";

interface ChangePasswordModalProps {
  user: UserProfile;
  isFirstLoginPrompt?: boolean;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
}

export function ChangePasswordModal({
  user,
  isFirstLoginPrompt = false,
  onClose,
  onUserUpdated,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError("A nova senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("A confirmação da nova senha não confere.");
      return;
    }

    setSaving(true);
    try {
      const updated = await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      onUserUpdated(updated);
      setDone(true);
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar senha.");
    } finally {
      setSaving(false);
    }
  };

  const handleDismiss = async () => {
    if (!isFirstLoginPrompt) {
      onClose();
      return;
    }
    setDismissing(true);
    try {
      const updated = await api.dismissPasswordPrompt();
      onUserUpdated(updated);
    } catch {
      // ignore
    } finally {
      setDismissing(false);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-border bg-canvas p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-fg">
              {isFirstLoginPrompt
                ? "Primeiro Acesso — Definir Nova Senha"
                : "Atualizar Minha Senha"}
            </h2>
          </div>
          <button
            onClick={handleDismiss}
            className="rounded-lg border border-border bg-surface p-1 text-fg-muted hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isFirstLoginPrompt && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
            Bem-vindo, <strong>{user.display_name}</strong>! Se quiser, já pode trocar sua senha inicial agora por uma senha pessoal — ou clicar em &quot;Fazer depois&quot; e trocar quando preferir.
          </div>
        )}

        {done ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
            <p className="text-sm font-semibold text-fg">
              Senha atualizada com sucesso!
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-secondary">
                Senha atual
              </label>
              <div className="relative">
                <input
                  type={showPass ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Digite sua senha atual"
                  className="w-full rounded-lg border border-border bg-surface py-2 pl-3 pr-9 text-base sm:text-xs text-fg focus:border-border-strong focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg"
                  tabIndex={-1}
                >
                  {showPass ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-fg-secondary">
                Nova senha
              </label>
              <input
                type={showPass ? "text" : "password"}
                required
                minLength={6}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-base sm:text-xs text-fg focus:border-border-strong focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-fg-secondary">
                Confirmar nova senha
              </label>
              <input
                type={showPass ? "text" : "password"}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-base sm:text-xs text-fg focus:border-border-strong focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-btn px-4 py-2 text-xs font-semibold text-btn-fg transition hover:opacity-90 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Atualizar Senha
              </button>
              {isFirstLoginPrompt && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  disabled={dismissing}
                  className="rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-medium text-fg-secondary hover:border-border-strong hover:text-fg"
                >
                  Fazer depois
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
