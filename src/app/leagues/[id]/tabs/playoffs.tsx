'use client';

import { useState, useEffect } from 'react';
import { Spinner, formatLeagueName } from '../_components';

const BASE = 'https://fantasy-gauntlet-backend-production.up.railway.app/api/v1';

const ROUND_LABELS: Record<string, string> = {
  r16: 'Round of 16',
  qf: 'Quarterfinals',
  sf: 'Semifinals',
  final: 'Final',
  champion: 'Champion',
};

const ROUND_BONUS: Record<string, number> = {
  qf: 10,
  sf: 15,
  final: 25,
  champion: 50,
};

const ROUND_KEYS = ['r16', 'qf', 'sf', 'final', 'champion'] as const;
type RoundKey = typeof ROUND_KEYS[number];

const ROUND_SLOTS: Record<RoundKey, number> = { r16: 16, qf: 8, sf: 4, final: 2, champion: 1 };
const BASE_H = 44; // px per R16 slot, doubles each round

interface BracketDoc {
  id: string;
  sportKey: string;
  seasonId: string;
  rounds: Record<RoundKey, string[]>;
  updatedAt: string;
}

interface TeamInfo { id: string; name: string; shortName: string; logoUrl: string | null; }

const BRACKET_SPORTS = [
  'ucl', 'nfl', 'nba', 'nhl', 'mlb', 'ncaa-football', 'ncaa-basketball',
];

