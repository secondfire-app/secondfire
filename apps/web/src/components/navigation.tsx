'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
const items = [['chat', 'Chat', 'M3 4h18v13H8l-5 4Z'], ['stanze', 'Stanze', 'M4 21v-5h6v5M14 21v-8h6v8M4 3h6v7H4ZM14 3h6v6h-6Z'], ['agenti', 'Agenti', 'M5 8h14v13H5ZM12 3v5M9 13v2M15 13v2'], ['documenti', 'Documenti', 'M6 2h8l4 4v16H6ZM14 2v5h4M9 12h6M9 16h6'], ['prove', 'Prove', 'M4 4h16v16H4ZM8 11l3 3 5-6'], ['tracce', 'Tracce', 'M2 12h5l3-8 4 16 3-8h5'], ['azienda', 'Azienda', 'M3 3h18v18H3ZM15 3v18']] as const;
export function Navigation({manageAgents}: {manageAgents: boolean}) {
  const path = usePathname();
  return <nav aria-label="Navigazione principale" className="navigation">{items.filter(([key]) => manageAgents || !['agenti', 'prove', 'tracce'].includes(key)).map(([key, label, icon]) => <Link key={key} href={`/${key}`} aria-current={(path === `/${key}` || path.startsWith(`/${key}/`)) ? 'page' : undefined}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{label}
  </Link>)}</nav>;
}
export function Breadcrumb({company}: {company: string}) {
  const path = usePathname();
  return <header className="workspace-header"><p>{company}<span aria-hidden="true"> / </span>{items.find(([key]) => (path === `/${key}` || path.startsWith(`/${key}/`)))?.[1]}</p><span className="small">Area di lavoro aziendale</span></header>;
}
