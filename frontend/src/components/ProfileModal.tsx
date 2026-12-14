"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Droplets,
  KeyRound,
  Loader2,
  Move,
  RotateCcw,
  Send,
  Sun,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import type { UserProfile } from "@/types/airdrop";
import { api } from "@/lib/api";

interface ProfileModalProps {
  user: UserProfile;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onOpenPassword: () => void;
  onOpenTelegram: () => void;
}

const CANVAS_SIZE = 256;

export function ProfileModal({
  user,
  onClose,
  onUserUpdated,
  onOpenPassword,
  onOpenTelegram,
}: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(user.display_name);
  const [imageSrc, setImageSrc] = useState<string | null>(user.avatar_url || null);
  const [removedAvatar, setRemovedAvatar] = useState(false);

  // Mini editor controls
  const [zoom, setZoom] = useState(1);
  const [brightness, setBrightness] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [hasEditedImage, setHasEditedImage] = useState(false);

  // Dragging state
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);

  // Render image onto 256x256 canvas whenever image or adjustments change
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.save();

    // Circular clip for clean preview
    ctx.beginPath();
    ctx.arc(CANVAS_SIZE / 2, CANVAS_SIZE / 2, CANVAS_SIZE / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    // Dark fallback background
    ctx.fillStyle = "#111111";
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Apply brightness & saturation filters
    ctx.filter = `brightness(${brightness}%) saturate(${saturation}%)`;

    // Cover-fit base scale
    const baseScale = Math.max(CANVAS_SIZE / img.width, CANVAS_SIZE / img.height);
    const drawW = img.width * baseScale * zoom;
    const drawH = img.height * baseScale * zoom;

    const maxPanX = Math.max(0, (drawW - CANVAS_SIZE) / 2);
    const maxPanY = Math.max(0, (drawH - CANVAS_SIZE) / 2);
    const clampedX = Math.max(-maxPanX, Math.min(maxPanX, offset.x));
    const clampedY = Math.max(-maxPanY, Math.min(maxPanY, offset.y));

    const dx = (CANVAS_SIZE - drawW) / 2 + clampedX;
    const dy = (CANVAS_SIZE - drawH) / 2 + clampedY;

    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }, [zoom, brightness, saturation, offset]);

  useEffect(() => {
    if (!imageSrc) {
      imgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      renderCanvas();
    };
    img.src = imageSrc;
  }, [imageSrc, renderCanvas]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Selecione um arquivo de imagem válido (JPG, PNG ou WebP).");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError("Imagem muito grande (máximo 12 MB).");
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageSrc(reader.result);
        setRemovedAvatar(false);
        setZoom(1);
        setBrightness(100);
        setSaturation(100);
        setOffset({ x: 0, y: 0 });
        setHasEditedImage(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetAdjustments = () => {
    setZoom(1);
    setBrightness(100);
    setSaturation(100);
    setOffset({ x: 0, y: 0 });
    setHasEditedImage(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageSrc) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset({
      x: dragStartRef.current.ox + dx,
      y: dragStartRef.current.oy + dy,
    });
    setHasEditedImage(true);
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(false);
    try {
      let avatarPayload: string | undefined = undefined;
      if (removedAvatar) {
        avatarPayload = "";
      } else if (imageSrc && hasEditedImage && canvasRef.current) {
        // Export crisp 256x256 JPEG with all zoom, pan, brightness & saturation baked in
        renderCanvas();
        avatarPayload = canvasRef.current.toDataURL("image/jpeg", 0.86);
      }

      const updated = await api.updateProfile({
        display_name: displayName.trim(),
        ...(avatarPayload !== undefined ? { avatar_url: avatarPayload } : {}),
      });
      onUserUpdated(updated);
      setHasEditedImage(false);
      setSavedMsg(true);
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar perfil.");
    } finally {
      setSaving(false);
    }
  };

  const initials = (displayName || user.username)
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-canvas shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-fg">Meu Perfil &amp; Foto</h2>
            <p className="font-mono-code text-[11px] text-fg-muted">
              @{user.username} · {user.role === "developer" ? "Desenvolvedor" : "Convidado"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-border bg-canvas p-1.5 text-fg-muted hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Interactive Photo Preview & Mini Editor */}
          <div className="flex flex-col items-center rounded-xl border border-border bg-surface p-4">
            <div className="relative">
              {imageSrc ? (
                <canvas
                  ref={canvasRef}
                  width={CANVAS_SIZE}
                  height={CANVAS_SIZE}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className={`h-44 w-44 rounded-full border-2 border-border-strong shadow-md touch-none select-none ${
                    dragging ? "cursor-grabbing" : "cursor-grab"
                  }`}
                />
              ) : (
                <div className="flex h-44 w-44 items-center justify-center rounded-full border-2 border-dashed border-border bg-canvas text-3xl font-bold text-fg-muted">
                  {initials}
                </div>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Escolher foto"
                className="absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full border border-border bg-btn text-btn-fg shadow-md transition hover:opacity-90"
              >
                <Camera className="h-4 w-4" />
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-border-strong hover:text-fg"
              >
                <Camera className="h-3.5 w-3.5" />
                {imageSrc ? "Trocar foto" : "Adicionar foto"}
              </button>
              {imageSrc && (
                <>
                  <button
                    type="button"
                    onClick={handleResetAdjustments}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-fg-muted transition hover:border-border-strong hover:text-fg"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Resetar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImageSrc(null);
                      setRemovedAvatar(true);
                      setHasEditedImage(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-rose-600 transition hover:border-rose-500/40 dark:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remover
                  </button>
                </>
              )}
            </div>

            {/* Sliders: Zoom, Brightness, Saturation */}
            {imageSrc && (
              <div className="mt-4 w-full space-y-3 border-t border-border pt-3.5">
                <p className="flex items-center justify-center gap-1 text-[11px] text-fg-muted">
                  <Move className="h-3 w-3" />
                  Arraste a foto para enquadrar e ajuste abaixo
                </p>

                {/* Zoom */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-fg-secondary">
                      <ZoomIn className="h-3.5 w-3.5 text-fg-muted" />
                      Zoom
                    </span>
                    <span className="font-mono-code text-[11px] text-fg">
                      {zoom.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => {
                      setZoom(parseFloat(e.target.value));
                      setHasEditedImage(true);
                    }}
                    className="w-full accent-emerald-500"
                  />
                </div>

                {/* Brightness */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-fg-secondary">
                      <Sun className="h-3.5 w-3.5 text-fg-muted" />
                      Brilho
                    </span>
                    <span className="font-mono-code text-[11px] text-fg">
                      {brightness}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={150}
                    step={1}
                    value={brightness}
                    onChange={(e) => {
                      setBrightness(parseInt(e.target.value, 10));
                      setHasEditedImage(true);
                    }}
                    className="w-full accent-emerald-500"
                  />
                </div>

                {/* Saturation */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-fg-secondary">
                      <Droplets className="h-3.5 w-3.5 text-fg-muted" />
                      Saturação
                    </span>
                    <span className="font-mono-code text-[11px] text-fg">
                      {saturation}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={1}
                    value={saturation}
                    onChange={(e) => {
                      setSaturation(parseInt(e.target.value, 10));
                      setHasEditedImage(true);
                    }}
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Display Name */}
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-secondary">
              Nome de exibição
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-base sm:text-xs text-fg focus:border-border-strong focus:outline-none"
            />
          </div>

          {/* Quick Account Shortcuts */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPassword();
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Alterar Senha
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTelegram();
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-fg-secondary transition hover:border-border-strong hover:text-fg"
            >
              <Send className="h-3.5 w-3.5" />
              Meu Telegram
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {savedMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Perfil e foto salvos com sucesso!
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-btn py-2.5 text-xs font-semibold text-btn-fg transition hover:opacity-90 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Salvar Perfil
          </button>
        </form>
      </div>
    </div>
  );
}
