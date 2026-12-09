import { useEffect, useState, useId } from "react";
import { usePageTitle } from "../lib/usePageTitle";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import Sidebar from "../components/ui/Sidebar";
import EnvelopeChip from "../components/ui/EnvelopeChip";
import { getCurrentUser, type AuthUser } from "../services/authService";
import { getUserHouseholds, type Household } from "../services/householdService";
import {
  getEnvelopes,
  addEnvelope,
  updateEnvelope,
  deleteEnvelope,
  type Envelope,
} from "../services/envelopesService";

const ICONS = ["🏠", "💡", "🛒", "🍽️", "🎉", "🎮", "🎁", "❤️", "💊", "🚗", "🚌", "✈️", "👶", "🐶", "📚", "👕", "💰", "🛠️", "📱", "🎓", "☕", "🏖️", "📦", "🧾"];
const COLORS = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899", "#64748b", "#a16207"];

// Enveloppes proposées d'un clic pour démarrer
const STARTERS: Omit<Envelope, "id" | "household">[] = [
  { name: "Charges", icon: "🏠", color: "#3b82f6", budget: null },
  { name: "Plaisir", icon: "🎉", color: "#ec4899", budget: null },
  { name: "Santé", icon: "💊", color: "#22c55e", budget: null },
  { name: "Déplacements", icon: "🚌", color: "#f97316", budget: null },
  { name: "Divers", icon: "📦", color: "#64748b", budget: null },
];

type Form = { id: string | null; name: string; icon: string; color: string; budget: string };
const EMPTY_FORM: Form = { id: null, name: "", icon: ICONS[0], color: COLORS[5], budget: "" };

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

