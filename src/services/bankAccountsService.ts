// src/services/bankAccountsService.ts
import { supabase } from "../lib/supabase";

// parentId null = compte ; sinon = livret rattaché à ce compte
export type Kind = "checking" | "savings" | "revolving" | "card";

export type BankAccount = {
  id: string;
  household: string;
  parentId: string | null;
  name: string;
  bank: string;
  balance: number; // négatif pour un crédit renouvelable (somme due)
  kind: Kind;
  interestRate: number | null; // % annuel
  ceiling: number | null; // plafond de dépôt (savings) ou montant autorisé (revolving)
  updatedAt: string; // dernière modification du solde (ISO)
  position: number; // ordre d'affichage parmi les frères (comptes, ou livrets d'un même compte)
};

type Row = {
  id: string;
  household: string;
  parent_id: string | null;
  name: string;
  bank: string | null;
  balance: number;
  kind: Kind;
  interest_rate: number | null;
  ceiling: number | null;
  updated_at: string;
  position: number;
};

const toAccount = (r: Row): BankAccount => ({
  id: r.id,
  household: r.household,
  parentId: r.parent_id,
  name: r.name,
  bank: r.bank ?? "",
  balance: Number(r.balance),
  kind: r.kind,
  interestRate: r.interest_rate === null ? null : Number(r.interest_rate),
  ceiling: r.ceiling === null ? null : Number(r.ceiling),
  updatedAt: r.updated_at,
  position: r.position,
});

export async function getBankAccounts(householdId: string): Promise<BankAccount[]> {
  const { data, error } = await supabase
    .from("bank_accounts")
    .select("id, household, parent_id, name, bank, balance, kind, interest_rate, ceiling, updated_at, position")
    .eq("household", householdId)
    .order("position")
    .order("created_at");

  if (error) {
    console.error("Erreur récupération comptes:", error);
    throw new Error("Impossible de récupérer les comptes");
  }
  return (data ?? []).map(toAccount);
}

export async function addBankAccount(
  a: Omit<BankAccount, "id" | "updatedAt">
): Promise<BankAccount> {
  const { data, error } = await supabase
    .from("bank_accounts")
    .insert({
      household: a.household,
      parent_id: a.parentId,
      name: a.name,
      bank: a.bank || null,
      balance: a.balance,
      kind: a.kind,
      interest_rate: a.interestRate,
      ceiling: a.ceiling,
      position: a.position,
    })
    .select()
    .single();

  if (error) {
    console.error("Erreur ajout compte:", error);
    throw new Error("Impossible d'ajouter le compte");
  }
  return toAccount(data);
}

// Corrige les informations d'un compte/livret (pas le solde : voir « Correction de solde »)
export async function updateBankAccount(
  id: string,
  a: Pick<BankAccount, "name" | "bank" | "kind" | "interestRate" | "ceiling">
): Promise<void> {
  const { error } = await supabase
    .from("bank_accounts")
    .update({
      name: a.name,
      bank: a.bank || null,
      kind: a.kind,
      interest_rate: a.interestRate,
      ceiling: a.ceiling,
    })
    .eq("id", id);

  if (error) {
    console.error("Erreur modification compte:", error);
    throw new Error("Impossible de modifier le compte");
  }
}

// Enregistre l'ordre d'affichage : ids dans l'ordre voulu (frères d'un même parent)
export async function setBankPositions(ids: string[]): Promise<void> {
  const results = await Promise.all(
    ids.map((id, position) => supabase.from("bank_accounts").update({ position }).eq("id", id))
  );
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("Erreur ordre des comptes:", failed.error);
    throw new Error("Impossible de changer l'ordre");
  }
}

// Supprimer un compte supprime ses livrets (on delete cascade)
export async function deleteBankAccount(id: string): Promise<void> {
  const { error } = await supabase.from("bank_accounts").delete().eq("id", id);

  if (error) {
    console.error("Erreur suppression compte:", error);
    throw new Error("Impossible de supprimer le compte");
  }
}
