export const protectedProjectRefs = ['nbuwnbcnhzgkvjteggfb', 'loguqemvodoawcnafhli'];
export const productionFrontend = 'https://final-spartment.vercel.app';
export const productionBackend = 'https://final-spartment-1.onrender.com';

export function stagingIdentity(env = process.env) {
  if (env.APP_ENV !== 'staging') return {};
  const ref = env.STAGING_PROJECT_REF;
  if (!/^[a-z]{20}$/.test(ref || '') || protectedProjectRefs.includes(ref))
    throw new Error('Staging requires a separate Supabase project reference.');
  if (new URL(env.SUPABASE_URL).origin !== `https://${ref}.supabase.co`)
    throw new Error('Staging Supabase URL does not match its declared test project.');
  const origins = (env.FRONTEND_ORIGIN || '').split(',').map(value => value.trim());
  if (!origins.length || origins.some(value => !value || value === productionFrontend || new URL(value).protocol !== 'https:'))
    throw new Error('Staging requires its own HTTPS frontend origin.');
  return { environment: 'staging', testProjectRef: ref };
}
