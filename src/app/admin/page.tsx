'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import NavBar from '@/components/NavBar';

const BASE = 'https://fantasy-gauntlet-backend-production.up.railway.app/api/v1';

interface SyncResult { label: string; status: 'idle' | 'loading' | 'success' | 'error'; message: string; }
interface SportLeague { id: string; name: string; }
interface Team { id: string; name: string; logoUrl?: string | null; }
interface Season { id: string; label: string; regularSeasonStart: string; regularSeasonEnd: string; }
interface BonusPoint { id: string; teamId: string; teamName: string; seasonId: string; seasonLabel: string; sportLeagueId: string; label: string; points: number; awardedAt: string; }
interface AdminLeague { id: string; name: string; state: 'draft' | 'auction' | 'active' | 'completed' | 'cancelled'; selectedSports: string[]; commissionerId: string; memberCap: number | null; createdAt: string; isPublic: boolean; hiddenFromPublic?: boolean; waiverType?: 'reserve-standings' | 'faab'; faabStartingBudget?: number; }
interface AdminWaiverClaim { id: string; claimantDisplayName: string; claimantRank: number; dropTeamId: string | null; addTeamId: string; addTeamName?: string; dropTeamName?: string; status: 'pending' | 'approved' | 'denied'; faabBid?: number; requestedAt: string; denialReason?: string | null; }

const LEAGUE_ACRONYMS = new Set(['nhl', 'nba', 'nfl', 'mlb', 'ucl', 'ncaa', 'mls', 'fifa', 'ufc']);
function formatLeagueName(id: string): string {
  return id.split('-').map(w =>
    LEAGUE_ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)
  ).join(' ');
}

const SYNCS = [
  { key: 'seed',         label: 'Seed Sports',              endpoint: '/sports/seed' },
  { key: 'seed-seasons', label: 'Seed Seasons (2022–2027)', endpoint: '/sports/seed-seasons' },
  { key: 'teams',        label: 'Sync Teams',               endpoint: '/admin/ingestion/teams' },
  { key: 'logos',        label: 'Sync Logos',               endpoint: '/admin/sync-logos' },
  { key: 'schedule',     label: 'Sync Schedule',            endpoint: '/admin/ingestion/schedule' },
  { key: 'records',      label: 'Sync Records',             endpoint: '/admin/ingestion/records' },
  { key: 'records-force', label: 'Force Sync Records',      endpoint: '/admin/ingestion/records/force' },
  { key: 'recalculate',  label: 'Recalculate Scoring',      endpoint: '/admin/ingestion/recalculate-scoring' },
];

type Tab = 'sync' | 'bonus' | 'preset' | 'deadlines' | 'leagues' | 'elimination' | 'users' | 'season-dates' | 'pricing' | 'odds' | 'announcements' | 'playoffs';

interface AdminUser { id: string; email: string; displayName: string; roles: string[]; isPremium: boolean; createdAt: string; }

interface AuctionPricingResult {
  leagueId: string;
  leagueName: string;
  leagueState: string;
  completedAt: string | null;
  excludeFromPricing: boolean;
  soldCount: number;
  passedCount: number;
  totalSpend: number;
  startingBudget: number | null;
  hasResults: boolean;
}

interface RankedTeam { teamId: string; sportKey: string; teamName: string; probability: number; bookmakerCount: number; }
interface SportResult { sport: string; status: 'ok' | 'error' | 'no_data' | 'no_mapping'; eventCount?: number; teamCount?: number; unmatchedCount?: number; error?: string; }
interface OddsRankings { ranked: RankedTeam[]; bookmakers: string[]; updatedAt: string; sportResults?: SportResult[]; unmatched?: string[]; }

