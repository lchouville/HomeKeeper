// src/services/envelopesService.ts
import { supabase } from "../lib/supabase";

// Enveloppe virtuelle : catégorie créée par l'utilisateur pour classer les mouvements
export type Envelope = {
  id: string;
  household: string;
  name: string;
  icon: string; // emoji
  color: string; // #rrggbb
  budget: number | null; // budget mensuel ; null = pas de budget
};

type Row = Omit<Envelope, "budget"> & { budget: number | string | null };

const toEnvelope = (r: Row): Envelope => ({ ...r, budget: r.budget === null ? null : Number(r.budget) });

export async function getEnvelopes(householdId: string): Promise<Envelope[]> {
  const { data, error } = await supabase
    .from("envelopes")
    .select("id, household, name, icon, color, budget")
    .eq("household", householdId)
    .order("created_at");

  if (error) {
    console.error("Erreur récupération enveloppes:", error);
    throw new Error("Impossible de récupérer les enveloppes");
  }
  return (data ?? []).map(toEnvelope);
}

export async function addEnvelope(e: Omit<Envelope, "id">): Promise<void> {
  const { error } = await supabase.from("envelopes").insert(e);
  if (error) {
    console.error("Erreur ajout enveloppe:", error);
    // 23505 = nom déjà pris dans ce foyer
    throw new Error(error.code === "23505" ? "Une enveloppe porte déjà ce nom" : "Impossible d'ajouter l'enveloppe");
  }
}

export async function updateEnvelope(id: string, e: Pick<Envelope, "name" | "icon" | "color" | "budget">): Promise<void> {
  const { error } = await supabase.from("envelopes").update(e).eq("id", id);
  if (error) {
    console.error("Erreur modification enveloppe:", error);
    throw new Error(error.code === "23505" ? "Une enveloppe porte déjà ce nom" : "Impossible de modifier l'enveloppe");
  }
}

// Les mouvements rattachés passent « sans enveloppe » (clé étrangère on delete set null)
export async function deleteEnvelope(id: string): Promise<void> {
  const { error } = await supabase.from("envelopes").delete().eq("id", id);
  if (error) {
    console.error("Erreur suppression enveloppe:", error);
    throw new Error("Impossible de supprimer l'enveloppe");
  }
}
