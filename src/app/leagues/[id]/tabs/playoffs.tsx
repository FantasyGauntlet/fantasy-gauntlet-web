'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams } from 'next/navigation';
import { Spinner, formatLeagueName } from '../_components';
import type { FantasyTeam } from '../_types';
import { useTeamProfile } from '@/context/TeamProfileContext';

const BASE = 'https://fantasy-gauntlet-backend-production.up.railway.app/api/v1';

const ROUND_LABELS: Record<string, string> = {
  r16: 'Round of 16',
  qf: 'Quarterfinals',
  sf: 'Semifinals',
  final: 'Final',
  champion: 'Champion',
};

const ROUND_BONUS: Record<string, number> = { qf: 10, sf: 15, final: 25, champion: 50 };
const ROUND_KEYS = ['r16', 'qf', 'sf', 'final', 'champion'] as const;
type RoundKey = typeof ROUND_KEYS[number];
const ROUND_SLOTS: Record<RoundKey, number> = { r16: 16, qf: 8, sf: 4, final: 2, champion: 1 };
const BASE_H = 44;

interface ConferenceSplit {
  topLabel: string; topAbbr: string; topColor: string; topBg: string;
  bottomLabel: string; bottomAbbr: string; bottomColor: string; bottomBg: string;
}

// All conference colors are chosen for readability on dark backgrounds
const CONFERENCE_SPLITS: Partial<Record<string, ConferenceSplit>> = {
  nfl: {
    topLabel: 'AFC', topAbbr: 'AFC',
    topColor: '#F05252', topBg: 'rgba(240,82,82,0.07)',
    bottomLabel: 'NFC', bottomAbbr: 'NFC',
    bottomColor: '#4A90E2', bottomBg: 'rgba(74,144,226,0.07)',
  },
  mlb: {
    topLabel: 'American League', topAbbr: 'AL',
    topColor: '#F05252', topBg: 'rgba(240,82,82,0.07)',
    bottomLabel: 'National League', bottomAbbr: 'NL',
    bottomColor: '#4A90E2', bottomBg: 'rgba(74,144,226,0.07)',
  },
  nba: {
    topLabel: 'Eastern Conference', topAbbr: 'East',
    topColor: '#F05252', topBg: 'rgba(240,82,82,0.07)',
    bottomLabel: 'Western Conference', bottomAbbr: 'West',
    bottomColor: '#4A90E2', bottomBg: 'rgba(74,144,226,0.07)',
  },
  nhl: {
    topLabel: 'Eastern Conference', topAbbr: 'East',
    topColor: '#4A90E2', topBg: 'rgba(74,144,226,0.07)',
    bottomLabel: 'Western Conference', bottomAbbr: 'West',
    bottomColor: '#4CAF50', bottomBg: 'rgba(76,175,80,0.07)',
  },
};

interface BracketDoc {
  id: string; sportKey: string; seasonId: string;
  rounds: Record<RoundKey, string[]>; updatedAt: string;
}
interface TeamInfo { id: string; name: string; shortName: string; logoUrl: string | null; }
interface MemberInfo { userId: string; displayName: string; }

function bonusForRound(roundKey: RoundKey): number {
  let total = 0;
  const idx = ROUND_KEYS.indexOf(roundKey);
  for (let i = 1; i <= idx; i++) total += ROUND_BONUS[ROUND_KEYS[i]] ?? 0;
  return total;
}

// ─── Team card ───────────────────────────────────────────────────────────────

