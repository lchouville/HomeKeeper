// src/services/transactionsService.ts
import { supabase } from "../lib/supabase";

// amount signé : < 0 dépense, > 0 revenu
export type Transaction = {
  id: string;
  household: string;
  accountId: string;
  recurringId: string | null;
  label: string;
  amount: number;
  date: string; // YYYY-MM-DD
  status: "done" | "planned";
};

export type Frequency = "weekly" | "monthly" | "yearly";

export type Recurring = {
  id: string;
  household: string;
  accountId: string;
  label: string;
  amount: number;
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
  label: string; amount: number | string; date: string; status: "done" | "planned";
};
type RecRow = {
  id: string; household: string; account_id: string; label: string; amount: number | string;
  frequency: Frequency; next_date: string; end_date: string | null;
};

const toTransaction = (r: TxRow): Transaction => ({
  id: r.id,
  household: r.household,
  accountId: r.account_id,
  recurringId: r.recurring_id,
  label: r.label,
  amount: Number(r.amount),
  date: r.date,
  status: r.status,
});

const toRecurring = (r: RecRow): Recurring => ({
  id: r.id,
  household: r.household,
  accountId: r.account_id,
  label: r.label,
  amount: Number(r.amount),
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

export async function addTransaction(t: Omit<Transaction, "id" | "recurringId">): Promise<void> {
  const { error } = await supabase.from("bank_transactions").insert({
    household: t.household,
    account_id: t.accountId,
    label: t.label,
    amount: t.amount,
    date: t.date,
    status: t.status,
  });
  if (error) fail("Impossible d'ajouter le mouvement", error);
}

// Le solde du compte est mis à jour par trigger en base
export async function validateTransaction(id: string): Promise<void> {
  const { error } = await supabase.from("bank_transactions").update({ status: "done" }).eq("id", id);
  if (error) fail("Impossible de valider le mouvement", error);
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
    frequency: r.frequency,
    next_date: r.nextDate,
    end_date: r.endDate,
  });
  if (error) fail("Impossible d'ajouter la récurrence", error);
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
