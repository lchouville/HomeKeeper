import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import {
  getBankAccounts,
  addBankAccount,
  updateBankBalance,
  deleteBankAccount,
  type BankAccount,
} from "../services/bankAccountsService";

const eur = (n: number) =>
  n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

// Formulaire d'ajout : parentId null = nouveau compte, sinon nouveau livret de ce compte
type AddForm = { parentId: string | null; name: string; bank: string; balance: number };
const EMPTY_FORM: AddForm = { parentId: null, name: "", bank: "", balance: 0 };

function Finance() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<AddForm | null>(null);

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    if (!householdId) return setAccounts([]);
    setLoading(true);
    try {
      setAccounts(await getBankAccounts(householdId));
    } catch (err) {
      console.error("Erreur chargement comptes :", err);
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async () => {
    if (!form || !form.name.trim()) return;
    try {
      await addBankAccount({
        household: selectedHousehold,
        parentId: form.parentId,
        name: form.name.trim(),
        bank: form.bank.trim(),
        balance: form.balance,
      });
      setForm(null);
      await load(selectedHousehold);
    } catch (err) {
      console.error("Erreur ajout compte :", err);
    }
  };

  const handleBalance = async (a: BankAccount, balance: number) => {
    if (Number.isNaN(balance) || balance === a.balance) return;
    try {
      await updateBankBalance(a.id, balance);
      await load(selectedHousehold);
    } catch (err) {
      console.error("Erreur solde :", err);
    }
  };

  const handleDelete = async (a: BankAccount) => {
    const livrets = accounts.filter((x) => x.parentId === a.id).length;
    const extra = livrets ? ` et ses ${livrets} livret(s)` : "";
    if (!confirm(`Supprimer "${a.name}"${extra} ?`)) return;
    try {
      await deleteBankAccount(a.id);
      await load(selectedHousehold);
    } catch (err) {
      console.error("Erreur suppression :", err);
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
  const total = accounts.reduce((s, a) => s + a.balance, 0);

  const BalanceInput = ({ a }: { a: BankAccount }) => (
    <input
      type="number"
      step="0.01"
      defaultValue={a.balance}
      key={a.balance}
      onBlur={(e) => handleBalance(a, e.target.valueAsNumber)}
      className="w-32 px-2 py-1 bg-[var(--bg-500)] text-white rounded text-right"
    />
  );

  return (
    <div className="h-screen flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <main className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <div className="flex flex-1 flex-col bg-[var(--bg-200)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Comptes bancaires</h1>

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

          {selectedHousehold && (
            <div className="mb-4 bg-[var(--bg-700)] p-4 rounded-lg flex items-center justify-between">
              <span className="text-gray-400">Total du foyer (comptes + livrets)</span>
              <span className="text-white text-xl font-semibold">{eur(total)}</span>
            </div>
          )}

          {selectedHousehold && !form && (
            <div className="mb-4 flex gap-2">
              <button
                onClick={() => setForm(EMPTY_FORM)}
                className="bg-blue-500 text-white px-4 py-2 rounded w-fit hover:bg-blue-600"
              >
                ➕ Ajouter un compte
              </button>
              <Link
                to="/finance/transactions"
                className="bg-[var(--bg-700)] text-white px-4 py-2 rounded hover:bg-[var(--bg-600)]"
              >
                Mouvements →
              </Link>
            </div>
          )}

          {form && (
            <div className="mb-6 bg-[var(--bg-700)] p-4 rounded-lg">
              <h2 className="text-white font-semibold mb-4">
                {form.parentId
                  ? `Nouveau livret — ${accounts.find((a) => a.id === form.parentId)?.name}`
                  : "Nouveau compte"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="text-gray-400 text-sm block mb-1">
                    Nom <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder={form.parentId ? "Ex : Livret A" : "Ex : Compte joint"}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 bg-[var(--bg-500)] text-white rounded"
                  />
                </div>
                {!form.parentId && (
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Banque</label>
                    <input
                      type="text"
                      value={form.bank}
                      onChange={(e) => setForm({ ...form, bank: e.target.value })}
                      className="w-full px-3 py-2 bg-[var(--bg-500)] text-white rounded"
                    />
                  </div>
                )}
                <div>
                  <label className="text-gray-400 text-sm block mb-1">Solde (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.balance}
                    onChange={(e) => setForm({ ...form, balance: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[var(--bg-500)] text-white rounded"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleAdd}
                  disabled={!form.name.trim()}
                  className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600 disabled:opacity-50"
                >
                  ✅ Enregistrer
                </button>
                <button
                  onClick={() => setForm(null)}
                  className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600"
                >
                  ✖️ Annuler
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="text-center py-10 text-gray-400">Chargement…</div>
          ) : roots.length === 0 ? (
            <div className="text-center py-6 text-gray-400">Aucun compte</div>
          ) : (
            <div className="space-y-4">
              {roots.map((acc) => {
                const livrets = accounts.filter((x) => x.parentId === acc.id);
                const sum = acc.balance + livrets.reduce((s, l) => s + l.balance, 0);
                return (
                  <div key={acc.id} className="bg-[var(--bg-700)] rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-white font-medium">{acc.name}</p>
                        {acc.bank && <p className="text-gray-500 text-xs">{acc.bank}</p>}
                      </div>
                      <BalanceInput a={acc} />
                    </div>

                    {livrets.length > 0 && (
                      <ul className="mt-3 ml-4 border-l border-gray-600 pl-4 space-y-2">
                        {livrets.map((l) => (
                          <li key={l.id} className="flex items-center justify-between gap-2">
                            <span className="text-gray-300">{l.name}</span>
                            <span className="flex items-center gap-2">
                              <BalanceInput a={l} />
                              <button
                                onClick={() => handleDelete(l)}
                                aria-label={`Supprimer ${l.name}`}
                                className="text-red-400 hover:text-red-500"
                              >
                                🗑️
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-400 text-sm">Total : {eur(sum)}</span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setForm({ ...EMPTY_FORM, parentId: acc.id })}
                          className="bg-indigo-500 text-white px-3 py-1 rounded text-sm hover:bg-indigo-600"
                        >
                          ➕ Livret
                        </button>
                        <button
                          onClick={() => handleDelete(acc)}
                          className="bg-red-500 text-white px-3 py-1 rounded text-sm hover:bg-red-600"
                        >
                          🗑️ Supprimer
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default Finance;
