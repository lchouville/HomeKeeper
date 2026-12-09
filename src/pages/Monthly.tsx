import { useEffect, useState, useId } from "react";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import { getBankAccounts, type BankAccount } from "../services/bankAccountsService";
import { getEnvelopes, type Envelope } from "../services/envelopesService";
import EnvelopeChip from "../components/ui/EnvelopeChip";
import { generateRecurring, getTransactions, isInternal, type Transaction } from "../services/transactionsService";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

type Month = {
  key: string;
  label: string;
  income: number;
  expense: number;
  corrections: number; // corrections de solde et virements : hors revenus/dépenses, mais dans le solde
  endBalance: number;
};

// "YYYY-MM" de janvier au dernier mois de l'année (l'année en cours s'arrête au mois courant)
const yearMonthKeys = (year: number): string[] => {
  const now = new Date();
  const last = year === now.getFullYear() ? now.getMonth() + 1 : 12;
  return Array.from({ length: last }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
};

const monthLabel = (key: string) =>
  new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleDateString("fr-FR", { month: "short" });

// Mouvements validés uniquement. Le solde de fin de mois est reconstitué à rebours depuis le solde
// actuel : solde(m) = solde actuel − mouvements validés des mois suivants.
// Les valeurs de livret/carte corrigées via « Éditer » sont des mouvements : l'historique reste juste.
// shortcut: le solde de départ saisi à la création d'un livret/carte n'est pas un mouvement (constant sur tous les mois).
function buildMonths(done: Transaction[], currentBalance: number, year: number): Month[] {
  return yearMonthKeys(year).map((key) => {
    const inMonth = done.filter((t) => t.date.slice(0, 7) === key);
    const real = inMonth.filter((t) => !isInternal(t));
    const after = done.filter((t) => t.date.slice(0, 7) > key).reduce((s, t) => s + t.amount, 0);
    return {
      key,
      label: monthLabel(key),
      income: real.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
      expense: -real.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
      corrections: inMonth.filter(isInternal).reduce((s, t) => s + t.amount, 0),
      endBalance: currentBalance - after,
    };
  });
}

// ---------------------------------------------------------------------------
// Graphiques SVG (pas de librairie de charts dans le projet)
// ---------------------------------------------------------------------------

const W = 720;
const H = 240;
const PAD = 8;
const TOP = 10;
const BOTTOM = 28;
const PLOT_H = H - TOP - BOTTOM;

function BarChart({ data }: { data: Month[] }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const slot = (W - PAD * 2) / data.length;
  const bw = Math.min(18, slot / 2 - 3);
  const baseline = TOP + PLOT_H;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[34rem] max-w-3xl mx-auto" role="img" aria-label="Revenus et dépenses par mois">
      <line x1={PAD} y1={baseline} x2={W - PAD} y2={baseline} stroke="#94a3b8" />
      {data.map((d, i) => {
        const cx = PAD + slot * i + slot / 2;
        const hi = (d.income / max) * PLOT_H;
        const he = (d.expense / max) * PLOT_H;
        return (
          <g key={d.key}>
            <rect x={cx - bw - 1} y={baseline - hi} width={bw} height={hi} fill="#4ade80">
              <title>{`${d.label} : revenus ${eur(d.income)}`}</title>
            </rect>
            <rect x={cx + 1} y={baseline - he} width={bw} height={he} fill="#f87171">
              <title>{`${d.label} : dépenses ${eur(d.expense)}`}</title>
            </rect>
            <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="#cbd5e1">
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function LineChart({ data }: { data: Month[] }) {
  const vals = data.map((d) => d.endBalance);
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  const range = max - min || 1;
  const slot = (W - PAD * 2) / data.length;
  const x = (i: number) => PAD + slot * i + slot / 2;
  const y = (v: number) => TOP + ((max - v) / range) * PLOT_H;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[34rem] max-w-3xl mx-auto" role="img" aria-label="Solde en fin de mois">
      <line x1={PAD} y1={y(0)} x2={W - PAD} y2={y(0)} stroke="#94a3b8" strokeDasharray="4 4" />
      <polyline
        points={data.map((d, i) => `${x(i)},${y(d.endBalance)}`).join(" ")}
        fill="none"
        stroke="#93c5fd"
        strokeWidth="2"
      />
      {data.map((d, i) => (
        <g key={d.key}>
          <circle cx={x(i)} cy={y(d.endBalance)} r="4" fill="#93c5fd">
            <title>{`${d.label} : ${eur(d.endBalance)}`}</title>
          </circle>
          <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#cbd5e1">
            {d.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function Monthly() {
  usePageTitle("Suivi mensuel");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [envelopes, setEnvelopes] = useState<Envelope[]>([]);
  const [done, setDone] = useState<Transaction[]>([]);
  const [planned, setPlanned] = useState<Transaction[]>([]);
  const [budgetMonth, setBudgetMonth] = useState(String(new Date().getMonth() + 1).padStart(2, "0")); // "01".."12"
  const [accountFilter, setAccountFilter] = useState(""); // "" = tous les comptes et livrets
  const [year, setYear] = useState(new Date().getFullYear());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    setAccountFilter("");
    if (!householdId) return;
    setLoading(true);
    try {
      await generateRecurring(householdId); // valide les échéances échues avant de lire
      const [acc, tx, env] = await Promise.all([
        getBankAccounts(householdId),
        getTransactions(householdId),
        getEnvelopes(householdId),
      ]);
      setAccounts(acc);
      setEnvelopes(env);
      setDone(tx.filter((t) => t.status === "done"));
      setPlanned(tx.filter((t) => t.status === "planned"));
    } catch (err) {
      console.error("Erreur chargement suivi mensuel :", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const currentUser = await getCurrentUser();
        setUser(currentUser);
        if (!currentUser) return;
        const hs = (await getUserHouseholds(currentUser.id)).flat();
        setHouseholds(hs);
        if (hs.length > 0) load(hs[0].id);
      } catch (err) {
        console.error("Erreur init :", err);
      }
    })();
  }, []);

  const scoped = accountFilter ? accounts.filter((a) => a.id === accountFilter) : accounts;
  const ids = new Set(scoped.map((a) => a.id));
  const months = buildMonths(
    done.filter((t) => ids.has(t.accountId)),
    scoped.reduce((s, a) => s + a.balance, 0),
    year
  );
  const hasData = done.some((t) => ids.has(t.accountId));
  // dépenses de l'année par enveloppe (hors corrections de solde), de la plus grosse à la plus petite
  const yearExpenses = done.filter(
    (t) => ids.has(t.accountId) && !isInternal(t) && t.amount < 0 && t.date.startsWith(String(year))
  );
  const byEnvelope = [...new Set(yearExpenses.map((t) => t.envelopeId))]
    .map((id) => ({
      id,
      envelope: envelopes.find((e) => e.id === id),
      total: -yearExpenses.filter((t) => t.envelopeId === id).reduce((s, t) => s + t.amount, 0),
    }))
    .sort((a, b) => b.total - a.total);
  const expensesTotal = byEnvelope.reduce((s, b) => s + b.total, 0);
  // budget du mois choisi : dépenses de l'enveloppe (hors corrections) déjà passées et déjà prévues
  const monthKey = `${year}-${budgetMonth}`;
  const monthSpend = (list: Transaction[], envelopeId: string) =>
    -list
      .filter(
        (t) =>
          ids.has(t.accountId) && !isInternal(t) && t.amount < 0 && t.envelopeId === envelopeId && t.date.startsWith(monthKey)
      )
      .reduce((s, t) => s + t.amount, 0);
  const budgets = envelopes
    .filter((e) => e.budget !== null)
    .map((e) => ({
      envelope: e,
      budget: e.budget as number,
      spent: monthSpend(done, e.id),
      upcoming: monthSpend(planned, e.id),
    }));
  const pct = (n: number, budget: number) => (budget > 0 ? Math.min(100, (n / budget) * 100) : n > 0 ? 100 : 0);
  const currentYear = new Date().getFullYear();
  const minYear = Math.min(currentYear, ...done.map((t) => Number(t.date.slice(0, 4))));

  const card = "bg-[var(--bg-700)] p-4 rounded-lg mb-4 shrink-0"; // shrink-0 : la page est une colonne flex, un bloc avec overflow s'écraserait

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Suivi mensuel</h1>

          <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
            <div>
              <label className="text-white block mb-2" htmlFor={`${uid}-1`}>Foyer :</label>
              <select id={`${uid}-1`}
                className="rounded bg-[var(--bg-700)] text-white p-2 w-full"
                value={selectedHousehold}
                onChange={(e) => load(e.target.value)}
              >
                <option value="">— Choisir un foyer —</option>
                {households.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-white block mb-2" htmlFor={`${uid}-2`}>Compte / livret :</label>
              <select id={`${uid}-2`}
                className="rounded bg-[var(--bg-700)] text-white p-2 w-full"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
              >
                <option value="">Tous</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.parentId ? `↳ ${a.name}` : a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedHousehold && (
            <div className="mb-4 flex items-center gap-3">
              <button
                onClick={() => setYear(year - 1)}
                disabled={year <= minYear}
                aria-label="Année précédente"
                className="px-3 py-1 rounded bg-[var(--bg-700)] text-white disabled:opacity-40"
              >
                ◀
              </button>
              <span className="text-white font-semibold text-lg w-16 text-center">{year}</span>
              <button
                onClick={() => setYear(year + 1)}
                disabled={year >= currentYear}
                aria-label="Année suivante"
                className="px-3 py-1 rounded bg-[var(--bg-700)] text-white disabled:opacity-40"
              >
                ▶
              </button>
            </div>
          )}

          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : !selectedHousehold ? null : !hasData ? (
            <p className="text-gray-300 text-center py-6">Aucun mouvement validé à afficher</p>
          ) : (
            <>
              <section className={card}>
                <h2 className="text-white font-semibold mb-1">Revenus et dépenses</h2>
                <p className="text-xs mb-2">
                  <span className="text-green-400">■ Revenus</span>{" "}
                  <span className="text-red-200 ml-2">■ Dépenses</span>{" "}
                  <span className="text-gray-300 ml-2">(hors corrections de solde et virements)</span>
                </p>
                <div role="region" aria-label="Graphique des revenus et dépenses (défilement horizontal)" tabIndex={0} className="overflow-x-auto">
                  <BarChart data={months} />
                </div>
              </section>

              <section className={card}>
                <h2 className="text-white font-semibold mb-3">Dépenses par enveloppe — {year}</h2>
                {byEnvelope.length === 0 ? (
                  <p className="text-gray-300 text-sm">Aucune dépense cette année</p>
                ) : (
                  <ul className="space-y-2">
                    {byEnvelope.map((b) => (
                      <li key={b.id ?? "none"} className="grid grid-cols-[9rem_1fr_auto] items-center gap-3 text-sm">
                        <span>
                          {b.envelope ? (
                            <EnvelopeChip envelope={b.envelope} />
                          ) : (
                            <span className="text-gray-300">Sans enveloppe</span>
                          )}
                        </span>
                        <span className="h-3 rounded bg-[var(--bg-900)] border border-[var(--bg-400)] overflow-hidden" aria-hidden="true">
                          <span
                            className="block h-full rounded"
                            style={{
                              width: `${(b.total / (byEnvelope[0].total || 1)) * 100}%`,
                              backgroundColor: b.envelope?.color ?? "#64748b",
                            }}
                          />
                        </span>
                        <span className="text-white whitespace-nowrap">
                          {eur(b.total)}{" "}
                          <span className="text-xs text-gray-300">({Math.round((b.total / expensesTotal) * 100)} %)</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-white font-semibold">Budget mensuel par enveloppe</h2>
                  <select
                    value={budgetMonth}
                    onChange={(e) => setBudgetMonth(e.target.value)}
                    aria-label="Mois du budget"
                    className="rounded bg-[var(--bg-900)] border border-[var(--bg-400)] text-white p-1"
                  >
                    {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => (
                      <option key={m} value={m}>
                        {new Date(year, Number(m) - 1, 1).toLocaleDateString("fr-FR", { month: "long" })} {year}
                      </option>
                    ))}
                  </select>
                </div>
                {budgets.length === 0 ? (
                  <p className="text-gray-300 text-sm">
                    Aucun budget défini : renseignez un « Budget mensuel » dans l'onglet Enveloppes.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {budgets.map((b) => {
                      const left = b.budget - b.spent;
                      const leftAfter = left - b.upcoming;
                      const over = b.spent > b.budget;
                      const fill = over ? "#ef4444" : b.envelope.color;
                      return (
                        <li key={b.envelope.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm mb-1">
                            <EnvelopeChip envelope={b.envelope} />
                            <span className="text-white">
                              {eur(b.spent)} / {eur(b.budget)}{" "}
                              <span className={over ? "text-red-200" : "text-gray-300"}>
                                {over ? `· dépassé de ${eur(-left)}` : `· reste ${eur(left)}`}
                              </span>
                            </span>
                          </div>
                          <div
                            className="h-3 rounded bg-[var(--bg-900)] border border-[var(--bg-400)] overflow-hidden flex"
                            role="progressbar"
                            aria-label={`Budget ${b.envelope.name}`}
                            aria-valuenow={Math.round(pct(b.spent, b.budget))}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <span style={{ width: `${pct(b.spent, b.budget)}%`, backgroundColor: fill }} />
                            <span
                              style={{
                                width: `${Math.min(100 - pct(b.spent, b.budget), pct(b.upcoming, b.budget))}%`,
                                backgroundColor: `${fill}66`,
                              }}
                            />
                          </div>
                          {b.upcoming > 0 && (
                            <p className={`text-xs mt-1 ${leftAfter < 0 ? "text-orange-300" : "text-gray-300"}`}>
                              + {eur(b.upcoming)} prévu ·{" "}
                              {leftAfter < 0 ? `dépassement prévu de ${eur(-leftAfter)}` : `il restera ${eur(leftAfter)}`}
                            </p>
                          )}
                        </li>
                      );
                    })}
                    <li className="border-t border-gray-600 pt-2 text-sm text-gray-300 flex justify-between">
                      <span>Total des budgets</span>
                      <span>
                        {eur(budgets.reduce((s, b) => s + b.spent, 0))} / {eur(budgets.reduce((s, b) => s + b.budget, 0))}
                      </span>
                    </li>
                  </ul>
                )}
                <p className="text-gray-300 text-xs mt-2">Dépenses seulement (hors corrections de solde et virements).</p>
              </section>

              <section className={card}>
                <h2 className="text-white font-semibold mb-1">Solde en fin de mois</h2>
                <div role="region" aria-label="Graphique du solde en fin de mois (défilement horizontal)" tabIndex={0} className="overflow-x-auto">
                  <LineChart data={months} />
                </div>
                <p className="text-gray-300 text-xs mt-1">
                  Reconstitué à partir du solde actuel et des mouvements validés (corrections et virements inclus).
                </p>
              </section>

              <section className={`${card} overflow-x-auto`}>
                <table className="w-full text-sm text-white">
                  <caption className="sr-only">Revenus, dépenses, corrections et solde de fin de mois, par mois</caption>
                  <thead>
                    <tr className="text-gray-300 text-left">
                      <th scope="col" className="py-1 pr-4 font-normal">Mois</th>
                      <th scope="col" className="py-1 pr-4 font-normal text-right">Revenus</th>
                      <th scope="col" className="py-1 pr-4 font-normal text-right">Dépenses</th>
                      <th scope="col" className="py-1 pr-4 font-normal text-right">Net</th>
                      <th scope="col" className="py-1 pr-4 font-normal text-right">Corrections et virements</th>
                      <th scope="col" className="py-1 font-normal text-right">Solde fin de mois</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...months].reverse().map((m) => {
                      const net = m.income - m.expense;
                      return (
                        <tr key={m.key} className="border-t border-gray-600">
                          <td className="py-1 pr-4">{m.label}</td>
                          <td className="py-1 pr-4 text-right text-green-400">{eur(m.income)}</td>
                          <td className="py-1 pr-4 text-right text-red-200">{eur(m.expense)}</td>
                          <td className={`py-1 pr-4 text-right ${net < 0 ? "text-red-200" : "text-green-400"}`}>
                            {eur(net)}
                          </td>
                          <td className="py-1 pr-4 text-right text-gray-300">{m.corrections ? eur(m.corrections) : "—"}</td>
                          <td className="py-1 text-right">{eur(m.endBalance)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Monthly;
