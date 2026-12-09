// src/services/productsService.ts
import { supabase } from "../lib/supabase";

// Catalogue de produits partagé entre les foyers. Un produit (« Crème 500 ml ») peut avoir plusieurs
// codes-barres (une référence par marque) ; un code-barres désigne un seul produit.
export type Product = {
  productId: string;
  name: string;
  eans: string[];
  qty: number; // quantité par unité d'achat
  unit: string;
  created_at: string;
};

type Row = {
  product: string;
  name: string;
  qty: number | string | null;
  unit: string | null;
  created_at: string;
  product_eans: { ean: string }[] | null;
};

const COLUMNS = "product, name, qty, unit, created_at, product_eans(ean)";

const toProduct = (r: Row): Product => ({
  productId: r.product,
  name: r.name,
  eans: (r.product_eans ?? []).map((e) => e.ean).sort(),
  qty: Number(r.qty ?? 0),
  unit: r.unit ?? "",
  created_at: r.created_at,
});

const EAN_TAKEN = "Ce code-barres est déjà associé à un produit";
const NAME_TAKEN = "Un produit porte déjà ce nom";

export async function getProductById(productId: string): Promise<Product | undefined> {
  const { data, error } = await supabase.from("products").select(COLUMNS).eq("product", productId).returns<Row[]>();
  if (error) {
    console.error("Erreur lecture produit:", error);
    throw new Error("Impossible de lire le produit");
  }
  return data?.[0] ? toProduct(data[0]) : undefined;
}

// Crée le produit et son premier code-barres en une seule opération (tout ou rien, côté base)
export async function addProduct(p: Pick<Product, "name" | "qty" | "unit"> & { ean: string }): Promise<Product> {
  const { data, error } = await supabase.rpc("add_product", {
    p_name: p.name,
    p_qty: p.qty,
    p_unit: p.unit,
    p_ean: p.ean.trim() || null, // pas de chaîne vide : un code-barres est unique
  });

  if (error) {
    console.error("Erreur création produit:", error);
    // 23505 = nom ou code-barres déjà utilisé ; la table fautive est dans le message
    throw new Error(
      error.code === "23505"
        ? error.message.includes("product_eans")
          ? EAN_TAKEN
          : NAME_TAKEN
        : "Impossible de créer le produit"
    );
  }
  const product = await getProductById(data as string);
  if (!product) throw new Error("Produit créé mais introuvable");
  return product;
}

// Retrouve le produit à partir de n'importe lequel de ses codes-barres
export async function getProductByEan(ean: string): Promise<Product[]> {
  const { data, error } = await supabase.from("product_eans").select("product").eq("ean", ean);
  if (error) {
    console.error("Erreur recherche produit par code-barres:", error);
    throw new Error("Impossible de rechercher le produit");
  }
  if (!data?.length) return [];
  const product = await getProductById(data[0].product);
  return product ? [product] : [];
}

// Recherche par nom exact, sans tenir compte de la casse : sert à réutiliser un produit existant
// plutôt que d'en créer un doublon.
export async function getProductByName(name: string): Promise<Product[]> {
  const { data, error } = await supabase
    .from("products")
    .select(COLUMNS)
    .ilike("name", name.trim().replace(/[\\%_]/g, "\\$&")) // ilike : % et _ sont des jokers
    .returns<Row[]>();
  if (error) {
    console.error("Erreur recherche produit par nom:", error);
    throw new Error("Impossible de rechercher le produit");
  }
  return (data ?? []).map(toProduct);
}

// Recherche « contient » pour rattacher un nouveau code-barres à un produit existant
export async function searchProducts(term: string): Promise<Product[]> {
  const { data, error } = await supabase
    .from("products")
    .select(COLUMNS)
    .ilike("name", `%${term.trim().replace(/[\\%_]/g, "\\$&")}%`)
    .order("name")
    .limit(8)
    .returns<Row[]>();
  if (error) {
    console.error("Erreur recherche de produits:", error);
    throw new Error("Impossible de rechercher les produits");
  }
  return (data ?? []).map(toProduct);
}

