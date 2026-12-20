/** Server-safe CSS variable helper for appearance tokens (§2). */
export function appearanceVars(tokens?: Record<string, string>): Record<string, string> {
  const vars: Record<string, string> = {};
  if (!tokens) return vars;
  for (const [k, v] of Object.entries(tokens)) {
    vars[`--store-${k.replace(/[A-Z]/g, (m) => m.toLowerCase())}`] = v;
  }
  return vars;
}
