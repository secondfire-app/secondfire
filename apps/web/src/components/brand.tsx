import Link from 'next/link';
export function Brand() {
  return <Link href="/azienda" className="brand" aria-label="Koala Manager">
    <svg viewBox="0 0 32 32" className="brand-mark" aria-hidden="true"><circle cx="8" cy="11" r="5"/><circle cx="24" cy="11" r="5"/><ellipse cx="16" cy="18" rx="9" ry="10"/><ellipse cx="16" cy="18" rx="3" ry="4" fill="var(--color-primary)"/><circle cx="11" cy="15" r="1.5" fill="var(--color-primary)"/><circle cx="21" cy="15" r="1.5" fill="var(--color-primary)"/></svg>
    <span><span className="brand-name">koala</span><span className="brand-caption">manager</span></span>
  </Link>;
}
