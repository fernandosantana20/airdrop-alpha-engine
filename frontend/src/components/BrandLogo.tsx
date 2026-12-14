"use client";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
  subtitle?: string;
}

export function BrandLogo({
  size = "md",
  showSubtitle = false,
  subtitle = "Web3 Intelligence · Due Diligence · Alpha Radars",
}: BrandLogoProps) {
  const iconBox =
    size === "lg"
      ? "h-12 w-12 rounded-2xl"
      : size === "sm"
      ? "h-8 w-8 rounded-lg"
      : "h-9 w-9 rounded-xl";

  const titleClass =
    size === "lg"
      ? "text-xl tracking-tight"
      : size === "sm"
      ? "text-sm tracking-tight"
      : "text-base tracking-tight";

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div
        className={`relative flex ${iconBox} items-center justify-center shrink-0 border border-brand/30 bg-gradient-to-br from-[#0E1525] to-[#07090F] shadow-sm shadow-brand/15`}
      >
        <svg
          viewBox="0 0 64 64"
          fill="none"
          className="h-[72%] w-[72%]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="aa-brand-grad"
              x1="14"
              y1="10"
              x2="50"
              y2="52"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#00E599" />
              <stop offset="100%" stopColor="#06B6D4" />
            </linearGradient>
          </defs>
          {/* Subtle radar arc */}
          <path
            d="M12 36C12 24.954 20.954 16 32 16C43.046 16 52 24.954 52 36"
            stroke="#00E599"
            strokeOpacity="0.28"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          {/* Geometric Alpha Prism */}
          <path
            d="M32 13L49 49H40.6L37.3 41.2H26.7L23.4 49H15L32 13Z"
            fill="url(#aa-brand-grad)"
          />
          <path d="M32 25.5L28.8 34.4H35.2L32 25.5Z" fill="#07090F" />
          {/* Alpha Beacon */}
          <circle cx="32" cy="12" r="3.2" fill="#00E599" />
        </svg>
      </div>

      <div className="min-w-0">
        <div className={`font-display flex items-center gap-1 font-bold leading-none ${titleClass}`}>
          <span className="text-fg">Airdrop</span>
          <span className="bg-gradient-to-r from-emerald-500 to-cyan-500 dark:from-[#00E599] dark:to-[#06B6D4] bg-clip-text text-transparent">
            Alpha
          </span>
        </div>
        {showSubtitle && (
          <p className="mt-1 hidden truncate text-[11px] text-fg-muted md:block">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
