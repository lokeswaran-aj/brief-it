import type { BriefingCoverTheme } from "@/lib/db/briefing-schema";
import { cn } from "@/lib/utils";

export const COVER_THEME_COLORS: Record<
  BriefingCoverTheme,
  { bg: string; deep: string; surface: string; accent: string }
> = {
  forest: {
    bg: "#1B4D3E",
    deep: "#153E32",
    surface: "#235E4C",
    accent: "#D99B26",
  },
  slate: {
    bg: "#293A40",
    deep: "#202E33",
    surface: "#344A52",
    accent: "#F9F7F2",
  },
  espresso: {
    bg: "#3D3229",
    deep: "#302720",
    surface: "#4D4035",
    accent: "#F9F7F2",
  },
  plum: {
    bg: "#5C5458",
    deep: "#4B4448",
    surface: "#6E656A",
    accent: "#F9F7F2",
  },
};

export function BriefingSwatch({
  theme,
  muted = false,
  className,
}: {
  theme: BriefingCoverTheme;
  muted?: boolean;
  className?: string;
}) {
  const palette = COVER_THEME_COLORS[theme] ?? COVER_THEME_COLORS.forest;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-2.5 shrink-0 rounded-[3px] transition-opacity",
        muted && "opacity-55",
        className,
      )}
      style={{ backgroundColor: palette.bg }}
    />
  );
}

export function BriefingCoverSleeve({
  theme,
  muted = false,
  className,
}: {
  theme: BriefingCoverTheme;
  muted?: boolean;
  className?: string;
}) {
  const palette = COVER_THEME_COLORS[theme] ?? COVER_THEME_COLORS.forest;

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative shrink-0 overflow-hidden rounded-xl select-none",
        muted && "opacity-75 saturate-75",
        className,
      )}
      style={{ backgroundColor: palette.bg }}
    >
      <svg
        viewBox="0 0 128 128"
        fill="none"
        className="size-full"
        preserveAspectRatio="xMidYMid slice"
      >
        <rect width="128" height="128" fill={palette.bg} />

        {theme === "forest" ? (
          <>
            <path d="M0 84L128 56V128H0V84Z" fill={palette.deep} />
            <circle cx="64" cy="64" r="44" fill={palette.surface} />
            <circle
              cx="64"
              cy="64"
              r="53"
              stroke="#F9F7F2"
              strokeOpacity="0.22"
              strokeWidth="0.9"
            />
            <circle
              cx="64"
              cy="64"
              r="39"
              stroke="#F9F7F2"
              strokeOpacity="0.4"
              strokeWidth="1"
            />
            <circle
              cx="64"
              cy="64"
              r="25"
              stroke="#F9F7F2"
              strokeOpacity="0.65"
              strokeWidth="1.15"
            />
            <circle
              cx="64"
              cy="64"
              r="11.5"
              stroke="#F9F7F2"
              strokeOpacity="0.9"
              strokeWidth="1.25"
            />
            <circle cx="64" cy="64" r="3.5" fill={palette.accent} />
          </>
        ) : null}

        {theme === "slate" ? (
          <>
            <path d="M0 92L128 70V128H0V92Z" fill={palette.deep} />
            <line
              x1="22"
              y1="94"
              x2="106"
              y2="94"
              stroke="#F9F7F2"
              strokeOpacity="0.35"
              strokeWidth="1.2"
            />
            <path
              d="M24 88L48 66L68 74L100 38"
              stroke="#F9F7F2"
              strokeOpacity="0.92"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="100" cy="38" r="4.5" fill="#F9F7F2" />
            <circle
              cx="100"
              cy="38"
              r="11"
              stroke="#F9F7F2"
              strokeOpacity="0.3"
              strokeWidth="1"
            />
          </>
        ) : null}

        {theme === "espresso" ? (
          <>
            <path d="M0 78L128 96V128H0V78Z" fill={palette.deep} />
            <circle
              cx="64"
              cy="64"
              r="40"
              stroke="#F9F7F2"
              strokeOpacity="0.55"
              strokeWidth="1.4"
            />
            <path
              d="M64 24A40 40 0 0 1 104 64"
              stroke="#F9F7F2"
              strokeOpacity="0.95"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <line
              x1="64"
              y1="24"
              x2="64"
              y2="104"
              stroke="#F9F7F2"
              strokeOpacity="0.32"
              strokeWidth="1"
            />
            <line
              x1="24"
              y1="64"
              x2="104"
              y2="64"
              stroke="#F9F7F2"
              strokeOpacity="0.32"
              strokeWidth="1"
            />
            <circle cx="64" cy="64" r="3.5" fill="#F9F7F2" />
          </>
        ) : null}

        {theme === "plum" ? (
          <>
            <path d="M0 88L128 62V128H0V88Z" fill={palette.deep} />
            <circle
              cx="64"
              cy="64"
              r="38"
              stroke="#F9F7F2"
              strokeOpacity="0.7"
              strokeWidth="1.4"
            />
            <ellipse
              cx="64"
              cy="64"
              rx="18"
              ry="38"
              stroke="#F9F7F2"
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            <line
              x1="26"
              y1="64"
              x2="102"
              y2="64"
              stroke="#F9F7F2"
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            <line
              x1="31"
              y1="46"
              x2="97"
              y2="46"
              stroke="#F9F7F2"
              strokeOpacity="0.3"
              strokeWidth="1"
            />
            <line
              x1="31"
              y1="82"
              x2="97"
              y2="82"
              stroke="#F9F7F2"
              strokeOpacity="0.3"
              strokeWidth="1"
            />
          </>
        ) : null}
      </svg>
    </div>
  );
}
