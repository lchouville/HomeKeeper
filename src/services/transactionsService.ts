// src/services/transactionsService.ts
import { supabase } from "../lib/supabase";

// amount signé : < 0 dépense, > 0 revenu
export type Transaction = {
  id: string;
  household: string;
  accountId: string;
  recurringId: string | null;
  label: string;
  amount: number; // pour un salaire : le net, ce qui arrive sur le compte
  gross: number | null; // salaire : montant brut
  envelopeId: string | null; // enveloppe (catégorie) ; null = sans enveloppe
  date: string; // YYYY-MM-DD
  status: "done" | "planned";
  correction: boolean; // ajustement de solde, exclu des revenus/dépenses des graphiques
  transferId: string | null; // virement : les deux mouvements (débit/crédit) partagent cet id ; exclus des revenus/dépenses
};

// Mouvement « interne » : ni revenu ni dépense (correction de solde ou virement entre comptes du foyer)
export const isInternal = (t: Pick<Transaction, "correction" | "transferId">) => t.correction || t.transferId !== null;

export type Frequency = "weekly" | "monthly" | "yearly";

export type Recurring = {
  id: string;
  household: string;
  accountId: string;
  label: string;
  amount: number; // pour un salaire : le net
  gross: number | null;
  envelopeId: string | null;
  frequency: Frequency;
  nextDate: string;
  endDate: string | null;
};

const fail = (msg: string, error: unknown): never => {
  console.error(msg, error);
  throw new Error(msg);
};

type TxRow = {
  id: string; household: string; account_id: string; recurring_id: string | null;
  label: string; amount: number | string; gross: number | string | null; envelope_id: string | null; date: string; status: "done" | "planned"; correction: boolean; transfer_id: string | null;
};
type RecRow = {
  id: string; household: string; account_id: string; label: string; amount: number | string;
  gross: number | string | null; envelope_id: string | null; frequency: Frequency; next_date: string; end_date: string | null;
};

const toTransaction = (r: TxRow): Transaction => ({
  id: r.id,
  household: r.household,
  accountId: r.account_id,
  recurringId: r.recurring_id,
  label: r.label,
  amount: Number(r.amount),
  gross: r.gross === null ? null : Number(r.gross),
  envelopeId: r.envelope_id,
  date: r.date,
  status: r.status,
  correction: r.correction,
  transferId: r.transfer_id,
});

const toRecurring = (r: RecRow): Recurring => ({
  id: r.id,
  household: r.household,
  accountId: r.account_id,
  label: r.label,
  amount: Number(r.amount),
  gross: r.gross === null ? null : Number(r.gross),
  envelopeId: r.envelope_id,
  frequency: r.frequency,
  nextDate: r.next_date,
  endDate: r.end_date,
});

// À appeler avant de lire : génère les échéances à venir et valide celles échues
export async function generateRecurring(householdId: string): Promise<void> {
  const { error } = await supabase.rpc("generate_recurring", { p_household: householdId });
  if (error) fail("Impossible de générer les récurrences", error);
}

export async function getTransactions(householdId: string): Promise<Transaction[]> {
  const { data, error } = await supabase
    .from("bank_transactions")
    .select("*")
    .eq("household", householdId)
    .order("date", { ascending: false });
  if (error) fail("Impossible de récupérer les mouvements", error);
  return (data ?? []).map(toTransaction);
}

export async function addTransaction(
  t: Omit<Transaction, "id" | "recurringId" | "correction" | "gross" | "envelopeId" | "transferId"> & {
    correction?: boolean;
    gross?: number | null;
    envelopeId?: string | null;
  }
): Promise<void> {
  const { error } = await supabase.from("bank_transactions").insert({
    household: t.household,
    account_id: t.accountId,
    label: t.label,
    amount: t.amount,
    gross: t.gross ?? null,
    envelope_id: t.envelopeId ?? null,
    date: t.date,
    status: t.status,
    correction: t.correction ?? false,
  });
  if (error) fail("Impossible d'ajouter le mouvement", error);
}

// Virement entre deux comptes/livrets du foyer : débit sur `fromId`, crédit sur `toId`, insérés ensemble
// (une seule requête = atomique). status « done » met les soldes à jour tout de suite (trigger).
export async function addTransfer(t: {
  household: string;
  fromId: string;
  toId: string;
  amount: number; // positif
  label: string;
  date: string;
  status: "done" | "planned";
}): Promise<void> {
  const transfer_id = crypto.randomUUID();
  const leg = (account_id: string, amount: number) => ({
    household: t.household,
    account_id,
    amount,
    label: t.label,
    date: t.date,
    status: t.status,
    transfer_id,
  });
  const { error } = await supabase.from("bank_transactions").insert([leg(t.fromId, -t.amount), leg(t.toId, t.amount)]);
  if (error) fail("Impossible d'enregistrer le virement", error);
}

// Les opérations suivantes agissent sur les deux mouvements du virement à la fois
export async function updateTransfer(
  transferId: string,
  t: { label: string; amount: number; date: string } // amount positif
): Promise<void> {
  const { error } = await supabase.rpc("update_transfer", {
    p_transfer: transferId,
    p_amount: t.amount,
    p_label: t.label,
    p_date: t.date,
  });
  if (error) fail("Impossible de modifier le virement", error);
}