function Envelopes() {
  usePageTitle("Enveloppes");
  const uid = useId();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [selectedHousehold, setSelectedHousehold] = useState("");
  const [envelopes, setEnvelopes] = useState<Envelope[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");

  const load = async (householdId: string) => {
    setSelectedHousehold(householdId);
    setForm(null);
    setError("");
    if (!householdId) return setEnvelopes([]);
    setLoading(true);
    try {
      setEnvelopes(await getEnvelopes(householdId));
    } catch (err) {
      console.error("Erreur chargement enveloppes :", err);
    } finally {
      setLoading(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    setError("");
    try {
      await action();
      await load(selectedHousehold);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    }
  };

  const handleSave = () => {
    if (!form || !form.name.trim()) return;
    const e = {
      name: form.name.trim(),
      icon: form.icon.trim() || "📁",
      color: form.color,
      budget: form.budget === "" ? null : Number(form.budget),
    };
    run(() => (form.id ? updateEnvelope(form.id, e) : addEnvelope({ ...e, household: selectedHousehold })));
  };

  const addStarters = () =>
    run(async () => {
      for (const s of STARTERS) {
        if (!envelopes.some((e) => e.name === s.name)) await addEnvelope({ ...s, household: selectedHousehold });
      }
    });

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

  const input = "w-full px-3 py-2 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded";
  const label = "text-gray-300 text-sm block mb-1";

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Finances" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold mb-4">Enveloppes</h1>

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

          {error && <p className="mb-4 text-red-200" role="alert">⚠️ {error}</p>}

          {selectedHousehold && !form && (
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                onClick={() => setForm(EMPTY_FORM)}
                className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
              >
                ➕ Nouvelle enveloppe
              </button>
              {envelopes.length === 0 && !loading && (
                <button onClick={addStarters} className="bg-indigo-600 text-white px-4 py-2 rounded hover:bg-indigo-700">
                  ✨ Ajouter des enveloppes types
                </button>
              )}
            </div>
          )}

          {form && (
            <div className="mb-6 bg-[var(--bg-700)] p-4 rounded-lg">
              <h2 className="text-white font-semibold mb-4">{form.id ? "Modifier l'enveloppe" : "Nouvelle enveloppe"}</h2>

              <div className="mb-4 max-w-sm">
                <label className={label} htmlFor={`${uid}-2`}>Nom <span className="text-red-200">*</span></label>
                <input id={`${uid}-2`}
                  type="text"
                  placeholder="Ex : Plaisir"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={input}
                />
              </div>

              <div className="mb-4">
                <p id={`${uid}-icon`} className={label}>Icône</p>
                <div role="group" aria-labelledby={`${uid}-icon`} className="flex flex-wrap gap-1 mb-2">
                  {ICONS.map((i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setForm({ ...form, icon: i })}
                      aria-label={`Icône ${i}`}
                      aria-pressed={form.icon === i}
                      className={`h-9 w-9 rounded text-lg ${form.icon === i ? "bg-blue-600" : "bg-[var(--bg-900)] border border-[var(--bg-400)] hover:bg-[var(--bg-600)]"}`}
                    >
                      {i}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={8}
                  value={form.icon}
                  onChange={(e) => setForm({ ...form, icon: e.target.value })}
                  aria-label="Icône personnalisée"
                  title="Ou saisissez un autre emoji"
                  className="w-24 px-3 py-1 bg-[var(--bg-900)] border border-[var(--bg-400)] text-white rounded text-center"
                />
              </div>

              <div className="mb-4">
                <p id={`${uid}-color`} className={label}>Couleur</p>
                <div role="group" aria-labelledby={`${uid}-color`} className="flex flex-wrap items-center gap-2">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setForm({ ...form, color: c })}
                      aria-label={`Couleur ${c}`}
                      aria-pressed={form.color === c}
                      style={{ backgroundColor: c }}
                      className={`h-8 w-8 rounded-full border-2 ${form.color === c ? "border-white" : "border-transparent"}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    aria-label="Couleur personnalisée"
                    className="h-8 w-10 bg-transparent"
                  />
                </div>
              </div>

              <div className="mb-4 max-w-sm">
                <label className={label} htmlFor={`${uid}-3`}>Budget mensuel (€) — optionnel</label>
                <input id={`${uid}-3`}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Ex : 300"
                  value={form.budget}
                  onChange={(e) => setForm({ ...form, budget: e.target.value })}
                  className={input}
                />
                <p className="text-xs text-gray-300 mt-1">Suivi dans « Suivi mensuel » : dépensé, prévu et reste à dépenser.</p>
              </div>

              <p className="mb-4 text-sm text-gray-300">
                Aperçu : <EnvelopeChip envelope={{ name: form.name || "Nom", icon: form.icon || "📁", color: form.color }} />
              </p>

              <div className="flex gap-2">
                <button
                  onClick={handleSave}
                  disabled={!form.name.trim()}
                  className="bg-green-700 text-white px-4 py-2 rounded hover:bg-green-800 disabled:opacity-50"
                >
                  ✅ Enregistrer
                </button>
                <button
                  onClick={() => {
                    setForm(null);
                    setError("");
                  }}
                  className="bg-gray-500 text-white px-4 py-2 rounded hover:bg-gray-600"
                >
                  ✖️ Annuler
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div role="status" className="text-center py-10 text-gray-300">Chargement…</div>
          ) : (
            selectedHousehold &&
            (envelopes.length === 0 ? (
              <p className="text-gray-300 text-center py-6">Aucune enveloppe</p>
            ) : (
              <ul className="space-y-3">
                {envelopes.map((e) => (
                  <li key={e.id} className="bg-[var(--bg-700)] rounded-lg p-3 flex items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-3">
                      <EnvelopeChip envelope={e} />
                      <span className="text-xs text-gray-300">
                        {e.budget === null ? "Pas de budget" : `Budget : ${eur(e.budget)} / mois`}
                      </span>
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() =>
                          setForm({
                            id: e.id,
                            name: e.name,
                            icon: e.icon,
                            color: e.color,
                            budget: e.budget === null ? "" : String(e.budget),
                          })
                        }
                        aria-label={`Modifier ${e.name}`}
                        className="p-1 text-blue-300 hover:text-blue-200"
                      >
                        ✏️
                      </button>
                      <button
                        onClick={() =>
                          confirm(`Supprimer l'enveloppe "${e.name}" ? Ses mouvements deviendront « sans enveloppe ».`) &&
                          run(() => deleteEnvelope(e.id))
                        }
                        aria-label={`Supprimer ${e.name}`}
                        className="p-1 text-red-200 hover:text-white"
                      >
                        🗑️
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ))
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Envelopes;
