/**
 * Compact RepoFetch terminal-prompt logo mark (emerald tile + `>_` glyph).
 * Matches the landing page hero mark and PRODUCT.md brand commitment.
 */
export default function BrandMark({ className = "h-5 w-5 shrink-0" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="var(--rf-primary)" />
      <path
        d="M8.2 9.2L11 12L8.2 14.8M12.5 15H16"
        stroke="var(--rf-on-primary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
