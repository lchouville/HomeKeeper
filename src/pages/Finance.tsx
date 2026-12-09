import { useEffect, useState, useId } from "react";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import {
  getBankAccounts,
  addBankAccount,
  updateBankAccount,
  setBankPositions,
  deleteBankAccount,
  type BankAccount,
  type Kind,
} from "../services/bankAccountsService";
import { addTransaction, generateRecurring, getTransactions, type Transaction } from "../services/transactionsService";

const eur = (n: number) =>
  n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

// Formulaire d'ajout : parentId null = nouveau compte, sinon nouveau livret de ce compte.
// Pour un crédit renouvelable, `balance` est le montant utilisé (positif), stocké en négatif.
type AddForm = {
  id: string | null; // renseigné = modification d'un compte/livret existant
  parentId: string | null;
  kind: Kind;
  name: string;
  bank: string;
  balance: number;
  rate: string;
  ceiling: string;
};
const EMPTY_FORM: AddForm = { id: null, parentId: null, kind: "checking", name: "", bank: "", balance: 0, rate: "", ceiling: "" };

// Niveau à comparer au plafond : épargne = solde, crédit = montant utilisé
const when = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const KIND_LABEL: Record<Kind, string> = {
  checking: "Compte",
  savings: "Épargne",
  revolving: "Crédit renouvelable",
  card: "Carte",
};

const OVER_MSG: Record<Kind, string> = {
  checking: "",
  savings: "Plafond dépassé",
  revolving: "Montant autorisé dépassé",
  card: "Découvert autorisé dépassé",
};

// crédit : niveau = montant dû (solde négatif) ; épargne : solde ; carte : découvert utilisé (solde négatif)
const level = (a: BankAccount) => (a.kind === "revolving" || a.kind === "card" ? -a.balance : a.balance);
// carte sans découvert renseigné = découvert autorisé de 0 ; le compte courant n'a ni plafond ni découvert
const isOver = (a: BankAccount) =>
  a.kind === "checking" ? false : a.kind === "card" ? level(a) > (a.ceiling ?? 0) : a.ceiling !== null && level(a) > a.ceiling;

const details = (a: BankAccount): string[] => {
  const out: string[] = [];
  if (a.kind === "card") {
    if (a.ceiling !== null) out.push(`Découvert autorisé ${eur(a.ceiling)} · disponible ${eur(a.balance + a.ceiling)}`);
    if (a.interestRate !== null) {
      const used = Math.max(level(a), 0);
      out.push(used > 0 ? `${a.interestRate} % · ≈ ${eur((used * a.interestRate) / 100)} d'agios / an` : `Taux du découvert : ${a.interestRate} %`);
    }
  } else if (a.kind === "revolving") {
    if (a.ceiling !== null) out.push(`Utilisé ${eur(level(a))} / ${eur(a.ceiling)} · disponible ${eur(a.ceiling - level(a))}`);
    if (a.interestRate !== null) out.push(`${a.interestRate} % · ≈ ${eur((Math.max(level(a), 0) * a.interestRate) / 100)} d'intérêts / an`);
  } else {
    if (a.ceiling !== null) out.push(`Plafond ${eur(a.ceiling)} · ${Math.round((level(a) / a.ceiling) * 100)} % atteint`);
    if (a.interestRate !== null) out.push(`${a.interestRate} % · ≈ ${eur((Math.max(level(a), 0) * a.interestRate) / 100)} d'intérêts / an`);
  }
  return out;
};

