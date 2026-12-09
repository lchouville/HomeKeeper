import { useEffect, useState, useId } from "react";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import { getBankAccounts, type BankAccount } from "../services/bankAccountsService";
import {
  generateRecurring,
  getRecurring,
  getTransactions,
  isInternal,
  type Recurring,
  type Transaction,
} from "../services/transactionsService";
import { computePlacement, monthlyRecurring } from "../lib/placement";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const signed = (n: number) => (n > 0 ? "+" : "") + eur(n);

const KIND: Record<string, string> = { savings: "Épargne", revolving: "Crédit renouvelable", card: "Carte" };

// Dépenses courantes moyennes par mois sur les 3 derniers mois complets (compte + livrets), hors corrections de
// solde, virements et opérations récurrentes (celles-ci sont couvertes par leur propre réserve)
function variableExpenses(txs: Transaction[], accountIds: Set<string>): number {
  const now = new Date();
  const keys = [1, 2, 3].map((i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const total = txs
    .filter(
      (t) => t.status === "done" && !isInternal(t) && t.recurringId === null && t.amount < 0 && accountIds.has(t.accountId)
    )
    .filter((t) => keys.includes(t.date.slice(0, 7)))
    .reduce((s, t) => s - t.amount, 0);
  return Math.round(total / 3);
}

function Placement() {
  usePageTitle("Aide au placement");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [rules, setRules] = useState<Recurring[]>([]);
  const [accountId, setAccountId] = useState("");
  // réserves : null = valeur calculée par défaut
  const [recurringInput, setRecurringInput] = useState<string | null>(null);
  const [otherInput, setOtherInput] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    setRecurringInput(null);
    setOtherInput(null);
    if (!householdId) return;
    setLoading(true);
    try {
      await generateRecurring(householdId); // soldes à jour (échéances échues validées)
      const [acc, tx, rec] = await Promise.all([
        getBankAccounts(householdId),
        getTransactions(householdId),
        getRecurring(householdId),
      ]);
      setAccounts(acc);
      setTxs(tx);
      setRules(rec);
      setAccountId(acc.find((a) => !a.parentId)?.id ?? "");
    } catch (err) {
      console.error("Erreur chargement aide au placement :", err);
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

  const roots = accounts.filter((a) => !a.parentId);
  const account = roots.find((a) => a.id === accountId);
  const livrets = accounts.filter((a) => a.parentId === accountId);
  const ids = new Set(account ? [account.id, ...livrets.map((l) => l.id)] : []);
  const recurring = monthlyRecurring(rules, ids, new Date().toISOString().split("T")[0]);
  const defaultRecurring = Math.round(recurring.total);
  const defaultOther = account ? variableExpenses(txs, ids) : 0;
  const reserveRecurring = recurringInput === null ? defaultRecurring : Number(recurringInput) || 0;
  const reserveOther = otherInput === null ? defaultOther : Number(otherInput) || 0;
  const buffer = reserveRecurring + reserveOther;
  const plan = account ? computePlacement(account, livrets, buffer) : null;
  const delta = plan ? plan.gainAfter - plan.gainBefore : 0;

  const card = "bg-[var(--bg-700)] p-4 rounded-lg mb-4 shrink-0";

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Aide au placement</h1>

          <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-end gap-4 max-w-5xl">
            <div>
              <label className="text-white block mb-2" htmlFor={`${uid}-1`}>Foyer</label>
              <select id={`${uid}-1`}
                className="h-11 rounded bg-[var(--bg-700)] text-white px-2 w-full"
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
              <label className="text-white block mb-2" htmlFor={`${uid}-2`}>Compte</label>
              <select id={`${uid}-2`}
                className="h-11 rounded bg-[var(--bg-700)] text-white px-2 w-full"
                value={accountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  setRecurringInput(null);
                  setOtherInput(null);
                }}
              >
                {roots.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-white block mb-2" htmlFor={`${uid}-3`}>Réserve charges fixes (€)</label>
              <input id={`${uid}-3`}
                type="number"
                min={0}
                step="10"
                value={recurringInput ?? defaultRecurring}
                onChange={(e) => setRecurringInput(e.target.value)}
                className="h-11 rounded bg-[var(--bg-700)] text-white px-2 w-full"
              />
            </div>
            <div>
              <label className="text-white block mb-2" htmlFor={`${uid}-4`}>Réserve autres dépenses (€)</label>
              <input id={`${uid}-4`}
                type="number"
                min={0}
                step="10"
                value={otherInput ?? defaultOther}
                onChange={(e) => setOtherInput(e.target.value)}
                className="h-11 rounded bg-[var(--bg-700)] text-white px-2 w-full"
              />
            </div>
          </div>
          {account && (
            <div className="text-gray-300 text-xs mb-4 max-w-3xl space-y-1">
              <p>
                Réserve totale gardée sur le compte : <span className="text-gray-300">{eur(buffer)}</span> ; seul le surplus est
                réparti.
              </p>
              <p>
                <span className="text-gray-300">Charges fixes</span> : un mois de dépenses récurrentes (loyer, factures, abonnements…)
                {recurring.items.length > 0
                  ? ` — ${recurring.items.map((i) => `${i.label} ${eur(i.monthly)}`).join(" · ")}`
                  : " — aucune dépense récurrente active sur ce compte"}
                . Les règles hebdomadaires et annuelles sont ramenées au mois.
              </p>
              <p>
                <span className="text-gray-300">Autres dépenses</span> : moyenne des 3 derniers mois, hors récurrentes, virements
                et corrections.
              </p>
            </div>
          )}

          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : !account || !plan ? (
            selectedHousehold && <p className="text-gray-300 text-center py-6">Aucun compte</p>
          ) : (
            <>
              <section className={`${card} grid grid-cols-1 sm:grid-cols-3 gap-4`}>
                <div>
                  <p className="text-gray-300 text-sm">Solde du compte</p>
                  <p className="text-white text-lg font-semibold">{eur(account.balance)}</p>
                </div>
                <div>
                  <p className="text-gray-300 text-sm">Disponible à placer</p>
                  <p className="text-white text-lg font-semibold">{eur(plan.fromAccount)}</p>
                </div>
                <div>
                  <p className="text-gray-300 text-sm">Gain annuel estimé</p>
                  <p className={`text-lg font-semibold ${delta > 0 ? "text-green-400" : "text-white"}`}>
                    {signed(delta)} / an
                  </p>
                  <p className="text-xs text-gray-300">
                    {signed(plan.gainBefore)} aujourd'hui → {signed(plan.gainAfter)} conseillé
                  </p>
                </div>
              </section>

              {plan.lines.length === 0 ? (
                <section className={card}>
                  <p className="text-gray-300">
                    Rien à optimiser : aucun livret d'épargne ni crédit renouvelable avec un taux renseigné sur ce compte.
                    Renseignez les taux (et plafonds) dans « Comptes » avec « ✏️ » sur chaque livret.
                  </p>
                </section>
              ) : (
                <section className={`${card} overflow-x-auto`}>
                  <table className="w-full text-sm text-white">
                  <caption className="sr-only">Répartition conseillée par livret</caption>
                    <thead>
                      <tr className="text-gray-300 text-left">
                        <th scope="col" className="py-1 pr-4 font-normal">Livret</th>
                        <th scope="col" className="py-1 pr-4 font-normal text-right">Taux</th>
                        <th scope="col" className="py-1 pr-4 font-normal text-right">Plafond</th>
                        <th scope="col" className="py-1 pr-4 font-normal text-right">Actuel</th>
                        <th scope="col" className="py-1 pr-4 font-normal text-right">Conseillé</th>
                        <th scope="col" className="py-1 font-normal text-right">À faire</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...plan.lines]
                        .sort((a, b) => b.rate - a.rate)
                        .map((l) => {
                          const credit = l.account.kind === "revolving";
                          const none = Math.abs(l.move) < 0.005;
                          return (
                            <tr key={l.account.id} className="border-t border-gray-600">
                              <td className="py-2 pr-4">
                                {l.account.name}
                                <span className="ml-2 text-xs text-gray-300">{KIND[l.account.kind]}</span>
                                {credit && <p className="text-xs text-gray-300">montant dû</p>}
                              </td>
                              <td className="py-2 pr-4 text-right">{l.rate} %</td>
                              <td className="py-2 pr-4 text-right text-gray-300">
                                {credit ? "—" : l.account.ceiling !== null ? eur(l.account.ceiling) : "sans"}
                              </td>
                              <td className="py-2 pr-4 text-right">{eur(l.current)}</td>
                              <td className="py-2 pr-4 text-right">{eur(l.target)}</td>
                              <td
                                className={`py-2 text-right ${
                                  none ? "text-gray-300" : l.move > 0 || credit ? "text-green-400" : "text-orange-300"
                                }`}
                              >
                                {none
                                  ? "—"
                                  : credit
                                    ? `Rembourser ${eur(-l.move)}`
                                    : l.move > 0
                                      ? `Verser ${eur(l.move)}`
                                      : `Retirer ${eur(-l.move)}`}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                  <p className="text-gray-300 text-sm mt-3">
                    Solde conseillé du compte : <span className="text-white">{eur(plan.accountTarget)}</span>
                    {plan.leftover > 0.005 && (
                      <span className="text-gray-300">
                        {" "}
                        (dont {eur(plan.leftover)} qu'aucun livret ne peut absorber : plafonds atteints)
                      </span>
                    )}
                  </p>
                </section>
              )}

              {plan.skipped.length > 0 && (
                <p className="text-gray-300 text-xs mb-2">
                  Non pris en compte : {plan.skipped.map((s) => `${s.name} (${s.kind === "card" ? "carte" : "taux non renseigné"})`).join(", ")}.
                </p>
              )}
              <p className="text-gray-300 text-xs mb-4 max-w-3xl">
                Le conseil répartit l'argent du meilleur taux au moins bon, dans la limite des plafonds, et rembourse un
                crédit renouvelable avant d'épargner quand son taux est supérieur. Indicatif : il ne tient compte ni de la
                fiscalité, ni de la disponibilité des fonds, ni du calcul par quinzaines. Les virements se font dans votre
                banque ; mettez ensuite à jour les valeurs avec « ✏️ Éditer » dans « Comptes ».
              </p>
            </>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Placement;