function TeamCard({ teamId, teams, roundKey, isChampion, ownerName, onClick }: {
  teamId: string; teams: Record<string, TeamInfo>;
  roundKey: RoundKey; isChampion?: boolean;
  ownerName?: string; onClick?: () => void;
}) {
  const team = teams[teamId];
  const bonusEarned = bonusForRound(roundKey);

  if (!teamId) {
    return (
      <div style={{ padding: '5px 10px', borderRadius: 7, border: '1px dashed var(--color-line-2, #334155)', background: 'transparent', opacity: 0.4 }}>
        <span style={{ fontSize: 11, color: 'var(--color-copy-3, #64748b)' }}>TBD</span>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      style={{
        padding: isChampion ? '10px 14px' : '5px 10px',
        borderRadius: isChampion ? 10 : 7,
        border: isChampion ? '2px solid var(--color-brand, #6366f1)' : '1px solid var(--color-line-2, #334155)',
        background: isChampion ? 'var(--color-brand-dim, rgba(99,102,241,0.12))' : 'var(--color-card, #1e293b)',
        display: 'flex', alignItems: 'center', gap: 7,
        cursor: onClick ? 'pointer' : 'default',
        transition: 'opacity 0.1s',
      }}
    >
      {team?.logoUrl && (
        <img src={team.logoUrl} alt="" style={{ width: isChampion ? 24 : 18, height: isChampion ? 24 : 18, objectFit: 'contain', borderRadius: 3, flexShrink: 0 }} />
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: isChampion ? 13 : 11, fontWeight: 600, color: 'var(--color-copy, #e2e8f0)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {team?.shortName ?? team?.name ?? teamId}
        </div>
        {ownerName && (
          <div style={{ fontSize: 9, color: 'var(--color-copy-3, #64748b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 1 }}>
            {ownerName}
          </div>
        )}
        {bonusEarned > 0 && (
          <div style={{ fontSize: 10, color: 'var(--color-brand, #6366f1)', fontWeight: 500 }}>
            +{bonusEarned} pts
          </div>
        )}
      </div>
      {isChampion && <span style={{ fontSize: 18 }}>🏆</span>}
    </div>
  );
}

// ─── Bracket view ────────────────────────────────────────────────────────────

function BracketView({ bracket, teams, split, ownerMap, onTeamClick }: {
  bracket: BracketDoc; teams: Record<string, TeamInfo>;
  split?: ConferenceSplit;
  ownerMap: Record<string, MemberInfo>;
  onTeamClick: (teamId: string) => void;
}) {
  const ARM = 16;
  const COL_W = 192;
  const CONF_H = split ? 22 : 0;

  function renderSlot(
    roundKey: RoundKey, roundIdx: number, idx: number,
    teamId: string, lineColor: string, slotBg: string | undefined,
    isLast: boolean, armExtendPx = 0,
  ) {
    const slotH = BASE_H * Math.pow(2, roundIdx);
    const isTopOfPair = idx % 2 === 0;
    const armTop = isTopOfPair ? '50%' : armExtendPx > 0 ? `-${armExtendPx}px` : '0';
    const armHeight = armExtendPx > 0 ? `calc(50% + ${armExtendPx}px)` : '50%';
    const owner = teamId ? ownerMap[teamId] : undefined;

    return (
      <div key={idx} style={{ height: slotH, position: 'relative', display: 'flex', alignItems: 'center', background: slotBg }}>
        {roundIdx > 0 && (
          <div style={{ position: 'absolute', left: 0, top: '50%', width: ARM, height: 2, background: lineColor, transform: 'translateY(-1px)' }} />
        )}
        <div style={{ flex: 1, paddingLeft: roundIdx > 0 ? ARM : 0, paddingRight: isLast ? 0 : ARM }}>
          <TeamCard
            teamId={teamId} teams={teams} roundKey={roundKey}
            isChampion={isLast && !!teamId}
            ownerName={owner?.displayName}
            onClick={teamId ? () => onTeamClick(teamId) : undefined}
          />
        </div>
        {!isLast && (
          <div style={{
            position: 'absolute', right: 0, top: armTop, height: armHeight, width: ARM,
            borderTop: isTopOfPair ? 'none' : `2px solid ${lineColor}`,
            borderBottom: isTopOfPair ? `2px solid ${lineColor}` : 'none',
            borderRight: `2px solid ${lineColor}`,
          }} />
        )}
      </div>
    );
  }

  return (
    <div style={{ overflowX: 'auto', paddingBottom: 16 }}>
      <div style={{ display: 'flex', minWidth: 'max-content' }}>
        {ROUND_KEYS.map((roundKey, roundIdx) => {
          const slots = ROUND_SLOTS[roundKey];
          const slotH = BASE_H * Math.pow(2, roundIdx);
          const isLast = roundIdx === ROUND_KEYS.length - 1;
          const teamIds: string[] = bracket.rounds[roundKey] ?? Array(slots).fill('');
          const half = Math.floor(slots / 2);
          const isChampionCol = slots === 1;
          const finalArmExt = (split && slots === 2 && !isLast) ? CONF_H / 2 : 0;

          return (
            <div key={roundKey} style={{ width: COL_W, display: 'flex', flexDirection: 'column' }}>
              {/* Round label */}
              <div style={{ height: 32, display: 'flex', alignItems: 'center', paddingLeft: roundIdx > 0 ? ARM : 0 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-copy-3, #94a3b8)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {ROUND_LABELS[roundKey]}
                </span>
              </div>

              {isChampionCol ? (
                <>
                  <div style={{ height: CONF_H + CONF_H / 2, background: undefined }} />
                  <div style={{ height: slotH, position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <div style={{ position: 'absolute', left: 0, top: '50%', width: ARM, height: 2, background: 'var(--color-copy-3, #94a3b8)', transform: 'translateY(-1px)' }} />
                    <div style={{ flex: 1, paddingLeft: ARM }}>
                      <TeamCard
                        teamId={teamIds[0] ?? ''} teams={teams} roundKey={roundKey}
                        isChampion={!!(teamIds[0])}
                        ownerName={teamIds[0] ? ownerMap[teamIds[0]]?.displayName : undefined}
                        onClick={teamIds[0] ? () => onTeamClick(teamIds[0]) : undefined}
                      />
                    </div>
                  </div>
                  <div style={{ height: CONF_H / 2 }} />
                </>
              ) : (
                <>
                  {/* Conference A label row — colored bg extends across ALL columns */}
                  <div style={{
                    height: CONF_H,
                    display: 'flex', alignItems: 'center',
                    paddingLeft: roundIdx === 0 ? 6 : ARM,
                    background: split ? split.topBg : undefined,
                    ...(split && roundIdx === 0 ? { borderLeft: `3px solid ${split.topColor}` } : {}),
                  }}>
                    {split && roundIdx === 0 && (
                      <span style={{ fontSize: 10, fontWeight: 700, color: split.topColor, textTransform: 'uppercase', letterSpacing: '0.07em', whiteSpace: 'nowrap' }}>
                        {split.topLabel}
                      </span>
                    )}
                  </div>

                  {/* Top half slots */}
                  {Array.from({ length: half }).map((_, i) => {
                    const lineColor = split ? split.topColor : 'var(--color-line-2, #334155)';
                    const slotBg = split ? split.topBg : undefined;
                    return renderSlot(roundKey, roundIdx, i, teamIds[i] ?? '', lineColor, slotBg, false, i === half - 1 ? finalArmExt : 0);
                  })}

                  {/* Conference B label row — colored bg extends across ALL columns */}
                  <div style={{
                    height: CONF_H,
                    display: 'flex', alignItems: 'center',
                    paddingLeft: roundIdx === 0 ? 6 : ARM,
                    background: split ? split.bottomBg : undefined,
                    ...(split && roundIdx === 0 ? {
                      borderLeft: `3px solid ${split.bottomColor}`,
                      borderTop: `2px solid var(--color-line-2, #334155)`,
                    } : {}),
                  }}>
                    {split && roundIdx === 0 && (
                      <span style={{ fontSize: 10, fontWeight: 700, color: split.bottomColor, textTransform: 'uppercase', letterSpacing: '0.07em', whiteSpace: 'nowrap' }}>
                        {split.bottomLabel}
                      </span>
                    )}
                  </div>

                  {/* Bottom half slots */}
                  {Array.from({ length: half }).map((_, i) => {
                    const idx = half + i;
                    const lineColor = split ? split.bottomColor : 'var(--color-line-2, #334155)';
                    const slotBg = split ? split.bottomBg : undefined;
                    return renderSlot(roundKey, roundIdx, idx, teamIds[idx] ?? '', lineColor, slotBg, false, i === 0 ? finalArmExt : 0);
                  })}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Playoffs tab ────────────────────────────────────────────────────────────

const BRACKET_SPORTS = ['ucl', 'nfl', 'nba', 'nhl', 'mlb', 'ncaa-football', 'ncaa-basketball'];

const ALL_BRACKET_SPORTS = [
  { key: 'mlb', label: 'MLB' },
  { key: 'nfl', label: 'NFL' },
  { key: 'nba', label: 'NBA' },
  { key: 'nhl', label: 'NHL' },
  { key: 'ucl', label: 'UCL' },
  { key: 'ncaa-football', label: 'NCAAF' },
  { key: 'ncaa-basketball', label: 'NCAAB' },
];

export function PlayoffsTab({ selectedSports, fantasyTeams, ownerNameByUserId }: {
  selectedSports: string[];
  fantasyTeams: FantasyTeam[];
  ownerNameByUserId: Record<string, string>;
}) {
  const params = useParams();
  const leagueId = params?.id as string | undefined;
  const { openProfile } = useTeamProfile();

  const leagueSports = selectedSports.filter(s => BRACKET_SPORTS.includes(s));

  // null = still checking; string[] = sports with active brackets
  const [availableSports, setAvailableSports] = useState<string[] | null>(null);
  const [activeSport, setActiveSport] = useState<string>('');
  const [bracket, setBracket] = useState<BracketDoc | null>(null);
  const [teams, setTeams] = useState<Record<string, TeamInfo>>({});
  const [loading, setLoading] = useState(false);

  // On mount: check all league sports in parallel, only expose those with bracket data.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (autoChecked.current) return;
    autoChecked.current = true;
    const toCheck = ALL_BRACKET_SPORTS.filter(s => leagueSports.includes(s.key));
    if (!toCheck.length) { setAvailableSports([]); return; }
    Promise.all(
      toCheck.map(s =>
        fetch(`${BASE}/sports/playoff-brackets/${s.key}`)
          .then(r => r.ok ? r.json() : null).catch(() => null)
          .then((d): { key: string; hasData: boolean } => ({
            key: s.key,
            hasData: !!(d?.rounds && Object.values(d.rounds).some(
              (arr: unknown) => Array.isArray(arr) && (arr as unknown[]).some(Boolean)
            )),
          }))
      )
    ).then(results => {
      const withData = results.filter(r => r.hasData).map(r => r.key);
      setAvailableSports(withData);
      if (withData.length > 0) setActiveSport(withData[0]);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeSport) return;
    setLoading(true);
    setBracket(null);
    Promise.all([
      fetch(`${BASE}/sports/playoff-brackets/${activeSport}`).then(r => r.json()).catch(() => null),
      fetch(`${BASE}/sports/leagues/${activeSport}/teams`).then(r => r.json()).catch(() => []),
    ]).then(([bracketData, teamList]: [BracketDoc | null, TeamInfo[]]) => {
      const teamMap: Record<string, TeamInfo> = {};
      for (const t of teamList) teamMap[t.id] = t;
      setTeams(teamMap);
      setBracket(bracketData?.rounds ? bracketData : null);
    }).finally(() => setLoading(false));
  }, [activeSport]);

  // Map sports team ID → owner. Both ownedTeamIds and bracket rounds use
  // the same full "sport_TEAMID" format (e.g. "mlb_CHW"), so no prefix stripping needed.
  const ownerMap = useMemo(() => {
    const map: Record<string, MemberInfo> = {};
    for (const ft of fantasyTeams) {
      if (ft.isPlaceholder) continue;
      const displayName = ownerNameByUserId[ft.userId] ?? ft.displayName;
      for (const teamId of ft.ownedTeamIds) {
        map[teamId] = { userId: ft.userId, displayName };
      }
    }
    return map;
  }, [fantasyTeams, ownerNameByUserId]);

  function handleTeamClick(teamId: string) {
    if (!bracket) return;
    const team = teams[teamId];
    const owner = ownerMap[teamId];
    const bestRound = ([...ROUND_KEYS] as RoundKey[]).reverse().find(rk =>
      bracket.rounds[rk]?.includes(teamId)
    ) ?? ('r16' as RoundKey);
    openProfile({
      teamId,
      leagueId: leagueId ?? undefined,
      name: team?.name,
      logoUrl: team?.logoUrl ?? null,
      sportLeagueId: activeSport,
      ownerDisplayName: owner?.displayName,
      bonusPoints: bonusForRound(bestRound),
    });
  }

  const hasAnyData = bracket && Object.values(bracket.rounds ?? {}).some(
    (arr: unknown) => Array.isArray(arr) && arr.some(Boolean)
  );

  // Still checking which sports have brackets
  if (availableSports === null) {
    return <div className="flex items-center gap-2 text-sm text-copy-3 py-8"><Spinner /> Loading…</div>;
  }

  // No sports have brackets yet
  if (availableSports.length === 0) {
    return (
      <div className="bg-card border border-line rounded-2xl p-10 text-center">
        <div className="text-3xl mb-3">📋</div>
        <p className="text-copy-2 font-semibold">No playoffs started yet</p>
        <p className="text-copy-3 text-sm mt-1">Playoff brackets will appear here once they begin.</p>
      </div>
    );
  }

  const sportTabs = ALL_BRACKET_SPORTS.filter(s => availableSports.includes(s.key));

  return (
    <div className="space-y-5">
      {sportTabs.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {sportTabs.map(s => (
            <button
              key={s.key}
              onClick={() => setActiveSport(s.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${activeSport === s.key ? 'bg-brand text-white' : 'bg-field border border-line-2 text-copy-2 hover:border-brand/50'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-copy-3 py-8"><Spinner /> Loading bracket…</div>
      )}

      {!loading && bracket && hasAnyData && (
        <div className="bg-card border border-line rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-copy">{formatLeagueName(activeSport)} Playoffs</h3>
            {bracket.updatedAt && (
              <span className="text-xs text-copy-3">
                Updated {new Date(bracket.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </span>
            )}
          </div>

          <BracketView
            bracket={bracket}
            teams={teams}
            split={CONFERENCE_SPLITS[activeSport]}
            ownerMap={ownerMap}
            onTeamClick={handleTeamClick}
          />

          <div className="pt-3 border-t border-line flex flex-wrap gap-x-5 gap-y-1">
            {[
              { label: 'Round of 16 → QF', pts: 10 },
              { label: 'QF → SF', pts: 15 },
              { label: 'SF → Final', pts: 25 },
              { label: 'Champion', pts: 50 },
            ].map(r => (
              <span key={r.label} className="text-xs text-copy-3">
                <span className="font-medium text-copy-2">{r.label}</span> → <span className="text-brand font-semibold">+{r.pts} pts</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
