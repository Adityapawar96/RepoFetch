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
      <rect width="24" height="24" rx="6" fill="var(--rf-primary)" />
      <path
        d="M7 8.5L11 12L7 15.5M12.5 15.5H17"
        stroke="var(--rf-on-primary)"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
