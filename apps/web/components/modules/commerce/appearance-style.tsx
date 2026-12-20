'use client';

import { useMemo } from 'react';

/** Inject appearance design tokens (§2) as CSS variables for store pages. */
export function useAppearanceStyle(tokens?: Record<string, string>) {
  return useMemo(() => {
    if (!tokens) return undefined;
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(tokens)) {
      vars[`--store-${k.replace(/[A-Z]/g, (m) => m.toLowerCase())}`] = v;
    }
    return vars as unknown as React.CSSProperties;
  }, [tokens]);
}
