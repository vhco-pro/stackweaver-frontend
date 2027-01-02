// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { useId, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { teamsApi, type Team } from '@/api/client';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SearchField } from '@/components/ui/search-field';
import { PickerBox } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useMountEffect } from '@/hooks/useMountEffect';

type TeamChoice = Pick<Team, 'id' | 'name'>;

export function TeamPicker({ org, excludedIds, selected, onSelect, disabled }: {
  org: string;
  excludedIds: readonly string[];
  selected?: TeamChoice;
  onSelect: (team: TeamChoice) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [q, setQuery] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const firstResult = () => results.current?.querySelector<HTMLElement>('[role=menuitem]:not([data-disabled])');
  useMountEffect(() => () => clearTimeout(timer.current));

  const searching = text.trim() !== q;
  const choices = useInfiniteQuery({
    queryKey: ['teams', org, 'picker', q],
    queryFn: ({ pageParam }) => teamsApi.list(org, { q, page: pageParam, pageSize: 100 }),
    initialPageParam: 1,
    getNextPageParam: page => page.meta?.pagination?.['next-page'] ?? undefined,
    enabled: open && !searching,
    retry: false,
  });
  const teams = searching ? [] : choices.data?.pages.flatMap(page => page.data)
    .filter(team => !excludedIds.includes(team.id)) ?? [];

  function loadMore() {
    if (!searching && choices.hasNextPage && !choices.isFetching) void choices.fetchNextPage();
  }

  return (
    <DropdownMenu open={open} onOpenChange={next => {
      setOpen(next);
      if (!next) {
        clearTimeout(timer.current);
        setText('');
        setQuery('');
      }
    }}>
      <DropdownMenuTrigger asChild>
        <PickerBox id={id} disabled={disabled} className="max-sm:min-h-11">
          <span className="truncate">{selected?.name ?? 'Select a team'}</span>
        </PickerBox>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-52"
        onFocus={event => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            search.current?.focus();
          }
        }}
      >
        <SearchField
          ref={search}
          value={text}
          placeholder="Search teams"
          aria-label="Search teams"
          onChange={event => {
            const value = event.target.value;
            clearTimeout(timer.current);
            setText(value);
            timer.current = setTimeout(() => setQuery(value.trim()), 300);
          }}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              firstResult()?.focus();
            }
            if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
          }}
        />
        <div
          ref={results}
          role="group"
          aria-label="Team results"
          className="max-h-60 overflow-y-auto"
          onKeyDownCapture={event => {
            if (event.key === 'ArrowUp' && event.target === firstResult()) {
              event.preventDefault();
              search.current?.focus();
            }
          }}
          onScroll={event => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            if (scrollHeight - scrollTop - clientHeight < 48) loadMore();
          }}
        >
          {(searching || choices.isLoading) && <Skeleton className="m-2 h-8" aria-label="Searching teams" />}
          {!searching && choices.isError && !choices.hasNextPage && (
            <DropdownMenuItem onSelect={event => { event.preventDefault(); void choices.refetch(); }}>
              Retry loading teams
            </DropdownMenuItem>
          )}
          {!searching && choices.isSuccess && teams.length === 0 && !choices.hasNextPage && (
            <p className="p-2 text-sm text-muted-foreground">No eligible teams found.</p>
          )}
          {teams.map(({ id, name }) => (
            <DropdownMenuItem key={id} onSelect={() => { onSelect({ id, name }); }}>
              <span className="truncate">{name}</span>
            </DropdownMenuItem>
          ))}
          {!searching && choices.hasNextPage && (
            <DropdownMenuItem disabled={choices.isFetching} onSelect={event => {
              event.preventDefault();
              loadMore();
            }}>
              {choices.isFetchingNextPage ? 'Loading more teams' : choices.isFetchNextPageError ? 'Retry loading more teams' : 'More teams'}
            </DropdownMenuItem>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