export async function setTransferStatus(transferId: string, status: "done" | "planned"): Promise<void> {
  const { error } = await supabase
    .from("bank_transactions")
    .update(status === "planned" ? { status, auto_post: false } : { status })
    .eq("transfer_id", transferId);
  if (error) fail("Impossible de changer le statut du virement", error);
}

export async function deleteTransfer(transferId: string): Promise<void> {
  const { error } = await supabase.from("bank_transactions").delete().eq("transfer_id", transferId);
  if (error) fail("Impossible de supprimer le virement", error);
}

// Corrige libellé / montant / date ; si le mouvement est validé, le trigger corrige le solde
export async function updateTransaction(
  id: string,
  t: Pick<Transaction, "label" | "amount" | "gross" | "envelopeId" | "date">
): Promise<void> {
  const { error } = await supabase
    .from("bank_transactions")
    .update({ label: t.label, amount: t.amount, gross: t.gross, envelope_id: t.envelopeId, date: t.date })
    .eq("id", id);
  if (error) fail("Impossible de modifier le mouvement", error);
}

// Le solde du compte est mis à jour par trigger en base
export async function validateTransaction(id: string): Promise<void> {
  const { error } = await supabase.from("bank_transactions").update({ status: "done" }).eq("id", id);
  if (error) fail("Impossible de valider le mouvement", error);
}

// Attribue une enveloppe (ou aucune) à des mouvements : une seule échéance à la fois, la règle n'est pas modifiée
export async function setTransactionsEnvelope(ids: string[], envelopeId: string | null): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from("bank_transactions").update({ envelope_id: envelopeId }).in("id", ids);
  if (error) fail("Impossible d'attribuer l'enveloppe", error);
}

// Annule la validation : repasse en "à venir" et corrige le solde (trigger).
// auto_post=false empêche generate_recurring de revalider une échéance récurrente déjà échue.
export async function unvalidateTransaction(id: string): Promise<void> {
  const { error } = await supabase
    .from("bank_transactions")
    .update({ status: "planned", auto_post: false })
    .eq("id", id);
  if (error) fail("Impossible d'annuler la validation", error);
}

export async function deleteTransaction(id: string): Promise<void> {
  const { error } = await supabase.from("bank_transactions").delete().eq("id", id);
  if (error) fail("Impossible de supprimer le mouvement", error);
}

export async function getRecurring(householdId: string): Promise<Recurring[]> {
  const { data, error } = await supabase
    .from("recurring_transactions")
    .select("*")
    .eq("household", householdId)
    .order("next_date");
  if (error) fail("Impossible de récupérer les récurrences", error);
  return (data ?? []).map(toRecurring);
}

export async function addRecurring(r: Omit<Recurring, "id">): Promise<void> {
  const { error } = await supabase.from("recurring_transactions").insert({
    household: r.household,
    account_id: r.accountId,
    label: r.label,
    amount: r.amount,
    gross: r.gross,
    envelope_id: r.envelopeId,
    frequency: r.frequency,
    next_date: r.nextDate,
    end_date: r.endDate,
  });
  if (error) fail("Impossible d'ajouter la récurrence", error);
}

// « Cette échéance et les suivantes » : change le libellé/montant de la règle (donc des futures échéances
// générées) et des échéances déjà prévues après `fromDate`. L'historique (validé) n'est jamais modifié.
export async function updateRecurringFrom(
  id: string,
  r: Pick<Recurring, "label" | "amount" | "gross" | "envelopeId">,
  fromDate: string
): Promise<void> {
  const { error: e1 } = await supabase
    .from("recurring_transactions")
    .update({ label: r.label, amount: r.amount, gross: r.gross, envelope_id: r.envelopeId })
    .eq("id", id);
  if (e1) fail("Impossible de modifier la récurrence", e1);

  const { error } = await supabase
    .from("bank_transactions")
    .update({ label: r.label, amount: r.amount, gross: r.gross, envelope_id: r.envelopeId })
    .eq("recurring_id", id)
    .eq("status", "planned")
    .gt("date", fromDate);
  if (error) fail("Impossible de modifier les échéances à venir", error);
}

// Arrête une récurrence sans date de fin connue (loyer…) : dernière échéance = endDate (incluse).
// Les échéances prévues après sont supprimées ; l'historique reste. Une autre date remplace la précédente.
export async function stopRecurring(id: string, endDate: string): Promise<void> {
  const { error: e1 } = await supabase.from("recurring_transactions").update({ end_date: endDate }).eq("id", id);
  if (e1) fail("Impossible d'arrêter la récurrence", e1);

  const { error } = await supabase
    .from("bank_transactions")
    .delete()
    .eq("recurring_id", id)
    .eq("status", "planned")
    .gt("date", endDate);
  if (error) fail("Impossible de supprimer les échéances après la date de fin", error);
}

// Supprime la règle et ses échéances futures non validées ; l'historique reste
export async function deleteRecurring(id: string): Promise<void> {
  const { error: e1 } = await supabase
    .from("bank_transactions")
    .delete()
    .eq("recurring_id", id)
    .eq("status", "planned");
  if (e1) fail("Impossible de supprimer les échéances à venir", e1);

  const { error } = await supabase.from("recurring_transactions").delete().eq("id", id);
  if (error) fail("Impossible de supprimer la récurrence", error);
}
