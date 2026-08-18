import { redirect } from 'next/navigation';
import { getServerUser } from '@/lib/server-api';

// Server Component: fetches the authenticated user on the server. This only
// works because getServerUser() forwards the incoming request's cookies by
// hand (see lib/server-api.ts) — a plain server-side fetch() would not carry
// the browser's session cookie automatically.
export default async function DashboardPage() {
  const user = await getServerUser();
  if (!user) redirect('/login');

  return (
    <main className="mx-auto max-w-sm p-8">
      <h1 className="text-xl font-semibold">Welcome, {user.name}</h1>
      <a href="/security/passkeys" className="mt-4 inline-block text-sm underline">
        Manage passkeys
      </a>
    </main>
  );
}
