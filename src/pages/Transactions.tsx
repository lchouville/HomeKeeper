import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import { getBankAccounts, type BankAccount } from "../services/bankAccountsService";
import {
  generateRecurring,
  getTransactions,
  addTransaction,
  validateTransaction,
  deleteTransaction,
  getRecurring,
  addRecurring,
  deleteRecurring,
  type Transaction,
  type Recurring,
  type Frequency,
} from "../services/transactionsService";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const day = (d: string) => new Date(d).toLocaleDateString("fr-FR");
const today = () => new Date().toISOString().split("T")[0];

const FREQ: Record<Frequency, string> = { weekly: "Chaque semaine", monthly: "Chaque mois", yearly: "Chaque année" };

type Tab = "history" | "upcoming" | "recurring";
type Mode = "done" | "planned" | "recurring";

type Form = {
  mode: Mode;
  income: boolean;
  label: string;
  amount: number; // toujours positif, le signe vient de `income`
  accountId: string;
  date: string;
  frequency: Frequency;
  endDate: string;
};

const emptyForm = (accountId: string): Form => ({
  mode: "planned",
  income: false,
  label: "",
  amount: 0,
  accountId,
  date: today(),
  frequency: "monthly",
  endDate: "",
});

function Transactions() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("upcoming");
  const [form, setForm] = useState<Form | null>(null);

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "?";

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    if (!householdId) return;
    setLoading(true);
    try {
      await generateRecurring(householdId);
      const [acc, tx, rec] = await Promise.all([
        getBankAccounts(householdId),
        getTransactions(householdId),
        getRecurring(householdId),
      ]);
      setAccounts(acc);
      setTransactions(tx);
      setRecurring(rec);
    } catch (err) {
      console.error("Erreur chargement mouvements :", err);
    } finally {
      setLoading(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
      await load(selectedHousehold);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSave = () => {
    if (!form || !form.label.trim() || !form.amount || !form.accountId) return;
    const amount = form.income ? form.amount : -form.amount;
    const base = { household: selectedHousehold, accountId: form.accountId, label: form.label.trim(), amount };
    run(async () => {
      if (form.mode === "recurring") {
        await addRecurring({ ...base, frequency: form.frequency, nextDate: form.date, endDate: form.endDate || null });
      } else {
        await addTransaction({ ...base, date: form.date, status: form.mode });
      }
      setForm(null);
    });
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

  const history = transactions.filter((t) => t.status === "done");
  const upcoming = transactions.filter((t) => t.status === "planned").sort((a, b) => a.date.localeCompare(b.date));
  const upcomingTotal = upcoming.reduce((s, t) => s + t.amount, 0);

  const amountCell = (n: number) => (
    <span className={n < 0 ? "text-red-400" : "text-green-400"}>{eur(n)}</span>
  );

  const input = "w-full px-3 py-2 bg-[var(--bg-500)] text-white rounded";
  const label = "text-gray-400 text-sm block mb-1";

  const row = (t: Transaction, actions: React.ReactNode) => (
    <div key={t.id} className="bg-[var(--bg-700)] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="text-white font-medium">
          {t.label} {t.recurringId && <span title="Récurrent">🔁</span>}
        </p>
        <p className="text-gray-500 text-xs">{day(t.date)} · {accountName(t.accountId)}</p>
      </div>
      <div className="flex items-center gap-3">
        {amountCell(t.amount)}
        {actions}
      </div>
    </div>
  );

  const delBtn = (t: Transaction) => (
    <button
      onClick={() => confirm(`Supprimer "${t.label}" ?`) && run(() => deleteTransaction(t.id))}
      aria-label={`Supprimer ${t.label}`}
      className="text-red-400 hover:text-red-500"
    >
      🗑️
    </button>
  );

  return (
    <div className="h-screen flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <main className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <div className="flex flex-1 flex-col bg-[var(--bg-200)] p-4 md:p-6 overflow-auto">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-white text-xl font-semibold">Mouvements</h1>
            <Link to="/finance" className="text-blue-400 hover:underline">← Comptes</Link>
          </div>

          <div className="mb-4">
            <label className="text-white block mb-2">Sélectionnez un foyer :</label>
            <select
              className="rounded bg-[var(--bg-700)] text-white p-2 w-full max-w-xs"
              value={selectedHousehold}
              onChange={(e) => load(e.target.value)}
            >
              <option value="">— Choisir un foyer —</option>
              {households.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          </div>

          {selectedHousehold && accounts.length === 0 && !loading && (
            <p className="text-gray-400 mb-4">Créez d'abord un compte dans « Comptes ».</p>
          )}

          {selectedHousehold && accounts.length > 0 && !form && (
            <button
              onClick={() => setForm(emptyForm(accounts[0].id))}
              className="mb-4 bg-blue-500 text-white px-4 py-2 rounded w-fit hover:bg-blue-600"
            >
              ➕ Ajouter
            </button>
          )}

          {form && (
            <div className="mb-6 bg-[var(--bg-700)] p-4 rounded-lg">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className={label}>Type</label>
                  <select
                    value={form.mode}
                    onChange={(e) => setForm({ ...form, mode: e.target.value as Mode })}
                    className={input}
                  >
                    <option value="planned">Prévu (anniversaire, sortie…)</option>
                    <option value="recurring">Récurrent (loyer, facture, abonnement)</option>
                    <option value="done">Déjà effectué</option>
                  </select>
                </div>
                <div>
                  <label className={label}>Sens</label>
                  <select
                    value={form.income ? "in" : "out"}
                    onChange={(e) => setForm({ ...form, income: e.target.value === "in" })}
                    className={input}
                  >
                    <option value="out">Dépense</option>
                    <option value="in">Revenu</option>
                  </select>
                </div>
                <div>
                  <label className={label}>Compte / livret</label>
                  <select
                    value={form.accountId}
                    onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                    className={input}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.parentId ? `↳ ${a.name} (${accountName(a.parentId)})` : a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label}>Libellé <span className="text-red-400">*</span></label>
                  <input
                    type="text"
                    placeholder="Ex : Loyer, Anniversaire Léa"
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                    className={input}
                  />
                </div>
                <div>
                  <label className={label}>Montant (€)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                    className={input}
                  />
                </div>
                <div>
                  <label className={label}>{form.mode === "recurring" ? "Première échéance" : "Date"}</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className={input}
                  />
                </div>
                {form.mode === "recurring" && (
                  <>
                    <div>
                      <label className={label}>Fréquence</label>
                      <select
                        value={form.frequency}
                        onChange={(e) => setForm({ ...form, frequency: e.target.value as Frequency })}
                        className={input}
                      >
                        {Object.entries(FREQ).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={label}>Fin (optionnel)</label>
                      <input
                        type="date"
                        value={form.endDate}
                        onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                        className={input}
                      />
                    </div>
                  </>
                )}
              </div>
              {form.mode !== "planned" && form.date <= today() && (
                <p className="text-yellow-400 text-xs mb-3">
                  ⚠️ Une date passée ou du jour est validée tout de suite et modifie le solde du compte
                  {form.mode === "recurring" ? " (toutes les échéances échues sont rattrapées)" : ""}.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleSave}
                  disabled={!form.label.trim() || !form.amount}
                  className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600 disabled:opacity-50"
                >
                  ✅ Enregistrer
                </button>
                <button onClick={() => setForm(null)} className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600">
                  ✖️ Annuler
                </button>
              </div>
            </div>
          )}

          {selectedHousehold && (
            <div className="flex gap-2 mb-4">
              {([["upcoming", "À venir"], ["history", "Historique"], ["recurring", "Récurrentes"]] as const).map(([k, v]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`px-3 py-1 rounded ${tab === k ? "bg-blue-500 text-white" : "bg-[var(--bg-700)] text-gray-300"}`}
                >
                  {v}
                </button>
              ))}
            </div>
          )}

          {loading ? (
            <div className="text-center py-10 text-gray-400">Chargement…</div>
          ) : (
            <div className="space-y-3">
              {tab === "upcoming" && (
                <>
                  {upcoming.length > 0 && (
                    <p className="text-gray-400 text-sm">Total prévu : {amountCell(upcomingTotal)}</p>
                  )}
                  {upcoming.length === 0 && <p className="text-gray-400 text-center py-6">Rien de prévu</p>}
                  {upcoming.map((t) =>
                    row(
                      t,
                      <>
                        {/* les échéances récurrentes se valident toutes seules à leur date */}
                        {!t.recurringId && (
                          <button
                            onClick={() => run(() => validateTransaction(t.id))}
                            className="bg-green-500 text-white px-2 py-1 rounded text-sm hover:bg-green-600"
                          >
                            ✔ Valider
                          </button>
                        )}
                        {delBtn(t)}
                      </>
                    )
                  )}
                </>
              )}

              {tab === "history" && (
                <>
                  {history.length === 0 && <p className="text-gray-400 text-center py-6">Aucun mouvement</p>}
                  {history.map((t) => row(t, delBtn(t)))}
                </>
              )}

              {tab === "recurring" && (
                <>
                  {recurring.length === 0 && <p className="text-gray-400 text-center py-6">Aucune récurrence</p>}
                  {recurring.map((r) => (
                    <div key={r.id} className="bg-[var(--bg-700)] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-white font-medium">{r.label}</p>
                        <p className="text-gray-500 text-xs">
                          {FREQ[r.frequency]} · prochaine : {day(r.nextDate)}
                          {r.endDate && ` · jusqu'au ${day(r.endDate)}`} · {accountName(r.accountId)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        {amountCell(r.amount)}
                        <button
                          onClick={() =>
                            confirm(`Supprimer "${r.label}" et ses échéances à venir ?`) && run(() => deleteRecurring(r.id))
                          }
                          aria-label={`Supprimer ${r.label}`}
                          className="text-red-400 hover:text-red-500"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default Transactions;
