'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useTeamProfile } from '@/context/TeamProfileContext';
import type { LeagueOverview, InsightEntry } from '@/app/leagues/[id]/_types';

const SPORT_LABEL: Record<string, string> = {
  nba: 'NBA', nfl: 'NFL', nhl: 'NHL', mlb: 'MLB',
  'ncaa-football': 'NCAAF', 'ncaa-basketball': 'NCAAB',
  'premier-league': 'Premier League', ucl: 'UCL', 'world-cup': 'World Cup',
};

function Spinner() {
  return <div className="w-6 h-6 rounded-full border-2 border-brand border-t-transparent animate-spin" />;
}

function formBadge(tag: 'hot' | 'cold' | null, seasonActive: boolean) {
  if (!seasonActive) return null;
  if (tag === 'hot') return (
    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold tracking-wide px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-400 border border-orange-500/20 whitespace-nowrap flex-shrink-0">
      <svg width="7" height="7" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 8V2M2 5l3-3 3 3"/></svg>
      HOT
    </span>
  );
  if (tag === 'cold') return (
    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold tracking-wide px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 whitespace-nowrap flex-shrink-0">
      <svg width="7" height="7" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 2v6M2 5l3 3 3-3"/></svg>
      COLD
    </span>
  );
  return null;
}

function TeamLogo({ logoUrl, name }: { logoUrl: string | null; name: string }) {
  if (logoUrl) return <img src={logoUrl} alt={name} className="w-7 h-7 rounded-full object-contain flex-shrink-0" />;
  return (
    <div className="w-7 h-7 rounded-full bg-field border border-line flex items-center justify-center flex-shrink-0">
      <span className="text-[10px] font-bold text-copy-3">{name.charAt(0)}</span>
    </div>
  );
}

function rankColor(rank: number | null, memberCount: number) {
  if (rank == null) return '';
  if (rank === 1) return 'text-positive';
  if (memberCount > 2 && rank === memberCount) return 'text-danger';
  if (rank <= Math.ceil(memberCount / 2)) return 'text-copy-2';
  return 'text-copy-3';
}

