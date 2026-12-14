import Link from 'next/link';

/** The three parts of "Tập luyện" (owner's choice 14/12/2026): today's workout, the calendar, the coach groups. */
const TABS = [
  { key: 'today', href: '/training', label: 'Hôm nay' },
  { key: 'plan', href: '/training/plan', label: 'Lịch' },
  { key: 'coach', href: '/coach', label: 'Nhóm HLV' },
] as const;

export function TrainingTabs({ on }: { on: (typeof TABS)[number]['key'] }) {
  return (
    <nav className="tt-tabs" aria-label="Tập luyện">
      {TABS.map((t) => (
        <Link key={t.key} href={t.href} className={t.key === on ? 'on' : ''} aria-current={t.key === on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