function TeamCard({ teamId, teams, roundKey, isChampion }: {
  teamId: string;
  teams: Record<string, TeamInfo>;
  roundKey: RoundKey;
  isChampion?: boolean;
}) {
  const team = teams[teamId];
  const bonusEarned = (() => {
    let total = 0;
    const idx = ROUND_KEYS.indexOf(roundKey);
    for (let i = 1; i <= idx; i++) {
      total += ROUND_BONUS[ROUND_KEYS[i]] ?? 0;
    }
    return total;
  })();

  if (!teamId) {
    return (
      <div style={{
        padding: '5px 10px',
        borderRadius: 7,
        border: '1px dashed var(--color-line-2, #334155)',
        background: 'transparent',
        opacity: 0.4,
      }}>
        <span style={{ fontSize: 11, color: 'var(--color-copy-3, #64748b)' }}>TBD</span>
      </div>
    );
  }

  return (
    <div style={{
      padding: isChampion ? '10px 14px' : '5px 10px',
      borderRadius: isChampion ? 10 : 7,
      border: isChampion
        ? '2px solid var(--color-brand, #6366f1)'
        : '1px solid var(--color-line-2, #334155)',
      background: isChampion
        ? 'var(--color-brand-dim, rgba(99,102,241,0.12))'
        : 'var(--color-card, #1e293b)',
      display: 'flex',
      alignItems: 'center',
      gap: 7,
    }}>
      {team?.logoUrl && (
        <img src={team.logoUrl} alt="" style={{ width: isChampion ? 24 : 18, height: isChampion ? 24 : 18, objectFit: 'contain', borderRadius: 3, flexShrink: 0 }} />
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: isChampion ? 13 : 11, fontWeight: 600, color: 'var(--color-copy, #e2e8f0)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {team?.shortName ?? team?.name ?? teamId}
        </div>
        {bonusEarned > 0 && (
          <div style={{ fontSize: 10, color: 'var(--color-brand, #6366f1)', fontWeight: 500 }}>
            +{bonusEarned} pts
          </div>
        )}
      </div>
      {isChampion && (
        <span style={{ fontSize: 18 }}>🏆</span>
      )}
    </div>
  );
}

function BracketView({ bracket, teams }: { bracket: BracketDoc; teams: Record<string, TeamInfo> }) {
  const ARM = 16;
  const COL_W = 192;

  return (
    <div style={{ overflowX: 'auto', paddingBottom: 16 }}>
      <div style={{ display: 'flex', minWidth: 'max-content' }}>
        {ROUND_KEYS.map((roundKey, roundIdx) => {
          const slots = ROUND_SLOTS[roundKey];
          const slotH = BASE_H * Math.pow(2, roundIdx);
          const isLast = roundIdx === ROUND_KEYS.length - 1;
          const teamIds: string[] = bracket.rounds[roundKey] ?? Array(slots).fill('');

          return (
            <div key={roundKey} style={{ width: COL_W, display: 'flex', flexDirection: 'column' }}>
              {/* Column header */}
              <div style={{ height: 32, display: 'flex', alignItems: 'center', paddingLeft: roundIdx > 0 ? ARM : 0 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-copy-3, #94a3b8)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {ROUND_LABELS[roundKey]}
                </span>
              </div>

              {Array.from({ length: slots }).map((_, idx) => {
                const teamId = teamIds[idx] ?? '';
                const isTopOfPair = idx % 2 === 0;

                return (
                  <div key={idx} style={{ height: slotH, position: 'relative', display: 'flex', alignItems: 'center' }}>
                    {/* Left stem */}
                    {roundIdx > 0 && (
                      <div style={{
                        position: 'absolute', left: 0, top: '50%',
                        width: ARM, height: 2,
                        background: 'var(--color-line-2, #334155)',
                        transform: 'translateY(-1px)',
                      }} />
                    )}

                    {/* Card */}
                    <div style={{ flex: 1, paddingLeft: roundIdx > 0 ? ARM : 0, paddingRight: isLast ? 0 : ARM }}>
                      <TeamCard teamId={teamId} teams={teams} roundKey={roundKey} isChampion={isLast && !!teamId} />
                    </div>

                    {/* Right bracket arm */}
                    {!isLast && (
                      <div style={{
                        position: 'absolute', right: 0,
                        top: isTopOfPair ? '50%' : 0,
                        height: '50%', width: ARM,
                        borderTop: isTopOfPair ? 'none' : '2px solid var(--color-line-2, #334155)',
                        borderBottom: isTopOfPair ? '2px solid var(--color-line-2, #334155)' : 'none',
                        borderRight: '2px solid var(--color-line-2, #334155)',
                      }} />
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Show all bracket-eligible sports (not just those in the league)
const ALL_BRACKET_SPORTS = [
  { key: 'mlb',             label: 'MLB' },
  { key: 'nfl',             label: 'NFL' },
  { key: 'nba',             label: 'NBA' },
  { key: 'nhl',             label: 'NHL' },
  { key: 'ucl',             label: 'UCL' },
  { key: 'ncaa-football',   label: 'NCAAF' },
  { key: 'ncaa-basketball', label: 'NCAAB' },
];

export function PlayoffsTab({ selectedSports }: { selectedSports: string[] }) {
  // Prioritise sports in this league, then show the rest
  const leagueSports = selectedSports.filter(s => BRACKET_SPORTS.includes(s));
  const orderedSports = [
    ...ALL_BRACKET_SPORTS.filter(s => leagueSports.includes(s.key)),
    ...ALL_BRACKET_SPORTS.filter(s => !leagueSports.includes(s.key)),
  ];

  const [activeSport, setActiveSport] = useState<string>(orderedSports[0]?.key ?? 'mlb');
  const [bracket, setBracket] = useState<BracketDoc | null>(null);
  const [teams, setTeams] = useState<Record<string, TeamInfo>>({});
  const [loading, setLoading] = useState(false);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (!activeSport) return;
    setLoading(true);
    setEmpty(false);
    setBracket(null);

    Promise.all([
      fetch(`${BASE}/sports/playoff-brackets/${activeSport}`).then(r => r.json()).catch(() => null),
      fetch(`${BASE}/sports/leagues/${activeSport}/teams`).then(r => r.json()).catch(() => []),
    ]).then(([bracketData, teamList]: [BracketDoc | null, TeamInfo[]]) => {
      const teamMap: Record<string, TeamInfo> = {};
      for (const t of teamList) teamMap[t.id] = t;
      setTeams(teamMap);

      if (!bracketData || !bracketData.rounds) {
        setEmpty(true);
      } else {
        setBracket(bracketData);
      }
    }).finally(() => setLoading(false));
  }, [activeSport]);

  const hasAnyData = bracket && Object.values(bracket.rounds ?? {}).some((arr: unknown) => Array.isArray(arr) && arr.some(Boolean));

  return (
    <div className="space-y-5">
      {/* Sport selector */}
      <div className="flex flex-wrap gap-2">
        {orderedSports.map(s => (
          <button
            key={s.key}
            onClick={() => setActiveSport(s.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${activeSport === s.key ? 'bg-brand text-white' : 'bg-field border border-line-2 text-copy-2 hover:border-brand/50'}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-copy-3 py-8"><Spinner /> Loading bracket…</div>
      )}

      {!loading && (empty || !hasAnyData) && (
        <div className="bg-card border border-line rounded-2xl p-10 text-center">
          <div className="text-3xl mb-3">📋</div>
          <p className="text-copy-2 font-semibold">Bracket not set yet</p>
          <p className="text-copy-3 text-sm mt-1">
            The {formatLeagueName(activeSport)} playoff bracket hasn't been configured yet. Check back once the playoffs begin.
          </p>
        </div>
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

          <BracketView bracket={bracket} teams={teams} />

          {/* Bonus legend */}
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
