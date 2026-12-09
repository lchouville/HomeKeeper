// src/services/bankAccountsService.ts
import { supabase } from "../lib/supabase";

// parentId null = compte ; sinon = livret rattaché à ce compte
export type BankAccount = {
  id: string;
  household: string;
  parentId: string | null;
  name: string;
  bank: string;
  balance: number;
};

type Row = {
  id: string;
  household: string;
  parent_id: string | null;
  name: string;
  bank: string | null;
  balance: number;
};

const toAccount = (r: Row): BankAccount => ({
  id: r.id,
  household: r.household,
  parentId: r.parent_id,
  name: r.name,
  bank: r.bank ?? "",
  balance: Number(r.balance),
});

export async function getBankAccounts(householdId: string): Promise<BankAccount[]> {
  const { data, error } = await supabase
    .from("bank_accounts")
    .select("id, household, parent_id, name, bank, balance")
    .eq("household", householdId)
    .order("created_at");

  if (error) {
    console.error("Erreur récupération comptes:", error);
    throw new Error("Impossible de récupérer les comptes");
  }
  return (data ?? []).map(toAccount);
}

export async function addBankAccount(
  a: Omit<BankAccount, "id">
): Promise<BankAccount> {
  const { data, error } = await supabase
    .from("bank_accounts")
    .insert({
      household: a.household,
      parent_id: a.parentId,
      name: a.name,
      bank: a.bank || null,
      balance: a.balance,
    })
    .select()
    .single();

  if (error) {
    console.error("Erreur ajout compte:", error);
    throw new Error("Impossible d'ajouter le compte");
  }
  return toAccount(data);
}

export async function updateBankBalance(id: string, balance: number): Promise<void> {
  const { error } = await supabase
    .from("bank_accounts")
    .update({ balance, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    console.error("Erreur mise à jour solde:", error);
    throw new Error("Impossible de mettre à jour le solde");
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
