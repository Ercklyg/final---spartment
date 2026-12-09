// Resolve credentials inside the hosted project's environment only. No key is
// bundled with the function or sent to a browser.
export function resolveServiceKey(env) {
  const explicit = env.get('SPARTMENT_SERVICE_KEY');
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  let named = {};
  try { named = JSON.parse(env.get('SUPABASE_SECRET_KEYS') || '{}') || {}; } catch { /* Fail closed unless a supported server key exists. */ }
  const candidates = [named.spartment_production, env.get('SUPABASE_SERVICE_ROLE_KEY'), named.default];
  return candidates.find(key => typeof key === 'string' && key.trim())?.trim() || null;
}
