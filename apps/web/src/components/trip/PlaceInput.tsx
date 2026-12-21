'use client';

import type { LngLat, MapProfile, Place } from '@scarride/geo-core';
import { Building2, LocateFixed, MapPin, Plane, TrainFrontTunnel, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { placeDetails, searchPlaces, TripApiError } from '@/lib/trip/api';
import { useVoiceSearch, VoiceButton, VoiceNote } from './VoiceSearch';

export interface ChosenPlace {
  id: string;
  name: string;
  secondary?: string;
  location: LngLat;
  /** The map service it came from. Google's places may not be kept (ADR-002). */
  profile?: MapProfile;
}

/** The open map's search only has names in English letters. */
const DEVANAGARI = /[\u0900-\u097F]/;
const KIND_ICON = { station: TrainFrontTunnel, airport: Plane, locality: Building2 } as const;

/**
 * Place search box (WAI-ARIA combobox with a listbox popup). Suggestions come
 * from the map's own profile; picking one resolves its location.
 */
export function PlaceInput({
  label,
  placeholder,
  value,
  onChange,
  apiUrl,
  getSession,
  near,
  lang,
  onLocate,
  onSessionError,
  testId,
}: {
  label: string;
  placeholder: string;
  value: ChosenPlace | null;
  onChange: (p: ChosenPlace | null) => void;
  apiUrl: string;
  getSession: () => Promise<{ sessionId: string } | null>;
  near?: LngLat;
  lang: string;
  onLocate?: () => void;
  /** The API refused the map session (switch maps or renew it). */
  onSessionError: (code: string) => void;
  testId: string;
}) {
  const t = useTranslations('trip');
  const id = useId();
  const listId = `${id}-list`;
  const [text, setTextState] = useState(value?.name ?? '');
  /**
   * The browser owns the box's text and we follow it. A controlled box would put back its own
   * value when typing lands while the page is still starting up, and the typing would be lost.
   */
  function setText(next: string) {
    setTextState(next);
    if (input.current && input.current.value !== next) input.current.value = next;
  }
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Place[]>([]);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState<'idle' | 'searching' | 'none' | 'error'>('idle');
  const [source, setSource] = useState('');
  const profile = useRef<MapProfile>(undefined);
  const token = useRef<string>('');
  const abort = useRef<AbortController | null>(null);

  const input = useRef<HTMLInputElement>(null);
  /** The text was typed here, so the place that goes with it must not overwrite it. */
  const typed = useRef(false);
  /** The place whose name the box shows. At the start that is already in the box. */
  const shown = useRef(value);
  useEffect(() => {
    if (value === shown.current) return;
    shown.current = value;
    if (typed.current) typed.current = false;
    else setText(value?.name ?? '');
  }, [value]);
  // On a slow phone people type before this code runs. What they typed stands. Runs once.
  useLayoutEffect(() => {
    const early = input.current?.value;
    if (!early || early === text) return;
    setTextState(early);
    if (document.activeElement === input.current) setOpen(true);
  }, []);

  /** Counts edits, so that a place that arrives after the rider typed on does not undo it. */
  const edits = useRef(0);
  function forget() {
    if (!value) return;
    typed.current = true;
    onChange(null);
  }
  const voice = useVoiceSearch((heard, done) => {
    edits.current++;
    setText(heard);
    forget();
    if (!done) return;
    // Opens the list as if it had been typed.
    input.current?.focus();
    setOpen(true);
  });

  // Debounced search while typing.
  useEffect(() => {
    const q = text.trim();
    if (!open || q.length < 2 || q === value?.name) return;
    const timer = setTimeout(async () => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setStatus('searching');
      try {
        const s = await getSession();
        if (!s) return setStatus('error');
        token.current ||= crypto.randomUUID();
        const res = await searchPlaces(
          apiUrl,
          { sessionId: s.sessionId, q, near, sessionToken: token.current, lang },
          ctrl.signal,
        );
        setItems(res.value ?? []);
        setSource(res.source);
        profile.current = res.profile;
        setActive(-1);
        setStatus((res.value ?? []).length ? 'idle' : 'none');
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (
          err instanceof TripApiError &&
          (err.code === 'profile-unavailable' || err.code === 'session-expired')
        )
          onSessionError(err.code);
        setStatus('error');
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [text, open, apiUrl, getSession, near, lang, value?.name, onSessionError]);

  async function choose(p: Place) {
    const before = edits.current;
    setOpen(false);
    setItems([]);
    let location = p.location;
    if (!location) {
      const s = await getSession();
      if (!s) return;
      const res = await placeDetails(apiUrl, {
        sessionId: s.sessionId,
        id: p.id,
        sessionToken: token.current,
        lang,
      }).catch(() => null);
      location = res?.place?.location;
    }
    token.current = ''; // a session ends when a place is picked
    if (location && edits.current === before)
      onChange({
        id: p.id,
        name: p.name,
        ...(p.secondary ? { secondary: p.secondary } : {}),
        location,
        ...(profile.current ? { profile: profile.current } : {}),
      });
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && open && active >= 0 && items[active]) {
      e.preventDefault();
      void choose(items[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const showList = open && text.trim().length >= 2 && text.trim() !== value?.name;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <div className="flex items-center gap-1 rounded-md border border-line bg-bg focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-focus">
          <input
            ref={input}
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            defaultValue={text}
            placeholder={placeholder}
            onChange={(e) => {
              edits.current++;
              setTextState(e.target.value);
              setOpen(true);
              forget();
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKey}
            className="h-11 min-w-0 flex-1 bg-transparent px-3 text-ink outline-none placeholder:text-ink-muted"
            data-testid={testId}
          />
          {voice.supported && (!text || voice.state === 'listening') && (
            <VoiceButton voice={voice} field={label} testId={`${testId}-voice`} />
          )}
          {text && voice.state !== 'listening' && (
            <button
              type="button"
              onClick={() => {
                edits.current++;
                setText('');
                onChange(null);
              }}
              className="grid size-[36px] shrink-0 place-items-center rounded text-ink-muted hover:text-ink"
              aria-label={t('clear', { field: label })}
            >
              <X aria-hidden size={16} />
            </button>
          )}
          {onLocate && (
            <button
              type="button"
              onClick={onLocate}
              className="mr-1 grid size-[36px] shrink-0 place-items-center rounded text-link hover:bg-surface-2"
              aria-label={t('useMyLocation')}
              title={t('useMyLocation')}
              data-testid="use-my-location"
            >
              <LocateFixed aria-hidden size={18} />
            </button>
          )}
        </div>
        {showList && (
          <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-line bg-surface shadow-2">
            <ul
              id={listId}
              role="listbox"
              aria-label={label}
              className="max-h-72 overflow-y-auto py-1"
            >
              {items.map((p, i) => {
                const Icon = KIND_ICON[p.kind as keyof typeof KIND_ICON] ?? MapPin;
                return (
                  <li
                    key={p.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void choose(p)}
                    className={`flex cursor-pointer items-start gap-2 px-3 py-2 ${i === active ? 'bg-surface-2' : ''}`}
                    data-testid="place-option"
                  >
                    <Icon aria-hidden size={16} className="mt-0.5 shrink-0 text-ink-muted" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{p.name}</span>
                      {p.secondary && (
                        <span className="block truncate text-sm text-ink-muted">{p.secondary}</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p
              className="border-t border-line px-3 py-1.5 text-xs text-ink-muted"
              aria-live="polite"
            >
              {status === 'searching'
                ? t('searching')
                : status === 'none'
                  ? t(
                      profile.current !== 'G' && DEVANAGARI.test(text)
                        ? 'noPlacesHindi'
                        : 'noPlaces',
                    )
                  : status === 'error'
                    ? t('searchFailed')
                    : source && t('searchSource', { source })}
            </p>
          </div>
        )}
      </div>
      <VoiceNote voice={voice} />
    </div>
  );
}
