import type { ConfigPpaResponse, PpaHierarchyNode } from '@/types/configurator/ppa/ppaApiSchemas';

export const PPA_ROOT_MODULE_ID = 'root';

export type FlatPpaModuleOption = {
  id: string;
  name: string;
  ppa: ConfigPpaResponse | null;
  depth: number;
};

/** Depth-first flatten of a hierarchy tree for Top Module select options. */
export function flattenPpaHierarchy(root: PpaHierarchyNode): FlatPpaModuleOption[] {
  const items: FlatPpaModuleOption[] = [];

  function visit(node: PpaHierarchyNode, pathSegments: string[], depth: number) {
    const id = depth === 0 ? PPA_ROOT_MODULE_ID : pathSegments.join('/');
    items.push({ id, name: node.display_name, ppa: node.ppa, depth });
    for (const child of node.children) {
      visit(child, [...pathSegments, child.display_name], depth + 1);
    }
  }

  visit(root, [root.display_name], 0);
  return items;
}

export function findPpaModuleOption(
  modules: FlatPpaModuleOption[],
  id: string
): FlatPpaModuleOption | undefined {
  return modules.find((module) => module.id === id);
}
