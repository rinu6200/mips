'use client';

import { useSyncExternalStore } from 'react';
import {
  getConfiguratorAuthRevision,
  subscribeConfiguratorAuthRevision,
} from '@/utils/configurator/embedAuth';

/** Current embed-token revision. Updates when a new access token is published. */
export function useConfiguratorAuthRevision(): number {
  return useSyncExternalStore(
    subscribeConfiguratorAuthRevision,
    getConfiguratorAuthRevision,
    () => 0
  );
}
