'use client';

import { useState, useEffect, useMemo } from 'react';
import { api } from '@/lib/api';
import { Spinner } from '../_components';
import { useTeamProfile } from '@/context/TeamProfileContext';
import type { InsightsData, InsightEntry } from '../_types';

const SPORT_LABEL: Record<string, string> = {
  nba: 'NBA', nfl: 'NFL', nhl: 'NHL', mlb: 'MLB',
  'ncaa-football': 'NCAAF', 'ncaa-basketball': 'NCAAB',
  'premier-league': 'Premier League', ucl: 'UCL', 'world-cup': 'World Cup',
};

function median(arr: number[]): number {
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const MIN_GAMES: Record<string, number> = {
  nba: 15, nhl: 15, mlb: 30,
  nfl: 3, 'ncaa-football': 3, 'ncaa-basketball': 8,
  'premier-league': 5, ucl: 2, 'world-cup': 1,
};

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

function TeamLogo({ logoUrl, name, size = 8 }: { logoUrl: string | null; name: string; size?: number }) {
  const cls = `w-${size} h-${size} rounded-full object-contain flex-shrink-0`;
  if (logoUrl) return <img src={logoUrl} alt={name} className={cls} />;
  return (
    <div className={`w-${size} h-${size} rounded-full bg-field border border-line flex items-center justify-center flex-shrink-0`}>
      <span className="text-xs font-bold text-copy-3">{name.charAt(0)}</span>
    </div>
  );
}

interface HighlightCardProps {
  label: string;
  sublabel: string;
  entry: InsightEntry;
  pts: number;
  ptsDollar: number | null;
  isSnake: boolean;
  isFaab: boolean;
  accentClass: string;
  sportLabel?: string;
  onOpen: () => void;
}

function HighlightCard({ label, sublabel, entry, pts, ptsDollar, isSnake, isFaab, accentClass, sportLabel, onOpen }: HighlightCardProps) {
  const owner = entry.currentOwnerName ?? entry.originalOwnerName;
  const dropped = !entry.currentOwnerId;

  return (
    <div onClick={onOpen} className={`bg-card border border-line rounded-2xl p-4 flex flex-col gap-3 relative overflow-hidden cursor-pointer hover:border-line-2 transition-colors`}>
      <div className={`absolute top-0 left-0 w-1 h-full rounded-l-2xl ${accentClass}`} />
      <div className="pl-2">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-copy-3">{label}</p>
        <p className="text-xs text-copy-3 mt-0.5">{sublabel}</p>
      </div>
      <div className="flex items-center gap-3 pl-2">
        <TeamLogo logoUrl={entry.logoUrl} name={entry.teamName} size={10} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="text-sm font-semibold text-copy truncate">{entry.teamName}</p>
            {sportLabel && <span className="text-[9px] font-semibold tracking-wide px-1.5 py-0.5 rounded bg-field text-copy-3 uppercase">{sportLabel}</span>}
            {formBadge(entry.formTag, entry.seasonActive)}
          </div>
          <p className="text-xs text-copy-3 mt-0.5">
            {dropped
              ? <span className="text-warning">Dropped by {entry.originalOwnerName}</span>
              : owner}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-4 pl-2 flex-wrap">
        <div>
          <p className="text-lg font-bold text-copy tabular-nums">{pts.toFixed(2)}</p>
          <p className="text-[10px] text-copy-3">pts this season</p>
        </div>
        {entry.acquisitionType !== 'waiver' && (
          <>
            {isSnake ? (
              <div>
                <p className="text-lg font-bold text-copy tabular-nums">R{entry.draftRound ?? '?'}</p>
                <p className="text-[10px] text-copy-3">round picked</p>
              </div>
            ) : (
              <div>
                <p className="text-lg font-bold text-copy tabular-nums">${entry.price ?? 0}</p>
                <p className="text-[10px] text-copy-3">paid at draft</p>
              </div>
            )}
            {!isSnake && ptsDollar != null && (
              <div>
                <p className="text-lg font-bold text-copy tabular-nums">{ptsDollar?.toFixed(2)}</p>
                <p className="text-[10px] text-copy-3">pts / $</p>
              </div>
            )}
          </>
        )}
        {entry.acquisitionType === 'waiver' && isFaab && entry.faabBid != null && (
          <div>
            <p className="text-lg font-bold text-copy tabular-nums">${entry.faabBid}</p>
            <p className="text-[10px] text-copy-3">FAAB bid</p>
          </div>
        )}
      </div>
    </div>
  );
}

function ManagerBreakdownModal({
  entries, ownerName, isSnake, withBonuses, onClose, onOpenEntry, showSport,
}: {
  entries: InsightEntry[];
  ownerName: string;
  isSnake: boolean;
  withBonuses: boolean;
  onClose: () => void;
  onOpenEntry: (e: InsightEntry) => void;
  showSport?: boolean;
}) {
  const effPts = (e: InsightEntry) => e.points + (withBonuses ? e.bonusPoints : 0);
  const effPtsDollar = (e: InsightEntry) => withBonuses ? (e.totalPointsPerDollar ?? e.pointsPerDollar) : e.pointsPerDollar;
  const totalPts = entries.reduce((sum, e) => sum + effPts(e), 0);
  const totalSpend = entries.reduce((sum, e) => sum + (e.price ?? 0), 0);
  const overallPtsDollar = !isSnake && totalSpend > 0 ? totalPts / totalSpend : null;
  const sorted = [...entries].sort((a, b) => effPts(b) - effPts(a));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
      <div className="bg-card border border-line rounded-2xl w-full max-w-md max-h-[80vh] flex flex-col shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between p-4 border-b border-line flex-shrink-0">
          <div>
            <p className="font-semibold text-copy">{ownerName}</p>
            <p className="text-xs text-copy-3 mt-0.5">Drafted teams</p>
          </div>
          <button onClick={onClose} className="text-copy-3 hover:text-copy-2 transition-colors p-1 -mr-1">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </div>
        <div className="overflow-y-auto flex-1">
          {sorted.map((entry, i) => {
            const pts = effPts(entry);
            const pd = effPtsDollar(entry);
            return (
              <div key={entry.teamId} onClick={() => onOpenEntry(entry)} className={`flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-field/50 transition-colors ${i < sorted.length - 1 ? 'border-b border-line' : ''} ${!entry.currentOwnerId ? 'opacity-60' : ''}`}>
                <TeamLogo logoUrl={entry.logoUrl} name={entry.teamName} size={8} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-medium text-copy truncate">{entry.teamName}</span>
                    {showSport && (
                      <span className="text-[9px] font-semibold tracking-wide px-1.5 py-0.5 rounded bg-field text-copy-3 uppercase">
                        {SPORT_LABEL[entry.sportLeagueId] ?? entry.sportLeagueId.toUpperCase()}
                      </span>
                    )}
                    {!entry.currentOwnerId && <span className="text-[9px] text-copy-3 italic">dropped</span>}
                    {entry.currentOwnerId && entry.currentOwnerId !== entry.originalOwnerId && <span className="text-[9px] text-copy-3 italic">traded</span>}
                    {formBadge(entry.formTag, entry.seasonActive)}
                  </div>
                  <div className="mt-0.5 text-xs text-copy-3">
                    {!isSnake && entry.price != null ? `$${entry.price} paid` : isSnake && entry.draftRound != null ? `Round ${entry.draftRound}` : null}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-semibold text-copy tabular-nums">{pts.toFixed(2)} pts</p>
                  {!isSnake && pd != null && (
                    <p className="text-xs text-copy-3 tabular-nums">{pd.toFixed(2)} pts/$</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="border-t border-line p-4 flex items-center justify-between flex-shrink-0">
          <span className="text-xs text-copy-3">{entries.length} team{entries.length !== 1 ? 's' : ''}{!isSnake && totalSpend > 0 ? ` · $${totalSpend} spent` : ''}</span>
          <div className="text-right">
            <span className="text-sm font-semibold text-copy tabular-nums">{totalPts.toFixed(2)} pts</span>
            {overallPtsDollar != null && (
              <span className="text-xs text-copy-3 ml-2 tabular-nums">{overallPtsDollar.toFixed(2)} pts/$</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SportSection({ sport, isSnake, isFaab, withBonuses, leagueId }: { sport: { sportLeagueId: string; entries: InsightEntry[] }; isSnake: boolean; isFaab: boolean; withBonuses: boolean; leagueId: string }) {
  const { openProfile } = useTeamProfile();
  const minGames = MIN_GAMES[sport.sportLeagueId] ?? 3;

  const effPts = (e: InsightEntry) => e.points + (withBonuses ? e.bonusPoints : 0);
  const effPtsDollar = (e: InsightEntry) => withBonuses ? (e.totalPointsPerDollar ?? e.pointsPerDollar) : e.pointsPerDollar;

  const { draftedEntries, waiverEntries, eligible } = useMemo(() => {
    const drafted = sport.entries.filter(e => e.acquisitionType !== 'waiver');
    const waiver = sport.entries.filter(e => e.acquisitionType === 'waiver');
    const played = (e: InsightEntry) => e.wins + e.draws + e.losses;
    const elig = drafted.filter(e => played(e) >= minGames && (e.price ?? 0) > 0);
    return { draftedEntries: drafted, waiverEntries: waiver, eligible: elig };
  }, [sport.entries, minGames]);

  // Best buy: must be top-half scorer to prevent $1 teams with low totals gaming pts/$
  const bestBuy = useMemo(() => {
    if (!eligible.length) return null;
    const sorted = [...eligible].sort((a, b) => effPts(b) - effPts(a));
    const topHalf = sorted.slice(0, Math.ceil(sorted.length / 2));
    if (!topHalf.length) return null;
    return topHalf.reduce((a, b) => (effPtsDollar(b) ?? 0) > (effPtsDollar(a) ?? 0) ? b : a);
  }, [eligible, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps
  const worstBuy = useMemo(() => eligible.length ? eligible.reduce((a, b) => (effPtsDollar(b) ?? Infinity) < (effPtsDollar(a) ?? Infinity) ? b : a) : null, [eligible, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps
  const bestPickup = useMemo(() => waiverEntries.length ? waiverEntries.reduce((a, b) => effPts(b) > effPts(a) ? b : a) : null, [waiverEntries, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const avgPrice = useMemo(() => {
    const withPrice = draftedEntries.filter(e => (e.price ?? 0) > 0);
    if (!withPrice.length) return null;
    return Math.round(median(withPrice.map(e => e.price ?? 0)) * 10) / 10;
  }, [draftedEntries]);

  const avgPtsDollar = useMemo(() => {
    if (eligible.length === 0) return null;
    const vals = eligible.map(e => effPtsDollar(e) ?? 0);
    return Math.round(median(vals) * 100) / 100;
  }, [eligible, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEntry = (e: InsightEntry) => openProfile({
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
    ownerDisplayName: e.currentOwnerName ?? e.originalOwnerName ?? undefined,
  });

  // Owner rankings — group all drafted teams by original drafter (includes drops/trades)
  const ownerRankings = useMemo(() => {
    const map = new Map<string, { ownerId: string; name: string; pts: number; ptsDollar: number | null; count: number; totalDollar: number }>();
    for (const e of draftedEntries) {
      const key = e.originalOwnerId;
      const existing = map.get(key) ?? { ownerId: key, name: e.originalOwnerName ?? 'Unknown', pts: 0, ptsDollar: null, count: 0, totalDollar: 0 };
      existing.pts += effPts(e);
      existing.count += 1;
      existing.totalDollar += e.price ?? 0;
      map.set(key, existing);
    }
    // Compute avg pts/$ per manager (total pts / total spend)
    for (const [, v] of map) {
      v.ptsDollar = !isSnake && v.totalDollar > 0 ? Math.round((v.pts / v.totalDollar) * 100) / 100 : null;
    }
    return [...map.values()].sort((a, b) =>
      isSnake ? b.pts - a.pts : (b.ptsDollar ?? 0) - (a.ptsDollar ?? 0)
    );
  }, [draftedEntries, isSnake, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'pts' | 'price' | 'value'>('pts');
  const [showWaivers, setShowWaivers] = useState(false);

  const displayEntries = useMemo(() => {
    const src = showWaivers ? waiverEntries : draftedEntries;
    return [...src].sort((a, b) => {
      if (sortBy === 'pts') return effPts(b) - effPts(a);
      if (sortBy === 'price') return (b.price ?? b.pickIndex ?? 0) - (a.price ?? a.pickIndex ?? 0);
      if (sortBy === 'value') return (effPtsDollar(b) ?? 0) - (effPtsDollar(a) ?? 0);
      return 0;
    });
  }, [showWaivers, draftedEntries, waiverEntries, sortBy, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sport.entries.length) return null;

  return (
    <div className="mb-10">
      {/* Stats summary */}
      {(!isSnake && (avgPrice != null || avgPtsDollar != null)) && (
        <div className="flex items-center gap-4 mb-4 text-xs text-copy-3">
          {avgPrice != null && (
            <span>League median price <span className="font-semibold text-copy-2">${avgPrice}</span></span>
          )}
          {avgPtsDollar != null && (
            <span>League median pts/$ <span className="font-semibold text-copy-2">{avgPtsDollar?.toFixed(2)}</span></span>
          )}
        </div>
      )}


      {/* Highlight cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        {bestBuy && (
          <HighlightCard
            label="Best Buy"
            sublabel={isSnake ? 'Highest points for round picked' : 'Highest points per dollar'}
            entry={bestBuy}
            pts={effPts(bestBuy)}
            ptsDollar={effPtsDollar(bestBuy)}
            isSnake={isSnake}
            isFaab={isFaab}
            accentClass="bg-positive"
            onOpen={() => openEntry(bestBuy)}
          />
        )}
        {bestPickup && (
          <HighlightCard
            label="Best FA Pickup"
            sublabel="Most points from waivers"
            entry={bestPickup}
            pts={effPts(bestPickup)}
            ptsDollar={effPtsDollar(bestPickup)}
            isSnake={isSnake}
            isFaab={isFaab}
            accentClass="bg-brand"
            onOpen={() => openEntry(bestPickup)}
          />
        )}
        {worstBuy && worstBuy.teamId !== bestBuy?.teamId && (
          <HighlightCard
            label="Worst Buy"
            sublabel={isSnake ? 'Lowest points for round picked' : 'Lowest points per dollar'}
            entry={worstBuy}
            pts={effPts(worstBuy)}
            ptsDollar={effPtsDollar(worstBuy)}
            isSnake={isSnake}
            isFaab={isFaab}
            accentClass="bg-danger"
            onOpen={() => openEntry(worstBuy)}
          />
        )}
      </div>

      {/* Owner rankings */}
      {ownerRankings.length > 1 && (
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-copy-3 mb-2">
            {isSnake ? 'Manager Rankings — Total Points' : 'Manager Rankings — Pts per Dollar Spent'}
          </p>
          <div className="bg-card border border-line rounded-2xl overflow-hidden">
            {ownerRankings.map((owner, i) => {
              const isFirst = i === 0;
              const isLast = i === ownerRankings.length - 1;
              const pct = ownerRankings[0].ptsDollar
                ? Math.round(((owner.ptsDollar ?? 0) / ownerRankings[0].ptsDollar) * 100)
                : ownerRankings[0].pts > 0
                  ? Math.round((owner.pts / ownerRankings[0].pts) * 100)
                  : 0;
              return (
                <div key={owner.ownerId} onClick={() => setSelectedOwnerId(owner.ownerId)} className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-field/40 transition-colors ${i < ownerRankings.length - 1 ? 'border-b border-line' : ''}`}>
                  <span className={`text-xs font-bold w-5 flex-shrink-0 tabular-nums ${isFirst ? 'text-positive' : isLast ? 'text-danger' : 'text-copy-3'}`}>
                    {i + 1}
                  </span>
                  <span className="text-sm text-copy flex-1 truncate">{owner.name}</span>
                  {/* Bar */}
                  <div className="flex-1 max-w-[120px] hidden sm:block">
                    <div className="h-1.5 rounded-full bg-field overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${isFirst ? 'bg-positive' : isLast ? 'bg-danger' : 'bg-brand/50'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <span className={`text-sm font-semibold tabular-nums flex-shrink-0 text-right min-w-[72px] ${isFirst ? 'text-positive' : isLast ? 'text-danger' : 'text-copy-2'}`}>
                    {!isSnake && owner.ptsDollar != null ? `${owner.ptsDollar.toFixed(2)} pts/$` : `${owner.pts.toFixed(2)} pts`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selectedOwnerId && (() => {
        const owner = ownerRankings.find(o => o.ownerId === selectedOwnerId);
        return owner ? (
          <ManagerBreakdownModal
            entries={draftedEntries.filter(e => e.originalOwnerId === selectedOwnerId)}
            ownerName={owner.name}
            isSnake={isSnake}
            withBonuses={withBonuses}
            onClose={() => setSelectedOwnerId(null)}
            onOpenEntry={e => { setSelectedOwnerId(null); openEntry(e); }}
          />
        ) : null;
      })()}

      {/* Toggle + sort */}
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        {waiverEntries.length > 0 && (
          <div className="flex rounded-lg border border-line overflow-hidden text-xs">
            <button
              onClick={() => setShowWaivers(false)}
              className={`px-3 py-1.5 font-medium transition-colors ${!showWaivers ? 'bg-brand text-white' : 'text-copy-3 hover:text-copy-2 hover:bg-field'}`}
            >
              Drafted ({draftedEntries.length})
            </button>
            <button
              onClick={() => setShowWaivers(true)}
              className={`px-3 py-1.5 font-medium transition-colors ${showWaivers ? 'bg-brand text-white' : 'text-copy-3 hover:text-copy-2 hover:bg-field'}`}
            >
              Waivers ({waiverEntries.length})
            </button>
          </div>
        )}
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-xs text-copy-3">Sort:</span>
          {(['pts', ...(!isSnake && !showWaivers ? ['value'] : []), ...(!showWaivers ? ['price'] : [])] as ('pts' | 'price' | 'value')[]).map(s => (
            <button
              key={s}
              onClick={() => setSortBy(s)}
              className={`text-xs px-2.5 py-1 rounded-lg transition-colors ${sortBy === s ? 'bg-brand text-white font-medium' : 'text-copy-3 hover:text-copy-2 bg-field'}`}
            >
              {s === 'pts' ? 'Points' : s === 'value' ? 'Pts/$' : isSnake ? 'Round' : 'Price'}
            </button>
          ))}
        </div>
      </div>

      {/* Team table */}
      <div className="bg-card border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 w-full">Team</th>
                <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 whitespace-nowrap">Owner</th>
                {!showWaivers && (
                  isSnake
                    ? <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Round</th>
                    : <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Price</th>
                )}
                {showWaivers && isFaab && <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">FAAB</th>}
                <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Pts</th>
                {!isSnake && !showWaivers && <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Pts/$</th>}
                <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">W-L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {displayEntries.map(entry => {
                const dropped = !entry.currentOwnerId;
                return (
                  <tr key={entry.teamId} onClick={() => openEntry(entry)} className={`hover:bg-field/50 transition-colors cursor-pointer ${dropped ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamLogo logoUrl={entry.logoUrl} name={entry.teamName} size={7} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-copy truncate">{entry.teamName}</span>
                            {formBadge(entry.formTag, entry.seasonActive)}
                            {dropped && <span className="text-[10px] text-copy-3 italic">dropped</span>}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-copy-2 text-xs whitespace-nowrap">
                      {dropped ? (
                        <span className="text-warning">{entry.originalOwnerName}</span>
                      ) : (
                        entry.currentOwnerName ?? entry.originalOwnerName
                      )}
                    </td>
                    {!showWaivers && (
                      isSnake
                        ? <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap">R{entry.draftRound ?? '?'}</td>
                        : <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap">${entry.price ?? 0}</td>
                    )}
                    {showWaivers && isFaab && (
                      <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap">
                        {entry.faabBid != null ? `$${entry.faabBid}` : '—'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right font-semibold text-copy tabular-nums whitespace-nowrap">
                      {effPts(entry).toFixed(2)}
                    </td>
                    {!isSnake && !showWaivers && (
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        {effPtsDollar(entry) != null ? (
                          <span className={(effPtsDollar(entry) ?? 0) > (avgPtsDollar ?? 0) ? 'text-positive font-medium' : 'text-copy-3'}>
                            {effPtsDollar(entry)?.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-copy-3">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right text-copy-3 tabular-nums whitespace-nowrap text-xs">
                      {entry.wins}-{entry.losses}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {displayEntries.length === 0 && (
          <p className="px-4 py-6 text-sm text-copy-3 text-center">No data yet</p>
        )}
      </div>
      {eligible.length < draftedEntries.length && !isSnake && !showWaivers && (
        <p className="text-xs text-copy-3 mt-2 text-right">
          Best/worst buy excludes teams with fewer than {minGames} games played
        </p>
      )}
    </div>
  );
}

function AllSportsSection({ data, withBonuses, leagueId }: { data: InsightsData; withBonuses: boolean; leagueId: string }) {
  const { openProfile } = useTeamProfile();

  const effPts = (e: InsightEntry) => e.points + (withBonuses ? e.bonusPoints : 0);
  const effPtsDollar = (e: InsightEntry) => withBonuses ? (e.totalPointsPerDollar ?? e.pointsPerDollar) : e.pointsPerDollar;

  const allEntries = useMemo(() => data.sports.flatMap(s => s.entries), [data.sports]);

  const { draftedEntries, waiverEntries, eligible } = useMemo(() => {
    const drafted = allEntries.filter(e => e.acquisitionType !== 'waiver');
    const waiver = allEntries.filter(e => e.acquisitionType === 'waiver');
    const played = (e: InsightEntry) => e.wins + e.draws + e.losses;
    const minG = (e: InsightEntry) => MIN_GAMES[e.sportLeagueId] ?? 3;
    const elig = drafted.filter(e => played(e) >= minG(e) && (e.price ?? 0) > 0);
    return { draftedEntries: drafted, waiverEntries: waiver, eligible: elig };
  }, [allEntries]);

  const bestBuy = useMemo(() => {
    if (!eligible.length) return null;
    const sorted = [...eligible].sort((a, b) => effPts(b) - effPts(a));
    const topHalf = sorted.slice(0, Math.ceil(sorted.length / 2));
    if (!topHalf.length) return null;
    return topHalf.reduce((a, b) => (effPtsDollar(b) ?? 0) > (effPtsDollar(a) ?? 0) ? b : a);
  }, [eligible, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const worstBuy = useMemo(() =>
    eligible.length ? eligible.reduce((a, b) => (effPtsDollar(b) ?? Infinity) < (effPtsDollar(a) ?? Infinity) ? b : a) : null,
  [eligible, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const bestPickup = useMemo(() =>
    waiverEntries.length ? waiverEntries.reduce((a, b) => effPts(b) > effPts(a) ? b : a) : null,
  [waiverEntries, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const avgPtsDollar = useMemo(() => {
    if (!eligible.length || data.isSnake) return null;
    const vals = eligible.map(e => effPtsDollar(e) ?? 0);
    return Math.round(median(vals) * 100) / 100;
  }, [eligible, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const ownerRankings = useMemo(() => {
    const map = new Map<string, { ownerId: string; name: string; pts: number; ptsDollar: number | null; count: number; totalDollar: number }>();
    for (const e of draftedEntries) {
      const key = e.originalOwnerId;
      const existing = map.get(key) ?? { ownerId: key, name: e.originalOwnerName ?? 'Unknown', pts: 0, ptsDollar: null, count: 0, totalDollar: 0 };
      existing.pts += effPts(e);
      existing.count += 1;
      existing.totalDollar += e.price ?? 0;
      map.set(key, existing);
    }
    for (const [, v] of map) {
      v.ptsDollar = !data.isSnake && v.totalDollar > 0 ? Math.round((v.pts / v.totalDollar) * 100) / 100 : null;
    }
    return [...map.values()].sort((a, b) =>
      data.isSnake ? b.pts - a.pts : (b.ptsDollar ?? 0) - (a.ptsDollar ?? 0)
    );
  }, [draftedEntries, data.isSnake, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'pts' | 'price' | 'value'>('pts');
  const [showWaivers, setShowWaivers] = useState(false);

  const displayEntries = useMemo(() => {
    const src = showWaivers ? waiverEntries : draftedEntries;
    return [...src].sort((a, b) => {
      if (sortBy === 'pts') return effPts(b) - effPts(a);
      if (sortBy === 'price') return (b.price ?? b.pickIndex ?? 0) - (a.price ?? a.pickIndex ?? 0);
      if (sortBy === 'value') return (effPtsDollar(b) ?? 0) - (effPtsDollar(a) ?? 0);
      return 0;
    });
  }, [showWaivers, draftedEntries, waiverEntries, sortBy, withBonuses]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEntry = (e: InsightEntry) => openProfile({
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
    ownerDisplayName: e.currentOwnerName ?? e.originalOwnerName ?? undefined,
  });

  return (
    <div className="mb-10">
      {/* Highlight cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        {bestBuy && (
          <HighlightCard
            label="Best Buy"
            sublabel={data.isSnake ? 'Highest points for round picked' : 'Highest points per dollar'}
            entry={bestBuy}
            pts={effPts(bestBuy)}
            ptsDollar={effPtsDollar(bestBuy)}
            isSnake={data.isSnake}
            isFaab={data.isFaab}
            accentClass="bg-positive"
            sportLabel={SPORT_LABEL[bestBuy.sportLeagueId] ?? bestBuy.sportLeagueId.toUpperCase()}
            onOpen={() => openEntry(bestBuy)}
          />
        )}
        {bestPickup && (
          <HighlightCard
            label="Best FA Pickup"
            sublabel="Most points from waivers"
            entry={bestPickup}
            pts={effPts(bestPickup)}
            ptsDollar={effPtsDollar(bestPickup)}
            isSnake={data.isSnake}
            isFaab={data.isFaab}
            accentClass="bg-brand"
            sportLabel={SPORT_LABEL[bestPickup.sportLeagueId] ?? bestPickup.sportLeagueId.toUpperCase()}
            onOpen={() => openEntry(bestPickup)}
          />
        )}
        {worstBuy && worstBuy.teamId !== bestBuy?.teamId && (
          <HighlightCard
            label="Worst Buy"
            sublabel={data.isSnake ? 'Lowest points for round picked' : 'Lowest points per dollar'}
            entry={worstBuy}
            pts={effPts(worstBuy)}
            ptsDollar={effPtsDollar(worstBuy)}
            isSnake={data.isSnake}
            isFaab={data.isFaab}
            accentClass="bg-danger"
            sportLabel={SPORT_LABEL[worstBuy.sportLeagueId] ?? worstBuy.sportLeagueId.toUpperCase()}
            onOpen={() => openEntry(worstBuy)}
          />
        )}
      </div>

      {/* Manager rankings */}
      {ownerRankings.length > 1 && (
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-copy-3 mb-2">
            {data.isSnake ? 'Manager Rankings — Total Points' : 'Manager Rankings — Pts per Dollar Spent'}
          </p>
          <div className="bg-card border border-line rounded-2xl overflow-hidden">
            {ownerRankings.map((owner, i) => {
              const isFirst = i === 0;
              const isLast = i === ownerRankings.length - 1;
              const pct = ownerRankings[0].ptsDollar
                ? Math.round(((owner.ptsDollar ?? 0) / ownerRankings[0].ptsDollar) * 100)
                : ownerRankings[0].pts > 0
                  ? Math.round((owner.pts / ownerRankings[0].pts) * 100)
                  : 0;
              return (
                <div key={owner.ownerId} onClick={() => setSelectedOwnerId(owner.ownerId)} className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-field/40 transition-colors ${i < ownerRankings.length - 1 ? 'border-b border-line' : ''}`}>
                  <span className={`text-xs font-bold w-5 flex-shrink-0 tabular-nums ${isFirst ? 'text-positive' : isLast ? 'text-danger' : 'text-copy-3'}`}>
                    {i + 1}
                  </span>
                  <span className="text-sm text-copy flex-1 truncate">{owner.name}</span>
                  <div className="flex-1 max-w-[120px] hidden sm:block">
                    <div className="h-1.5 rounded-full bg-field overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${isFirst ? 'bg-positive' : isLast ? 'bg-danger' : 'bg-brand/50'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <span className={`text-sm font-semibold tabular-nums flex-shrink-0 text-right min-w-[72px] ${isFirst ? 'text-positive' : isLast ? 'text-danger' : 'text-copy-2'}`}>
                    {!data.isSnake && owner.ptsDollar != null ? `${owner.ptsDollar.toFixed(2)} pts/$` : `${owner.pts.toFixed(2)} pts`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selectedOwnerId && (() => {
        const owner = ownerRankings.find(o => o.ownerId === selectedOwnerId);
        return owner ? (
          <ManagerBreakdownModal
            entries={draftedEntries.filter(e => e.originalOwnerId === selectedOwnerId)}
            ownerName={owner.name}
            isSnake={data.isSnake}
            withBonuses={withBonuses}
            showSport
            onClose={() => setSelectedOwnerId(null)}
            onOpenEntry={e => { setSelectedOwnerId(null); openEntry(e); }}
          />
        ) : null;
      })()}

      {/* Toggle + sort */}
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        {waiverEntries.length > 0 && (
          <div className="flex rounded-lg border border-line overflow-hidden text-xs">
            <button
              onClick={() => setShowWaivers(false)}
              className={`px-3 py-1.5 font-medium transition-colors ${!showWaivers ? 'bg-brand text-white' : 'text-copy-3 hover:text-copy-2 hover:bg-field'}`}
            >
              Drafted ({draftedEntries.length})
            </button>
            <button
              onClick={() => setShowWaivers(true)}
              className={`px-3 py-1.5 font-medium transition-colors ${showWaivers ? 'bg-brand text-white' : 'text-copy-3 hover:text-copy-2 hover:bg-field'}`}
            >
              Waivers ({waiverEntries.length})
            </button>
          </div>
        )}
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-xs text-copy-3">Sort:</span>
          {(['pts', ...(!data.isSnake && !showWaivers ? ['value'] : []), ...(!showWaivers ? ['price'] : [])] as ('pts' | 'price' | 'value')[]).map(s => (
            <button
              key={s}
              onClick={() => setSortBy(s)}
              className={`text-xs px-2.5 py-1 rounded-lg transition-colors ${sortBy === s ? 'bg-brand text-white font-medium' : 'text-copy-3 hover:text-copy-2 bg-field'}`}
            >
              {s === 'pts' ? 'Points' : s === 'value' ? 'Pts/$' : data.isSnake ? 'Round' : 'Price'}
            </button>
          ))}
        </div>
      </div>

      {/* Team table with sport column */}
      <div className="bg-card border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 w-full">Team</th>
                <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 whitespace-nowrap hidden sm:table-cell">Sport</th>
                <th className="text-left px-4 py-2.5 text-xs font-medium text-copy-3 whitespace-nowrap">Owner</th>
                {!showWaivers && (
                  data.isSnake
                    ? <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Round</th>
                    : <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Price</th>
                )}
                {showWaivers && data.isFaab && <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">FAAB</th>}
                <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Pts</th>
                {!data.isSnake && !showWaivers && <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">Pts/$</th>}
                <th className="text-right px-4 py-2.5 text-xs font-medium text-copy-3">W-L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {displayEntries.map(entry => {
                const dropped = !entry.currentOwnerId;
                return (
                  <tr key={`${entry.sportLeagueId}-${entry.teamId}`} onClick={() => openEntry(entry)} className={`hover:bg-field/50 transition-colors cursor-pointer ${dropped ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamLogo logoUrl={entry.logoUrl} name={entry.teamName} size={7} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-copy truncate">{entry.teamName}</span>
                            {formBadge(entry.formTag, entry.seasonActive)}
                            {dropped && <span className="text-[10px] text-copy-3 italic">dropped</span>}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-copy-3 text-xs whitespace-nowrap hidden sm:table-cell">
                      {SPORT_LABEL[entry.sportLeagueId] ?? entry.sportLeagueId.toUpperCase()}
                    </td>
                    <td className="px-4 py-3 text-copy-2 text-xs whitespace-nowrap">
                      {dropped ? (
                        <span className="text-warning">{entry.originalOwnerName}</span>
                      ) : (
                        entry.currentOwnerName ?? entry.originalOwnerName
                      )}
                    </td>
                    {!showWaivers && (
                      data.isSnake
                        ? <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap">R{entry.draftRound ?? '?'}</td>
                        : <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap">${entry.price ?? 0}</td>
                    )}
                    {showWaivers && data.isFaab && (
                      <td className="px-4 py-3 text-right text-copy-2 tabular-nums whitespace-nowrap">
                        {entry.faabBid != null ? `$${entry.faabBid}` : '—'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right font-semibold text-copy tabular-nums whitespace-nowrap">
                      {effPts(entry).toFixed(2)}
                    </td>
                    {!data.isSnake && !showWaivers && (
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        {effPtsDollar(entry) != null ? (
                          <span className={(effPtsDollar(entry) ?? 0) > (avgPtsDollar ?? 0) ? 'text-positive font-medium' : 'text-copy-3'}>
                            {effPtsDollar(entry)?.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-copy-3">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right text-copy-3 tabular-nums whitespace-nowrap text-xs">
                      {entry.wins}-{entry.losses}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {displayEntries.length === 0 && (
          <p className="px-4 py-6 text-sm text-copy-3 text-center">No data yet</p>
        )}
      </div>
    </div>
  );
}

export function InsightsTab({ leagueId }: { leagueId: string }) {
  const [data, setData] = useState<InsightsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSport, setSelectedSport] = useState<string>('all');
  const [withBonuses, setWithBonuses] = useState(true);

  useEffect(() => {
    api.get<InsightsData>(`/leagues/${leagueId}/insights`)
      .then(d => { setData(d); setSelectedSport('all'); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [leagueId]);

  if (loading) return (
    <div className="flex justify-center py-16"><Spinner /></div>
  );

  if (!data || !data.sports.length) return (
    <div className="text-center py-16">
      <p className="text-copy-3 text-sm">No draft data yet. Insights appear after the auction or draft completes.</p>
    </div>
  );

  const activeSport = data.sports.find(s => s.sportLeagueId === selectedSport);

  return (
    <div>
      {/* Top bar: sport selector + bonus toggle */}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-6">
        <div className="flex gap-1.5 flex-wrap">
          <button
            onClick={() => setSelectedSport('all')}
            className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
              selectedSport === 'all'
                ? 'bg-brand text-white'
                : 'bg-field text-copy-3 hover:text-copy-2 hover:bg-field-2'
            }`}
          >
            Total League
          </button>
          {data.sports.map(s => (
            <button
              key={s.sportLeagueId}
              onClick={() => setSelectedSport(s.sportLeagueId)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                s.sportLeagueId === selectedSport
                  ? 'bg-brand text-white'
                  : 'bg-field text-copy-3 hover:text-copy-2 hover:bg-field-2'
              }`}
            >
              {SPORT_LABEL[s.sportLeagueId] ?? s.sportLeagueId.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Bonus points toggle */}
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

      {selectedSport === 'all' ? (
        <AllSportsSection
          key="all"
          data={data}
          withBonuses={withBonuses}
          leagueId={leagueId}
        />
      ) : activeSport ? (
        <SportSection
          key={activeSport.sportLeagueId}
          sport={activeSport}
          isSnake={data.isSnake}
          isFaab={data.isFaab}
          withBonuses={withBonuses}
          leagueId={leagueId}
        />
      ) : null}
    </div>
  );
}