function Spinner({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? 'w-4 h-4 border-[1.5px]' : 'w-6 h-6 border-2';
  return <div className={`${s} border-brand border-t-transparent rounded-full animate-spin`} />;
}

const inputCls = 'w-full bg-field border border-line-2 rounded-xl px-4 py-2.5 text-copy text-sm placeholder-copy-3 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-colors';

export default function AdminPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('sync');

  // ── Users ─────────────────────────────────────────────────────────────────
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [adminToggling, setAdminToggling] = useState<Set<string>>(new Set());

  async function loadUsers() {
    setUsersLoading(true);
    setUsersError(null);
    try { setUsers(await api.get<AdminUser[]>('/admin/users')); }
    catch (e: unknown) { setUsersError(e instanceof Error ? e.message : String(e)); }
    setUsersLoading(false);
  }

  async function toggleAdmin(uid: string, currentlyAdmin: boolean) {
    setAdminToggling(prev => new Set([...prev, uid]));
    try {
      await api.patch(`/admin/users/${uid}/admin`, { grant: !currentlyAdmin });
      setUsers(prev => prev.map(u => u.id !== uid ? u : {
        ...u,
        roles: currentlyAdmin ? u.roles.filter(r => r !== 'admin') : [...u.roles, 'admin'],
      }));
    } catch (e: unknown) {
      setUsersError(e instanceof Error ? e.message : 'Failed to update role');
    } finally {
      setAdminToggling(prev => { const n = new Set(prev); n.delete(uid); return n; });
    }
  }

  useEffect(() => { if (tab === 'users') loadUsers(); }, [tab]);

  // ── Auction Pricing ───────────────────────────────────────────────────────
  const [pricingResults, setPricingResults] = useState<AuctionPricingResult[]>([]);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingToggles, setPricingToggles] = useState<Record<string, boolean>>({});
  const [pricingFilter, setPricingFilter] = useState<'all' | 'included' | 'excluded'>('all');
  const [pricingYear, setPricingYear] = useState<string | null>(null);
  const [pricingYearSaving, setPricingYearSaving] = useState(false);

  async function loadPricing() {
    setPricingLoading(true);
    try {
      const [data, config] = await Promise.all([
        api.get<AuctionPricingResult[]>('/admin/auction-pricing'),
        api.get<{ pricingYear: string | null }>('/admin/auction-pricing/config'),
      ]);
      setPricingResults(data);
      setPricingYear(config.pricingYear);
    } catch (e: unknown) { console.error(e); }
    finally { setPricingLoading(false); }
  }

  async function savePricingYear(year: string | null) {
    setPricingYearSaving(true);
    try {
      await api.patch('/admin/auction-pricing/config', { pricingYear: year });
      setPricingYear(year);
    } catch (e: unknown) { alert(e instanceof Error ? e.message : 'Failed'); }
    finally { setPricingYearSaving(false); }
  }

  async function togglePricingExclusion(leagueId: string, currentlyExcluded: boolean) {
    setPricingToggles(t => ({ ...t, [leagueId]: true }));
    try {
      await api.patch(`/admin/auction-pricing/${leagueId}/exclude`, { exclude: !currentlyExcluded });
      setPricingResults(prev => prev.map(r =>
        r.leagueId === leagueId ? { ...r, excludeFromPricing: !currentlyExcluded } : r,
      ));
    } catch (e: unknown) { alert(e instanceof Error ? e.message : 'Failed'); }
    finally { setPricingToggles(t => ({ ...t, [leagueId]: false })); }
  }

  // Unique draft years derived from the loaded data, newest first
  const availablePricingYears = [...new Set(
    pricingResults
      .filter(r => r.completedAt)
      .map(r => new Date(r.completedAt!).getFullYear().toString())
  )].sort((a, b) => b.localeCompare(a));

  useEffect(() => { if (tab === 'pricing') loadPricing(); }, [tab]);

  // ── Data Sync ──────────────────────────────────────────────────────────────
  const [results, setResults] = useState<Record<string, SyncResult>>({});

  // ── NCAAF Debug ───────────────────────────────────────────────────────────
  const [ncaafDebugTeam, setNcaafDebugTeam] = useState('Boise State');
  const [ncaafDebugSeason, setNcaafDebugSeason] = useState('2026-2027');
  const [ncaafDebugResult, setNcaafDebugResult] = useState<any>(null);
  const [ncaafDebugLoading, setNcaafDebugLoading] = useState(false);
  const [ncaafDebugError, setNcaafDebugError] = useState<string | null>(null);

  async function runNcaafDebug() {
    setNcaafDebugLoading(true);
    setNcaafDebugError(null);
    setNcaafDebugResult(null);
    try {
      const params = new URLSearchParams({ season: ncaafDebugSeason, _t: String(Date.now()) });
      if (ncaafDebugTeam) params.set('team', ncaafDebugTeam);
      const result = await api.get<any>(`/admin/ingestion/ncaaf-debug?${params}`);
      setNcaafDebugResult(result);
    } catch (e: unknown) {
      setNcaafDebugError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setNcaafDebugLoading(false);
    }
  }

  async function runSync(key: string, label: string, endpoint: string) {
    setResults(r => ({ ...r, [key]: { label, status: 'loading', message: 'Running...' } }));
    try {
      const res = await api.post<{ synced?: number; message?: string; anyChanged?: boolean; activeLeagues?: number; leagueResults?: Record<string, string> }>(endpoint);
      const detail = res.activeLeagues !== undefined
        ? `${res.anyChanged ? 'records changed' : 'no record changes'} · ${res.activeLeagues} leagues · ${Object.values(res.leagueResults ?? {}).filter(v => v !== 'ok').length === 0 ? 'all ok' : Object.entries(res.leagueResults ?? {}).filter(([,v]) => v !== 'ok').map(([id, err]) => `${id}: ${err}`).join(', ')}`
        : (res.message ?? `Synced ${res.synced ?? ''}`);
      setResults(r => ({ ...r, [key]: { label, status: 'success', message: detail } }));
    } catch (e: unknown) {
      setResults(r => ({ ...r, [key]: { label, status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  async function runAll() {
    for (const s of SYNCS) await runSync(s.key, s.label, s.endpoint);
  }

  // ── Per-sport team sync ────────────────────────────────────────────────────
  const [sportSyncTarget, setSportSyncTarget] = useState('');
  const [sportSyncStatus, setSportSyncStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [sportSyncMessage, setSportSyncMessage] = useState('');

  async function syncSingleSport() {
    if (!sportSyncTarget) return;
    setSportSyncStatus('loading');
    setSportSyncMessage('Syncing...');
    try {
      await api.post('/admin/ingestion/teams', { sportKeys: [sportSyncTarget] });
      setSportSyncStatus('success');
      setSportSyncMessage(`Teams synced for ${formatLeagueName(sportSyncTarget)}`);
    } catch (e: unknown) {
      setSportSyncStatus('error');
      setSportSyncMessage(e instanceof Error ? e.message : 'Failed');
    }
  }

  // ── Manage Teams ───────────────────────────────────────────────────────────
  const SPORT_KEYS = ['premier-league','ucl','world-cup','nfl','ncaa-football','nba','ncaa-basketball','nhl','mlb'];
  const [manualSport, setManualSport] = useState('ucl');
  const [manageTeams, setManageTeams] = useState<Team[]>([]);
  const [hiddenTeams, setHiddenTeams] = useState<Team[]>([]);
  const [hiddenExpanded, setHiddenExpanded] = useState(false);
  const [restoringIds, setRestoringIds] = useState<Set<string>>(new Set());
  const [manageLoading, setManageLoading] = useState(false);
  const [manageAddName, setManageAddName] = useState('');
  const [manageAddStatus, setManageAddStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [manageDeleteIds, setManageDeleteIds] = useState<Set<string>>(new Set());
  const [excludedCount, setExcludedCount] = useState(0);
  const [lockingToManual, setLockingToManual] = useState(false);

  async function loadManageTeams(sport: string) {
    setManageLoading(true);
    try {
      const [ts, seasonData] = await Promise.all([
        fetch(`${BASE}/sports/leagues/${sport}/teams`).then(r => r.json()) as Promise<Team[]>,
        api.get<{ teamIds: string[]; excludedTeamIds: string[] }>(`/admin/ingestion/sports/${sport}/season-team-ids`).catch(() => ({ teamIds: [], excludedTeamIds: [] })),
      ]);
      const seasonIds = new Set(seasonData.teamIds);
      setExcludedCount((seasonData.excludedTeamIds ?? []).length);
      const sorted = [...ts].sort((a, b) => a.name.localeCompare(b.name));
      setManageTeams(sorted.filter(t => seasonIds.has(t.id)));
      setHiddenTeams(sorted.filter(t => !seasonIds.has(t.id)));
    } catch { setManageTeams([]); setHiddenTeams([]); }
    setManageLoading(false);
  }

  async function lockToManual() {
    setLockingToManual(true);
    try {
      const res = await api.post<{ kept: number; excluded: number }>(`/admin/ingestion/sports/${manualSport}/lock-to-manual`);
      await loadManageTeams(manualSport);
      alert(`Locked to manual: kept ${res.kept} placeholder teams, excluded ${res.excluded} API teams. Syncs will no longer restore them.`);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to lock');
    }
    setLockingToManual(false);
  }

  useEffect(() => { setExcludedCount(0); loadManageTeams(manualSport); }, [manualSport]);

  async function addManageTeam() {
    const name = manageAddName.trim();
    if (!name) return;
    setManageAddStatus('loading');
    try {
      const res = await api.post<{ teamId: string; name: string }>(`/admin/ingestion/sports/${manualSport}/add-team`, { name });
      setManageTeams(prev => [...prev, { id: res.teamId, name: res.name, shortName: res.name, sportLeagueId: manualSport, logoUrl: null }].sort((a, b) => a.name.localeCompare(b.name)));
      setManageAddName('');
      setManageAddStatus('success');
      setTimeout(() => setManageAddStatus('idle'), 2000);
    } catch {
      setManageAddStatus('error');
      setTimeout(() => setManageAddStatus('idle'), 3000);
    }
  }

  async function removeManageTeam(teamId: string) {
    const isPlaceholder = /_m\d+$/.test(teamId);
    setManageDeleteIds(prev => new Set([...prev, teamId]));
    try {
      if (isPlaceholder) {
        await api.delete(`/admin/ingestion/sports/${manualSport}/teams/${teamId}`);
        setManageTeams(prev => prev.filter(t => t.id !== teamId));
      } else {
        await api.delete(`/admin/ingestion/sports/${manualSport}/teams/${teamId}/from-season`);
        const team = manageTeams.find(t => t.id === teamId);
        setManageTeams(prev => prev.filter(t => t.id !== teamId));
        if (team) setHiddenTeams(prev => [...prev, team].sort((a, b) => a.name.localeCompare(b.name)));
      }
    } catch { /* ignore */ }
    setManageDeleteIds(prev => { const n = new Set(prev); n.delete(teamId); return n; });
  }

  async function restoreManageTeam(teamId: string) {
    setRestoringIds(prev => new Set([...prev, teamId]));
    try {
      await api.post(`/admin/ingestion/sports/${manualSport}/teams/${teamId}/restore-to-season`);
      const team = hiddenTeams.find(t => t.id === teamId);
      setHiddenTeams(prev => prev.filter(t => t.id !== teamId));
      if (team) setManageTeams(prev => [...prev, team].sort((a, b) => a.name.localeCompare(b.name)));
    } catch { /* ignore */ }
    setRestoringIds(prev => { const n = new Set(prev); n.delete(teamId); return n; });
  }

  // ── Migrate Placeholders ──────────────────────────────────────────────────
  const [migrateSport, setMigrateSport] = useState('ucl');
  const [migratePlaceholders, setMigratePlaceholders] = useState<Team[]>([]);
  const [migrateRealTeams, setMigrateRealTeams] = useState<Team[]>([]);
  const [migrateMappings, setMigrateMappings] = useState<Record<string, string>>({});
  const [migrateLoadingTeams, setMigrateLoadingTeams] = useState(false);
  const [migrateRunning, setMigrateRunning] = useState(false);
  const [migrateResult, setMigrateResult] = useState<{ migrated: number; fantasyTeamsUpdated: number; auctionResultsUpdated: number; waiverClaimsUpdated: number } | null>(null);

  useEffect(() => {
    setMigrateResult(null);
    setMigrateLoadingTeams(true);
    fetch(`${BASE}/sports/leagues/${migrateSport}/teams`)
      .then(r => r.json())
      .then((ts: Team[]) => {
        const placeholders = [...ts].filter(t => /_m\d+$/.test(t.id)).sort((a, b) => a.name.localeCompare(b.name));
        const real = [...ts].filter(t => !/_m\d+$/.test(t.id)).sort((a, b) => a.name.localeCompare(b.name));
        setMigratePlaceholders(placeholders);
        setMigrateRealTeams(real);
        setMigrateMappings({});
      })
      .catch(() => { setMigratePlaceholders([]); setMigrateRealTeams([]); })
      .finally(() => setMigrateLoadingTeams(false));
  }, [migrateSport]);

  async function runMigration() {
    const mappings = Object.entries(migrateMappings)
      .filter(([, realId]) => realId)
      .map(([placeholderId, realTeamId]) => ({ placeholderId, realTeamId }));
    if (!mappings.length) return;
    setMigrateRunning(true);
    try {
      const result = await api.post<{ migrated: number; fantasyTeamsUpdated: number; auctionResultsUpdated: number; waiverClaimsUpdated: number }>(
        `/admin/ingestion/sports/${migrateSport}/migrate-placeholders`,
        { mappings },
      );
      setMigrateResult(result);
      setMigratePlaceholders(prev => prev.filter(p => !migrateMappings[p.id]));
      setMigrateMappings({});
    } catch { /* ignore */ }
    setMigrateRunning(false);
  }

  // ── Bonus Points ───────────────────────────────────────────────────────────
  const [sports, setSports] = useState<SportLeague[]>([]);
  const [selectedSport, setSelectedSport] = useState('');
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamFilter, setTeamFilter] = useState('');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [bonusForm, setBonusForm] = useState({ teamId: '', seasonId: '', label: '', points: '' });
  const [awardStatus, setAwardStatus] = useState<{ status: 'idle' | 'loading' | 'success' | 'error'; message: string }>({ status: 'idle', message: '' });
  const [bonusList, setBonusList] = useState<BonusPoint[]>([]);
  const [expandedSports, setExpandedSports] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch(`${BASE}/sports/leagues?includeArchived=true`).then(r => r.json()).then(setSports).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedSport) { setTeams([]); setSeasons([]); return; }
    setBonusForm(f => ({ ...f, teamId: '', seasonId: '' }));
    setTeamFilter('');
    Promise.all([
      fetch(`${BASE}/sports/leagues/${selectedSport}/teams`).then(r => r.json()),
      fetch(`${BASE}/sports/leagues/${selectedSport}/seasons`).then(r => r.json()),
    ]).then(([t, s]: [Team[], Season[]]) => {
      setTeams([...t].sort((a, b) => a.name.localeCompare(b.name)));
      setSeasons([...s].sort((a, b) => b.label.localeCompare(a.label)));
    }).catch(() => {});
  }, [selectedSport]);

  const loadBonuses = () =>
    api.get<BonusPoint[]>('/admin/bonus-points').then(setBonusList).catch(() => {});

  useEffect(() => { if (tab === 'bonus') loadBonuses(); }, [tab]);

  async function awardBonus(e: React.FormEvent) {
    e.preventDefault();
    setAwardStatus({ status: 'loading', message: 'Awarding...' });
    try {
      await api.post('/admin/bonus-points', {
        teamId: bonusForm.teamId,
        seasonId: bonusForm.seasonId,
        sportLeagueId: selectedSport,
        label: bonusForm.label,
        points: Number(bonusForm.points),
      });
      setAwardStatus({ status: 'success', message: 'Bonus points awarded!' });
      setBonusForm(f => ({ ...f, label: '', points: '' }));
      loadBonuses();
    } catch (e: unknown) {
      setAwardStatus({ status: 'error', message: e instanceof Error ? e.message : 'Failed' });
    }
  }

  async function deleteBonus(id: string) {
    try {
      await api.delete(`/admin/bonus-points/${id}`);
      setBonusList(b => b.filter(x => x.id !== id));
    } catch { /* ignore */ }
  }

  const selectedTeamName = teams.find(t => t.id === bonusForm.teamId)?.name ?? '';
  const filteredTeams = teams.filter(t =>
    !teamFilter.trim() || t.name.toLowerCase().includes(teamFilter.toLowerCase())
  );

  const [bonusYearFilter, setBonusYearFilter] = useState('');

  const bonusYears = [...new Set(bonusList.map(b => b.seasonLabel.split('-')[0]))].sort((a, b) => b.localeCompare(a));

  const filteredBonusList = bonusYearFilter
    ? bonusList.filter(b => b.seasonLabel.split('-')[0] === bonusYearFilter)
    : bonusList;

  const bonusBySport = filteredBonusList.reduce<Record<string, BonusPoint[]>>((acc, b) => {
    (acc[b.sportLeagueId] ??= []).push(b);
    return acc;
  }, {});

  function toggleSport(sportId: string) {
    setExpandedSports(prev => {
      const next = new Set(prev);
      if (next.has(sportId)) next.delete(sportId); else next.add(sportId);
      return next;
    });
  }

  // ── Playoff Bracket ───────────────────────────────────────────────────────
  const BRACKET_SPORTS = [
    { key: 'ucl',              label: 'UCL',            isPL: false },
    { key: 'nfl',              label: 'NFL',            isPL: false },
    { key: 'nba',              label: 'NBA',            isPL: false },
    { key: 'nhl',              label: 'NHL',            isPL: false },
    { key: 'mlb',              label: 'MLB',            isPL: false },
    { key: 'ncaa-football',    label: 'NCAAF',          isPL: false },
    { key: 'ncaa-basketball',  label: 'NCAAB',          isPL: false },
    { key: 'premier-league',   label: 'Premier League', isPL: true  },
  ];

  const ROUND_CONFIG = [
    { key: 'r16',      label: 'R16',        slots: 16 },
    { key: 'qf',       label: 'QF',         slots: 8  },
    { key: 'sf',       label: 'SF',         slots: 4  },
    { key: 'final',    label: 'Final',       slots: 2  },
    { key: 'champion', label: 'Champion',   slots: 1  },
  ] as const;

  type BracketRoundKey = 'r16' | 'qf' | 'sf' | 'final' | 'champion';

  interface BracketRounds { r16: string[]; qf: string[]; sf: string[]; final: string[]; champion: string[]; }

  const emptyRounds = (): BracketRounds => ({
    r16: Array(16).fill(''),
    qf: Array(8).fill(''),
    sf: Array(4).fill(''),
    final: Array(2).fill(''),
    champion: Array(1).fill(''),
  });

  const [bracketSport, setBracketSport] = useState(BRACKET_SPORTS[0].key);
  const [bracketSeason, setBracketSeason] = useState('');
  const [bracketSeasons, setBracketSeasons] = useState<Season[]>([]);
  const [bracketTeams, setBracketTeams] = useState<Team[]>([]);
  const [bracketRounds, setBracketRounds] = useState<BracketRounds>(emptyRounds());
  const [bracketLoading, setBracketLoading] = useState(false);
  const [bracketSaving, setBracketSaving] = useState(false);
  const [bracketStatus, setBracketStatus] = useState<{ status: 'idle' | 'success' | 'error'; message: string }>({ status: 'idle', message: '' });
  const [bracketEditSlot, setBracketEditSlot] = useState<{ round: BracketRoundKey; idx: number } | null>(null);
  const [bracketSearchQuery, setBracketSearchQuery] = useState('');
  const BRACKET_BASE_H = 44; // px per R16 slot; doubles each round

  // Returns the teams selectable for a given slot (filtered to parent-round winners)
  function getAvailableTeamsForSlot(roundKey: BracketRoundKey, idx: number): Team[] {
    const roundIdx = ROUND_CONFIG.findIndex(r => r.key === roundKey);
    if (roundIdx === 0) return bracketTeams;
    const prevKey = ROUND_CONFIG[roundIdx - 1].key as BracketRoundKey;
    const parentIds = [bracketRounds[prevKey][idx * 2], bracketRounds[prevKey][idx * 2 + 1]].filter(Boolean);
    if (parentIds.length === 0) return [];
    return bracketTeams.filter(t => parentIds.includes(t.id));
  }

  // PL table
  interface PLRecord { teamId: string; name: string; wins: number; draws: number; losses: number; points: number; }
  const [plStandings, setPlStandings] = useState<PLRecord[]>([]);
  const [plStandingsLoading, setPlStandingsLoading] = useState(false);

  useEffect(() => {
    if (tab !== 'playoffs' || bracketSport !== 'premier-league') return;
    setPlStandingsLoading(true);
    Promise.all([
      fetch(`${BASE}/sports/leagues/premier-league/teams`).then(r => r.json()).catch(() => []),
      fetch(`${BASE}/sports/leagues/premier-league/records`).then(r => r.json()).catch(() => []),
    ]).then(([teams, records]: [Team[], Array<{ teamId: string; wins: number; draws: number; losses: number }>]) => {
      const nameMap = Object.fromEntries(teams.map(t => [t.id, t.name]));
      const rows = records
        .map(r => ({ ...r, name: nameMap[r.teamId] ?? r.teamId, points: r.wins * 3 + r.draws }))
        .sort((a, b) => b.points - a.points || b.wins - a.wins);
      setPlStandings(rows);
    }).finally(() => setPlStandingsLoading(false));
  }, [tab, bracketSport]);

  // PL bonus config
  const [plEnabled, setPlEnabled] = useState(false);
  const [plConfigLoaded, setPlConfigLoaded] = useState(false);
  const [plToggling, setPlToggling] = useState(false);
  const [plRecalculating, setPlRecalculating] = useState(false);
  const [plStatus, setPlStatus] = useState<{ status: 'idle' | 'success' | 'error'; message: string }>({ status: 'idle', message: '' });

  useEffect(() => {
    if (tab !== 'playoffs') return;
    // Load PL config
    if (!plConfigLoaded) {
      api.get<{ enabled: boolean }>('/admin/pl-bonus-config')
        .then(d => { setPlEnabled(d.enabled); setPlConfigLoaded(true); })
        .catch(() => {});
    }
  }, [tab, plConfigLoaded]);

  // Load teams + seasons when bracketSport changes (skip for PL — handled separately)
  useEffect(() => {
    setBracketTeams([]);
    setBracketSeasons([]);
    setBracketSeason('');
    setBracketRounds(emptyRounds());
    if (bracketSport === 'premier-league') return;
    Promise.all([
      fetch(`${BASE}/sports/leagues/${bracketSport}/teams`).then(r => r.json()).catch(() => []),
      fetch(`${BASE}/sports/leagues/${bracketSport}/seasons`).then(r => r.json()).catch(() => []),
    ]).then(([ts, ss]: [Team[], Season[]]) => {
      setBracketTeams([...ts].sort((a, b) => a.name.localeCompare(b.name)));
      const sorted = [...ss].sort((a, b) => b.label.localeCompare(a.label));
      setBracketSeasons(sorted);
      if (sorted.length > 0) setBracketSeason(sorted[0].id);
    });
  }, [bracketSport]);

  // Load existing bracket when season changes
  useEffect(() => {
    if (!bracketSeason) return;
    setBracketLoading(true);
    api.get<BracketRounds | null>(`/admin/playoff-brackets/${bracketSport}/${bracketSeason}`)
      .then(data => {
        if (data) {
          setBracketRounds({
            r16:      (data as any).rounds?.r16      ?? data.r16      ?? Array(16).fill(''),
            qf:       (data as any).rounds?.qf       ?? data.qf       ?? Array(8).fill(''),
            sf:       (data as any).rounds?.sf       ?? data.sf       ?? Array(4).fill(''),
            final:    (data as any).rounds?.final    ?? data.final    ?? Array(2).fill(''),
            champion: (data as any).rounds?.champion ?? data.champion ?? Array(1).fill(''),
          });
        } else {
          setBracketRounds(emptyRounds());
        }
      })
      .catch(() => setBracketRounds(emptyRounds()))
      .finally(() => setBracketLoading(false));
  }, [bracketSport, bracketSeason]);

  function setBracketSlot(round: BracketRoundKey, idx: number, teamId: string) {
    setBracketRounds(prev => ({
      ...prev,
      [round]: prev[round].map((v, i) => i === idx ? teamId : v),
    }));
  }

  async function saveBracket() {
    if (!bracketSeason) return;
    setBracketSaving(true);
    setBracketStatus({ status: 'idle', message: '' });
    try {
      await api.post('/admin/playoff-brackets', {
        sportKey: bracketSport,
        seasonId: bracketSeason,
        rounds: bracketRounds,
      });
      setBracketStatus({ status: 'success', message: 'Bracket saved and bonus points updated.' });
      setTimeout(() => setBracketStatus({ status: 'idle', message: '' }), 4000);
    } catch (e: unknown) {
      setBracketStatus({ status: 'error', message: e instanceof Error ? e.message : 'Failed to save' });
    } finally {
      setBracketSaving(false);
    }
  }

  async function togglePLBonus() {
    setPlToggling(true);
    setPlStatus({ status: 'idle', message: '' });
    try {
      const res = await api.post<{ enabled: boolean }>('/admin/pl-bonus-config', { enabled: !plEnabled });
      setPlEnabled(res.enabled);
      setPlStatus({ status: 'success', message: res.enabled ? 'PL bonuses enabled and applied.' : 'PL bonuses disabled and removed.' });
      setTimeout(() => setPlStatus({ status: 'idle', message: '' }), 4000);
    } catch (e: unknown) {
      setPlStatus({ status: 'error', message: e instanceof Error ? e.message : 'Failed' });
    } finally {
      setPlToggling(false);
    }
  }

  async function recalculatePL() {
    setPlRecalculating(true);
    setPlStatus({ status: 'idle', message: '' });
    try {
      const res = await api.post<{ applied: number }>('/admin/pl-bonus-config/recalculate');
      setPlStatus({ status: 'success', message: `PL bonuses recalculated: ${res.applied} entries applied.` });
      setTimeout(() => setPlStatus({ status: 'idle', message: '' }), 4000);
    } catch (e: unknown) {
      setPlStatus({ status: 'error', message: e instanceof Error ? e.message : 'Failed' });
    } finally {
      setPlRecalculating(false);
    }
  }

  // ── Auction Preset ─────────────────────────────────────────────────────────
  const [presetTeams, setPresetTeams] = useState<Record<string, Team[]>>({});
  const [presetLoading, setPresetLoading] = useState(false);
  const [selectedPresetIds, setSelectedPresetIds] = useState<Set<string>>(new Set());
  const [presetSportFilter, setPresetSportFilter] = useState<Record<string, string>>({});
  const [presetExpanded, setPresetExpanded] = useState<Set<string>>(new Set());
  const [presetSaveStatus, setPresetSaveStatus] = useState<{ status: 'idle' | 'loading' | 'success' | 'error'; message: string }>({ status: 'idle', message: '' });
  const presetLoadedRef = useRef(false);

  useEffect(() => {
    if (tab !== 'preset' || presetLoadedRef.current || presetLoading || sports.length === 0) return;
    presetLoadedRef.current = true;
    setPresetLoading(true);
    (async () => {
      try {
        const [entries, preset] = await Promise.all([
          Promise.all(
            sports.map(s =>
              fetch(`${BASE}/sports/leagues/${s.id}/teams`)
                .then(r => r.json())
                .then((ts: Team[]) => [s.id, [...ts].sort((a, b) => a.name.localeCompare(b.name))] as [string, Team[]])
                .catch(() => [s.id, []] as [string, Team[]])
            )
          ),
          api.get<{ teamIds: string[] } | null>('/sports/preset').catch(() => null),
        ]);
        setPresetTeams(Object.fromEntries(entries));
        if (preset && Array.isArray(preset.teamIds)) {
          setSelectedPresetIds(new Set(preset.teamIds));
        }
        setPresetExpanded(new Set(sports.map(s => s.id)));
      } finally {
        setPresetLoading(false);
      }
    })();
  }, [tab, sports, presetLoading]);

  function togglePresetSport(sportId: string) {
    setPresetExpanded(prev => {
      const next = new Set(prev);
      if (next.has(sportId)) next.delete(sportId); else next.add(sportId);
      return next;
    });
  }

  function togglePresetTeam(teamId: string) {
    setSelectedPresetIds(prev => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId); else next.add(teamId);
      return next;
    });
  }

  function selectAllForSport(sportId: string) {
    const ids = (presetTeams[sportId] ?? []).map(t => t.id);
    setSelectedPresetIds(prev => {
      const next = new Set(prev);
      ids.forEach(id => next.add(id));
      return next;
    });
  }

  function deselectAllForSport(sportId: string) {
    const ids = new Set((presetTeams[sportId] ?? []).map(t => t.id));
    setSelectedPresetIds(prev => new Set([...prev].filter(id => !ids.has(id))));
  }

  async function savePreset() {
    setPresetSaveStatus({ status: 'loading', message: 'Saving...' });
    try {
      const res = await api.post<{ saved: number }>('/sports/preset', { teamIds: [...selectedPresetIds] });
      setPresetSaveStatus({ status: 'success', message: `Saved ${res.saved} teams to preset.` });
    } catch (e: unknown) {
      setPresetSaveStatus({ status: 'error', message: e instanceof Error ? e.message : 'Failed' });
    }
  }

  const totalPresetCount = Object.values(presetTeams).reduce((sum, ts) => sum + ts.length, 0);

  // ── Deadlines ──────────────────────────────────────────────────────────────
  const [savedDeadlines, setSavedDeadlines] = useState<Record<string, string>>({});
  const [deadlinesLoaded, setDeadlinesLoaded] = useState(false);
  const [deadlineDrafts, setDeadlineDrafts] = useState<Record<string, string>>({});
  const [deadlineStatuses, setDeadlineStatuses] = useState<Record<string, 'idle' | 'loading' | 'success' | 'error'>>({});

  useEffect(() => {
    if (tab !== 'deadlines' || deadlinesLoaded) return;
    setDeadlinesLoaded(true);
    api.get<Record<string, string>>('/sports/deadlines')
      .then(dl => {
        setSavedDeadlines(dl ?? {});
        setDeadlineDrafts(dl ?? {});
      })
      .catch(() => {});
  }, [tab, deadlinesLoaded]);

  async function saveDeadline(sportId: string) {
    setDeadlineStatuses(s => ({ ...s, [sportId]: 'loading' }));
    try {
      const date = deadlineDrafts[sportId] || null;
      await api.patch(`/sports/deadlines/${sportId}`, { date });
      setSavedDeadlines(d => date ? { ...d, [sportId]: date } : Object.fromEntries(Object.entries(d).filter(([k]) => k !== sportId)));
      setDeadlineStatuses(s => ({ ...s, [sportId]: 'success' }));
    } catch {
      setDeadlineStatuses(s => ({ ...s, [sportId]: 'error' }));
    }
  }

  async function clearDeadline(sportId: string) {
    setDeadlineDrafts(d => ({ ...d, [sportId]: '' }));
    setDeadlineStatuses(s => ({ ...s, [sportId]: 'loading' }));
    try {
      await api.patch(`/sports/deadlines/${sportId}`, { date: null });
      setSavedDeadlines(d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== sportId)));
      setDeadlineStatuses(s => ({ ...s, [sportId]: 'success' }));
    } catch {
      setDeadlineStatuses(s => ({ ...s, [sportId]: 'error' }));
    }
  }

  // ── Leagues ────────────────────────────────────────────────────────────────
  const [allLeagues, setAllLeagues] = useState<AdminLeague[]>([]);
  const [leaguesLoaded, setLeaguesLoaded] = useState(false);
  const [leagueSearch, setLeagueSearch] = useState('');
  const [expandedLeagues, setExpandedLeagues] = useState<Set<string>>(new Set());
  const [leagueStatuses, setLeagueStatuses] = useState<Record<string, { status: 'idle' | 'loading' | 'success' | 'error'; message: string }>>({});

  const [leagueCreationEnabled, setLeagueCreationEnabled] = useState<boolean | null>(null);
  const [configToggling, setConfigToggling] = useState(false);
  const [deletingLeague, setDeletingLeague] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [deleteInput, setDeleteInput] = useState('');

  function closeDeleteModal() { setDeleteConfirm(null); setDeleteInput(''); }

  async function deleteLeague(leagueId: string) {
    setDeletingLeague(leagueId);
    try {
      await api.delete(`/admin/leagues/${leagueId}`);
      setAllLeagues(prev => prev.filter(l => l.id !== leagueId));
      closeDeleteModal();
    } catch (e: unknown) {
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'error', message: e instanceof Error ? e.message : 'Delete failed' } }));
    } finally {
      setDeletingLeague(null);
    }
  }

  async function toggleLeagueCreation() {
    if (leagueCreationEnabled === null) return;
    setConfigToggling(true);
    try {
      const res = await api.patch<{ leagueCreationEnabled: boolean }>('/admin/config', { leagueCreationEnabled: !leagueCreationEnabled });
      setLeagueCreationEnabled(res.leagueCreationEnabled);
    } catch { /* ignore */ }
    finally { setConfigToggling(false); }
  }

  useEffect(() => {
    if (tab !== 'leagues' || leaguesLoaded) return;
    setLeaguesLoaded(true);
    api.get<AdminLeague[]>('/admin/leagues').then(setAllLeagues).catch(() => {});
    api.get<{ leagueCreationEnabled: boolean }>('/admin/config').then(c => setLeagueCreationEnabled(c.leagueCreationEnabled)).catch(() => setLeagueCreationEnabled(true));
  }, [tab, leaguesLoaded]);

  function toggleLeague(id: string) {
    setExpandedLeagues(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function toggleVisibility(leagueId: string, currentlyHidden: boolean) {
    setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'loading', message: '' } }));
    try {
      await api.patch(`/admin/leagues/${leagueId}/visibility`, { hidden: !currentlyHidden });
      setAllLeagues(ls => ls.map(l => l.id === leagueId ? { ...l, hiddenFromPublic: !currentlyHidden } : l));
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'success', message: !currentlyHidden ? 'Hidden from public browse' : 'Visible on public browse' } }));
    } catch (e: unknown) {
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  async function forceState(leagueId: string, state: AdminLeague['state']) {
    setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'loading', message: '' } }));
    try {
      const updated = await api.patch<AdminLeague>(`/admin/leagues/${leagueId}/state`, { state });
      setAllLeagues(ls => ls.map(l => l.id === leagueId ? { ...l, state: updated.state } : l));
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'success', message: `→ ${state}` } }));
    } catch (e: unknown) {
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  async function rebuildSeasonRefs(leagueId: string) {
    setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'loading', message: '' } }));
    try {
      const res = await api.post<{ message: string; added: string[]; kept: string[] }>(`/admin/leagues/${leagueId}/rebuild-season-refs`);
      const summary = `Added: ${res.added.length ? res.added.join(', ') : 'none'} · Kept: ${res.kept.join(', ')}`;
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'success', message: summary } }));
    } catch (e: unknown) {
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  async function resetFaabBudgets(leagueId: string) {
    setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'loading', message: '' } }));
    try {
      const res = await api.post<{ message: string; updated: number }>(`/admin/leagues/${leagueId}/reset-faab`);
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'success', message: res.message } }));
    } catch (e: unknown) {
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  // Per-league waiver claims panel (admin view)
  const [leagueWaivers, setLeagueWaivers] = useState<Record<string, AdminWaiverClaim[]>>({});
  const [leagueWaiversLoading, setLeagueWaiversLoading] = useState<Record<string, boolean>>({});
  const [expandedWaivers, setExpandedWaivers] = useState<Set<string>>(new Set());

  async function toggleWaivers(leagueId: string) {
    setExpandedWaivers(prev => {
      const next = new Set(prev);
      if (next.has(leagueId)) { next.delete(leagueId); return next; }
      next.add(leagueId);
      return next;
    });
    if (!leagueWaivers[leagueId]) {
      setLeagueWaiversLoading(s => ({ ...s, [leagueId]: true }));
      try {
        const claims = await api.get<AdminWaiverClaim[]>(`/admin/leagues/${leagueId}/waivers`);
        setLeagueWaivers(s => ({ ...s, [leagueId]: claims }));
      } catch { setLeagueWaivers(s => ({ ...s, [leagueId]: [] })); }
      finally { setLeagueWaiversLoading(s => ({ ...s, [leagueId]: false })); }
    }
  }

  // Per-league waiver draft edits: { waiverType, faabStartingBudget }
  const [waiverDrafts, setWaiverDrafts] = useState<Record<string, { waiverType: 'reserve-standings' | 'faab'; faabStartingBudget: string }>>({});

  function getWaiverDraft(league: AdminLeague) {
    return waiverDrafts[league.id] ?? {
      waiverType: league.waiverType ?? 'reserve-standings',
      faabStartingBudget: String(league.faabStartingBudget ?? 100),
    };
  }

  async function saveWaiverSettings(leagueId: string) {
    const draft = waiverDrafts[leagueId];
    if (!draft) return;
    setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'loading', message: '' } }));
    try {
      const body: { waiverType: 'reserve-standings' | 'faab'; faabStartingBudget?: number } = { waiverType: draft.waiverType };
      if (draft.waiverType === 'faab') body.faabStartingBudget = Number(draft.faabStartingBudget) || 100;
      await api.patch(`/admin/leagues/${leagueId}/waiver`, body);
      setAllLeagues(ls => ls.map(l => l.id === leagueId ? { ...l, ...body } : l));
      setWaiverDrafts(d => { const n = { ...d }; delete n[leagueId]; return n; });
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'success', message: `Waiver type → ${draft.waiverType}` } }));
    } catch (e: unknown) {
      setLeagueStatuses(s => ({ ...s, [leagueId]: { status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  const STATE_TRANSITIONS: Record<AdminLeague['state'], AdminLeague['state'][]> = {
    draft:     ['auction', 'active', 'cancelled'],
    auction:   ['active', 'cancelled'],
    active:    ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
  };

  const STATE_COLORS: Record<AdminLeague['state'], string> = {
    draft:     'bg-field text-copy-3 border-line',
    auction:   'bg-amber-50 text-amber-700 border-amber-200',
    active:    'bg-positive/10 text-positive border-positive/20',
    completed: 'bg-brand/10 text-brand border-brand/20',
    cancelled: 'bg-danger-bg text-danger border-danger/20',
  };

  const filteredLeagues = leagueSearch.trim()
    ? allLeagues.filter(l => l.name.toLowerCase().includes(leagueSearch.toLowerCase()))
    : allLeagues;

  // ── Elimination ────────────────────────────────────────────────────────────
  const [elimSport, setElimSport] = useState('');
  const [elimTeams, setElimTeams] = useState<Team[]>([]);
  const [eliminatedSet, setEliminatedSet] = useState<Set<string>>(new Set());
  const [elimLoading, setElimLoading] = useState(false);
  const [elimToggling, setElimToggling] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!elimSport || tab !== 'elimination') { setElimTeams([]); setEliminatedSet(new Set()); return; }
    setElimLoading(true);
    Promise.all([
      fetch(`${BASE}/sports/leagues/${elimSport}/teams`).then(r => r.json()),
      api.get<{ teamId: string }[]>(`/admin/teams/eliminated?sportLeagueId=${elimSport}`).catch(() => []),
    ]).then(([ts, elim]: [Team[], { teamId: string }[]]) => {
      setElimTeams([...ts].sort((a, b) => a.name.localeCompare(b.name)));
      setEliminatedSet(new Set((elim ?? []).map(e => e.teamId)));
    }).catch(() => {})
      .finally(() => setElimLoading(false));
  }, [elimSport, tab]);

  async function toggleElimination(teamId: string) {
    const isEliminated = eliminatedSet.has(teamId);
    setElimToggling(prev => new Set([...prev, teamId]));
    try {
      if (isEliminated) {
        await api.delete(`/admin/teams/${teamId}/eliminate`);
        setEliminatedSet(prev => { const n = new Set(prev); n.delete(teamId); return n; });
      } else {
        await api.post(`/admin/teams/${teamId}/eliminate`);
        setEliminatedSet(prev => new Set([...prev, teamId]));
      }
    } catch { /* ignore */ }
    setElimToggling(prev => { const n = new Set(prev); n.delete(teamId); return n; });
  }

  // ── Season Dates ────────────────────────────────────────────────────────────
  const [seasonDatesBySport, setSeasonDatesBySport] = useState<Record<string, Season[]>>({});
  const [seasonDatesLoaded, setSeasonDatesLoaded] = useState(false);
  const [seasonDatesLoading, setSeasonDatesLoading] = useState(false);
  const [seasonDateDrafts, setSeasonDateDrafts] = useState<Record<string, string>>({});
  const [seasonDateStatuses, setSeasonDateStatuses] = useState<Record<string, { status: 'idle' | 'loading' | 'success' | 'error'; message: string }>>({});

  useEffect(() => {
    if (tab !== 'season-dates' || seasonDatesLoaded || sports.length === 0) return;
    setSeasonDatesLoaded(true);
    setSeasonDatesLoading(true);
    Promise.all(
      sports.map(s =>
        fetch(`${BASE}/sports/leagues/${s.id}/seasons`)
          .then(r => r.json())
          .then((seasons: Season[]) => [s.id, [...seasons].sort((a, b) => b.label.localeCompare(a.label))] as [string, Season[]])
          .catch(() => [s.id, []] as [string, Season[]])
      )
    ).then(entries => {
      const bySport = Object.fromEntries(entries);
      setSeasonDatesBySport(bySport);
      const drafts: Record<string, string> = {};
      for (const seasons of Object.values(bySport)) {
        for (const s of seasons) drafts[s.id] = s.regularSeasonEnd;
      }
      setSeasonDateDrafts(drafts);
    }).finally(() => setSeasonDatesLoading(false));
  }, [tab, seasonDatesLoaded, sports]);

  async function saveSeasonEndDate(seasonId: string) {
    const newDate = seasonDateDrafts[seasonId];
    if (!newDate) return;
    setSeasonDateStatuses(s => ({ ...s, [seasonId]: { status: 'loading', message: '' } }));
    try {
      const res = await api.patch<{ leaguesUpdated: number }>(`/admin/seasons/${seasonId}/end-date`, { endDate: newDate });
      const msg = res.leaguesUpdated > 0 ? `Saved · ${res.leaguesUpdated} league${res.leaguesUpdated !== 1 ? 's' : ''} updated` : 'Saved';
      setSeasonDateStatuses(s => ({ ...s, [seasonId]: { status: 'success', message: msg } }));
      setSeasonDatesBySport(prev => {
        const next = { ...prev };
        for (const sportId of Object.keys(next)) {
          next[sportId] = next[sportId].map(s => s.id === seasonId ? { ...s, regularSeasonEnd: newDate } : s);
        }
        return next;
      });
    } catch (e: unknown) {
      setSeasonDateStatuses(s => ({ ...s, [seasonId]: { status: 'error', message: e instanceof Error ? e.message : 'Failed' } }));
    }
  }

  // ── Odds Rankings ──────────────────────────────────────────────────────────
  const ALL_ODDS_SPORTS = ['nfl', 'nba', 'mlb', 'nhl', 'ncaa-football', 'ncaa-basketball', 'premier-league', 'ucl', 'world-cup'];
  const [oddsRankings, setOddsRankings] = useState<OddsRankings | null>(null);
  const [oddsLoading, setOddsLoading] = useState(false);
  const [oddsRefreshing, setOddsRefreshing] = useState(false);
  const [oddsError, setOddsError] = useState<string | null>(null);
  const [oddsRefreshMsg, setOddsRefreshMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [oddsSportFilter, setOddsSportFilter] = useState('');
  const [availableSports, setAvailableSports] = useState<{ key: string; title: string; active: boolean }[] | null>(null);
  const [availableSportsLoading, setAvailableSportsLoading] = useState(false);
  const [availableSportsFilter, setAvailableSportsFilter] = useState('');
  const [manualOddsSport, setManualOddsSport] = useState('premier-league');
  const [manualOddsText, setManualOddsText] = useState('');
  const [manualOddsSubmitting, setManualOddsSubmitting] = useState(false);
  const [manualOddsResult, setManualOddsResult] = useState<{ matched: number; unmatched: string[] } | null>(null);
  const [manualOddsError, setManualOddsError] = useState<string | null>(null);

  async function loadAvailableSports() {
    setAvailableSportsLoading(true);
    try {
      const data = await api.get<{ key: string; title: string; active: boolean }[]>('/admin/odds/bookmakers');
      setAvailableSports(data);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Failed to load sports');
    }
    setAvailableSportsLoading(false);
  }

  useEffect(() => {
    if (tab !== 'odds' || oddsLoading || oddsRankings) return;
    setOddsLoading(true);
    setOddsError(null);
    api.get<OddsRankings | null>('/admin/odds/rankings')
      .then(d => setOddsRankings(d))
      .catch(e => setOddsError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setOddsLoading(false));
  }, [tab, oddsLoading, oddsRankings]);

  async function refreshOdds() {
    setOddsRefreshing(true);
    setOddsRefreshMsg(null);
    try {
      const result = await api.post<OddsRankings>('/admin/odds/refresh', { sports: ALL_ODDS_SPORTS });
      setOddsRankings(result);
      setOddsRefreshMsg({ ok: true, text: `Ranked ${result.ranked.length} teams from ${result.bookmakers.length} bookmaker(s).` });
    } catch (e: unknown) {
      setOddsRefreshMsg({ ok: false, text: e instanceof Error ? e.message : 'Refresh failed' });
    }
    setOddsRefreshing(false);
  }

  async function submitManualOdds() {
    if (!manualOddsText.trim()) return;
    setManualOddsSubmitting(true);
    setManualOddsResult(null);
    setManualOddsError(null);
    try {
      const result = await api.post<{ matched: number; unmatched: string[] }>('/admin/odds/manual', {
        sport: manualOddsSport,
        rawText: manualOddsText,
      });
      setManualOddsResult(result);
      const rankings = await api.get<OddsRankings | null>('/admin/odds/rankings');
      setOddsRankings(rankings);
    } catch (e: unknown) {
      setManualOddsError(e instanceof Error ? e.message : 'Failed to seed odds');
    }
    setManualOddsSubmitting(false);
  }

  // ── Announcements ──────────────────────────────────────────────────────────
  interface Announcement { id: string; title: string; body: string; imageUrl?: string | null; channels: { website: boolean; email: boolean }; scheduledAt: string | null; sentAt: string | null; createdAt: string; }
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [annLoading, setAnnLoading] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annWebsite, setAnnWebsite] = useState(true);
  const [annEmail, setAnnEmail] = useState(false);
  const [annScheduledAt, setAnnScheduledAt] = useState('');
  const [annSubmitting, setAnnSubmitting] = useState(false);
  const [annError, setAnnError] = useState<string | null>(null);
  const [annSuccess, setAnnSuccess] = useState<string | null>(null);
  const [annSending, setAnnSending] = useState<Record<string, boolean>>({});
  const [annTesting, setAnnTesting] = useState<Record<string, boolean>>({});
  const [annPreviewing, setAnnPreviewing] = useState(false);
  const [annPopupPreview, setAnnPopupPreview] = useState(false);
  const [annImageUrl, setAnnImageUrl] = useState<string | null>(null);
  const [annImageUploading, setAnnImageUploading] = useState(false);

  async function uploadAnnouncementImage(file: File) {
    setAnnImageUploading(true);
    setAnnError(null);
    try {
      const buffer = await file.arrayBuffer();
      const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
      const res = await api.post<{ url: string }>('/admin/announcements/upload-image', {
        base64,
        mimeType: file.type,
      });
      setAnnImageUrl(res.url);
    } catch (e: unknown) {
      setAnnError(e instanceof Error ? e.message : 'Image upload failed');
    } finally {
      setAnnImageUploading(false);
    }
  }

  async function loadAnnouncements() {
    setAnnLoading(true);
    try { setAnnouncements(await api.get<Announcement[]>('/admin/announcements')); }
    catch (e: unknown) { setAnnError(e instanceof Error ? e.message : 'Failed to load'); }
    finally { setAnnLoading(false); }
  }

  async function submitAnnouncement() {
    if (!annTitle.trim() || !annBody.trim()) { setAnnError('Title and body are required'); return; }
    if (!annWebsite && !annEmail) { setAnnError('Select at least one channel'); return; }
    setAnnSubmitting(true);
    setAnnError(null);
    setAnnSuccess(null);
    try {
      await api.post('/admin/announcements', {
        title: annTitle.trim(),
        body: annBody.trim(),
        imageUrl: annImageUrl,
        channels: { website: annWebsite, email: annEmail },
        scheduledAt: annScheduledAt ? new Date(annScheduledAt).toISOString() : null,
      });
      setAnnTitle(''); setAnnBody(''); setAnnScheduledAt(''); setAnnImageUrl(null);
      setAnnSuccess(annScheduledAt ? 'Announcement scheduled.' : 'Announcement posted.');
      await loadAnnouncements();
    } catch (e: unknown) { setAnnError(e instanceof Error ? e.message : 'Failed to post'); }
    finally { setAnnSubmitting(false); }
  }

  async function previewAnnouncement() {
    if (!annTitle.trim() || !annBody.trim()) { setAnnError('Title and body are required to test'); return; }
    setAnnPreviewing(true);
    setAnnError(null);
    setAnnSuccess(null);
    try {
      const channels = { website: annWebsite, email: annEmail };
      // Show popup preview immediately for website channel
      if (annWebsite) setAnnPopupPreview(true);
      // Send email to admins only if email channel is selected
      if (annEmail) {
        const res = await api.post<{ emailSent: number }>('/admin/announcements/preview-test', {
          title: annTitle.trim(),
          body: annBody.trim(),
          channels,
          imageUrl: annImageUrl,
        });
        if (res.emailSent > 0) setAnnSuccess(`Test email sent to ${res.emailSent} admin account${res.emailSent !== 1 ? 's' : ''}.`);
      }
      if (!annEmail && annWebsite) setAnnSuccess('Popup preview shown above.');
    } catch (e: unknown) { setAnnError(e instanceof Error ? e.message : 'Failed to send test'); }
    finally { setAnnPreviewing(false); }
  }

  async function sendAnnouncement(id: string) {
    setAnnSending(s => ({ ...s, [id]: true }));
    try {
      await api.post(`/admin/announcements/${id}/send`, {});
      await loadAnnouncements();
    } catch (e: unknown) { alert(e instanceof Error ? e.message : 'Failed'); }
    finally { setAnnSending(s => { const n = { ...s }; delete n[id]; return n; }); }
  }

  async function testAnnouncement(id: string) {
    setAnnTesting(s => ({ ...s, [id]: true }));
    try {
      const res = await api.post<{ sent: number }>(`/admin/announcements/${id}/test`, {});
      setAnnSuccess(`Test sent to ${res.sent} admin account${res.sent !== 1 ? 's' : ''}.`);
    } catch (e: unknown) { alert(e instanceof Error ? e.message : 'Failed'); }
    finally { setAnnTesting(s => { const n = { ...s }; delete n[id]; return n; }); }
  }

  useEffect(() => { if (tab === 'announcements') loadAnnouncements(); }, [tab]);

  const tabs: { key: Tab; label: string }[] = [
    { key: 'sync',         label: 'Data Sync' },
    { key: 'bonus',        label: 'Bonus Points' },
    { key: 'preset',       label: 'Auction Preset' },
    { key: 'deadlines',    label: 'Deadlines' },
    { key: 'season-dates', label: 'Season Dates' },
    { key: 'leagues',      label: 'Leagues' },
    { key: 'elimination',  label: 'Elimination' },
    { key: 'pricing',      label: 'Auction Pricing' },
    { key: 'users',         label: 'Users' },
    { key: 'odds',          label: 'Odds Rankings' },
    { key: 'announcements', label: 'Announcements' },
    { key: 'playoffs',      label: 'Playoff Brackets' },
  ];

  return (
    <div className="min-h-screen bg-base">
      <NavBar />

      {/* Announcement popup preview */}
      {annPopupPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setAnnPopupPreview(false)}>
          <div className="bg-card border border-line rounded-2xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-brand-dim border border-brand/20 flex items-center justify-center flex-shrink-0">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-brand">
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" />
                  </svg>
                </div>
                <span className="text-xs font-semibold text-copy-3 uppercase tracking-widest">What's New · Preview</span>
              </div>
              <button onClick={() => setAnnPopupPreview(false)} className="text-copy-3 hover:text-copy transition-colors p-1 -mr-1 -mt-1">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <h2 className="text-lg font-bold text-copy mb-2">{annTitle || '(no title)'}</h2>
            <p className="text-sm text-copy-2 leading-relaxed whitespace-pre-wrap mb-4">{annBody || '(no body)'}</p>
            {annImageUrl && <img src={annImageUrl} alt="" className="w-full rounded-xl border border-line object-contain mb-4 max-h-64" />}
            <button onClick={() => setAnnPopupPreview(false)} className="w-full bg-brand hover:bg-brand-2 text-white font-semibold text-sm py-2.5 rounded-xl transition-colors">
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Delete league modal */}
      {deleteConfirm && (() => {
        const league = allLeagues.find(l => l.id === deleteConfirm);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-card border border-line rounded-2xl p-6 w-full max-w-md shadow-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-9 h-9 rounded-xl bg-danger/10 flex items-center justify-center flex-shrink-0">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-danger">
                    <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                  </svg>
                </div>
                <div>
                  <h3 className="font-semibold text-copy">Delete League</h3>
                  <p className="text-xs text-copy-3">This cannot be undone</p>
                </div>
              </div>
              <p className="text-sm text-copy-2 mb-4">
                This will permanently delete <span className="font-semibold text-copy">{league?.name ?? deleteConfirm}</span> along with all members, rosters, and data.
              </p>
              <label className="block text-xs font-medium text-copy-2 mb-1.5">
                Type <span className="font-mono font-bold text-danger">delete</span> to confirm
              </label>
              <input
                value={deleteInput}
                onChange={e => setDeleteInput(e.target.value)}
                placeholder="delete"
                autoFocus
                onKeyDown={e => e.key === 'Enter' && deleteInput === 'delete' && deleteLeague(deleteConfirm)}
                className="w-full bg-field border border-line-2 rounded-xl px-4 py-2.5 text-copy text-sm placeholder-copy-3 focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger transition-colors mb-4"
              />
              <div className="flex gap-2">
                <button
                  onClick={closeDeleteModal}
                  className="flex-1 bg-field hover:bg-field-2 border border-line text-copy-2 font-medium py-2.5 rounded-xl transition-colors text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={() => deleteLeague(deleteConfirm)}
                  disabled={deleteInput !== 'delete' || deletingLeague === deleteConfirm}
                  className="flex-1 bg-danger hover:bg-danger/80 disabled:opacity-40 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
                >
                  {deletingLeague === deleteConfirm ? 'Deleting…' : 'Delete League'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <main className="max-w-3xl mx-auto px-4 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-copy">Admin Panel</h1>
          <p className="text-copy-3 text-sm mt-1">Signed in as {user?.email}</p>
        </div>

        {/* Tab bar */}
        <div className="flex gap-0.5 mb-6 border-b border-line">
          {tabs.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-4 py-2.5 text-sm font-medium transition-colors -mb-px border-b-2 ${
                tab === t.key
                  ? 'border-brand text-brand'
                  : 'border-transparent text-copy-3 hover:text-copy-2 hover:border-line-2'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ── Data Sync ── */}
        {tab === 'sync' && (
          <div className="space-y-4">
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-sm font-semibold text-copy">Data Sync</h2>
                <button
                  onClick={runAll}
                  className="bg-brand hover:bg-brand-2 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors"
                >
                  Run All
                </button>
              </div>
              <div className="space-y-1">
                {SYNCS.map(s => {
                  const r = results[s.key];
                  return (
                    <div key={s.key} className="flex items-center justify-between py-3 border-b border-line/50 last:border-0">
                      <div>
                        <p className="text-sm font-medium text-copy">{s.label}</p>
                        {r && (
                          <p className={`text-xs mt-0.5 ${
                            r.status === 'success' ? 'text-positive' :
                            r.status === 'error' ? 'text-danger' : 'text-copy-3'
                          }`}>{r.message}</p>
                        )}
                      </div>
                      <button
                        onClick={() => runSync(s.key, s.label, s.endpoint)}
                        disabled={r?.status === 'loading'}
                        className="flex items-center gap-1.5 bg-field hover:bg-field-2 border border-line disabled:opacity-50 text-copy-2 text-xs px-3 py-1.5 rounded-lg transition-colors"
                      >
                        {r?.status === 'loading' ? <Spinner /> : null}
                        {r?.status === 'loading' ? 'Running...' : 'Run'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* NCAAF debug — compares ESPN standings vs Firestore fixture records */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-copy mb-1">Debug NCAAF Records</h2>
              <p className="text-xs text-copy-3 mb-4">Compare ESPN standings vs Firestore fixtures for a team to diagnose record mismatches.</p>
              <div className="flex gap-2 mb-3 flex-wrap">
                <input
                  value={ncaafDebugTeam}
                  onChange={e => setNcaafDebugTeam(e.target.value)}
                  placeholder="Team name (e.g. Boise State)"
                  className={`flex-1 min-w-[160px] ${inputCls}`}
                />
                <input
                  value={ncaafDebugSeason}
                  onChange={e => setNcaafDebugSeason(e.target.value)}
                  placeholder="Season (e.g. 2026-2027)"
                  className={`w-32 ${inputCls}`}
                />
                <button
                  onClick={runNcaafDebug}
                  disabled={ncaafDebugLoading}
                  className="flex items-center gap-1.5 bg-brand hover:bg-brand-2 text-white text-xs font-semibold px-4 py-2 rounded-xl disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {ncaafDebugLoading ? <Spinner /> : null}
                  {ncaafDebugLoading ? 'Loading...' : 'Debug'}
                </button>
              </div>
              {ncaafDebugError && <p className="text-xs text-danger mb-3">{ncaafDebugError}</p>}
              {ncaafDebugResult && (
                <div className="space-y-3">
                  <p className="text-xs text-copy-3">Season: <span className="text-copy font-mono">{ncaafDebugResult.season}</span></p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-copy mb-1.5">ESPN standings ({ncaafDebugResult.espn?.count ?? 0} teams)</p>
                      {(ncaafDebugResult.espn?.sample ?? []).length === 0
                        ? <p className="text-xs text-copy-3 italic">No matching team</p>
                        : (ncaafDebugResult.espn?.sample ?? []).map((r: any) => (
                          <div key={r.teamId} className="text-xs py-1 border-b border-line/50">
                            <span className="text-copy font-medium">{r.teamName}</span>
                            <span className="text-copy-3 ml-2">{r.wins}W-{r.draws}D-{r.losses}L</span>
                          </div>
                        ))
                      }
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-copy mb-1.5">Firestore fixtures ({ncaafDebugResult.fixtures?.count ?? 0} teams)</p>
                      {(ncaafDebugResult.fixtures?.sample ?? []).length === 0
                        ? <p className="text-xs text-copy-3 italic">No matching team</p>
                        : (ncaafDebugResult.fixtures?.sample ?? []).map((r: any) => (
                          <div key={r.teamId} className="text-xs py-1 border-b border-line/50">
                            <span className="text-copy font-medium">{r.teamName}</span>
                            <span className="text-copy-3 ml-2">{r.wins}W-{r.draws}D-{r.losses}L</span>
                            <span className="text-copy-3 font-mono text-[10px] ml-1 opacity-60">{r.teamId}</span>
                          </div>
                        ))
                      }
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Per-sport team sync — useful for refreshing a single league's roster mid-season */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-copy mb-4">Sync Teams by Sport</h2>
              <div className="flex gap-2">
                <select
                  value={sportSyncTarget}
                  onChange={e => { setSportSyncTarget(e.target.value); setSportSyncStatus('idle'); setSportSyncMessage(''); }}
                  className={`flex-1 ${inputCls}`}
                >
                  <option value="">Select sport...</option>
                  {['premier-league','ucl','world-cup','nfl','ncaa-football','nba','ncaa-basketball','nhl','mlb'].map(id => (
                    <option key={id} value={id}>{formatLeagueName(id)}</option>
                  ))}
                </select>
                <button
                  onClick={syncSingleSport}
                  disabled={!sportSyncTarget || sportSyncStatus === 'loading'}
                  className="flex items-center gap-1.5 bg-brand hover:bg-brand-2 text-white text-xs font-semibold px-4 py-2 rounded-xl disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {sportSyncStatus === 'loading' ? <Spinner /> : null}
                  {sportSyncStatus === 'loading' ? 'Syncing...' : 'Sync Teams'}
                </button>
              </div>
              {sportSyncMessage && (
                <p className={`text-xs mt-2 ${
                  sportSyncStatus === 'success' ? 'text-positive' :
                  sportSyncStatus === 'error' ? 'text-danger' : 'text-copy-3'
                }`}>{sportSyncMessage}</p>
              )}
            </div>

            {/* Manage Teams — add/remove individual teams */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-copy">Manage Teams</h2>
                <p className="text-xs text-copy-3 mt-0.5">Add or remove individual teams for a sport without replacing the whole roster.</p>
                {excludedCount > 0 && (
                  <p className="text-xs text-positive mt-1 font-medium">✓ {excludedCount} team{excludedCount !== 1 ? 's' : ''} excluded — syncs will not restore them</p>
                )}
                {excludedCount === 0 && manageTeams.some(t => !/_m\d+$/.test(t.id)) && (
                  <p className="text-xs text-amber-500 mt-1">⚠ No exclusions recorded — syncs may restore hidden teams</p>
                )}
              </div>
              <div className="space-y-3">
                <select
                  value={manualSport}
                  onChange={e => setManualSport(e.target.value)}
                  className={inputCls}
                >
                  {SPORT_KEYS.map(id => (
                    <option key={id} value={id}>{formatLeagueName(id)}</option>
                  ))}
                </select>

                {/* Current team list */}
                <div className="border border-line rounded-xl overflow-hidden">
                  {manageLoading ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-copy-3 text-sm">
                      <Spinner /> Loading…
                    </div>
                  ) : manageTeams.length === 0 ? (
                    <p className="text-copy-3 text-xs text-center py-6">No teams found for {formatLeagueName(manualSport)}.</p>
                  ) : (
                    <div className="divide-y divide-line max-h-72 overflow-y-auto">
                      {manageTeams.map(t => (
                        <div key={t.id} className="flex items-center justify-between px-3 py-2 gap-3 hover:bg-field/50 transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            {t.logoUrl && <img src={t.logoUrl} alt={t.name} className="w-5 h-5 object-contain flex-shrink-0" />}
                            <span className="text-sm text-copy truncate">{t.name}</span>
                            <span className="text-xs text-copy-3 font-mono flex-shrink-0 opacity-50">{t.id}</span>
                          </div>
                          <button
                            onClick={() => removeManageTeam(t.id)}
                            disabled={manageDeleteIds.has(t.id)}
                            className="flex-shrink-0 p-1 text-copy-3 hover:text-danger transition-colors disabled:opacity-40"
                            title={/_m\d+$/.test(t.id) ? 'Delete placeholder' : 'Hide from waiver pool'}
                          >
                            {manageDeleteIds.has(t.id) ? <Spinner size="sm" /> : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Hidden (excluded) real teams */}
                {hiddenTeams.length > 0 && (
                  <div className="border border-line rounded-xl overflow-hidden">
                    <button
                      onClick={() => setHiddenExpanded(p => !p)}
                      className="w-full flex items-center justify-between px-3 py-2.5 bg-field hover:bg-field-2 transition-colors text-left"
                    >
                      <span className="text-xs font-medium text-copy-3">{hiddenTeams.length} hidden team{hiddenTeams.length !== 1 ? 's' : ''}</span>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`text-copy-3 transition-transform ${hiddenExpanded ? 'rotate-180' : ''}`}>
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                    {hiddenExpanded && (
                      <div className="divide-y divide-line/60 max-h-48 overflow-y-auto border-t border-line">
                        {hiddenTeams.map(t => (
                          <div key={t.id} className="flex items-center justify-between px-3 py-2 gap-3 opacity-50 hover:opacity-100 transition-opacity">
                            <div className="flex items-center gap-2 min-w-0">
                              {t.logoUrl && <img src={t.logoUrl} alt={t.name} className="w-5 h-5 object-contain flex-shrink-0" />}
                              <span className="text-sm text-copy truncate">{t.name}</span>
                              <span className="text-xs text-copy-3 font-mono opacity-50">{t.id}</span>
                            </div>
                            <button
                              onClick={() => restoreManageTeam(t.id)}
                              disabled={restoringIds.has(t.id)}
                              className="flex-shrink-0 p-1 text-copy-3 hover:text-positive transition-colors disabled:opacity-40"
                              title="Restore to season"
                            >
                              {restoringIds.has(t.id) ? <Spinner size="sm" /> : (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                  <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                </svg>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Add team row */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manageAddName}
                    onChange={e => setManageAddName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addManageTeam()}
                    placeholder="Team name…"
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    onClick={addManageTeam}
                    disabled={!manageAddName.trim() || manageAddStatus === 'loading'}
                    className={`flex-shrink-0 flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-xl disabled:opacity-50 transition-colors whitespace-nowrap ${
                      manageAddStatus === 'success' ? 'bg-positive/20 text-positive border border-positive/30' :
                      manageAddStatus === 'error'   ? 'bg-danger-bg text-danger border border-danger/30' :
                      'bg-brand hover:bg-brand-2 text-white'
                    }`}
                  >
                    {manageAddStatus === 'loading' ? <Spinner size="sm" /> : null}
                    {manageAddStatus === 'success' ? 'Added!' : manageAddStatus === 'error' ? 'Failed' : 'Add Team'}
                  </button>
                </div>
                <p className="text-xs text-copy-3">{manageTeams.length} team{manageTeams.length !== 1 ? 's' : ''} · press Enter or click Add Team</p>
              </div>

              {/* Lock to manual teams */}
              {manageTeams.some(t => !/_m\d+$/.test(t.id)) && (
                <div className="mt-4 pt-4 border-t border-line">
                  <p className="text-xs text-copy-3 mb-2">
                    Remove all API teams from this season and lock to placeholder teams only. Future syncs will not add them back.
                  </p>
                  <button
                    onClick={lockToManual}
                    disabled={lockingToManual}
                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-danger-bg text-danger border border-danger/30 hover:bg-danger/20 transition-colors disabled:opacity-50"
                  >
                    {lockingToManual ? <Spinner size="sm" /> : null}
                    Lock to placeholder teams only
                  </button>
                </div>
              )}
            </div>

            {/* Migrate Placeholder Teams */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-copy">Migrate Placeholder Teams</h2>
                <p className="text-xs text-copy-3 mt-0.5">
                  Match placeholder teams (added manually before API data was available) to their real counterparts from the API. Runs the replacement across all rosters, auction results, and waiver history.
                </p>
              </div>

              <div className="space-y-4">
                <select
                  value={migrateSport}
                  onChange={e => setMigrateSport(e.target.value)}
                  className={inputCls}
                >
                  {SPORT_KEYS.map(id => (
                    <option key={id} value={id}>{formatLeagueName(id)}</option>
                  ))}
                </select>

                {migrateLoadingTeams ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-copy-3 text-sm">
                    <Spinner /> Loading teams…
                  </div>
                ) : migratePlaceholders.length === 0 ? (
                  <p className="text-xs text-copy-3 text-center py-4 border border-line rounded-xl">
                    No placeholder teams found for {formatLeagueName(migrateSport)}.
                  </p>
                ) : migrateRealTeams.length === 0 ? (
                  <div className="text-center py-4 border border-line rounded-xl space-y-1">
                    <p className="text-xs text-copy-3">No real API teams found yet for {formatLeagueName(migrateSport)}.</p>
                    <p className="text-xs text-copy-3">Run <span className="font-semibold">Sync Teams</span> first to pull the latest roster from the API.</p>
                  </div>
                ) : (
                  <>
                    {/* Mapping table */}
                    <div className="border border-line rounded-xl overflow-hidden">
                      <div className="grid grid-cols-2 gap-0 px-3 py-2 bg-field border-b border-line">
                        <p className="text-[10px] font-semibold text-copy-3 uppercase tracking-wider">Placeholder</p>
                        <p className="text-[10px] font-semibold text-copy-3 uppercase tracking-wider">Real Team (API)</p>
                      </div>
                      <div className="divide-y divide-line/60 max-h-80 overflow-y-auto">
                        {migratePlaceholders.map(p => (
                          <div key={p.id} className="grid grid-cols-2 gap-3 items-center px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-sm text-copy truncate">{p.name}</p>
                              <p className="text-[10px] text-copy-3 font-mono">{p.id}</p>
                            </div>
                            <select
                              value={migrateMappings[p.id] ?? ''}
                              onChange={e => setMigrateMappings(prev => ({ ...prev, [p.id]: e.target.value }))}
                              className="bg-field border border-line-2 text-xs text-copy rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand transition-colors w-full"
                            >
                              <option value="">— unmapped —</option>
                              {migrateRealTeams.map(r => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Summary + run button */}
                    {(() => {
                      const mapped = Object.values(migrateMappings).filter(Boolean).length;
                      const unmapped = migratePlaceholders.length - mapped;
                      return (
                        <div className="flex items-center justify-between gap-3">
                          <div className="text-xs text-copy-3">
                            <span className="text-positive font-medium">{mapped} mapped</span>
                            {unmapped > 0 && <span className="ml-2 text-copy-3">{unmapped} unmapped (will be skipped)</span>}
                          </div>
                          <button
                            onClick={runMigration}
                            disabled={mapped === 0 || migrateRunning}
                            className="flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-xl bg-brand hover:bg-brand-2 text-white disabled:opacity-50 transition-colors whitespace-nowrap"
                          >
                            {migrateRunning ? <><Spinner size="sm" /> Running…</> : 'Run Migration'}
                          </button>
                        </div>
                      );
                    })()}
                  </>
                )}

                {migrateResult && (
                  <div className="bg-positive/10 border border-positive/30 rounded-xl px-4 py-3 text-xs text-positive space-y-0.5">
                    <p className="font-semibold">Migration complete — {migrateResult.migrated} team{migrateResult.migrated !== 1 ? 's' : ''} replaced</p>
                    <p className="text-positive/80">{migrateResult.fantasyTeamsUpdated} rosters · {migrateResult.auctionResultsUpdated} auction docs · {migrateResult.waiverClaimsUpdated} waiver claims updated</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Bonus Points ── */}
        {tab === 'bonus' && (
          <div className="space-y-4">
            <div className="bg-card border border-line rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-copy mb-5">Award Bonus Points</h2>
              <form onSubmit={awardBonus} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-copy-2 mb-1.5">Sport</label>
                  <select value={selectedSport} onChange={e => setSelectedSport(e.target.value)} required className={inputCls}>
                    <option value="">Select sport...</option>
                    {sports.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>

                {selectedSport && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-copy-2 mb-1.5">
                        Team
                        {selectedTeamName && (
                          <span className="ml-2 text-brand font-semibold">{selectedTeamName}</span>
                        )}
                      </label>
                      <input
                        value={teamFilter}
                        onChange={e => {
                          setTeamFilter(e.target.value);
                          setBonusForm(f => ({ ...f, teamId: '' }));
                        }}
                        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                        placeholder="Search teams..."
                        className={inputCls}
                      />
                      {(teamFilter.trim() || !bonusForm.teamId) && (
                        <div className="mt-1.5 max-h-52 overflow-y-auto border border-line-2 rounded-xl bg-field">
                          {filteredTeams.length === 0 ? (
                            <p className="text-copy-3 text-xs px-3 py-3">No teams found</p>
                          ) : filteredTeams.map(t => (
                            <button
                              key={t.id}
                              type="button"
                              onMouseDown={e => {
                                e.preventDefault();
                                setBonusForm(f => ({ ...f, teamId: t.id }));
                                setTeamFilter('');
                              }}
                              className={`w-full text-left px-3 py-2.5 text-sm transition-colors border-b border-line/50 last:border-0 ${
                                bonusForm.teamId === t.id
                                  ? 'bg-brand text-white'
                                  : 'text-copy-2 hover:bg-field-2 hover:text-copy'
                              }`}
                            >
                              {t.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-copy-2 mb-1.5">Season</label>
                      <select value={bonusForm.seasonId} onChange={e => setBonusForm(f => ({ ...f, seasonId: e.target.value }))} required className={inputCls}>
                        <option value="">Select season...</option>
                        {seasons.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </div>
                  </>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-copy-2 mb-1.5">Label</label>
                    <input
                      value={bonusForm.label}
                      onChange={e => setBonusForm(f => ({ ...f, label: e.target.value }))}
                      placeholder="e.g. Super Bowl Champion"
                      required className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-copy-2 mb-1.5">Points</label>
                    <input
                      type="number" value={bonusForm.points}
                      onChange={e => setBonusForm(f => ({ ...f, points: e.target.value }))}
                      placeholder="50" required min={1} className={inputCls}
                    />
                  </div>
                </div>

                {awardStatus.status !== 'idle' && (
                  <p className={`text-xs ${
                    awardStatus.status === 'success' ? 'text-positive' :
                    awardStatus.status === 'error' ? 'text-danger' : 'text-copy-3'
                  }`}>{awardStatus.message}</p>
                )}

                <button
                  type="submit"
                  disabled={awardStatus.status === 'loading' || !bonusForm.teamId || !bonusForm.seasonId}
                  className="w-full bg-brand hover:bg-brand-2 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
                >
                  {awardStatus.status === 'loading' ? 'Awarding...' : 'Award Bonus Points'}
                </button>
              </form>
            </div>

            {/* Awarded bonus points grouped by league */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-copy">Awarded Bonus Points</h2>
                {bonusYears.length > 0 && (
                  <select
                    value={bonusYearFilter}
                    onChange={e => setBonusYearFilter(e.target.value)}
                    className="bg-field border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy focus:outline-none focus:border-brand transition-colors"
                  >
                    <option value="">All years</option>
                    {bonusYears.map(y => {
                      const next = String(parseInt(y) + 1).slice(-2);
                      return <option key={y} value={y}>{y}-{next}</option>;
                    })}
                  </select>
                )}
              </div>
              {bonusList.length === 0 ? (
                <p className="text-copy-3 text-sm">No bonus points awarded yet.</p>
              ) : (
                <div className="space-y-2">
                  {Object.entries(bonusBySport).sort(([a], [b]) => a.localeCompare(b)).map(([sportId, entries]) => {
                    const isOpen = expandedSports.has(sportId);
                    return (
                      <div key={sportId} className="border border-line rounded-xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleSport(sportId)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-field/50 hover:bg-field transition-colors text-left"
                        >
                          <div className="flex items-center gap-2">
                            <svg
                              width="12" height="12" viewBox="0 0 24 24" fill="none"
                              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
                              className={`text-copy-3 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                            >
                              <polyline points="9 18 15 12 9 6" />
                            </svg>
                            <span className="text-sm font-medium text-copy">{formatLeagueName(sportId)}</span>
                          </div>
                          <span className="text-xs text-copy-3 bg-field border border-line px-2 py-0.5 rounded-full">
                            {entries.length}
                          </span>
                        </button>
                        {isOpen && (
                          <div className="divide-y divide-line/50">
                            {entries.map(b => (
                              <div key={b.id} className="flex items-center justify-between px-4 py-3">
                                <div>
                                  <p className="text-sm font-medium text-copy">{b.teamName} — {b.label}</p>
                                  <p className="text-xs text-copy-3 mt-0.5">{b.seasonLabel} · +{b.points} pts</p>
                                </div>
                                <button
                                  onClick={() => deleteBonus(b.id)}
                                  className="text-xs text-danger hover:text-danger/80 px-3 py-1.5 rounded-lg hover:bg-danger-bg transition-colors ml-4 flex-shrink-0"
                                >
                                  Delete
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Auction Preset ── */}
        {tab === 'preset' && (
          <div className="space-y-4">
            {/* Header card */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-copy">Auction Draft Preset</h2>
                  <p className="text-xs text-copy-3 mt-1">
                    Select the teams available in every league&apos;s auction draft. Use this to trim the NCAA pool without removing teams from the system.
                  </p>
                  {!presetLoading && totalPresetCount > 0 && (
                    <p className="text-xs text-copy-2 mt-2">
                      <span className="font-semibold text-copy">{selectedPresetIds.size}</span>
                      <span className="text-copy-3"> / {totalPresetCount} teams selected</span>
                    </p>
                  )}
                </div>
                <button
                  onClick={savePreset}
                  disabled={presetLoading || presetSaveStatus.status === 'loading'}
                  className="flex-shrink-0 flex items-center gap-1.5 bg-brand hover:bg-brand-2 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors"
                >
                  {presetSaveStatus.status === 'loading' ? <Spinner /> : null}
                  {presetSaveStatus.status === 'loading' ? 'Saving...' : 'Save Preset'}
                </button>
              </div>
              {presetSaveStatus.status !== 'idle' && (
                <p className={`text-xs mt-3 ${
                  presetSaveStatus.status === 'success' ? 'text-positive' :
                  presetSaveStatus.status === 'error' ? 'text-danger' : 'text-copy-3'
                }`}>{presetSaveStatus.message}</p>
              )}
            </div>

            {/* Loading state */}
            {presetLoading && (
              <div className="flex items-center justify-center gap-3 py-12 text-copy-3">
                <Spinner size="md" />
                <span className="text-sm">Loading teams...</span>
              </div>
            )}

            {/* Sport sections */}
            {!presetLoading && sports.map(sport => {
              const sportTeams = presetTeams[sport.id] ?? [];
              const isOpen = presetExpanded.has(sport.id);
              const filterStr = presetSportFilter[sport.id] ?? '';
              const filteredSportTeams = filterStr.trim()
                ? sportTeams.filter(t => t.name.toLowerCase().includes(filterStr.toLowerCase()))
                : sportTeams;
              const selectedCount = sportTeams.filter(t => selectedPresetIds.has(t.id)).length;
              const allSelected = sportTeams.length > 0 && selectedCount === sportTeams.length;

              return (
                <div key={sport.id} className="bg-card border border-line rounded-2xl overflow-hidden">
                  {/* Section header */}
                  <button
                    type="button"
                    onClick={() => togglePresetSport(sport.id)}
                    className="w-full flex items-center justify-between px-5 py-4 hover:bg-field/30 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <svg
                        width="12" height="12" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
                        className={`text-copy-3 transition-transform flex-shrink-0 ${isOpen ? 'rotate-90' : ''}`}
                      >
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                      <span className="text-sm font-semibold text-copy">{sport.name}</span>
                    </div>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${
                      allSelected
                        ? 'bg-positive/10 text-positive border-positive/20'
                        : selectedCount > 0
                          ? 'bg-brand/10 text-brand border-brand/20'
                          : 'bg-field text-copy-3 border-line'
                    }`}>
                      {selectedCount}/{sportTeams.length}
                    </span>
                  </button>

                  {/* Section body */}
                  {isOpen && (
                    <div className="border-t border-line">
                      {/* Controls */}
                      <div className="px-5 py-3 flex items-center gap-3 border-b border-line/50 bg-field/20">
                        <input
                          value={filterStr}
                          onChange={e => setPresetSportFilter(f => ({ ...f, [sport.id]: e.target.value }))}
                          placeholder={`Search ${sport.name}...`}
                          className="flex-1 bg-field border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy placeholder-copy-3 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => allSelected ? deselectAllForSport(sport.id) : selectAllForSport(sport.id)}
                          className="flex-shrink-0 text-xs text-brand hover:text-brand-2 font-medium px-3 py-1.5 rounded-lg hover:bg-brand/5 transition-colors"
                        >
                          {allSelected ? 'Deselect all' : 'Select all'}
                        </button>
                      </div>

                      {/* Team list */}
                      <div className="max-h-72 overflow-y-auto divide-y divide-line/40">
                        {filteredSportTeams.length === 0 ? (
                          <p className="text-copy-3 text-xs px-5 py-4">
                            {filterStr.trim() ? 'No teams match your search.' : 'No teams loaded.'}
                          </p>
                        ) : filteredSportTeams.map(team => {
                          const checked = selectedPresetIds.has(team.id);
                          return (
                            <label
                              key={team.id}
                              className="flex items-center gap-3 px-5 py-2.5 cursor-pointer hover:bg-field/40 transition-colors"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePresetTeam(team.id)}
                                className="w-4 h-4 rounded accent-brand flex-shrink-0"
                              />
                              {team.logoUrl && (
                                <img
                                  src={team.logoUrl}
                                  alt=""
                                  className="w-5 h-5 object-contain flex-shrink-0"
                                />
                              )}
                              <span className="text-sm text-copy">{team.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {/* ── Deadlines ── */}
        {tab === 'deadlines' && (
          <div className="bg-card border border-line rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-copy mb-1">Transaction Deadlines</h2>
            <p className="text-xs text-copy-3 mb-5">
              Set a sport-wide deadline. Once the date is reached, trades and waiver claims involving that sport are blocked across all leagues.
            </p>

            {sports.length === 0 ? (
              <div className="flex items-center gap-2 text-copy-3 text-sm py-2">
                <Spinner />
                Loading sports...
              </div>
            ) : (
              <div className="space-y-1">
                {sports.map(sport => {
                  const draft = deadlineDrafts[sport.id] ?? '';
                  const status = deadlineStatuses[sport.id] ?? 'idle';
                  const savedDate = savedDeadlines[sport.id];
                  const today = new Date().toISOString().slice(0, 10);
                  const isLocked = !!savedDate && today >= savedDate;

                  return (
                    <div key={sport.id} className="flex items-center gap-3 py-3 border-b border-line/50 last:border-0">
                      <p className="flex-1 text-sm font-medium text-copy">{sport.name}</p>

                      {isLocked && (
                        <span className="flex-shrink-0 text-xs font-medium text-danger bg-danger-bg border border-danger/20 px-2 py-0.5 rounded-full">
                          Locked
                        </span>
                      )}
                      {savedDate && !isLocked && (
                        <span className="flex-shrink-0 text-xs font-medium text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                          Set
                        </span>
                      )}

                      <input
                        type="date"
                        value={draft}
                        onChange={e => {
                          setDeadlineDrafts(d => ({ ...d, [sport.id]: e.target.value }));
                          setDeadlineStatuses(s => ({ ...s, [sport.id]: 'idle' }));
                        }}
                        className="bg-field border border-line-2 rounded-lg px-3 py-1.5 text-sm text-copy focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-colors"
                      />

                      <button
                        onClick={() => saveDeadline(sport.id)}
                        disabled={status === 'loading'}
                        className="flex-shrink-0 flex items-center gap-1 bg-brand hover:bg-brand-2 disabled:opacity-50 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors"
                      >
                        {status === 'loading' ? <Spinner /> : null}
                        Save
                      </button>

                      {savedDate && (
                        <button
                          onClick={() => clearDeadline(sport.id)}
                          disabled={status === 'loading'}
                          className="flex-shrink-0 text-xs text-danger hover:text-danger/80 px-2 py-1.5 rounded-lg hover:bg-danger-bg transition-colors disabled:opacity-50"
                        >
                          Clear
                        </button>
                      )}

                      {status === 'success' && (
                        <svg className="w-4 h-4 text-positive flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                      {status === 'error' && (
                        <span className="text-xs text-danger flex-shrink-0">Failed</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {/* ── Season Dates ── */}
        {tab === 'season-dates' && (
          <div className="space-y-4">
            <div className="bg-card border border-line rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-copy mb-1">Season End Dates</h2>
              <p className="text-xs text-copy-3">
                Override the hardcoded end date for any season. Saving propagates the change to the <code className="font-mono bg-field px-1 py-0.5 rounded">endDate</code> on all active and draft leagues that include that season.
              </p>
            </div>

            {seasonDatesLoading && (
              <div className="flex items-center gap-2 text-copy-3 text-sm py-4 px-1">
                <Spinner /> Loading seasons…
              </div>
            )}

            {!seasonDatesLoading && sports.map(sport => {
              const seasons = seasonDatesBySport[sport.id] ?? [];
              if (seasons.length === 0) return null;
              return (
                <div key={sport.id} className="bg-card border border-line rounded-2xl overflow-hidden">
                  <div className="px-5 py-3 border-b border-line bg-field/30">
                    <p className="text-sm font-semibold text-copy">{sport.name}</p>
                  </div>
                  <div className="divide-y divide-line/50">
                    {seasons.map(season => {
                      const st = seasonDateStatuses[season.id];
                      const draft = seasonDateDrafts[season.id] ?? season.regularSeasonEnd;
                      const isDirty = draft !== season.regularSeasonEnd;
                      return (
                        <div key={season.id} className="flex items-center gap-3 px-5 py-3 flex-wrap">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-copy">{season.label}</p>
                            <p className="text-xs text-copy-3 mt-0.5">
                              Start: {season.regularSeasonStart}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 flex-shrink-0">
                            <label className="text-xs text-copy-3 hidden sm:block">End</label>
                            <input
                              type="date"
                              value={draft}
                              onChange={e => {
                                setSeasonDateDrafts(d => ({ ...d, [season.id]: e.target.value }));
                                setSeasonDateStatuses(s => ({ ...s, [season.id]: { status: 'idle', message: '' } }));
                              }}
                              className="bg-field border border-line-2 rounded-lg px-3 py-1.5 text-sm text-copy focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-colors"
                            />
                            <button
                              onClick={() => saveSeasonEndDate(season.id)}
                              disabled={!isDirty || st?.status === 'loading'}
                              className="flex items-center gap-1 bg-brand hover:bg-brand-2 disabled:opacity-40 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors"
                            >
                              {st?.status === 'loading' ? <Spinner /> : null}
                              Save
                            </button>
                          </div>

                          <div className="w-full sm:w-auto flex-shrink-0 min-w-[160px]">
                            {st && st.status !== 'idle' && (
                              <p className={`text-xs ${
                                st.status === 'success' ? 'text-positive' :
                                st.status === 'error'   ? 'text-danger'   : 'text-copy-3'
                              }`}>
                                {st.status === 'loading' ? 'Saving…' : st.message}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Leagues ── */}
        {tab === 'leagues' && (
          <div className="space-y-3">
            {/* League creation toggle */}
            <div className="bg-card border border-line rounded-2xl p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-copy">League Creation</p>
                <p className="text-xs text-copy-3 mt-0.5">
                  {leagueCreationEnabled === null ? 'Loading...' : leagueCreationEnabled ? 'Users can create new leagues' : 'New league creation is disabled for all users'}
                </p>
              </div>
              <button
                onClick={toggleLeagueCreation}
                disabled={configToggling || leagueCreationEnabled === null}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${leagueCreationEnabled ? 'bg-brand' : 'bg-field-2'}`}
              >
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${leagueCreationEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-semibold text-copy flex-1">All Leagues</h2>
                <input
                  value={leagueSearch}
                  onChange={e => setLeagueSearch(e.target.value)}
                  placeholder="Search leagues..."
                  className="bg-field border border-line-2 rounded-xl px-3 py-1.5 text-sm text-copy placeholder-copy-3 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand transition-colors w-52"
                />
              </div>
            </div>

            {filteredLeagues.length === 0 ? (
              <p className="text-copy-3 text-sm px-1">{leaguesLoaded ? 'No leagues found.' : 'Loading...'}</p>
            ) : filteredLeagues.map(league => {
              const isOpen = expandedLeagues.has(league.id);
              const lStatus = leagueStatuses[league.id];
              const nextStates = STATE_TRANSITIONS[league.state];

              return (
                <div key={league.id} className="bg-card border border-line rounded-2xl overflow-hidden">
                  {/* Row header */}
                  <button
                    type="button"
                    onClick={() => toggleLeague(league.id)}
                    className="w-full flex items-center gap-3 px-5 py-4 hover:bg-field/30 transition-colors text-left"
                  >
                    <svg
                      width="12" height="12" viewBox="0 0 24 24" fill="none"
                      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
                      className={`text-copy-3 transition-transform flex-shrink-0 ${isOpen ? 'rotate-90' : ''}`}
                    >
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-copy truncate">{league.name}</p>
                      <p className="text-xs text-copy-3 mt-0.5">
                        {league.selectedSports.map(s => formatLeagueName(s)).join(' · ')}
                      </p>
                    </div>
                    <span className={`flex-shrink-0 text-xs font-medium px-2 py-0.5 rounded-full border ${STATE_COLORS[league.state]}`}>
                      {league.state}
                    </span>
                  </button>

                  {/* Expanded body */}
                  {isOpen && (
                    <div className="border-t border-line px-5 py-4 space-y-4">
                      {/* Meta */}
                      <div className="flex gap-6 text-xs text-copy-3">
                        <span>Created {new Date(league.createdAt).toLocaleDateString()}</span>
                        {league.memberCap && <span>Cap: {league.memberCap}</span>}
                        <span className="font-mono truncate">ID: {league.id}</span>
                      </div>

                      {/* State transitions */}
                      {nextStates.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-copy-2 mb-2">Force State</p>
                          <div className="flex flex-wrap gap-2">
                            {nextStates.map(s => (
                              <button
                                key={s}
                                onClick={() => forceState(league.id, s)}
                                disabled={lStatus?.status === 'loading'}
                                className="text-xs font-medium px-3 py-1.5 rounded-lg border bg-field hover:bg-field-2 border-line text-copy-2 disabled:opacity-50 transition-colors"
                              >
                                → {s}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Public visibility — only relevant for public leagues */}
                      {league.isPublic && (
                        <div>
                          <p className="text-xs font-medium text-copy-2 mb-2">Public Browse</p>
                          <button
                            onClick={() => toggleVisibility(league.id, !!league.hiddenFromPublic)}
                            disabled={lStatus?.status === 'loading'}
                            className={`text-xs font-medium px-3 py-1.5 rounded-lg border disabled:opacity-50 transition-colors ${
                              league.hiddenFromPublic
                                ? 'bg-field hover:bg-field-2 border-line text-copy-2'
                                : 'bg-danger-bg hover:bg-danger/20 border-danger/30 text-danger'
                            }`}
                          >
                            {league.hiddenFromPublic ? 'Unhide from browse' : 'Hide from browse'}
                          </button>
                        </div>
                      )}

                      {/* Rebuild season refs */}
                      <div>
                        <p className="text-xs font-medium text-copy-2 mb-2">Season Refs</p>
                        <button
                          onClick={() => rebuildSeasonRefs(league.id)}
                          disabled={lStatus?.status === 'loading'}
                          className="text-xs font-medium px-3 py-1.5 rounded-lg border bg-field hover:bg-field-2 border-line text-copy-2 disabled:opacity-50 transition-colors"
                        >
                          Rebuild Season Refs
                        </button>
                      </div>

                      {/* Waiver settings */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-copy-2">Waivers</p>
                        <div className="flex items-center gap-2">
                          <select
                            value={getWaiverDraft(league).waiverType}
                            onChange={e => setWaiverDrafts(d => ({ ...d, [league.id]: { ...getWaiverDraft(league), waiverType: e.target.value as 'reserve-standings' | 'faab' } }))}
                            className="text-xs border border-line rounded-lg px-2 py-1.5 bg-field text-copy focus:outline-none focus:border-brand"
                          >
                            <option value="reserve-standings">Reserve Standings</option>
                            <option value="faab">FAAB</option>
                          </select>
                          {getWaiverDraft(league).waiverType === 'faab' && (
                            <div className="flex items-center gap-1">
                              <span className="text-xs text-copy-3">$</span>
                              <input
                                type="number"
                                min={1}
                                value={getWaiverDraft(league).faabStartingBudget}
                                onChange={e => setWaiverDrafts(d => ({ ...d, [league.id]: { ...getWaiverDraft(league), faabStartingBudget: e.target.value } }))}
                                className="text-xs border border-line rounded-lg px-2 py-1.5 bg-field text-copy w-16 focus:outline-none focus:border-brand"
                                placeholder="100"
                              />
                              <span className="text-xs text-copy-3">budget</span>
                            </div>
                          )}
                          {waiverDrafts[league.id] && (
                            <button
                              onClick={() => saveWaiverSettings(league.id)}
                              disabled={lStatus?.status === 'loading'}
                              className="text-xs font-medium px-3 py-1.5 rounded-lg border bg-brand text-white border-brand hover:bg-brand-2 disabled:opacity-50 transition-colors"
                            >
                              Save
                            </button>
                          )}
                        </div>
                        {getWaiverDraft(league).waiverType === 'faab' && (
                          <button
                            onClick={() => resetFaabBudgets(league.id)}
                            disabled={lStatus?.status === 'loading'}
                            className="text-xs font-medium px-3 py-1.5 rounded-lg border bg-field hover:bg-field-2 border-line text-copy-2 disabled:opacity-50 transition-colors"
                          >
                            Seed FAAB Budgets
                          </button>
                        )}
                      </div>

                      {/* Status feedback */}
                      {lStatus && lStatus.status !== 'idle' && (
                        <p className={`text-xs ${
                          lStatus.status === 'success' ? 'text-positive' :
                          lStatus.status === 'error' ? 'text-danger' : 'text-copy-3'
                        }`}>
                          {lStatus.status === 'loading' ? 'Working...' : lStatus.message}
                        </p>
                      )}

                      {/* Waiver claims panel */}
                      <div className="pt-2 border-t border-line/50">
                        <button
                          onClick={() => toggleWaivers(league.id)}
                          className="flex items-center gap-1.5 text-xs font-medium text-copy-2 hover:text-copy transition-colors"
                        >
                          <svg
                            width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                            className={`transition-transform ${expandedWaivers.has(league.id) ? 'rotate-90' : ''}`}
                          >
                            <path d="M9 18l6-6-6-6" />
                          </svg>
                          Pending Waiver Claims
                          {leagueWaivers[league.id] && (
                            <span className="ml-1 bg-field border border-line text-copy-3 rounded-full px-1.5 py-0.5 text-[10px] leading-none">
                              {leagueWaivers[league.id].filter(c => c.status === 'pending').length}
                            </span>
                          )}
                        </button>
                        {expandedWaivers.has(league.id) && (
                          <div className="mt-2">
                            {leagueWaiversLoading[league.id] ? (
                              <p className="text-xs text-copy-3 py-2">Loading...</p>
                            ) : !leagueWaivers[league.id]?.length ? (
                              <p className="text-xs text-copy-3 py-2">No waiver claims.</p>
                            ) : (
                              <div className="space-y-1.5 mt-1">
                                {leagueWaivers[league.id].filter(c => c.status === 'pending').length === 0 && (
                                  <p className="text-xs text-copy-3 italic">No pending claims.</p>
                                )}
                                {leagueWaivers[league.id].filter(c => c.status === 'pending').map(c => (
                                  <div key={c.id} className="bg-field border border-line rounded-xl px-3 py-2 text-xs space-y-0.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-copy">{c.claimantDisplayName}</span>
                                      {c.claimantRank > 0 && <span className="text-copy-3">#{c.claimantRank}</span>}
                                      {typeof c.faabBid === 'number' && (
                                        <span className="text-brand font-semibold">${c.faabBid}</span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-copy-3">
                                      {c.dropTeamId ? (
                                        <span className="text-danger">Drop {c.dropTeamName ?? c.dropTeamId}</span>
                                      ) : (
                                        <span className="italic">No drop</span>
                                      )}
                                      <span>→</span>
                                      <span className="text-positive">Add {c.addTeamName ?? c.addTeamId}</span>
                                    </div>
                                    <p className="text-[10px] text-copy-3">
                                      {new Date(c.requestedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                      {' '}
                                      {new Date(c.requestedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Open league + delete */}
                      <div className="pt-1 border-t border-line/50 flex items-center justify-between gap-3">
                        <a
                          href={`/leagues/${league.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:text-brand-2 px-3 py-1.5 rounded-lg hover:bg-brand/5 transition-colors"
                        >
                          Open League
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                            <polyline points="15 3 21 3 21 9" />
                            <line x1="10" y1="14" x2="21" y2="3" />
                          </svg>
                        </a>
                        <button
                          onClick={() => { setDeleteConfirm(league.id); setDeleteInput(''); }}
                          className="text-xs text-danger/60 hover:text-danger px-3 py-1.5 rounded-lg hover:bg-danger-bg/40 transition-colors font-medium"
                        >
                          Delete League
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ── Elimination ── */}
        {tab === 'elimination' && (
          <div className="space-y-4">
            <div className="bg-card border border-line rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-copy mb-4">Mark Teams as Eliminated</h2>
              <p className="text-xs text-copy-3 mb-4">
                Eliminated teams appear grayed out in standings and their owner's active team count is reduced.
                This data is stored separately from synced team data and persists through re-syncs.
              </p>
              <select
                value={elimSport}
                onChange={e => setElimSport(e.target.value)}
                className={inputCls}
              >
                <option value="">Select a sport…</option>
                {sports.map(s => (
                  <option key={s.id} value={s.id}>{formatLeagueName(s.id)}</option>
                ))}
              </select>
            </div>

            {elimSport && (
              <div className="bg-card border border-line rounded-2xl p-5">
                {elimLoading ? (
                  <div className="flex items-center gap-2 text-copy-3 text-sm">
                    <Spinner /> Loading teams…
                  </div>
                ) : elimTeams.length === 0 ? (
                  <p className="text-copy-3 text-sm">No teams found for {formatLeagueName(elimSport)}.</p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs text-copy-3">
                        {eliminatedSet.size} of {elimTeams.length} teams eliminated
                      </p>
                    </div>
                    {elimTeams.map(team => {
                      const isElim = eliminatedSet.has(team.id);
                      const isToggling = elimToggling.has(team.id);
                      return (
                        <div
                          key={team.id}
                          className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-colors ${
                            isElim ? 'bg-danger-bg border-danger/20' : 'bg-field border-line'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {team.logoUrl && (
                              <img
                                src={team.logoUrl}
                                alt={team.name}
                                className={`w-6 h-6 object-contain flex-shrink-0 ${isElim ? 'grayscale opacity-50' : ''}`}
                              />
                            )}
                            <span className={`text-sm font-medium truncate ${isElim ? 'line-through text-copy-3' : 'text-copy'}`}>
                              {team.name}
                            </span>
                            {isElim && (
                              <span className="text-xs bg-danger-bg text-danger border border-danger/20 px-1.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0">
                                Out
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => toggleElimination(team.id)}
                            disabled={isToggling}
                            className={`flex-shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 ${
                              isElim
                                ? 'bg-field border border-line text-copy-2 hover:border-line-2'
                                : 'bg-danger-bg border border-danger/30 text-danger hover:bg-danger/10'
                            }`}
                          >
                            {isToggling ? <Spinner size="sm" /> : isElim ? 'Restore' : 'Eliminate'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {/* ── Auction Pricing ── */}
        {tab === 'pricing' && (
          <div className="space-y-4">
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
                <div>
                  <h2 className="text-sm font-semibold text-copy">Auction Pricing Sources</h2>
                  <p className="text-xs text-copy-3 mt-0.5">
                    Control which completed leagues count toward average auction prices. Exclude test leagues or one-off drafts.
                  </p>
                </div>
                <button
                  onClick={loadPricing}
                  disabled={pricingLoading}
                  className="text-xs font-medium px-3 py-1.5 rounded-lg border bg-field hover:bg-field-2 border-line text-copy-2 disabled:opacity-50 transition-colors"
                >
                  {pricingLoading ? 'Loading…' : 'Refresh'}
                </button>
              </div>

              {/* Pricing season selector */}
              <div className="mb-4 p-3 bg-field rounded-xl border border-line">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-xs font-semibold text-copy">Pricing Season</p>
                    <p className="text-[10px] text-copy-3 mt-0.5">
                      {pricingYear
                        ? `Avg prices use only ${pricingYear} drafts`
                        : 'Avg prices use all-time draft history'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={pricingYear ?? ''}
                      onChange={e => savePricingYear(e.target.value || null)}
                      disabled={pricingYearSaving || pricingLoading}
                      className="bg-card border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy focus:outline-none focus:border-brand transition-colors disabled:opacity-50"
                    >
                      <option value="">All time</option>
                      {availablePricingYears.map(y => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                    {pricingYearSaving && <Spinner size="sm" />}
                  </div>
                </div>
              </div>

              {/* Filter pills */}
              <div className="flex gap-1.5 mb-4">
                {(['all', 'included', 'excluded'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setPricingFilter(f)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors capitalize ${
                      pricingFilter === f
                        ? 'bg-brand text-white'
                        : 'bg-field border border-line text-copy-3 hover:text-copy'
                    }`}
                  >
                    {f === 'all'
                      ? `All (${pricingResults.length})`
                      : f === 'included'
                      ? `Included (${pricingResults.filter(r => !r.excludeFromPricing).length})`
                      : `Excluded (${pricingResults.filter(r => r.excludeFromPricing).length})`}
                  </button>
                ))}
              </div>

              {pricingLoading ? (
                <div className="flex justify-center py-8"><Spinner size="md" /></div>
              ) : pricingResults.length === 0 ? (
                <p className="text-copy-3 text-sm text-center py-8">No completed auction results found.</p>
              ) : (
                <div className="space-y-2">
                  {pricingResults
                    .filter(r =>
                      pricingFilter === 'all' ? true :
                      pricingFilter === 'included' ? !r.excludeFromPricing :
                      r.excludeFromPricing,
                    )
                    .map(r => (
                      <div
                        key={r.leagueId}
                        className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors ${
                          r.excludeFromPricing
                            ? 'bg-field/40 border-line/50 opacity-60'
                            : 'bg-card border-line'
                        }`}
                      >
                        {/* Inclusion indicator */}
                        <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${r.excludeFromPricing ? 'bg-copy-3' : 'bg-positive'}`} />

                        {/* League info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className={`text-sm font-semibold ${r.excludeFromPricing ? 'line-through text-copy-3' : 'text-copy'}`}>
                              {r.leagueName}
                            </p>
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full border bg-field text-copy-3 border-line capitalize">
                              {r.leagueState}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                            {r.hasResults ? (
                              <>
                                <span className="text-xs text-copy-3">
                                  {r.soldCount} sold · {r.passedCount} passed
                                </span>
                                {r.totalSpend > 0 && (
                                  <span className="text-xs text-copy-3">
                                    Total: <span className="text-copy font-medium">${r.totalSpend.toLocaleString()}</span>
                                  </span>
                                )}
                                {r.startingBudget && (
                                  <span className="text-xs text-copy-3">
                                    Budget: <span className="text-copy font-medium">${r.startingBudget}</span>
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-xs text-amber-600 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
                                No result data
                              </span>
                            )}
                            {r.completedAt ? (
                              <span className="text-xs text-copy-3">
                                {new Date(r.completedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                              </span>
                            ) : (
                              <span className="text-xs text-copy-3">In progress or closed without result</span>
                            )}
                          </div>
                        </div>

                        {/* Toggle button */}
                        <button
                          onClick={() => togglePricingExclusion(r.leagueId, r.excludeFromPricing)}
                          disabled={pricingToggles[r.leagueId]}
                          className={`flex-shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
                            r.excludeFromPricing
                              ? 'bg-positive-bg border-positive/20 text-positive hover:bg-positive hover:text-white'
                              : 'bg-danger-bg border-danger/20 text-danger hover:bg-danger hover:text-white'
                          }`}
                        >
                          {pricingToggles[r.leagueId] ? '…' : r.excludeFromPricing ? 'Include' : 'Exclude'}
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-4">
            {/* Stats */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-card border border-line rounded-2xl p-5">
                <p className="text-xs text-copy-3 uppercase tracking-wider mb-1">Total Accounts</p>
                <p className="text-3xl font-bold text-copy">{usersLoading ? '—' : users.length}</p>
              </div>
              <div className="bg-card border border-line rounded-2xl p-5">
                <p className="text-xs text-copy-3 uppercase tracking-wider mb-1">Premium</p>
                <p className="text-3xl font-bold text-copy">{usersLoading ? '—' : users.filter(u => u.isPremium).length}</p>
              </div>
            </div>

            {/* User list */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4 gap-3">
                <h2 className="text-sm font-semibold text-copy whitespace-nowrap">All Users</h2>
                <input
                  type="text"
                  placeholder="Search by name or email…"
                  value={userSearch}
                  onChange={e => setUserSearch(e.target.value)}
                  className={inputCls}
                  style={{ maxWidth: 260 }}
                />
                <button onClick={loadUsers} disabled={usersLoading} className="flex-shrink-0 bg-field hover:bg-field-2 border border-line text-copy-2 text-xs font-medium px-3 py-2 rounded-lg transition-colors disabled:opacity-50">
                  {usersLoading ? <Spinner /> : 'Refresh'}
                </button>
              </div>

              {usersLoading ? (
                <div className="flex items-center gap-2 text-copy-3 text-sm py-4"><Spinner /> Loading…</div>
              ) : usersError ? (
                <p className="text-danger text-sm py-4">Error: {usersError}</p>
              ) : users.length === 0 ? (
                <p className="text-copy-3 text-sm py-4">No users found.</p>
              ) : (() => {
                const q = userSearch.toLowerCase();
                const filtered = q ? users.filter(u => u.displayName?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q)) : users;
                return (
                  <div className="space-y-1.5">
                    <p className="text-xs text-copy-3 mb-3">{filtered.length} of {users.length} accounts</p>
                    {filtered.map(u => (
                      <div key={u.id} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-field border border-line">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-brand/10 border border-brand/20 flex items-center justify-center flex-shrink-0">
                            <span className="text-xs font-semibold text-brand">{(u.displayName || u.email || '?')[0].toUpperCase()}</span>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-copy truncate">{u.displayName || '(no name)'}</p>
                            <p className="text-xs text-copy-3 truncate">{u.email}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {u.isPremium && (
                            <span className="text-xs bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded-full">Premium</span>
                          )}
                          <span className="text-xs text-copy-3 whitespace-nowrap">
                            {u.createdAt ? new Date(u.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                          </span>
                          {u.id !== user?.uid && (
                            <button
                              onClick={() => toggleAdmin(u.id, u.roles.includes('admin'))}
                              disabled={adminToggling.has(u.id)}
                              className={`text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors disabled:opacity-50 whitespace-nowrap ${
                                u.roles.includes('admin')
                                  ? 'bg-danger-bg text-danger border-danger/20 hover:bg-danger hover:text-white'
                                  : 'bg-field text-copy-3 border-line hover:bg-brand/10 hover:text-brand hover:border-brand/20'
                              }`}
                            >
                              {adminToggling.has(u.id) ? '...' : u.roles.includes('admin') ? 'Admin ×' : 'Make Admin'}
                            </button>
                          )}
                          {u.id === user?.uid && u.roles.includes('admin') && (
                            <span className="text-xs bg-danger-bg text-danger border border-danger/20 px-1.5 py-0.5 rounded-full">Admin (you)</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
        {/* ── Odds Rankings ── */}
        {tab === 'odds' && (
          <div className="space-y-4">
            {/* Header + refresh */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <h2 className="text-sm font-semibold text-copy">Championship Odds Rankings</h2>
                  <p className="text-xs text-copy-3 mt-1">
                    Pulls outrights from The Odds API across US bookmakers and averages implied probabilities.
                    Run this before the draft so auto-pick has current data.
                  </p>
                  {oddsRankings && (
                    <p className="text-xs text-copy-3 mt-1.5">
                      Last updated: {new Date(oddsRankings.updatedAt).toLocaleString()} ·{' '}
                      {oddsRankings.ranked.length} teams ·{' '}
                      {oddsRankings.bookmakers.length} bookmaker{oddsRankings.bookmakers.length !== 1 ? 's' : ''}
                    </p>
                  )}
                </div>
                <button
                  onClick={refreshOdds}
                  disabled={oddsRefreshing}
                  className="flex-shrink-0 flex items-center gap-1.5 bg-brand hover:bg-brand-2 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors"
                >
                  {oddsRefreshing ? <><Spinner /> Refreshing…</> : 'Refresh Odds'}
                </button>
              </div>

              {oddsRefreshMsg && (
                <p className={`text-xs mt-3 ${oddsRefreshMsg.ok ? 'text-positive' : 'text-danger'}`}>
                  {oddsRefreshMsg.text}
                </p>
              )}
            </div>

            {/* Per-sport diagnostics */}
            {oddsRankings?.sportResults && oddsRankings.sportResults.length > 0 && (
              <div className="bg-card border border-line rounded-2xl p-5">
                <h3 className="text-xs font-semibold text-copy-2 mb-3">Per-Sport Status</h3>
                <div className="space-y-1.5">
                  {oddsRankings.sportResults.map(r => (
                    <div key={r.sport} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-field">
                      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                        r.status === 'ok'         ? 'bg-positive' :
                        r.status === 'no_data'    ? 'bg-amber-400' :
                        r.status === 'error'      ? 'bg-danger' : 'bg-copy-3'
                      }`} />
                      <span className="text-xs font-medium text-copy w-36 flex-shrink-0">{formatLeagueName(r.sport)}</span>
                      {r.status === 'ok' && (
                        <span className="text-xs text-positive">{r.teamCount} teams matched · {r.unmatchedCount ?? 0} unmatched</span>
                      )}
                      {r.status === 'no_data' && (
                        <span className="text-xs text-amber-600">No outrights available right now</span>
                      )}
                      {r.status === 'error' && (
                        <span className="text-xs text-danger truncate">{r.error}</span>
                      )}
                      {r.status === 'no_mapping' && (
                        <span className="text-xs text-copy-3">No Odds API mapping</span>
                      )}
                    </div>
                  ))}
                </div>
                {oddsRankings.unmatched && oddsRankings.unmatched.length > 0 && (
                  <details className="mt-3">
                    <summary className="text-xs text-copy-3 cursor-pointer hover:text-copy transition-colors">
                      {oddsRankings.unmatched.length} unmatched team name{oddsRankings.unmatched.length !== 1 ? 's' : ''} (click to expand)
                    </summary>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {oddsRankings.unmatched.map(u => (
                        <span key={u} className="text-[10px] bg-field border border-line px-1.5 py-0.5 rounded font-mono text-copy-3">{u}</span>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}

            {/* Manual odds entry */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <h3 className="text-xs font-semibold text-copy-2 mb-0.5">Paste Odds Manually</h3>
              <p className="text-[10px] text-copy-3 mb-3">
                For sports the API can't fetch (Premier League, UCL). One team per line.
                Formats accepted: <span className="font-mono">Team Name 4.50</span> (decimal),{' '}
                <span className="font-mono">Team Name +350</span> (American), or just team names in rank order.
              </p>
              <div className="flex gap-2 mb-2">
                <select
                  value={manualOddsSport}
                  onChange={e => { setManualOddsSport(e.target.value); setManualOddsResult(null); setManualOddsError(null); }}
                  className="bg-field border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy focus:outline-none focus:border-brand transition-colors"
                >
                  <option value="premier-league">Premier League</option>
                  <option value="ucl">UCL</option>
                  <option value="world-cup">World Cup</option>
                </select>
              </div>
              <textarea
                value={manualOddsText}
                onChange={e => { setManualOddsText(e.target.value); setManualOddsResult(null); setManualOddsError(null); }}
                placeholder={'Manchester City 4.50\nArsenal 6.00\nLiverpool +500\nChelsea 8.00'}
                rows={8}
                className="w-full bg-field border border-line-2 rounded-lg px-3 py-2 text-xs font-mono text-copy placeholder-copy-3 focus:outline-none focus:border-brand transition-colors resize-y mb-2"
              />
              <div className="flex items-center gap-3">
                <button
                  onClick={submitManualOdds}
                  disabled={manualOddsSubmitting || !manualOddsText.trim()}
                  className="flex items-center gap-1.5 bg-brand hover:bg-brand-2 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
                >
                  {manualOddsSubmitting ? <><Spinner /> Saving…</> : 'Seed Rankings'}
                </button>
                {manualOddsResult && (
                  <p className="text-xs text-positive">
                    {manualOddsResult.matched} teams matched
                    {manualOddsResult.unmatched.length > 0 && (
                      <span className="text-amber-500"> · {manualOddsResult.unmatched.length} unmatched: {manualOddsResult.unmatched.join(', ')}</span>
                    )}
                  </p>
                )}
                {manualOddsError && <p className="text-xs text-danger">{manualOddsError}</p>}
              </div>
            </div>

            {/* Bookmakers */}
            {oddsRankings && oddsRankings.bookmakers.length > 0 && (
              <div className="bg-card border border-line rounded-2xl p-5">
                <h3 className="text-xs font-semibold text-copy-2 mb-3">Contributing Bookmakers</h3>
                <div className="flex flex-wrap gap-1.5">
                  {oddsRankings.bookmakers.map(b => (
                    <span key={b} className="text-xs bg-field border border-line px-2 py-0.5 rounded-full text-copy-2 font-mono">{b}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Available sports from The Odds API */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div>
                  <h3 className="text-xs font-semibold text-copy-2">Available Sports on The Odds API</h3>
                  <p className="text-[10px] text-copy-3 mt-0.5">Use this to find the correct sport keys for championship futures.</p>
                </div>
                <button
                  onClick={loadAvailableSports}
                  disabled={availableSportsLoading}
                  className="flex-shrink-0 flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border bg-field hover:bg-field-2 border-line text-copy-2 disabled:opacity-50 transition-colors"
                >
                  {availableSportsLoading ? <><Spinner /> Loading…</> : 'List Sports'}
                </button>
              </div>

              {availableSports && (
                <>
                  <input
                    value={availableSportsFilter}
                    onChange={e => setAvailableSportsFilter(e.target.value)}
                    placeholder="Filter by key or title…"
                    className="w-full bg-field border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy placeholder-copy-3 focus:outline-none focus:border-brand transition-colors mb-2"
                  />
                  <div className="max-h-64 overflow-y-auto border border-line rounded-xl divide-y divide-line/50">
                    {availableSports
                      .filter(s => !availableSportsFilter || s.key.includes(availableSportsFilter) || s.title.toLowerCase().includes(availableSportsFilter.toLowerCase()))
                      .map(s => (
                        <div key={s.key} className="flex items-center gap-3 px-3 py-2">
                          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${s.active ? 'bg-positive' : 'bg-copy-3'}`} />
                          <span className="text-[10px] font-mono text-copy-2 w-72 flex-shrink-0 truncate">{s.key}</span>
                          <span className="text-[10px] text-copy-3 truncate">{s.title}</span>
                        </div>
                      ))}
                  </div>
                  <p className="text-[10px] text-copy-3 mt-2">{availableSports.length} sports · green = active outrights available</p>
                </>
              )}
            </div>

            {/* Rankings table */}
            <div className="bg-card border border-line rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-copy">Ranked Teams</h3>
                <select
                  value={oddsSportFilter}
                  onChange={e => setOddsSportFilter(e.target.value)}
                  className="bg-field border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy focus:outline-none focus:border-brand transition-colors"
                >
                  <option value="">All sports</option>
                  {ALL_ODDS_SPORTS.map(s => (
                    <option key={s} value={s}>{formatLeagueName(s)}</option>
                  ))}
                </select>
              </div>

              {oddsLoading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-copy-3 text-sm">
                  <Spinner size="md" /> Loading…
                </div>
              ) : oddsError ? (
                <p className="text-danger text-sm text-center py-8">{oddsError}</p>
              ) : !oddsRankings ? (
                <p className="text-copy-3 text-sm text-center py-8">No odds data yet. Click Refresh Odds to fetch from The Odds API.</p>
              ) : (() => {
                const list = oddsSportFilter
                  ? oddsRankings.ranked.filter(t => t.sportKey === oddsSportFilter)
                  : oddsRankings.ranked;
                return list.length === 0 ? (
                  <p className="text-copy-3 text-sm text-center py-8">No teams for this sport.</p>
                ) : (
                  <div className="divide-y divide-line/50 max-h-[560px] overflow-y-auto">
                    {list.map((team, i) => (
                      <div key={team.teamId} className="flex items-center gap-3 px-5 py-2.5">
                        <span className="text-xs text-copy-3 font-mono w-6 text-right flex-shrink-0">{i + 1}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-copy truncate">{team.teamName}</p>
                          <p className="text-[10px] text-copy-3">{formatLeagueName(team.sportKey)}</p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-sm font-semibold text-copy tabular-nums">
                            {(team.probability * 100).toFixed(1)}%
                          </p>
                          <p className="text-[10px] text-copy-3">{team.bookmakerCount} book{team.bookmakerCount !== 1 ? 's' : ''}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
        {tab === 'announcements' && (
          <div className="space-y-5">
            {/* Post form */}
            <div className="bg-card border border-line rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-copy">Post Announcement</h2>
              {annError && <p className="text-danger text-xs">{annError}</p>}
              {annSuccess && <p className="text-positive text-xs">{annSuccess}</p>}
              <div>
                <label className="block text-xs font-medium text-copy-2 mb-1">Title</label>
                <input
                  value={annTitle}
                  onChange={e => setAnnTitle(e.target.value)}
                  placeholder="e.g. New feature: sparklines on standings"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-copy-2 mb-1">Body</label>
                <textarea
                  value={annBody}
                  onChange={e => setAnnBody(e.target.value)}
                  onPaste={e => {
                    const items = Array.from(e.clipboardData.items);
                    const img = items.find(i => i.type.startsWith('image/'));
                    if (img) { e.preventDefault(); const f = img.getAsFile(); if (f) uploadAnnouncementImage(f); }
                  }}
                  placeholder="Write the announcement body here…"
                  rows={5}
                  className={`${inputCls} resize-y`}
                />
              </div>

              {/* Image attachment */}
              <div>
                <label className="block text-xs font-medium text-copy-2 mb-1">Image (optional)</label>
                {annImageUrl ? (
                  <div className="relative inline-block">
                    <img src={annImageUrl} alt="Announcement preview" className="max-h-48 rounded-xl border border-line object-contain bg-field" />
                    <button
                      onClick={() => setAnnImageUrl(null)}
                      className="absolute -top-2 -right-2 w-5 h-5 bg-danger text-white rounded-full flex items-center justify-center text-xs font-bold shadow-sm hover:bg-danger/80 transition-colors"
                      title="Remove image"
                    >×</button>
                  </div>
                ) : (
                  <label className={`flex flex-col items-center justify-center gap-1.5 cursor-pointer border-2 border-dashed border-line hover:border-brand/50 rounded-xl px-4 py-5 transition-colors ${annImageUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={e => { const f = e.target.files?.[0]; if (f) uploadAnnouncementImage(f); e.target.value = ''; }}
                    />
                    {annImageUploading ? (
                      <><Spinner size="sm" /><span className="text-xs text-copy-3">Uploading…</span></>
                    ) : (
                      <>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-copy-3">
                          <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />
                        </svg>
                        <span className="text-xs text-copy-3">Click to upload or paste an image</span>
                      </>
                    )}
                  </label>
                )}
              </div>
              <div className="flex flex-wrap gap-4 items-center">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={annWebsite} onChange={e => setAnnWebsite(e.target.checked)} className="w-4 h-4 accent-brand" />
                    <span className="text-sm text-copy">Website popup</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={annEmail} onChange={e => setAnnEmail(e.target.checked)} className="w-4 h-4 accent-brand" />
                    <span className="text-sm text-copy">Email all users</span>
                  </label>
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-medium text-copy-2 mb-1">Schedule (optional)</label>
                  <input
                    type="datetime-local"
                    value={annScheduledAt}
                    onChange={e => setAnnScheduledAt(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={previewAnnouncement}
                  disabled={annPreviewing || annSubmitting}
                  className="border border-line hover:border-line-2 text-copy-2 hover:text-copy bg-field hover:bg-card disabled:opacity-50 text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors"
                  title="Send to admin accounts only — does not post publicly"
                >
                  {annPreviewing ? 'Sending test…' : 'Test (admins only)'}
                </button>
                <button
                  onClick={submitAnnouncement}
                  disabled={annSubmitting || annPreviewing}
                  className="bg-brand hover:bg-brand-2 disabled:opacity-50 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors"
                >
                  {annSubmitting ? 'Posting…' : annScheduledAt ? 'Schedule' : 'Post Now'}
                </button>
              </div>
            </div>

            {/* History */}
            <div className="bg-card border border-line rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-copy">History</h2>
                <button onClick={loadAnnouncements} disabled={annLoading} className="text-xs text-copy-3 hover:text-copy-2 transition-colors">
                  {annLoading ? 'Loading…' : 'Refresh'}
                </button>
              </div>
              {announcements.length === 0 && !annLoading && (
                <p className="text-xs text-copy-3">No announcements yet.</p>
              )}
              <div className="space-y-3">
                {announcements.map(a => (
                  <div key={a.id} className="border border-line rounded-xl p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-copy">{a.title}</p>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {a.channels.website && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-info bg-info/10 px-2 py-0.5 rounded">web</span>
                        )}
                        {a.channels.email && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-warn bg-warn/10 px-2 py-0.5 rounded">email</span>
                        )}
                        {a.sentAt ? (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-positive bg-positive/10 px-2 py-0.5 rounded">sent</span>
                        ) : a.scheduledAt ? (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-warn bg-warn/10 px-2 py-0.5 rounded">scheduled</span>
                        ) : (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-copy-3 bg-field px-2 py-0.5 rounded">draft</span>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-copy-2 whitespace-pre-wrap line-clamp-3">{a.body}</p>
                    {a.imageUrl && <img src={a.imageUrl} alt="" className="max-h-28 rounded-lg border border-line object-contain bg-field" />}
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[11px] text-copy-3">
                        {a.sentAt
                          ? `Sent ${new Date(a.sentAt).toLocaleString()}`
                          : a.scheduledAt
                            ? `Scheduled for ${new Date(a.scheduledAt).toLocaleString()}`
                            : `Created ${new Date(a.createdAt).toLocaleString()}`}
                      </p>
                      {!a.sentAt && (
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => testAnnouncement(a.id)}
                            disabled={!!annTesting[a.id] || !!annSending[a.id]}
                            className="text-xs font-semibold text-copy-3 hover:text-copy-2 disabled:opacity-50 transition-colors"
                            title="Send to admin accounts only"
                          >
                            {annTesting[a.id] ? 'Testing…' : 'Test'}
                          </button>
                          <button
                            onClick={() => sendAnnouncement(a.id)}
                            disabled={!!annSending[a.id] || !!annTesting[a.id]}
                            className="text-xs font-semibold text-brand hover:text-brand-2 disabled:opacity-50 transition-colors"
                          >
                            {annSending[a.id] ? 'Sending…' : 'Send now'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Playoff Brackets ── */}
        {tab === 'playoffs' && (
          <div className="space-y-8">

            {/* Sport + season selectors */}
            <div className="bg-card border border-line rounded-2xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-copy">Playoff Bracket</h2>
              <p className="text-xs text-copy-3">Select teams advancing through each round. Bonus points are automatically recalculated when you save.</p>

              <div className="flex flex-wrap gap-3">
                {BRACKET_SPORTS.map(s => (
                  <button
                    key={s.key}
                    onClick={() => setBracketSport(s.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${bracketSport === s.key ? 'bg-brand text-white' : 'bg-field border border-line-2 text-copy-2 hover:border-brand/50'}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {bracketSeasons.length > 0 && (
                <div className="flex items-center gap-3">
                  <label className="text-xs text-copy-3 font-medium">Season</label>
                  <select
                    value={bracketSeason}
                    onChange={e => setBracketSeason(e.target.value)}
                    className="bg-field border border-line-2 rounded-lg px-3 py-1.5 text-xs text-copy focus:outline-none focus:border-brand"
                  >
                    {bracketSeasons.map(s => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Premier League table view */}
            {bracketSport === 'premier-league' && (
              <div className="space-y-4">
                <div className="bg-card border border-line rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-copy">Table Bonuses</h3>
                      <p className="text-xs text-copy-3 mt-0.5">Top 8 → +10 pts · Top 4 → additional +15 pts · Top 2 → additional +25 pts</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={togglePLBonus}
                        disabled={plToggling}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${plEnabled ? 'bg-brand' : 'bg-field border border-line-2'}`}
                      >
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${plEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                      </button>
                      <span className="text-sm text-copy-2">{plEnabled ? 'Enabled' : 'Disabled'}</span>
                      {plEnabled && (
                        <button
                          onClick={recalculatePL}
                          disabled={plRecalculating}
                          className="px-3 py-1.5 rounded-lg bg-field border border-line-2 text-xs font-semibold text-copy-2 hover:border-brand/50 disabled:opacity-50 transition-colors flex items-center gap-2"
                        >
                          {plRecalculating && <Spinner />}
                          {plRecalculating ? 'Recalculating…' : 'Recalculate'}
                        </button>
                      )}
                    </div>
                  </div>
                  {plStatus.status !== 'idle' && (
                    <p className={`text-xs font-medium ${plStatus.status === 'success' ? 'text-green-500' : 'text-red-500'}`}>{plStatus.message}</p>
                  )}
                </div>

                {/* PL standings table */}
                <div className="bg-card border border-line rounded-2xl overflow-hidden">
                  <div className="px-5 py-3 border-b border-line flex items-center justify-between">
                    <span className="text-sm font-semibold text-copy">Premier League Table</span>
                    {plStandingsLoading && <Spinner />}
                  </div>
                  {plStandings.length === 0 && !plStandingsLoading ? (
                    <div className="px-5 py-6 text-xs text-copy-3">No standings data available.</div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="text-left px-4 py-2 font-semibold text-copy-3 w-8">#</th>
                          <th className="text-left px-4 py-2 font-semibold text-copy-3">Team</th>
                          <th className="text-center px-3 py-2 font-semibold text-copy-3">W</th>
                          <th className="text-center px-3 py-2 font-semibold text-copy-3">D</th>
                          <th className="text-center px-3 py-2 font-semibold text-copy-3">L</th>
                          <th className="text-center px-3 py-2 font-semibold text-copy-3">Pts</th>
                          <th className="text-center px-3 py-2 font-semibold text-copy-3">Bonus</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plStandings.map((r, i) => {
                          const pos = i + 1;
                          const bonusPts = pos <= 2 ? 50 : pos <= 4 ? 40 : pos <= 8 ? 10 : 0;
                          const bonusLabel = pos <= 2 ? '+50 pts' : pos <= 4 ? '+40 pts' : pos <= 8 ? '+10 pts' : '—';
                          const rowBg = pos <= 2 ? 'rgba(99,102,241,0.08)' : pos <= 4 ? 'rgba(99,102,241,0.04)' : pos <= 8 ? 'rgba(99,102,241,0.02)' : '';
                          return (
                            <tr key={r.teamId} style={{ background: rowBg }} className="border-b border-line/50 last:border-0">
                              <td className="px-4 py-2.5 text-copy-3 font-medium">{pos}</td>
                              <td className="px-4 py-2.5 font-medium text-copy">{r.name || r.teamId}</td>
                              <td className="px-3 py-2.5 text-center text-copy-2">{r.wins}</td>
                              <td className="px-3 py-2.5 text-center text-copy-2">{r.draws}</td>
                              <td className="px-3 py-2.5 text-center text-copy-2">{r.losses}</td>
                              <td className="px-3 py-2.5 text-center font-semibold text-copy">{r.points}</td>
                              <td className={`px-3 py-2.5 text-center font-semibold ${bonusPts > 0 ? 'text-brand' : 'text-copy-3'}`}>{bonusLabel}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* Bracket grid (not shown for PL) */}
            {bracketSport !== 'premier-league' && (bracketLoading ? (
              <div className="flex items-center gap-2 text-sm text-copy-3"><Spinner /> Loading bracket…</div>
            ) : (
              <div className="bg-card border border-line rounded-2xl p-6 space-y-5">
                {/* Click-outside overlay to close search */}
                {bracketEditSlot && (
                  <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setBracketEditSlot(null)} />
                )}

                <div className="overflow-x-auto">
                  <div style={{ display: 'flex', minWidth: 'max-content' }}>
                    {ROUND_CONFIG.map((round, roundIdx) => {
                      const slotH = BRACKET_BASE_H * Math.pow(2, roundIdx);
                      const isLast = roundIdx === ROUND_CONFIG.length - 1;
                      const ARM = 16;
                      const COL_W = 184;
                      return (
                        <div key={round.key} style={{ width: COL_W, display: 'flex', flexDirection: 'column' }}>
                          {/* Column header */}
                          <div style={{ height: 28, display: 'flex', alignItems: 'center', paddingLeft: roundIdx > 0 ? ARM : 0 }}>
                            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-copy-3, #94a3b8)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                              {round.label}
                            </span>
                          </div>

                          {Array.from({ length: round.slots }).map((_, idx) => {
                            const isTopOfPair = idx % 2 === 0;
                            const roundKey = round.key as BracketRoundKey;
                            const teamId = bracketRounds[roundKey][idx] ?? '';
                            const teamName = bracketTeams.find(t => t.id === teamId)?.name ?? '';
                            const isEditing = bracketEditSlot?.round === roundKey && bracketEditSlot?.idx === idx;
                            const availableTeams = getAvailableTeamsForSlot(roundKey, idx);
                            const filteredTeams = availableTeams.filter(t =>
                              !bracketSearchQuery || t.name.toLowerCase().includes(bracketSearchQuery.toLowerCase())
                            );

                            return (
                              <div
                                key={idx}
                                style={{ height: slotH, position: 'relative', display: 'flex', alignItems: 'center' }}
                              >
                                {/* Left stem */}
                                {roundIdx > 0 && (
                                  <div style={{
                                    position: 'absolute', left: 0, top: '50%',
                                    width: ARM, height: 2,
                                    background: 'var(--color-line-2, #334155)',
                                    transform: 'translateY(-1px)',
                                  }} />
                                )}

                                {/* Team card */}
                                <div style={{ position: 'relative', flex: 1, paddingLeft: roundIdx > 0 ? ARM : 0, paddingRight: isLast ? 0 : ARM }}>
                                  <button
                                    onClick={() => {
                                      setBracketEditSlot(isEditing ? null : { round: roundKey, idx });
                                      setBracketSearchQuery('');
                                    }}
                                    style={{
                                      width: '100%', textAlign: 'left',
                                      padding: '5px 28px 5px 9px',
                                      borderRadius: 7,
                                      border: isEditing ? '2px solid var(--color-brand, #6366f1)' : '1px solid var(--color-line-2, #334155)',
                                      background: teamId ? 'var(--color-card, #1e293b)' : 'var(--color-field, #0f172a)',
                                      cursor: 'pointer',
                                      position: 'relative',
                                      transition: 'border-color 0.15s',
                                    }}
                                  >
                                    <span style={{ fontSize: 11, fontWeight: teamId ? 600 : 400, color: teamId ? 'var(--color-copy, #e2e8f0)' : 'var(--color-copy-3, #64748b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                                      {teamName || '— Select —'}
                                    </span>
                                    {teamId && (
                                      <span
                                        role="button"
                                        onClick={e => { e.stopPropagation(); setBracketSlot(roundKey, idx, ''); setBracketEditSlot(null); }}
                                        style={{ position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)', fontSize: 15, lineHeight: 1, color: 'var(--color-copy-3, #64748b)', cursor: 'pointer', userSelect: 'none' }}
                                      >×</span>
                                    )}
                                  </button>

                                  {/* Search dropdown */}
                                  {isEditing && (
                                    <div style={{
                                      position: 'absolute',
                                      top: 'calc(100% + 4px)',
                                      left: 0, right: 0,
                                      zIndex: 50,
                                      background: 'var(--color-card, #1e293b)',
                                      border: '1px solid var(--color-brand, #6366f1)',
                                      borderRadius: 10,
                                      boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
                                      overflow: 'hidden',
                                      minWidth: 180,
                                    }}>
                                      <input
                                        autoFocus
                                        value={bracketSearchQuery}
                                        onChange={e => setBracketSearchQuery(e.target.value)}
                                        onClick={e => e.stopPropagation()}
                                        placeholder="Search teams…"
                                        style={{
                                          width: '100%', padding: '7px 10px',
                                          background: 'var(--color-field, #0f172a)',
                                          border: 'none', borderBottom: '1px solid var(--color-line-2, #334155)',
                                          color: 'var(--color-copy, #e2e8f0)', fontSize: 12, outline: 'none',
                                          boxSizing: 'border-box',
                                        }}
                                      />
                                      <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                                        <button
                                          onClick={e => { e.stopPropagation(); setBracketSlot(roundKey, idx, ''); setBracketEditSlot(null); }}
                                          style={{ width: '100%', textAlign: 'left', padding: '6px 10px', fontSize: 11, color: 'var(--color-copy-3, #64748b)', background: 'transparent', border: 'none', cursor: 'pointer', display: 'block' }}
                                        >— Clear —</button>
                                        {filteredTeams.length === 0 && (
                                          <div style={{ padding: '6px 10px', fontSize: 11, color: 'var(--color-copy-3, #64748b)' }}>No matches</div>
                                        )}
                                        {filteredTeams.map(t => (
                                          <button
                                            key={t.id}
                                            onClick={e => { e.stopPropagation(); setBracketSlot(roundKey, idx, t.id); setBracketEditSlot(null); }}
                                            style={{
                                              width: '100%', textAlign: 'left', padding: '6px 10px',
                                              fontSize: 11, color: t.id === teamId ? 'var(--color-brand, #6366f1)' : 'var(--color-copy, #e2e8f0)',
                                              fontWeight: t.id === teamId ? 600 : 400,
                                              background: 'transparent', border: 'none', cursor: 'pointer', display: 'block',
                                            }}
                                          >{t.name}</button>
                                        ))}
                                      </div>
                                    </div>
                                  )}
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

                <div className="flex items-center gap-4 pt-1">
                  <button
                    onClick={saveBracket}
                    disabled={bracketSaving || !bracketSeason}
                    className="px-5 py-2 rounded-xl bg-brand text-white text-sm font-semibold hover:bg-brand-2 disabled:opacity-50 transition-colors flex items-center gap-2"
                  >
                    {bracketSaving && <Spinner />}
                    {bracketSaving ? 'Saving…' : 'Save & Apply Bonuses'}
                  </button>
                  {bracketStatus.status !== 'idle' && (
                    <span className={`text-sm font-medium ${bracketStatus.status === 'success' ? 'text-green-500' : 'text-red-500'}`}>
                      {bracketStatus.message}
                    </span>
                  )}
                </div>

                {/* Bonus legend */}
                <div className="pt-3 border-t border-line flex flex-wrap gap-x-6 gap-y-1">
                  {[
                    { label: 'R16 → QF', pts: 10 },
                    { label: 'QF → SF', pts: 15 },
                    { label: 'SF → Final', pts: 25 },
                    { label: 'Champion', pts: 50 },
                  ].map(r => (
                    <span key={r.label} className="text-xs text-copy-3">
                      <span className="font-semibold text-copy-2">{r.label}</span> +{r.pts} pts
                    </span>
                  ))}
                </div>
              </div>
            ))}

          </div>
        )}

      </main>
    </div>
  );
}
