/** Hosts the API used to run on. Phones signed in there move to the current host (same database, so the sign-in stays valid). */
const RETIRED_HOSTS = ['https://runcheer-api.onrender.com'];

export function currentServerUrl(saved: string | null | undefined, fallback: string): string {
  const url = saved?.trim().replace(/\/+$/, '');
  if (!url) return fallback;
  return RETIRED_HOSTS.includes(url) ? fallback : url;
}