// Rattache un code-barres supplémentaire à un produit existant (ex. une autre marque du même produit)
export async function attachEan(productId: string, ean: string): Promise<void> {
  const { error } = await supabase.from("product_eans").insert({ ean: ean.trim(), product: productId });
  if (error) {
    console.error("Erreur rattachement du code-barres:", error);
    throw new Error(error.code === "23505" ? EAN_TAKEN : "Impossible de rattacher le code-barres");
  }
}

// ---------------------------------------------------------------------------
// Gestion du catalogue (page « Produits »)
// ---------------------------------------------------------------------------

// Produit du catalogue avec le nombre de lignes de stock de MES foyers qui l'utilisent
// (la RLS de stocks ne montre que mes foyers)
export type CatalogProduct = Product & { myStocks: number };

type CatalogRow = Row & { stocks: { household: string }[] | null };

const NOT_ALLOWED = "Action impossible : ce produit est utilisé par un autre foyer";
const LIST_LIMIT = 100;

// Recherche par nom, ou par début de code-barres si la saisie ne contient que des chiffres
export async function listProducts(term: string): Promise<CatalogProduct[]> {
  const t = term.trim();
  let query = supabase.from("products").select(`${COLUMNS}, stocks(household)`);

  if (/^\d{4,}$/.test(t)) {
    const { data: hits, error: e } = await supabase.from("product_eans").select("product").like("ean", `${t}%`);
    if (e) throw new Error("Impossible de rechercher les produits");
    query = query.in("product", (hits ?? []).map((h) => h.product));
  } else if (t) {
    query = query.ilike("name", `%${t.replace(/[\\%_]/g, "\\$&")}%`);
  }

  const { data, error } = await query.order("name").limit(LIST_LIMIT).returns<CatalogRow[]>();
  if (error) {
    console.error("Erreur liste des produits:", error);
    throw new Error("Impossible de lire les produits");
  }
  return (data ?? []).map((r) => ({ ...toProduct(r), myStocks: r.stocks?.length ?? 0 }));
}

// Produits utilisés par un foyer dont je ne fais pas partie : leur modification est réservée (sauf admin)
export async function getProductsUsedElsewhere(): Promise<Set<string>> {
  const { data, error } = await supabase.rpc("products_used_elsewhere");
  if (error) {
    console.error("Erreur produits partagés:", error);
    throw new Error("Impossible de vérifier l'usage des produits");
  }
  return new Set((data ?? []) as string[]);
}

export async function isAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true;
}

// Les trois opérations ci-dessous sont filtrées par la base (RLS) : si le produit est utilisé par un autre foyer,
// aucune ligne n'est touchée. On le détecte (select) pour l'expliquer plutôt que de réussir en silence.
export async function updateProduct(
  productId: string,
  p: Pick<Product, "name" | "qty" | "unit">
): Promise<void> {
  const { data, error } = await supabase
    .from("products")
    .update({ name: p.name.trim(), qty: p.qty, unit: p.unit.trim() || null })
    .eq("product", productId)
    .select("product");
  if (error) {
    console.error("Erreur modification produit:", error);
    throw new Error(error.code === "23505" ? NAME_TAKEN : "Impossible de modifier le produit");
  }
  if (!data?.length) throw new Error(NOT_ALLOWED);
}

// Supprime aussi les lignes de stock qui s'y rapportent (clé étrangère en cascade)
export async function deleteProduct(productId: string): Promise<void> {
  const { data, error } = await supabase.from("products").delete().eq("product", productId).select("product");
  if (error) {
    console.error("Erreur suppression produit:", error);
    throw new Error("Impossible de supprimer le produit");
  }
  if (!data?.length) throw new Error(NOT_ALLOWED);
}

export async function removeEan(ean: string): Promise<void> {
  const { data, error } = await supabase.from("product_eans").delete().eq("ean", ean).select("ean");
  if (error) {
    console.error("Erreur retrait du code-barres:", error);
    throw new Error("Impossible de retirer le code-barres");
  }
  if (!data?.length) throw new Error(NOT_ALLOWED);
}