export default function OverviewPage() {
  const [leagues, setLeagues] = useState<LeagueOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSport, setSelectedSport] = useState<string | null>(null);
  const [withBonuses, setWithBonuses] = useState(true);
  const { openProfile } = useTeamProfile();

  useEffect(() => {
    api.get<LeagueOverview[]>('/leagues/my-overview')
      .then(data => {
        setLeagues(data);
        // Auto-select first sport that appears across leagues
        const firstSport = data.flatMap(l => l.myEntries.map(e => e.sportLeagueId))[0] ?? null;
        setSelectedSport(firstSport);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const effPts = (e: InsightEntry) => e.points + (withBonuses ? e.bonusPoints : 0);
  const effPtsDollar = (e: InsightEntry) => withBonuses ? (e.totalPointsPerDollar ?? e.pointsPerDollar) : e.pointsPerDollar;

  // All sports appearing across leagues
  const allSports = useMemo(() => {
    const seen = new Set<string>();
    const order: string[] = [];
    for (const l of leagues) for (const e of l.myEntries) {
      if (!seen.has(e.sportLeagueId)) { seen.add(e.sportLeagueId); order.push(e.sportLeagueId); }
    }
    return order;
  }, [leagues]);

  // All entries for selected sport across all leagues, tagged with league info
  type TaggedEntry = InsightEntry & { leagueId: string; leagueName: string; leagueRank: number | null; memberCount: number; isSnake: boolean };
  const sportEntries = useMemo((): TaggedEntry[] => {
    if (!selectedSport) return [];
    return leagues.flatMap(l =>
      l.myEntries
        .filter(e => e.sportLeagueId === selectedSport)
        .map(e => ({ ...e, leagueId: l.leagueId, leagueName: l.leagueName, leagueRank: l.rank, memberCount: l.memberCount, isSnake: l.isSnake }))
    ).sort((a, b) => effPts(b) - effPts(a));
  }, [leagues, selectedSport, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cross-sport best team (by pts) and best value (by pts/$)
  const allEntries = useMemo((): TaggedEntry[] =>
    leagues.flatMap(l =>
      l.myEntries.map(e => ({ ...e, leagueId: l.leagueId, leagueName: l.leagueName, leagueRank: l.rank, memberCount: l.memberCount, isSnake: l.isSnake }))
    ), [leagues]);

  const bestTeam = useMemo(() => allEntries.length ? allEntries.reduce((a, b) => effPts(b) > effPts(a) ? b : a) : null, [allEntries, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps
  const bestValue = useMemo(() => {
    const eligible = allEntries.filter(e => !e.isSnake && (e.price ?? 0) > 0 && (e.wins + e.draws + e.losses) >= 3);
    return eligible.length ? eligible.reduce((a, b) => (effPtsDollar(b) ?? 0) > (effPtsDollar(a) ?? 0) ? b : a) : null;
  }, [allEntries, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEntry = (e: InsightEntry, leagueId: string) => openProfile({
    teamId: e.teamId,
    leagueId,
    name: e.teamName,
    logoUrl: e.logoUrl,
    sportLeagueId: e.sportLeagueId,
    wins: e.wins,
    draws: e.draws,
    losses: e.losses,
    points: effPts(e),
    draftPrice: e.price,
  });

  if (loading) return (
    <div className="flex justify-center py-24"><Spinner /></div>
  );

  if (!leagues.length) return (
    <div className="text-center py-24">
      <p className="text-copy-3">No active leagues found.</p>
      <Link href="/dashboard" className="text-brand text-sm mt-2 inline-block">← Back to dashboard</Link>
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 mb-8 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-copy">My Overview</h1>
          <p className="text-sm text-copy-3 mt-0.5">Your performance across all active leagues</p>
        </div>
        {/* Bonus toggle */}
        <button
          onClick={() => setWithBonuses(v => !v)}
          className="flex items-center gap-2 text-xs text-copy-3 hover:text-copy-2 transition-colors flex-shrink-0"
        >
          <span>Incl. bonuses</span>
          <span className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors ${withBonuses ? 'bg-brand' : 'bg-field-2'}`}>
            <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${withBonuses ? 'translate-x-4' : 'translate-x-0'}`} />
          </span>
        </button>
      </div>

      {/* League scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-8">
        {[...leagues].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map(l => (
          <Link
            key={l.leagueId}
            href={`/leagues/${l.leagueId}?tab=insights`}
            className="bg-card border border-line rounded-2xl p-4 hover:border-line-2 transition-colors group"
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <p className="text-sm font-semibold text-copy group-hover:text-brand transition-colors truncate">{l.leagueName}</p>
              <span className={`text-xs px-2 py-0.5 rounded-full border flex-shrink-0 ${
                l.leagueState === 'active'
                  ? 'bg-positive/10 text-positive border-positive/20'
                  : 'bg-field text-copy-3 border-line'
              }`}>
                {l.leagueState === 'active' ? 'Live' : 'Done'}
              </span>
            </div>
            <div className="flex items-end gap-4">
              <div>
                <p className={`text-2xl font-bold tabular-nums ${rankColor(l.rank, l.memberCount)}`}>
                  {l.rank != null ? `#${l.rank}` : '—'}
                </p>
                <p className="text-[10px] text-copy-3">of {l.memberCount}</p>
              </div>
              <div className="mb-0.5">
                <p className="text-sm font-semibold text-copy tabular-nums">{l.totalPoints.toFixed(1)}</p>
                <p className="text-[10px] text-copy-3">total pts</p>
              </div>
              <div className="mb-0.5 ml-auto text-right">
                <p className="text-sm font-semibold text-copy-2 tabular-nums">{l.myEntries.length}</p>
                <p className="text-[10px] text-copy-3">teams</p>
              </div>
            </div>
          </Link>
        ))}
      </div>

      {/* Top picks across all leagues */}
      {(bestTeam || bestValue) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
          {bestTeam && (
            <div
              onClick={() => openEntry(bestTeam, bestTeam.leagueId)}
              className="bg-card border border-line rounded-2xl p-4 cursor-pointer hover:border-line-2 transition-colors relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-1 h-full rounded-l-2xl bg-positive" />
              <p className="text-[10px] font-semibold uppercase tracking-widest text-copy-3 pl-2 mb-3">Best Team Overall</p>
              <div className="flex items-center gap-2.5 pl-2">
                <TeamLogo logoUrl={bestTeam.logoUrl} name={bestTeam.teamName} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold text-copy truncate">{bestTeam.teamName}</p>
                    {formBadge(bestTeam.formTag, bestTeam.seasonActive)}
                  </div>
                  <p className="text-xs text-copy-3 truncate">{bestTeam.leagueName}</p>
                </div>
                <div className="ml-auto text-right flex-shrink-0">
                  <p className="text-lg font-bold text-copy tabular-nums">{effPts(bestTeam).toFixed(1)}</p>
                  <p className="text-[10px] text-copy-3">pts</p>
                </div>
              </div>
            </div>
          )}
          {bestValue && bestValue.teamId !== bestTeam?.teamId && (
            <div
              onClick={() => openEntry(bestValue, bestValue.leagueId)}
              className="bg-card border border-line rounded-2xl p-4 cursor-pointer hover:border-line-2 transition-colors relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-1 h-full rounded-l-2xl bg-brand" />
              <p className="text-[10px] font-semibold uppercase tracking-widest text-copy-3 pl-2 mb-3">Best Value Pick</p>
              <div className="flex items-center gap-2.5 pl-2">
                <TeamLogo logoUrl={bestValue.logoUrl} name={bestValue.teamName} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold text-copy truncate">{bestValue.teamName}</p>
                    {formBadge(bestValue.formTag, bestValue.seasonActive)}
                  </div>
                  <p className="text-xs text-copy-3 truncate">{bestValue.leagueName}</p>
                </div>
                <div className="ml-auto text-right flex-shrink-0">
                  <p className="text-lg font-bold text-copy tabular-nums">{effPtsDollar(bestValue)}</p>
                  <p className="text-[10px] text-copy-3">pts / $</p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sport filter + cross-league team table */}
      {allSports.length > 0 && (
        <>
          <div className="flex gap-1.5 flex-wrap mb-5">
            {allSports.map(s => (
              <button
                key={s}
                onClick={() => setSelectedSport(s)}
                className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                  s === selectedSport ? 'bg-brand text-white' : 'bg-field text-copy-3 hover:text-copy-2 hover:bg-field-2'
                }`}
              >
                {SPORT_LABEL[s] ?? s.toUpperCase()}
              </button>
            ))}
          </div>

          {sportEntries.length === 0 ? (
            <p className="text-sm text-copy-3 text-center py-8">No teams in this sport</p>
          ) : (
            <div className="bg-card border border-line rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 w-full">Team</th>
                      <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 whitespace-nowrap">League</th>
                      <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3 whitespace-nowrap">Rank</th>
                      <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3 whitespace-nowrap">Price</th>
                      <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Pts</th>
                      <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Pts/$</th>
                      <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">W-L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {sportEntries.map((entry, i) => (
                      <tr
                        key={`${entry.leagueId}-${entry.teamId}`}
                        onClick={() => openEntry(entry, entry.leagueId)}
                        className="hover:bg-field/50 transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TeamLogo logoUrl={entry.logoUrl} name={entry.teamName} />
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className="font-medium text-copy truncate">{entry.teamName}</span>
                              {formBadge(entry.formTag, entry.seasonActive)}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-copy-3 whitespace-nowrap max-w-[120px] truncate">
                          <Link
                            href={`/leagues/${entry.leagueId}?tab=insights`}
                            onClick={e => e.stopPropagation()}
                            className="hover:text-brand transition-colors"
                          >
                            {entry.leagueName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <span className={`text-xs font-semibold tabular-nums ${rankColor(entry.leagueRank, entry.memberCount)}`}>
                            {entry.leagueRank != null ? `#${entry.leagueRank}` : '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap text-xs">
                          {entry.isSnake
                            ? (entry.draftRound != null ? `R${entry.draftRound}` : '—')
                            : (entry.price != null ? `$${entry.price}` : '—')}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-copy tabular-nums whitespace-nowrap">
                          {effPts(entry).toFixed(1)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap text-xs text-copy-3">
                          {effPtsDollar(entry) != null ? effPtsDollar(entry) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap text-xs text-copy-3">
                          {entry.wins}-{entry.losses}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
