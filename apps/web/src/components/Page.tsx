import type { ReactNode } from 'react';

export function Page({
  title,
  children,
  note,
}: {
  title: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 lg:py-10">
      <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">{title}</h1>
      {note && <p className="mt-2 text-sm text-ink-muted">{note}</p>}
      <div className="prose-sr mt-4">{children}</div>
    </div>
  );
}
