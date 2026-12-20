import type { Metadata } from 'next';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { KitTools } from '@/components/kits/KitTools';
import { Page } from '@/components/Page';
import { SourceChip } from '@/components/SourceChip';
import { citySlug } from '@/lib/cities';
import { getPopularPlan, getPopularRoutes, getRegions, siteUrl } from '@/lib/server';

interface Props {
  params: Promise<{ city: string; route: string }>;
}

async function find(params: Props['params']) {
  const { city, route } = await params;
  const region = getRegions().regions.find((r) => citySlug(r.id) === city);
  const trip =
    region && (await getPopularRoutes()).find((r) => r.region === region.id && r.id === route);
  return region && trip ? { region, trip, path: `/cities/${city}/${route}` } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await find(params);
  if (!found) return {};
  const t = await getTranslations('city');
  const { from, to } = found.trip;
  const city = found.region.name[(await getLocale()) === 'hi' ? 'hi' : 'en'];
  return {
    title: t('route', { from, to }),
    description: t('routeDescription', { from, to, city }),
    alternates: { canonical: `${siteUrl()}${found.path}` },
  };
}

/** One well-known metro trip: how long, how much, where to change. From the operator's timetable. */
export default async function RoutePage({ params }: Props) {
  const found = await find(params);
  if (!found) notFound();
  const { region, trip } = found;
  const t = await getTranslations('city');
  const tt = await getTranslations('transit');
  const f = await getFormatter();
  const lang = (await getLocale()) === 'hi' ? 'hi' : 'en';
  const plan = await getPopularPlan(region.id, trip.id);
  const time = (iso: string) =>
    f.dateTime(new Date(iso), { timeStyle: 'short', timeZone: 'Asia/Kolkata' });
  const demo = plan?.mode === 'demo';

  return (
    <Page
      title={t('route', { from: trip.from, to: trip.to })}
      note={
        <>
          {region.name[lang]} <SourceChip provenance={demo ? 'demo' : 'official'} />
        </>
      }
    >
      {!plan ? (
        <p role="alert">{t('unavailable')}</p>
      ) : plan.itineraries.length === 0 ? (
        <p>{t('nothing')}</p>
      ) : (
        <>
          <p>
            {t('about', {
              day: f.dateTime(new Date(plan.at), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                timeZone: 'Asia/Kolkata',
              }),
            })}
          </p>
          <ul className="!list-none space-y-3 !p-0" data-testid="route-options">
            {plan.itineraries.slice(0, 3).map((it) => {
              const rides = it.legs.flatMap((l) => (l.kind === 'ride' ? [l] : []));
              return (
                <li key={it.id} className="rounded-lg border border-line bg-surface p-4">
                  <strong>
                    {t('option', {
                      minutes: Math.round((it.doorToDoor.totalSec.value ?? 0) / 60),
                      leave: time(it.departAt),
                      arrive: time(it.arriveAt),
                    })}
                  </strong>
                  <span className="block">
                    {it.fare.value === null
                      ? tt('fareUnavailable')
                      : tt('fare', {
                          amount: f.number(it.fare.value, {
                            style: 'currency',
                            currency: 'INR',
                            maximumFractionDigits: 0,
                          }),
                        })}
                    {', '}
                    {tt('changes', { count: it.transfers })}
                  </span>
                  <ol className="mt-2 text-sm">
                    {rides.map((r) => (
                      <li key={`${r.line.name}-${r.from.name}`}>
                        {t('ride', { line: r.line.name, from: r.from.name, to: r.to.name })}
                      </li>
                    ))}
                  </ol>
                </li>
              );
            })}
          </ul>
          <KitTools
            id={trip.id}
            lists={[]}
            plan={{ regionId: region.id, from: plan.trip.start, to: plan.trip.end }}
          />
          <p className="mt-4 text-sm text-ink-muted" data-testid="route-source">
            {plan.sources.map((s) => `${s.attribution} (${s.licence})`).join('. ')}
          </p>
        </>
      )}
      <p>
        <Link href={`/cities/${citySlug(region.id)}`}>
          {t('title', { city: region.name[lang] })}
        </Link>
      </p>
    </Page>
  );
}
