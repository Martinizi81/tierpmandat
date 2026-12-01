import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Dices,
  HelpCircle,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  CollaborationGroup,
  ElectionTerm,
  PARTIES,
  SeatItem,
} from '../data/tierpMandat';

export interface DhondtListInput {
  id: string;
  name: string;
  votes: number;
  color: string;
}

interface DhondtRoundCell {
  listId: string;
  votes: number;
  divisor: number;
  quotient: number;
  isWinner: boolean;
  isLottery: boolean;
}

interface DhondtRound {
  roundIndex: number;
  seatLabel: string;
  isLotteryRound: boolean;
  excessSeats: number;
  cells: DhondtRoundCell[];
}

interface DhondtListResult {
  id: string;
  name: string;
  votes: number;
  color: string;
  guaranteedSeats: number;
  inLottery: boolean;
  lotteryBonus: number; // 0 or 1 when user simulates a draw
}

interface DhondtCalculation {
  rounds: DhondtRound[];
  results: DhondtListResult[];
  hasLottery: boolean;
  lotteryRemainingSeats: number;
  excessSeats: number;
  totalVotes: number;
  allocatedGuaranteed: number;
}

function formatQuotient(value: number): string {
  if (Number.isInteger(value)) return String(value);
  // Up to 2–4 decimals without trailing zeroes, Swedish comma separator
  const fixed = value.toFixed(4).replace(/\.?0+$/, '');
  return fixed.replace('.', ',');
}

function calculateDhondt(
  lists: DhondtListInput[],
  seatsToDistribute: number,
  lotteryWinnerIds: string[]
): DhondtCalculation {
  const activeLists = lists.filter((l) => l.votes > 0);
  const totalVotes = activeLists.reduce((sum, l) => sum + l.votes, 0);

  if (activeLists.length === 0 || seatsToDistribute <= 0) {
    return {
      rounds: [],
      results: lists.map((l) => ({
        ...l,
        guaranteedSeats: 0,
        inLottery: false,
        lotteryBonus: 0,
      })),
      hasLottery: false,
      lotteryRemainingSeats: 0,
      excessSeats: 0,
      totalVotes,
      allocatedGuaranteed: 0,
    };
  }

  const state = new Map<string, { seats: number; divisor: number }>();
  for (const l of activeLists) {
    state.set(l.id, { seats: 0, divisor: 1 });
  }

  const rounds: DhondtRound[] = [];
  let allocated = 0;
  let hasLottery = false;
  let lotteryRemainingSeats = 0;
  let excessSeats = 0;
  const lotteryIds = new Set<string>();

  let safetyCounter = 0;
  while (allocated < seatsToDistribute && safetyCounter < 100) {
    safetyCounter++;

    // Determine highest quotient using exact cross-multiplication (votesA * divB vs votesB * divA)
    let bestList = activeLists[0];
    let bestState = state.get(bestList.id)!;

    for (let i = 1; i < activeLists.length; i++) {
      const cand = activeLists[i];
      const candState = state.get(cand.id)!;
      if (cand.votes * bestState.divisor > bestList.votes * candState.divisor) {
        bestList = cand;
        bestState = candState;
      }
    }

    const winners = activeLists.filter((cand) => {
      const cs = state.get(cand.id)!;
      return cand.votes * bestState.divisor === bestList.votes * cs.divisor;
    });

    const remaining = seatsToDistribute - allocated;
    const isLotteryRound = winners.length > remaining;
    const winnerIdSet = new Set(winners.map((w) => w.id));

    const seatLabel =
      winners.length === 1
        ? `${allocated + 1}`
        : `${allocated + 1}–${allocated + winners.length}`;

    const roundCells: DhondtRoundCell[] = lists.map((l) => {
      const s = state.get(l.id);
      if (!s || l.votes <= 0) {
        return {
          listId: l.id,
          votes: l.votes,
          divisor: 1,
          quotient: 0,
          isWinner: false,
          isLottery: false,
        };
      }
      const isWin = winnerIdSet.has(l.id);
      return {
        listId: l.id,
        votes: l.votes,
        divisor: s.divisor,
        quotient: l.votes / s.divisor,
        isWinner: isWin && !isLotteryRound,
        isLottery: isWin && isLotteryRound,
      };
    });

    rounds.push({
      roundIndex: rounds.length + 1,
      seatLabel,
      isLotteryRound,
      excessSeats: isLotteryRound ? winners.length - remaining : 0,
      cells: roundCells,
    });

    if (isLotteryRound) {
      hasLottery = true;
      lotteryRemainingSeats = remaining;
      excessSeats = winners.length - remaining;
      winners.forEach((w) => lotteryIds.add(w.id));
      break;
    }

    for (const w of winners) {
      const s = state.get(w.id)!;
      s.seats += 1;
      s.divisor += 1;
    }
    allocated += winners.length;
  }

  const drawnSet = new Set(lotteryWinnerIds);
  const results: DhondtListResult[] = lists.map((l) => {
    const s = state.get(l.id);
    const inLottery = lotteryIds.has(l.id);
    return {
      id: l.id,
      name: l.name,
      votes: l.votes,
      color: l.color,
      guaranteedSeats: s?.seats ?? 0,
      inLottery,
      lotteryBonus: inLottery && drawnSet.has(l.id) ? 1 : 0,
    };
  });

  return {
    rounds,
    results,
    hasLottery,
    lotteryRemainingSeats,
    excessSeats,
    totalVotes,
    allocatedGuaranteed: allocated,
  };
}

