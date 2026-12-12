import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverApi } from '@/features/auth/server-api';
import { Stars } from '@/features/ratings/stars';
import { ApiError } from '@/lib/api-client';

type Props = PageProps<'/users/[username]'>;

async function load(username: string) {
  try {
    const api = await serverApi();
    return await Promise.all([
      api.get('/api/v1/users/{username}', { params: { username } }),
      api.get('/api/v1/users/{username}/ratings', { params: { username } }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return { title: decodeURIComponent(username) };
}

/** A public profile: solved counts and streaks. Never email or code (AC-PROF-1.1). */
export default async function ProfilePage({ params }: Props) {
  const { username } = await params;
  const [profile, ratings] = await load(decodeURIComponent(username));
  const joined = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(
    new Date(profile.createdAt),
  );
  const stats = [
    { label: 'Solved', value: profile.solved.total },
    { label: 'Current streak', value: dayCount(profile.streak.current) },
    { label: 'Best streak', value: dayCount(profile.streak.best) },
    {
      label: 'Rating',
      value:
        ratings.rating === null ? (
          'Not rated yet'
        ) : (
          <span className="flex flex-wrap items-baseline gap-2">
            {ratings.rating} <Stars count={ratings.stars!} />
          </span>
        ),
    },
  ];
  const bars = [
    { label: 'Easy', value: profile.solved.easy, tone: 'bg-success' },
    { label: 'Medium', value: profile.solved.medium, tone: 'bg-warning' },
    { label: 'Hard', value: profile.solved.hard, tone: 'bg-danger' },
  ];
  const most = Math.max(1, ...bars.map((b) => b.value));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">{profile.username}</h1>
        <p className="text-muted">
          Joined {joined}
          {ratings.rank !== null && <> · Rank {ratings.rank}</>}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className="flex flex-col gap-1 rounded-panel border border-line bg-surface p-4"
          >
            <dt className="text-small text-muted">{s.label}</dt>
            <dd className="text-heading font-semibold">{s.value}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="by-difficulty" className="flex flex-col gap-3">
        <h2 id="by-difficulty" className="text-heading font-semibold">
          Solved by difficulty
        </h2>
        <ul className="flex max-w-prose flex-col gap-2">
          {bars.map((b) => (
            <li key={b.label} className="grid grid-cols-[5rem_1fr_3rem] items-center gap-3">
              <span className="text-compact">{b.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                <span
                  className={`block h-full rounded-full ${b.tone} transition-[width] duration-500 ease-out motion-reduce:transition-none`}
                  style={{ width: `${(b.value / most) * 100}%` }}
                />
              </span>
              <span className="text-right text-compact tabular-nums">{b.value}</span>
            </li>
          ))}
        </ul>
      </section>
      {ratings.history.length > 0 && (
        <section aria-labelledby="rating-history" className="flex flex-col gap-3">
          <h2 id="rating-history" className="text-heading font-semibold">
            Weekly contests
          </h2>
          <div className="overflow-x-auto rounded-panel border border-line">
            <table className="w-full text-left text-compact">
              <thead className="bg-sunken text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Contest
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Place
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Change
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Rating
                  </th>
                </tr>
              </thead>
              <tbody>
                {ratings.history.toReversed().map((h) => {
                  const change = h.after - h.before;
                  return (
                    <tr key={h.slug} className="border-t border-line">
                      <td className="px-3 py-2">
                        <Link href={`/contests/${h.slug}`}>{h.title}</Link>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.rank}</td>
                      <td
                        className={`px-3 py-2 text-right tabular-nums ${change > 0 ? 'text-success' : change < 0 ? 'text-danger' : 'text-muted'}`}
                      >
                        {change > 0 ? `+${change}` : change < 0 ? `−${-change}` : '0'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.after}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

const dayCount = (n: number) => (n === 1 ? '1 day' : `${n} days`);
