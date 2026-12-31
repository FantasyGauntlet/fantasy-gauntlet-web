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

interface ConferenceSplit {
  topLabel: string;
  topAbbr: string;
  topColor: string;
  topBg: string;
  bottomLabel: string;
  bottomAbbr: string;
  bottomColor: string;
  bottomBg: string;
}

const CONFERENCE_SPLITS: Partial<Record<string, ConferenceSplit>> = {
  nfl: {
    topLabel: 'AFC', topAbbr: 'AFC',
    topColor: '#E31837', topBg: 'rgba(227,24,55,0.07)',
    bottomLabel: 'NFC', bottomAbbr: 'NFC',
    bottomColor: '#013369', bottomBg: 'rgba(1,51,105,0.07)',
  },
  mlb: {
    topLabel: 'American League', topAbbr: 'AL',
    topColor: '#C41230', topBg: 'rgba(196,18,48,0.07)',
    bottomLabel: 'National League', bottomAbbr: 'NL',
    bottomColor: '#002D72', bottomBg: 'rgba(0,45,114,0.07)',
  },
  nba: {
    topLabel: 'Eastern Conference', topAbbr: 'East',
    topColor: '#CE1141', topBg: 'rgba(206,17,65,0.07)',
    bottomLabel: 'Western Conference', bottomAbbr: 'West',
    bottomColor: '#1D428A', bottomBg: 'rgba(29,66,138,0.07)',
  },
  nhl: {
    topLabel: 'Eastern Conference', topAbbr: 'East',
    topColor: '#0038A8', topBg: 'rgba(0,56,168,0.07)',
    bottomLabel: 'Western Conference', bottomAbbr: 'West',
    bottomColor: '#008000', bottomBg: 'rgba(0,128,0,0.07)',
  },
};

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

function BracketView({ bracket, teams, split }: {
  bracket: BracketDoc;
  teams: Record<string, TeamInfo>;
  split?: ConferenceSplit;
}) {
  const ARM = 16;
  const COL_W = 192;
  // Height of the conference label row inserted above each bracket half
  const CONF_H = split ? 22 : 0;

  function renderSlot(
    roundKey: RoundKey,
    roundIdx: number,
    idx: number,
    teamId: string,
    lineColor: string,
    slotBg: string | undefined,
    isLast: boolean,
    // extend the right arm into an adjacent spacer so the Final arm spans the conf gap
    armExtendPx = 0,
  ) {
    const slotH = BASE_H * Math.pow(2, roundIdx);
    const isTopOfPair = idx % 2 === 0;

    const armTop = isTopOfPair
      ? '50%'
      : armExtendPx > 0 ? `-${armExtendPx}px` : '0';
    const armHeight = armExtendPx > 0
      ? `calc(50% + ${armExtendPx}px)`
      : '50%';

    return (
      <div key={idx} style={{ height: slotH, position: 'relative', display: 'flex', alignItems: 'center', background: slotBg }}>
        {roundIdx > 0 && (
          <div style={{ position: 'absolute', left: 0, top: '50%', width: ARM, height: 2, background: lineColor, transform: 'translateY(-1px)' }} />
        )}
        <div style={{ flex: 1, paddingLeft: roundIdx > 0 ? ARM : 0, paddingRight: isLast ? 0 : ARM }}>
          <TeamCard teamId={teamId} teams={teams} roundKey={roundKey} isChampion={isLast && !!teamId} />
        </div>
        {!isLast && (
          <div style={{
            position: 'absolute', right: 0,
            top: armTop,
            height: armHeight,
            width: ARM,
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
          const isChampion = slots === 1;
          // The Final column (slots=2) has only 1 slot per half separated by the CONF_H spacer;
          // extend each arm by CONF_H/2 so the vertical bracket line meets in the middle.
          const finalArmExt = (split && slots === 2 && !isLast) ? CONF_H / 2 : 0;

          return (
            <div key={roundKey} style={{ width: COL_W, display: 'flex', flexDirection: 'column' }}>
              {/* Round label */}
              <div style={{ height: 32, display: 'flex', alignItems: 'center', paddingLeft: roundIdx > 0 ? ARM : 0 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-copy-3, #94a3b8)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {ROUND_LABELS[roundKey]}
                </span>
              </div>

              {isChampion ? (
                // Champion column: padded so slot center aligns with the bracket midpoint
                <>
                  <div style={{ height: CONF_H + CONF_H / 2 }} />
                  <div style={{ height: slotH, position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <div style={{ position: 'absolute', left: 0, top: '50%', width: ARM, height: 2, background: 'var(--color-line-2, #334155)', transform: 'translateY(-1px)' }} />
                    <div style={{ flex: 1, paddingLeft: ARM }}>
                      <TeamCard teamId={teamIds[0] ?? ''} teams={teams} roundKey={roundKey} isChampion={!!(teamIds[0])} />
                    </div>
                  </div>
                  <div style={{ height: CONF_H / 2 }} />
                </>
              ) : (
                <>
                  {/* Conference A label row (only shown in R16 column; invisible spacer elsewhere) */}
                  <div style={{
                    height: CONF_H,
                    display: 'flex', alignItems: 'center',
                    paddingLeft: 6,
                    ...(split && roundIdx === 0 ? {
                      background: split.topBg,
                      borderLeft: `3px solid ${split.topColor}`,
                    } : {}),
                  }}>
                    {split && roundIdx === 0 && (
                      <span style={{ fontSize: 10, fontWeight: 700, color: split.topColor, textTransform: 'uppercase', letterSpacing: '0.07em', whiteSpace: 'nowrap' }}>
                        {split.topLabel}
                      </span>
                    )}
                  </div>

                  {/* Top half slots */}
                  {Array.from({ length: half }).map((_, i) => {
                    const teamId = teamIds[i] ?? '';
                    const lineColor = split ? split.topColor : 'var(--color-line-2, #334155)';
                    const slotBg = split ? split.topBg : undefined;
                    const ext = i === half - 1 ? finalArmExt : 0;
                    return renderSlot(roundKey, roundIdx, i, teamId, lineColor, slotBg, false, ext);
                  })}

                  {/* Conference B label row (only shown in R16 column; invisible spacer elsewhere) */}
                  <div style={{
                    height: CONF_H,
                    display: 'flex', alignItems: 'center',
                    paddingLeft: 6,
                    ...(split && roundIdx === 0 ? {
                      background: split.bottomBg,
                      borderLeft: `3px solid ${split.bottomColor}`,
                      borderTop: `2px solid color-mix(in srgb, ${split.topColor} 40%, ${split.bottomColor} 60%)`,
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
                    const teamId = teamIds[idx] ?? '';
                    const lineColor = split ? split.bottomColor : 'var(--color-line-2, #334155)';
                    const slotBg = split ? split.bottomBg : undefined;
                    const ext = i === 0 ? finalArmExt : 0;
                    return renderSlot(roundKey, roundIdx, idx, teamId, lineColor, slotBg, false, ext);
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

          <BracketView bracket={bracket} teams={teams} split={CONFERENCE_SPLITS[activeSport]} />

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
