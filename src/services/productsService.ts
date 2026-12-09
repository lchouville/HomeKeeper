// src/services/productsService.ts
import { supabase } from "../lib/supabase";

// Catalogue de produits partagé entre les foyers (un produit = un nom, éventuellement un code-barres)
export type Product = {
  productId: string;
  name: string;
  ean: string;
  qty: number; // quantité par unité d'achat
  unit: string;
  created_at: string;
};

type Row = {
  product: string;
  name: string;
  ean: string | null;
  qty: number | string | null;
  unit: string | null;
  created_at: string;
};

const COLUMNS = "product, name, ean, qty, unit, created_at";

const toProduct = (r: Row): Product => ({
  productId: r.product,
  name: r.name,
  ean: r.ean ?? "",
  qty: Number(r.qty ?? 0),
  unit: r.unit ?? "",
  created_at: r.created_at,
});

export async function addProduct(p: Pick<Product, "name" | "ean" | "qty" | "unit">): Promise<Product> {
  const { data, error } = await supabase
    .from("products")
    .insert({
      name: p.name.trim(),
      ean: p.ean.trim() || null, // pas de chaîne vide : le code-barres est unique
      qty: p.qty,
      unit: p.unit.trim() || null,
    })
    .select(COLUMNS)
    .single();

  if (error) {
    console.error("Erreur création produit:", error);
    // 23505 = nom ou code-barres déjà utilisé
    throw new Error(
      error.code === "23505" ? "Un produit porte déjà ce nom ou ce code-barres" : "Impossible de créer le produit"
    );
  }
  return toProduct(data);
}

export async function getProductByEan(ean: string): Promise<Product[]> {
  const { data, error } = await supabase.from("products").select(COLUMNS).eq("ean", ean);
  if (error) {
    console.error("Erreur recherche produit par code-barres:", error);
    throw new Error("Impossible de rechercher le produit");
  }
  return (data ?? []).map(toProduct);
}

// Recherche par nom exact, sans tenir compte de la casse : sert à réutiliser un produit existant
// plutôt que d'en créer un doublon.
export async function getProductByName(name: string): Promise<Product[]> {
  const escaped = name.trim().replace(/[\\%_]/g, "\\$&"); // ilike : % et _ sont des jokers
  const { data, error } = await supabase.from("products").select(COLUMNS).ilike("name", escaped);
  if (error) {
    console.error("Erreur recherche produit par nom:", error);
    throw new Error("Impossible de rechercher le produit");
  }
  return (data ?? []).map(toProduct);
}