function Finance() {
  usePageTitle("Comptes bancaires");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [planned, setPlanned] = useState<Transaction[]>([]); // opérations à venir, pas encore validées
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<AddForm | null>(null);
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);

  // le formulaire est en haut de page : on y amène l'écran à l'ouverture (ajout ou modification)
  const formKey = form ? `${form.id ?? "new"}-${form.parentId ?? "root"}` : "";
  useEffect(() => {
    if (formKey) document.getElementById("account-form")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [formKey]);

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    if (!householdId) return setAccounts([]);
    setLoading(true);
    try {
      await generateRecurring(householdId); // génère les échéances et valide celles échues avant de lire les soldes
      const [acc, tx] = await Promise.all([getBankAccounts(householdId), getTransactions(householdId)]);
      setAccounts(acc);
      setPlanned(tx.filter((t) => t.status === "planned"));
    } catch (err) {
      console.error("Erreur chargement comptes :", err);
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async () => {
    if (!form || !form.name.trim()) return;
    try {
      const kind: Kind = form.parentId ? form.kind : "checking";
      const common = {
        kind,
        name: form.name.trim(),
        bank: form.bank.trim(),
        interestRate: form.rate === "" ? null : Number(form.rate),
        ceiling: form.ceiling === "" ? null : Number(form.ceiling),
      };
      if (form.id) {
        await updateBankAccount(form.id, common);
      } else {
        const siblings = accounts.filter((x) => x.parentId === form.parentId);
        await addBankAccount({
          ...common,
          household: selectedHousehold,
          parentId: form.parentId,
          // le solde d'un compte vient de ses mouvements : pas de valeur de départ saisie
          balance: !form.parentId ? 0 : kind === "revolving" ? -form.balance : form.balance,
          position: siblings.length ? Math.max(...siblings.map((x) => x.position)) + 1 : 0,
        });
      }
      setForm(null);
      await load(selectedHousehold);
    } catch (err) {
      console.error("Erreur ajout compte :", err);
    }
  };

  // Édition d'une valeur de livret/carte : on enregistre un mouvement "Correction de solde"
  // du mois en cours (écart entre l'ancienne et la nouvelle valeur) plutôt que d'écraser le solde.
  const saveEdit = async (a: BankAccount) => {
    if (!editing) return;
    const input = Number(editing.value);
    if (editing.value === "" || Number.isNaN(input)) return;
    const newBalance = a.kind === "revolving" ? -input : input;
    const delta = Math.round((newBalance - a.balance) * 100) / 100;
    setEditing(null);
    if (delta === 0) return;
    try {
      await addTransaction({
        household: a.household,
        accountId: a.id,
        label: "Correction de solde",
        amount: delta,
        date: new Date().toISOString().split("T")[0],
        status: "done",
        correction: true,
      });
      await load(selectedHousehold);
    } catch (err) {
      console.error("Erreur correction :", err);
    }
  };

  const openEdit = (a: BankAccount) =>
    setForm({
      id: a.id,
      parentId: a.parentId,
      kind: a.kind,
      name: a.name,
      bank: a.bank,
      balance: 0,
      rate: a.interestRate === null ? "" : String(a.interestRate),
      ceiling: a.ceiling === null ? "" : String(a.ceiling),
    });

  // monte/descend parmi les frères (comptes entre eux, livrets d'un même compte)
  const move = async (a: BankAccount, dir: -1 | 1) => {
    const ids = accounts.filter((x) => x.parentId === a.parentId).map((x) => x.id);
    const i = ids.indexOf(a.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await setBankPositions(ids);
      await load(selectedHousehold);
    } catch (err) {
      console.error("Erreur ordre :", err);
    }
  };

  const moveButtons = (a: BankAccount) => {
    const ids = accounts.filter((x) => x.parentId === a.parentId).map((x) => x.id);
    const i = ids.indexOf(a.id);
    const btn = "px-2 py-1 rounded text-sm bg-[var(--bg-900)] border border-[var(--bg-400)] text-white disabled:opacity-30";
    return (
      <span className="flex gap-1">
        <button onClick={() => move(a, -1)} disabled={i <= 0} aria-label={`Monter ${a.name}`} className={btn}>
          ▲
        </button>
        <button onClick={() => move(a, 1)} disabled={i >= ids.length - 1} aria-label={`Descendre ${a.name}`} className={btn}>
          ▼
        </button>
      </span>
    );
  };

  const info = (a: BankAccount) => (
    <>
      {details(a).map((d) => (
        <p key={d} className={`text-xs ${isOver(a) ? "text-red-200" : "text-gray-300"}`}>
          {d}
        </p>
      ))}
      {isOver(a) && <p className="text-xs text-red-200">⚠️ {OVER_MSG[a.kind]}</p>}
    </>
  );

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
  // compte + ses livrets (crédits déduits)
  // dernière modification du compte ou de l'un de ses livrets
  const lastUpdate = (accs: BankAccount[]) => accs.map((a) => a.updatedAt).sort().at(-1) ?? "";
  const accountUpdate = (acc: BankAccount) =>
    lastUpdate([acc, ...accounts.filter((x) => x.parentId === acc.id)]);
  // prévisionnel = solde + opérations à venir non validées (payées / reçues)
  const plannedFor = (ids: string[]) => planned.filter((t) => ids.includes(t.accountId)).reduce((s, t) => s + t.amount, 0);
  const forecastTotal = total + plannedFor(accounts.map((a) => a.id));
  const accountForecast = (acc: BankAccount) =>
    accountTotal(acc) + plannedFor([acc.id, ...accounts.filter((x) => x.parentId === acc.id).map((x) => x.id)]);
  // Carte : première date où le solde prévisionnel passe sous le découvert autorisé
  // (opérations à venir rejouées dans l'ordre ; à date égale, les revenus d'abord pour éviter les fausses alertes).
  // Hors alerte déjà active : si la carte est déjà sous la limite, isOver() le signale.
  const overdraftRisk = (acc: BankAccount) => {
    if (acc.kind !== "card" || isOver(acc)) return null;
    const limit = acc.ceiling ?? 0;
    let run = acc.balance;
    const ops = planned
      .filter((t) => t.accountId === acc.id)
      .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
    for (const t of ops) {
      run += t.amount;
      if (run < -limit) return { date: t.date, balance: run, limit };
    }
    return null;
  };

  const riskNote = (acc: BankAccount) => {
    const r = overdraftRisk(acc);
    return (
      r && (
        <p className="text-xs text-orange-300">
          ⚠️ Prévisionnel : sous le découvert autorisé dès le {new Date(r.date).toLocaleDateString("fr-FR")} ({eur(r.balance)}
          {" "}pour {eur(-r.limit)} autorisés)
        </p>
      )
    );
  };

  const accountTotal = (acc: BankAccount) =>
    acc.balance + accounts.filter((x) => x.parentId === acc.id).reduce((s, l) => s + l.balance, 0);

  // Valeur d'un livret/carte + bouton Éditer. Crédit renouvelable : on saisit le montant utilisé.
  // (fonction de rendu, pas un composant : sinon l'input perdrait le focus à chaque frappe)
  const valueCell = (a: BankAccount) =>
    editing?.id === a.id ? (
      <span className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          step="0.01"
          autoFocus
          value={editing.value}
          onChange={(e) => setEditing({ id: a.id, value: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && saveEdit(a)}
          aria-label={a.kind === "revolving" ? `Montant utilisé ${a.name}` : `Valeur ${a.name}`}
          className="w-28 px-2 py-1 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded text-right"
        />
        <button onClick={() => saveEdit(a)} className="bg-green-700 text-white px-2 py-1 rounded text-sm hover:bg-green-800">
          ✔ Enregistrer
        </button>
        <button onClick={() => setEditing(null)} className="bg-gray-500 text-white px-2 py-1 rounded text-sm hover:bg-gray-600">
          ✖
        </button>
      </span>
    ) : (
      <span className="flex items-center gap-2">
        <span className="text-white">{eur(a.balance)}</span>
        <button
          onClick={() => setEditing({ id: a.id, value: String((a.kind === "revolving" ? -a.balance : a.balance) + 0) })}
          title="Corriger la valeur : enregistre une correction dans le mois en cours"
          className="bg-blue-600 text-white px-2 py-1 rounded text-sm hover:bg-blue-700"
        >
          ✏️ Éditer
        </button>
      </span>
    );

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Comptes bancaires</h1>

          <div className="mb-4">
            <label className="text-white block mb-2" htmlFor={`${uid}-1`}>Sélectionnez un foyer :</label>
            <select id={`${uid}-1`}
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
            <div className="mb-4 bg-[var(--bg-700)] p-4 rounded-lg">
              <div className="flex items-center justify-between">
                <span className="text-gray-300">Total net du foyer (comptes + livrets − crédits)</span>
                <span className="text-white text-xl font-semibold">{eur(total)}</span>
              </div>
              {accounts.length > 0 && (
                <p className="text-gray-300 text-xs mt-1">Dernière mise à jour : {when(lastUpdate(accounts))}</p>
              )}
              <div className="flex items-center justify-between mt-2">
                <span className="text-gray-300 text-sm">
                  Prévisionnel <span className="text-xs text-gray-300">({planned.length} opération(s) à venir non validée(s))</span>
                </span>
                <span className="text-blue-300 font-semibold">{eur(forecastTotal)}</span>
              </div>
              {roots.length > 1 && (
                <ul className="mt-3 pt-3 border-t border-gray-600 space-y-1">
                  {roots.map((acc) => (
                    <li key={acc.id} className="flex items-center justify-between text-sm">
                      <span className="text-gray-300">
                        {acc.name}
                        {accounts.some((x) => x.parentId === acc.id && overdraftRisk(x)) && (
                          <span title="Le prévisionnel d'une carte passe sous son découvert autorisé" className="ml-1">
                            ⚠️
                          </span>
                        )}
                        <span className="ml-2 text-xs text-gray-300">{when(accountUpdate(acc))}</span>
                      </span>
                      <span className="text-white">
                        {eur(accountTotal(acc))}
                        <span className="ml-2 text-xs text-blue-300" title="Prévisionnel">→ {eur(accountForecast(acc))}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {selectedHousehold && !form && (
            <div className="mb-4 flex gap-2">
              <button
                onClick={() => setForm(EMPTY_FORM)}
                className="bg-blue-600 text-white px-4 py-2 rounded w-fit hover:bg-blue-700"
              >
                ➕ Ajouter un compte
              </button>
            </div>
          )}

          {form && (
            <div id="account-form" className="mb-6 bg-[var(--bg-700)] p-4 rounded-lg">
              <h2 className="text-white font-semibold mb-4">
                {form.id
                  ? `Modifier — ${form.parentId ? "livret / carte" : "compte"}`
                  : form.parentId
                    ? `Nouveau livret — ${accounts.find((a) => a.id === form.parentId)?.name}`
                    : "Nouveau compte"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                {form.parentId && (
                  <div>
                    <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-2`}>Type</label>
                    <select id={`${uid}-2`}
                      value={form.kind}
                      onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })}
                      disabled={form.id !== null && form.kind === "revolving"}
                      className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded disabled:opacity-50"
                    >
                      {/* en modification, on ne passe pas de/vers crédit renouvelable : son solde est négatif (dû) */}
                      {(form.id === null || form.kind !== "revolving") && (
                        <>
                          <option value="savings">Livret d'épargne</option>
                          <option value="card">Carte (Visa, carte restau…)</option>
                        </>
                      )}
                      {(form.id === null || form.kind === "revolving") && (
                        <option value="revolving">Crédit renouvelable</option>
                      )}
                    </select>
                  </div>
                )}
                <div>
                  <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-3`}>
                    Nom <span className="text-red-200">*</span>
                  </label>
                  <input id={`${uid}-3`}
                    type="text"
                    placeholder={form.parentId ? "Ex : Livret A" : "Ex : Compte joint"}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                  />
                </div>
                {!form.parentId && (
                  <div>
                    <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-4`}>Banque</label>
                    <input id={`${uid}-4`}
                      type="text"
                      value={form.bank}
                      onChange={(e) => setForm({ ...form, bank: e.target.value })}
                      className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                    />
                  </div>
                )}
                {form.parentId && !form.id && (
                  <div>
                    <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-5`}>
                      {form.kind === "revolving" ? "Montant utilisé (€)" : "Valeur (€)"}
                    </label>
                    <input id={`${uid}-5`}
                      type="number"
                      step="0.01"
                      value={form.balance}
                      onChange={(e) => setForm({ ...form, balance: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                    />
                  </div>
                )}
              </div>
              {form.parentId && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                  <div>
                    <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-6`}>
                      {form.kind === "revolving"
                        ? "Taux du crédit (% / an)"
                        : form.kind === "card"
                          ? "Taux du découvert (% / an)"
                          : "Taux d'intérêt (% / an)"}
                    </label>
                    <input id={`${uid}-6`}
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.rate}
                      onChange={(e) => setForm({ ...form, rate: e.target.value })}
                      className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                    />
                  </div>
                  <div>
                    <label className="text-gray-300 text-sm block mb-1" htmlFor={`${uid}-7`}>
                      {form.kind === "revolving"
                        ? "Montant autorisé (€)"
                        : form.kind === "card"
                          ? "Découvert autorisé (€)"
                          : "Plafond (€)"}
                    </label>
                    <input id={`${uid}-7`}
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.ceiling}
                      onChange={(e) => setForm({ ...form, ceiling: e.target.value })}
                      className="w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded"
                    />
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleAdd}
                  disabled={!form.name.trim()}
                  className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-50"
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
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : roots.length === 0 ? (
            <div className="text-center py-6 text-gray-300">Aucun compte</div>
          ) : (
            <div className="space-y-4">
              {roots.map((acc) => {
                const livrets = accounts.filter((x) => x.parentId === acc.id);
                const sum = accountTotal(acc);
                return (
                  <div key={acc.id} className="bg-[var(--bg-700)] rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-white font-medium">{acc.name}</p>
                        {acc.bank && <p className="text-gray-300 text-xs">{acc.bank}</p>}
                        <p className="text-gray-300 text-xs">Le solde suit les mouvements du compte</p>
                      </div>
                      <span className="text-white font-medium">{eur(acc.balance)}</span>
                    </div>

                    {livrets.length > 0 && (
                      <ul className="mt-3 ml-2 sm:ml-4 border-l border-gray-600 pl-3 sm:pl-4 space-y-3">
                        {livrets.map((l) => (
                          <li key={l.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <span>
                              <span className="text-gray-300">{l.name}</span>
                              <span className="ml-2 text-xs text-gray-300">
                                {KIND_LABEL[l.kind]}
                              </span>
                              {info(l)}
                              {riskNote(l)}
                            </span>
                            <span className="flex flex-wrap items-center gap-2">
                              {valueCell(l)}
                              {moveButtons(l)}
                              <button
                                onClick={() => openEdit(l)}
                                aria-label={`Modifier ${l.name}`}
                                title="Modifier le nom, le type, le taux, le plafond"
                                className="p-1 text-blue-300 hover:text-blue-200"
                              >
                                ✏️
                              </button>
                              <button
                                onClick={() => handleDelete(l)}
                                aria-label={`Supprimer ${l.name}`}
                                className="p-1 text-red-200 hover:text-white"
                              >
                                🗑️
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-300 text-sm">Total : {eur(sum)}</span>
                      <div className="flex flex-wrap items-center gap-2">
                        {moveButtons(acc)}
                        <button
                          onClick={() => openEdit(acc)}
                          className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700"
                        >
                          ✏️ Modifier
                        </button>
                        <button
                          onClick={() => setForm({ ...EMPTY_FORM, parentId: acc.id, kind: "savings" })}
                          className="bg-indigo-600 text-white px-3 py-1 rounded text-sm hover:bg-indigo-700"
                        >
                          ➕ Livret
                        </button>
                        <button
                          onClick={() => handleDelete(acc)}
                          className="bg-red-700 text-white px-3 py-1 rounded text-sm hover:bg-red-800"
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
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Finance;
