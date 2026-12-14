"use client";

import { useState } from "react";
import { Eye, EyeOff, Loader2, Lock, ShieldCheck } from "lucide-react";
import type { UserProfile } from "@/types/airdrop";
import { api, setStoredAuthToken } from "@/lib/api";
import { ThemeToggle } from "./ThemeToggle";

interface AuthScreenProps {
  initialized: boolean;
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthScreen({ initialized, onAuthenticated }: AuthScreenProps) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = initialized
        ? await api.authLogin({
            username: username.trim(),
            password,
          })
        : await api.authSetup({
            username: username.trim(),
            display_name: displayName.trim() || username.trim(),
            password,
          });
      setStoredAuthToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha na autenticação."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-canvas text-fg">
            {initialized ? (
              <Lock className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
            )}
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-fg">
              Airdrop Alpha
            </h1>
            <p className="text-[11px] text-fg-muted">
              {initialized
                ? "Acesso privado · Faça login para continuar"
                : "Setup inicial · Criar conta de Desenvolvedor"}
            </p>
          </div>
        </div>

        {!initialized && (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] text-emerald-700 dark:text-emerald-300">
            Crie sua conta principal de <strong>Desenvolvedor</strong>. Todos os projetos já analisados serão vinculados automaticamente a ela e o setup será travado em seguida.
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-secondary">
              Usuário
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={initialized ? "seu.usuario" : "ex: fernando"}
              className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
            />
          </div>

          {!initialized && (
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-secondary">
                Nome de exibição
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="ex: Fernando Santana"
                className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-fg-secondary">
              Senha
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={initialized ? 1 : 6}
                autoComplete={initialized ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={initialized ? "Sua senha" : "Mínimo 6 caracteres"}
                className="w-full rounded-lg border border-border bg-canvas py-2 pl-3 pr-9 text-base sm:text-xs text-fg placeholder:text-fg-muted focus:border-border-strong focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg"
                tabIndex={-1}
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-btn py-2.5 text-xs font-semibold text-btn-fg transition hover:opacity-90 disabled:opacity-50"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {initialized ? "Entrar" : "Criar Conta de Desenvolvedor"}
          </button>
        </form>
      </div>
    </div>
  );
}
