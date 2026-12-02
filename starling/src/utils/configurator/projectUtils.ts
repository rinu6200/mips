import type { ConfiguratorProjectColorTag } from '../../types/configurator/configStudio/myProjectsTypes';

/** Classes for the project initials badge background + text. */
export function projectColorMarkClass(colorTag?: ConfiguratorProjectColorTag | null): string {
  const tag = colorTag ?? 'orange';
  switch (tag) {
    case 'orange':
      return 'bg-brand-primary/10 text-brand-primary';
    case 'blue':
      return 'bg-sky-100 text-sky-800';
    case 'teal':
      return 'bg-teal-100 text-teal-800';
    case 'violet':
      return 'bg-accent-violet/15 text-accent-violet';
    case 'rose':
      return 'bg-rose-100 text-rose-800';
    default:
      return 'bg-brand-primary/10 text-brand-primary';
  }
}

/** Two-letter initials from a project title (words or first characters). */
export function getProjectInitials(title: string): string {
  const t = title.trim();
  if (!t) return '—';
  const parts = t.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    /* istanbul ignore next */
    const a = parts[0][0] ?? '';
    /* istanbul ignore next */
    const b = parts[parts.length - 1][0] ?? '';
    return (a + b).toUpperCase();
  }
  return t.slice(0, 2).toUpperCase();
}