interface DhondtCalculatorProps {
  term: ElectionTerm;
  seats: SeatItem[];
  collaborations: CollaborationGroup[];
}

const CUSTOM_LIST_COLORS = ['#E11D48', '#1E3A8A', '#CA8A04', '#0D9488', '#EA580C', '#16A34A', '#991B1B', '#1D4ED8'];

export const DhondtCalculator: React.FC<DhondtCalculatorProps> = ({
  term,
  seats,
  collaborations,
}) => {
  const [sourceMode, setSourceMode] = useState<'coalitions' | 'custom'>('coalitions');
  const [includeUnassignedMode, setIncludeUnassignedMode] = useState<'separate' | 'ignore'>(
    'separate'
  );
  const [committeeSeats, setCommitteeSeats] = useState<number>(11);
  const [showExplanation, setShowExplanation] = useState<boolean>(true);
  const [lotteryDrawWinners, setLotteryDrawWinners] = useState<string[]>([]);

  // Custom editable lists (initialized with the exact example from the user's screenshot!)
  const [customLists, setCustomLists] = useState<DhondtListInput[]>([
    { id: 'c1', name: 'S (Socialdemokraterna)', votes: 11, color: '#E11D48' },
    { id: 'c2', name: 'M+C+KD (Valkartell)', votes: 13, color: '#1E3A8A' },
    { id: 'c3', name: 'SD+TL (Valkartell)', votes: 13, color: '#CA8A04' },
    { id: 'c4', name: 'V+MP (Valkartell)', votes: 4, color: '#991B1B' },
  ]);

  const syncedLists: DhondtListInput[] = useMemo(() => {
    const lists: DhondtListInput[] = [];

    collaborations.forEach((collab, idx) => {
      const collabSeats = seats.filter((s) => s.groupId === collab.id);
      if (collabSeats.length > 0) {
        const partyCounts = new Map<string, number>();
        collabSeats.forEach((s) => {
          partyCounts.set(s.partyId, (partyCounts.get(s.partyId) ?? 0) + 1);
        });
        const dominantPartyId = Array.from(partyCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
        const partyCodes = Array.from(partyCounts.keys())
          .sort((a, b) => PARTIES[a].spectrumOrder - PARTIES[b].spectrumOrder)
          .join('+');

        lists.push({
          id: collab.id,
          name: `${collab.name} (${partyCodes})`,
          votes: collabSeats.length,
          color: dominantPartyId ? PARTIES[dominantPartyId].color : CUSTOM_LIST_COLORS[idx % CUSTOM_LIST_COLORS.length],
        });
      }
    });

    if (includeUnassignedMode === 'separate') {
      const unassignedByParty = new Map<string, number>();
      seats
        .filter((s) => s.groupId === 'unassigned')
        .forEach((s) => {
          unassignedByParty.set(s.partyId, (unassignedByParty.get(s.partyId) ?? 0) + 1);
        });

      Array.from(unassignedByParty.entries())
        .sort((a, b) => b[1] - a[1] || PARTIES[a[0]].spectrumOrder - PARTIES[b[0]].spectrumOrder)
        .forEach(([partyId, count]) => {
          const party = PARTIES[partyId];
          lists.push({
            id: `unassigned-${partyId}`,
            name: `${party.code} (${party.shortName})`,
            votes: count,
            color: party.color,
          });
        });
    }

    return lists;
  }, [collaborations, seats, includeUnassignedMode]);

  const activeLists = sourceMode === 'coalitions' ? syncedLists : customLists;

  const calculation = useMemo(
    () => calculateDhondt(activeLists, committeeSeats, lotteryDrawWinners),
    [activeLists, committeeSeats, lotteryDrawWinners]
  );

  const committeeMajority = Math.floor(committeeSeats / 2) + 1;

  const handleLoadScreenshotExample = () => {
    setSourceMode('custom');
    setCommitteeSeats(11);
    setLotteryDrawWinners([]);
    setCustomLists([
      { id: 'ex-1', name: 'S', votes: 11, color: '#E11D48' },
      { id: 'ex-2', name: 'M+C+KD', votes: 13, color: '#1E3A8A' },
      { id: 'ex-3', name: 'SD+TL', votes: 13, color: '#CA8A04' },
      { id: 'ex-4', name: 'V+MP', votes: 4, color: '#991B1B' },
    ]);
  };

  const handleSimulateLottery = () => {
    const candidates = calculation.results.filter((r) => r.inLottery);
    if (candidates.length === 0 || calculation.lotteryRemainingSeats <= 0) return;

    const shuffled = [...candidates].sort(() => Math.random() - 0.5);
    const chosen = shuffled
      .slice(0, calculation.lotteryRemainingSeats)
      .map((c) => c.id);
    setLotteryDrawWinners(chosen);
  };

  const handleCustomListChange = (id: string, field: 'name' | 'votes', value: string) => {
    setLotteryDrawWinners([]);
    setCustomLists((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === 'name') return { ...item, name: value };
        const parsed = Math.max(0, Math.min(99, parseInt(value || '0', 10) || 0));
        return { ...item, votes: parsed };
      })
    );
  };

  const handleAddCustomList = () => {
    if (customLists.length >= 12) return;
    setLotteryDrawWinners([]);
    const idx = customLists.length;
    setCustomLists((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        name: `Lista ${idx + 1}`,
        votes: 0,
        color: CUSTOM_LIST_COLORS[idx % CUSTOM_LIST_COLORS.length],
      },
    ]);
  };

  const handleRemoveCustomList = (id: string) => {
    if (customLists.length <= 2) return;
    setLotteryDrawWinners([]);
    setCustomLists((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCommitteeSeatsChange = (nextSeats: number) => {
    setLotteryDrawWinners([]);
    setCommitteeSeats(Math.max(1, Math.min(41, nextSeats)));
  };

  return (
    <section id="heltalsmetoden" className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Fördela platser i nämnder &amp; kommunstyrelse (Heltalsmetoden)
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Beräkna hur ledamotsplatser i exempelvis kommunstyrelsen (ofta 11 eller 13 platser)
            fördelas mellan partier och valkarteller utifrån deras mandat i kommunfullmäktige.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowExplanation((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showExplanation ? 'Dölj förklaring' : 'Vad är heltalsmetoden?'}</span>
          </button>
          <button
            type="button"
            onClick={handleLoadScreenshotExample}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ladda exemplet från din bild (11 platser)</span>
          </button>
        </div>
      </div>

      {/* Plain-Swedish Explainer Box */}
      {showExplanation && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-5 text-sm text-slate-600">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
              1. Vad används detta till?
            </h3>
            <p className="text-xs leading-relaxed">
              När kommunfullmäktige ska utse ledamöter till <strong>kommunstyrelsen</strong> och
              olika <strong>nämnder</strong> (t.ex. 11 platser) används <em>heltalsmetoden</em>{' '}
              (d&apos;Hondts metod) enligt lagen om proportionellt valsätt. Varje fullmäktigemandat
              ger en röst i fördelningen.
            </p>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
              2. Hur fungerar delningstalen?
            </h3>
            <p className="text-xs leading-relaxed">
              En listas röstetal delas med <strong>1, 2, 3, 4</strong> osv. allt eftersom den vinner
              platser. Högsta talet vinner nästa plats. Därför går partier ofta ihop i gemensamma
              listor (<em>valkarteller</em>, som M+C+KD = 13 eller SD+TL = 13) för att inte tappa
              utjämningsmandat.
            </p>
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
              3. Vad betyder ”Lottning på sista raden”?
            </h3>
            <p className="text-xs leading-relaxed">
              Om två eller flera listor hamnar på exakt samma delningstal när färre platser återstår
              än antalet oavgjorda listor (t.ex. 3,25 mot 3,25 om den 11:e platsen), måste den
              sista platsen avgöras genom <strong>lottning</strong> i fullmäktige.
            </p>
          </div>
        </div>
      )}

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          {/* Data Source Toggle */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-slate-700">Listor / Röstetal:</span>
            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              role="group"
              aria-label="Källa för röstetal"
            >
              <button
                type="button"
                onClick={() => {
                  setSourceMode('coalitions');
                  setLotteryDrawWinners([]);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sourceMode === 'coalitions'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Synka med dina samarbeten
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('custom');
                  setLotteryDrawWinners([]);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sourceMode === 'custom'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Redigera röstetal manuellt
              </button>
            </div>

            {sourceMode === 'coalitions' && (
              <div
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                role="group"
                aria-label="Hur ej placerade partier hanteras"
              >
                <button
                  type="button"
                  onClick={() => {
                    setIncludeUnassignedMode('separate');
                    setLotteryDrawWinners([]);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    includeUnassignedMode === 'separate'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ej placerade partier var för sig
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIncludeUnassignedMode('ignore');
                    setLotteryDrawWinners([]);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    includeUnassignedMode === 'ignore'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Endast dina samarbeten
                </button>
              </div>
            )}
          </div>

          {/* Committee Seat Count Selector */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-xs font-semibold text-slate-700 mr-1">
              Platser att fördela:
            </span>
            {[7, 9, 11, 13, 15].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => handleCommitteeSeatsChange(n)}
                className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  committeeSeats === n
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                }`}
              >
                {n}
              </button>
            ))}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 ml-1">
              <span>Annat:</span>
              <input
                type="number"
                min={1}
                max={41}
                value={committeeSeats}
                onChange={(e) =>
                  handleCommitteeSeatsChange(parseInt(e.target.value || '1', 10) || 1)
                }
                aria-label="Antal platser att fördela"
                className="w-16 px-2 py-1.5 text-xs font-mono font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900 tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* Custom Input Grid when in manual mode */}
        {sourceMode === 'custom' && (
          <div className="space-y-3 pb-4 border-b border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600">
                Ange listor/valkarteller och deras sammanlagda mandat i kommunfullmäktige (summa:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {calculation.totalVotes}
                </span>{' '}
                av {term.totalSeats}):
              </span>
              {customLists.length < 12 && (
                <button
                  type="button"
                  onClick={handleAddCustomList}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Lägg till lista</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {customLists.map((list) => (
                <div
                  key={list.id}
                  className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/50"
                >
                  <span
                    className="w-3 h-3 rounded-xs shrink-0"
                    style={{ backgroundColor: list.color }}
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={list.name}
                    onChange={(e) => handleCustomListChange(list.id, 'name', e.target.value)}
                    aria-label="Listnamn"
                    className="min-w-0 flex-1 px-2 py-1 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={list.votes}
                    onChange={(e) => handleCustomListChange(list.id, 'votes', e.target.value)}
                    aria-label={`Röstetal för ${list.name}`}
                    className="w-14 px-2 py-1 text-xs font-mono font-semibold text-right text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-slate-900 tabular-nums"
                  />
                  {customLists.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomList(list.id)}
                      aria-label={`Ta bort ${list.name}`}
                      className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Lottery Alert Banner (when applicable) */}
        {calculation.hasLottery && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg border border-amber-300 bg-amber-50/80">
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="text-xs text-amber-950">
                <div className="font-semibold">
                  OBS! Lottning på sista raden · {calculation.excessSeats}{' '}
                  {calculation.excessSeats === 1 ? 'överskjutande mandat' : 'överskjutande mandat'}
                </div>
                <p className="text-amber-800 mt-0.5">
                  {calculation.results.filter((r) => r.inLottery).length} listor har exakt samma
                  delningstal när{' '}
                  <span className="font-mono font-semibold">
                    {calculation.lotteryRemainingSeats}
                  </span>{' '}
                  {calculation.lotteryRemainingSeats === 1 ? 'plats' : 'platser'} återstår.
                  {lotteryDrawWinners.length > 0 && (
                    <span>
                      {' '}
                      Simulerad lottvinnare:{' '}
                      <strong>
                        {calculation.results
                          .filter((r) => r.lotteryBonus > 0)
                          .map((r) => r.name)
                          .join(', ')}
                      </strong>
                      .
                    </span>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSimulateLottery}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 hover:border-amber-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Dices className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{lotteryDrawWinners.length > 0 ? 'Lotta igen' : 'Simulera lottning'}</span>
            </button>
          </div>
        )}

        {/* Empty State if no lists have votes */}
        {activeLists.length === 0 || calculation.totalVotes === 0 ? (
          <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
            <p className="text-sm font-medium text-slate-700">
              Inga aktiva samarbeten eller röstetal att fördela ännu.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Dra partier till samarbeten ovan, välj ”Ej placerade partier var för sig” eller ladda
              exemplet från din bild.
            </p>
          </div>
        ) : (
          <>
            {/* Result Summary Cards */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Resultat för{' '}
                  <strong className="text-slate-900 font-mono tabular-nums">
                    {committeeSeats}
                  </strong>{' '}
                  platser (majoritet kräver{' '}
                  <strong className="text-slate-900 font-mono tabular-nums">
                    {committeeMajority}
                  </strong>{' '}
                  platser)
                </span>
                <span className="font-mono tabular-nums">
                  Sammanlagt röstetal: {calculation.totalVotes} · Fördelade säkra platser:{' '}
                  {calculation.allocatedGuaranteed} / {committeeSeats}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {calculation.results
                  .filter((r) => r.votes > 0)
                  .map((res) => {
                    const effectiveSeats = res.guaranteedSeats + res.lotteryBonus;
                    const hasCommitteeMajority = effectiveSeats >= committeeMajority;

                    return (
                      <div
                        key={res.id}
                        className={`p-3.5 rounded-lg border transition-colors ${
                          res.inLottery
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-xs shrink-0"
                              style={{ backgroundColor: res.color }}
                              aria-hidden="true"
                            />
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {res.name}
                            </span>
                          </div>
                          <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                            {res.votes} röster
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-baseline justify-between gap-2">
                          <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                            {res.inLottery && res.lotteryBonus === 0 ? (
                              <span>
                                {res.guaranteedSeats}–{res.guaranteedSeats + 1}{' '}
                                <span className="text-xs font-normal text-amber-700">
                                  (lottas)
                                </span>
                              </span>
                            ) : (
                              <span>
                                {effectiveSeats}{' '}
                                <span className="text-xs font-normal text-slate-500">
                                  {effectiveSeats === 1 ? 'plats' : 'platser'}
                                </span>
                              </span>
                            )}
                          </div>

                          {hasCommitteeMajority && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Majoritet</span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Quotient Table ("Tabell över delningstal") */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-700">
                  Tabell över delningstal (jämförelsetal per omgång)
                </span>
                <span>
                  Gulmarkerat = vunnen plats · Orange = lottning om sista platsen
                </span>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Mandat nr</th>
                      {activeLists
                        .filter((l) => l.votes > 0)
                        .map((l) => (
                          <th
                            key={l.id}
                            className="py-2.5 px-3 font-semibold text-right whitespace-nowrap"
                          >
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{ backgroundColor: l.color }}
                                aria-hidden="true"
                              />
                              <span>{l.name}</span>
                            </span>
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-slate-50/50 text-slate-500">
                      <td className="py-2 px-3 font-medium">Röstetal (mandat i KF)</td>
                      {activeLists
                        .filter((l) => l.votes > 0)
                        .map((l) => (
                          <td
                            key={l.id}
                            className="py-2 px-3 text-right font-mono font-semibold text-slate-800 tabular-nums"
                          >
                            {l.votes}
                          </td>
                        ))}
                    </tr>

                    {calculation.rounds.map((round) => (
                      <tr
                        key={round.roundIndex}
                        className={round.isLotteryRound ? 'bg-amber-50/40' : 'hover:bg-slate-50/50'}
                      >
                        <td className="py-2 px-3 font-mono font-medium whitespace-nowrap tabular-nums">
                          {round.isLotteryRound ? (
                            <span className="text-amber-800 font-semibold">
                              {round.seatLabel} (Lottning)
                            </span>
                          ) : (
                            <span className="text-slate-700">{round.seatLabel}</span>
                          )}
                        </td>

                        {round.cells
                          .filter((c) => c.votes > 0)
                          .map((cell) => (
                            <td
                              key={cell.listId}
                              className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                cell.isLottery
                                  ? 'bg-amber-200/80 text-amber-950 font-bold'
                                  : cell.isWinner
                                    ? 'bg-yellow-200/80 text-slate-900 font-bold'
                                    : 'text-slate-600'
                              }`}
                            >
                              {formatQuotient(cell.quotient)}
                              {cell.divisor > 1 && (
                                <span className="text-[10px] text-slate-500 font-normal ml-1">
                                  (/{cell.divisor})
                                </span>
                              )}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
