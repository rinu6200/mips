/**
 * Shared Tailwind for `DataTable` wrappers in configurator sections (bordered card + header/body chrome).
 * Column widths differ per table — compose with {@link MY_CONFIGS_DATA_TABLE_SHELL_EXTRA} or
 * {@link IP_DELIVERABLES_DATA_TABLE_SHELL_EXTRA}.
 */
export const CONFIGURATOR_DATA_TABLE_SHELL_BASE = [
  '[&>div]:overflow-hidden [&>div]:rounded-lg [&>div]:border [&>div]:border-border [&>div]:bg-card [&>div]:shadow-none',
  '[&_table]:table-fixed [&_table]:w-full',
  'max-md:[&_.custom-scrollbar]:touch-pan-x',
  '[&_.custom-scrollbar]:[scrollbar-gutter:auto]',
  '[&_thead]:border-b [&_thead]:border-border [&_thead]:shadow-none',
  '[&_th]:bg-muted [&_th]:py-3 [&_th]:text-left [&_th]:text-sm [&_th]:font-bold [&_th]:normal-case [&_th]:tracking-normal [&_th]:text-foreground',
  '[&_tbody]:divide-border',
  '[&>div>div:last-child]:border-t-border',
  '[&_th:last-child]:pr-2 [&_td:last-child]:pr-2',
] as const;

const MY_CONFIGS_DATA_TABLE_SHELL_EXTRA = [
  'max-md:[&_table]:min-w-[1100px]',
  '[&_th:nth-child(1)]:w-[12%] [&_td:nth-child(1)]:max-w-[12%]',
  '[&_th:nth-child(2)]:w-[20%] [&_td:nth-child(2)]:max-w-[20%] [&_td:nth-child(2)]:min-w-[10rem]',
  '[&_th:nth-child(3)]:w-[12%] [&_td:nth-child(3)]:max-w-[12%]',
  '[&_th:nth-child(4)]:w-[22%] [&_td:nth-child(4)]:max-w-[22%] [&_td:nth-child(4)]:min-w-[12rem]',
  '[&_th:nth-child(5)]:w-[14%] [&_td:nth-child(5)]:max-w-[14%]',
  '[&_th:nth-child(6)]:w-[12%] [&_td:nth-child(6)]:max-w-[12%]',
  '[&_th:nth-child(7)]:w-[8%] [&_td:nth-child(7)]:max-w-[8%]',
  '[&_th:nth-child(8)]:w-12 [&_td:nth-child(8)]:w-12 [&_td:nth-child(8)]:max-w-[4rem]',
] as const;

/** Project hub Saved Configs table (no Project column). */
const MY_CONFIGS_WITHOUT_PROJECT_SHELL_EXTRA = [
  'max-md:[&_table]:min-w-[860px]',
  '[&_th:nth-child(1)]:w-[14%] [&_td:nth-child(1)]:max-w-[14%]',
  '[&_th:nth-child(2)]:w-[34%] [&_td:nth-child(2)]:max-w-[34%] [&_td:nth-child(2)]:min-w-[12rem]',
  '[&_th:nth-child(3)]:w-[18%] [&_td:nth-child(3)]:max-w-[18%]',
  '[&_th:nth-child(4)]:w-[14%] [&_td:nth-child(4)]:max-w-[14%]',
  '[&_th:nth-child(5)]:w-[10%] [&_td:nth-child(5)]:max-w-[10%]',
  '[&_th:nth-child(6)]:w-12 [&_td:nth-child(6)]:w-12 [&_td:nth-child(6)]:max-w-[4rem]',
] as const;

const IP_DELIVERABLES_DATA_TABLE_SHELL_EXTRA = [
  'max-md:[&_table]:min-w-[1000px]',
  '[&_th:nth-child(2)]:w-[12%] [&_td:nth-child(2)]:max-w-[12%]',
  '[&_th:nth-child(3)]:w-[10%] [&_td:nth-child(3)]:max-w-[10%]',
  '[&_th:nth-child(4)]:w-[14%] [&_td:nth-child(4)]:max-w-[14%]',
  '[&_th:nth-child(5)]:w-[12%] [&_td:nth-child(5)]:max-w-[12%]',
  '[&_th:nth-child(6)]:w-[12%] [&_td:nth-child(6)]:max-w-[12%]',
  '[&_th:nth-child(7)]:w-[10%] [&_td:nth-child(7)]:max-w-[10%]',
  '[&_th:nth-child(8)]:w-[18%] [&_td:nth-child(8)]:max-w-[18%]',
  '[&_th:nth-child(9)]:w-12 [&_td:nth-child(9)]:w-12 [&_td:nth-child(9)]:max-w-[4rem]',
] as const;

export const MY_CONFIGS_DATA_TABLE_SHELL_CLASS_NAME = [
  ...CONFIGURATOR_DATA_TABLE_SHELL_BASE,
  ...MY_CONFIGS_DATA_TABLE_SHELL_EXTRA,
].join(' ');

export const MY_CONFIGS_WITHOUT_PROJECT_DATA_TABLE_SHELL_CLASS_NAME = [
  ...CONFIGURATOR_DATA_TABLE_SHELL_BASE,
  ...MY_CONFIGS_WITHOUT_PROJECT_SHELL_EXTRA,
].join(' ');

export const IP_DELIVERABLES_DATA_TABLE_SHELL_CLASS_NAME = [
  ...CONFIGURATOR_DATA_TABLE_SHELL_BASE,
  ...IP_DELIVERABLES_DATA_TABLE_SHELL_EXTRA,
].join(' ');
