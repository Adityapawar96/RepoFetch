/**
 * RepoFetch "Brace Pup" logo component built from frontend/public/brand SVGs.
 * - Mark uses `currentColor` (themed via `tone` so light/dark toggle updates it automatically).
 * - Wordmark uses the exact vector paths from logo-light.svg / logo-dark.svg.
 * - Static by default; blinks eyes only while `blinking` is true and reduced motion is off.
 */
const WORDMARK_PATHS = [
  { tx: "116.00", d: "M135 0H440V532H680L964 0H1302L985 581C1155 654 1249 801 1249 1005C1249 1298 1055 1490 716 1490H135ZM440 779V1238H659C846 1238 934 1155 934 1005C934 856 846 779 660 779Z" },
  { tx: "155.17", d: "M633 -22C893 -22 1071 99 1126 285L854 336C822 250 743 204 638 204C487 204 385 298 378 481H1143V565C1143 947 910 1132 618 1132C291 1132 81 898 81 553C81 200 291 -22 633 -22ZM380 669C392 807 478 906 621 906C760 906 839 815 854 669Z" },
  { tx: "190.55", d: "M128 -418H428V179H437C479 89 571 -19 754 -19C1012 -19 1209 185 1209 557C1209 939 1004 1132 756 1132C566 1132 478 1019 437 930H423V1118H128ZM662 222C509 222 421 356 421 558C421 761 508 892 662 892C819 892 902 754 902 558C902 361 818 222 662 222Z" },
  { tx: "228.08", d: "M628 -22C964 -22 1175 210 1175 554C1175 900 964 1132 628 1132C291 1132 81 900 81 554C81 210 291 -22 628 -22ZM628 214C468 214 387 360 387 555C387 753 468 896 628 896C788 896 870 752 870 555C870 360 788 214 628 214Z" },
  { tx: "264.56", d: "M135 0H440V572H1049V821H440V1237H1115V1490H135Z" },
  { tx: "299.40", d: "M633 -22C893 -22 1071 99 1126 285L854 336C822 250 743 204 638 204C487 204 385 298 378 481H1143V565C1143 947 910 1132 618 1132C291 1132 81 898 81 553C81 200 291 -22 633 -22ZM380 669C392 807 478 906 621 906C760 906 839 815 854 669Z" },
  { tx: "334.78", d: "M683 1118H474V1384H174V1118H20V889H174V301C174 96 296 -16 520 -16C580 -16 647 -9 714 11L671 236C649 230 599 223 576 223C503 223 474 256 474 327V889H683Z" },
  { tx: "355.94", d: "M628 -22C896 -22 1085 123 1127 358L848 409C824 288 747 214 631 214C471 214 387 355 387 555C387 757 471 896 631 896C747 896 821 824 846 708L1125 760C1083 990 893 1132 628 1132C291 1132 81 900 81 554C81 210 291 -22 628 -22Z" },
  { tx: "390.86", d: "M428 647C428 795 517 881 645 881C771 881 847 798 847 659V0H1148V711C1148 973 995 1132 763 1132C597 1132 487 1050 422 904V1490H128V0H428Z" },
];

const TONES = {
  theme: { mark: "var(--rf-primary)", text: "var(--rf-text)" },
  light: { mark: "#047857", text: "#111815" },
  dark: { mark: "#34D399", text: "#E8EEEB" },
  current: { mark: "currentColor", text: "currentColor" },
};

export default function Logo({
  size = 24,
  showName = false,
  tone = "theme",
  blinking = false,
  decorative = false,
  className = "",
}) {
  const palette = TONES[tone] || TONES.theme;
  const width = showName ? Math.round(size * 4.35) : size;
  const a11yProps = decorative
    ? { "aria-hidden": true }
    : { role: "img", "aria-label": "RepoFetch" };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={showName ? "0 0 435 100" : "0 0 100 100"}
      width={width}
      height={size}
      data-blinking={blinking ? "true" : undefined}
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      style={showName ? undefined : { color: palette.mark }}
      {...a11yProps}
    >
      <g
        style={showName ? { color: palette.mark } : undefined}
        stroke="currentColor"
      >
        <path
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M31 13C17 13 22 30 20 40C19 46 13 49 8 50C13 51 19 54 20 60C22 70 17 87 31 87M69 13C83 13 78 30 80 40C81 46 87 49 92 50C87 51 81 54 80 60C78 70 83 87 69 87"
        />
        <path
          fill="currentColor"
          strokeWidth="5"
          strokeLinejoin="round"
          d="M41 55h18L50 65Z"
        />
        <path
          fill="none"
          strokeWidth="4.5"
          strokeLinecap="round"
          d="M50 66q-3 10-12 7M50 66q3 10 12 7"
        />
      </g>
      <g
        style={showName ? { color: palette.mark } : undefined}
        fill="currentColor"
        className="rf-logo-eyes"
      >
        <circle cx="39" cy="40" r="6" />
        <circle cx="61" cy="40" r="6" />
      </g>
      {showName && (
        <g fill={palette.text}>
          {WORDMARK_PATHS.map((p) => (
            <path
              key={p.tx}
              transform={`translate(${p.tx} 72) scale(0.03027 -0.03027)`}
              d={p.d}
            />
          ))}
        </g>
      )}
    </svg>
  );
}
