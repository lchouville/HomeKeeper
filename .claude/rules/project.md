# Règles du projet : techno, architecture, conventions

## Stack
- React 19 + TypeScript + Vite 7, Tailwind 4, react-router-dom 7 (HashRouter, déployé sur gh-pages), lucide-react.
- Backend : Supabase (Postgres + Auth + RLS), client dans `src/lib/supabase.tsx`.
- Commandes : `npm run dev`, `npm run build` (tsc -b + vite), `npm run lint`. Pas de tests pour l'instant.
- Deux projets Supabase : `HomeKeeper-dev` (celui du `.env`) et `HomeKeeper` (prod). Ne rien appliquer sur la prod sans demande explicite.

## Architecture
- `src/pages/` : une page par écran (Dashboard, Stocks, Finance, Transactions…), routes dans `App.tsx` via `ProtectedRoute`.
- `src/services/` : un fichier par domaine, seul endroit qui parle à Supabase. Mapping snake_case (base) vers camelCase (TypeScript) dans le service.
- `src/components/ui/` : Header, Sidebar, Footer partagés.
- Tout est rattaché à un foyer (`household`) ; RLS = membres du foyer (`household_members`).

## Base de données
- Scripts dans `database/` : `databaseVX.sql` (schéma complet) + `databaseVX<-VY.sql` (migration de VY vers VX, uniquement le nouveau).
- Tant qu'une version n'est pas publiée, on modifie le script de cette version au lieu d'en créer une nouvelle ; régénérer le schéma complet (= version précédente + migration).
- Toute nouvelle table : RLS activée + policy basée sur `household_members`.

## Conventions spécifiques
- Textes affichés en français, code et identifiants en anglais.
- Montants : `numeric(12,2)`, signés (négatif = dépense). Le solde d'un crédit renouvelable est négatif (somme due).
- Thème via variables CSS `--bg-*` (voir `src/themes/theme.css`), classes Tailwind en `bg-[var(--bg-700)]`.
