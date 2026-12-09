--###########--
--# Profils #--
--###########--
    create type role_type as enum ('user', 'admin');

    create table public.profiles (
        id uuid primary key unique references auth.users(id) on delete cascade,
        pseudo varchar(50) not null unique,
        email text not null unique,
        role role_type not null default 'user',
        created_at timestamptz not null default now()
    );

    create or replace function set_email_from_auth_users()
    returns trigger as $$
    declare
    user_email text;
    begin
    select email into user_email
    from auth.users
    where id = NEW.id;

    if user_email is null then
        raise exception 'Utilisateur introuvable dans auth.users';
    end if;

    NEW.email := user_email;
    return NEW;
    end;
    $$ language plpgsql security definer;

    create trigger trigger_set_email
    before insert on public.profiles
    for each row
    execute function set_email_from_auth_users();

    alter table public.profiles enable row level security;

    -- CRUD
    create policy "Admin can insert any profile"
    on public.profiles
    for insert
    with check (auth.role() = 'admin');

    create policy "public read" on profiles
    for select
    using (true);

    create policy "Update own profile"
    on public.profiles
    for update
    using (auth.uid() = id);

    create policy "Admin can update any profile"
    on public.profiles
    for update
    using (auth.role() = 'admin');

    create policy "Delete own profile"
    on public.profiles
    for delete
    using (auth.uid() = id);

    create policy "Admin can delete any profile"
    on public.profiles
    for delete
    using (auth.role() = 'admin');

--####################--
--# Households tables #--
--####################--

    create table households (
    id uuid primary key default gen_random_uuid(),
    name varchar(100) not null,
    created_at timestamptz default now()
    );

    alter table households enable row level security;

    create table household_members (
    household_id uuid references households(id) on delete cascade,
    profile_id uuid references public.profiles(id) on delete cascade,
    created_at timestamptz default now(),
    primary key (household_id, profile_id)
    );

    alter table household_members enable row level security;

    -- CRUD Houshold
    create policy "user can create a household"
    on households
    for insert
    with check (auth.role() = 'user' or auth.role() = 'admin');

    create policy "Household members can read their household"
    on households
    for select
    using (id in (select household_id from household_members where profile_id = auth.uid()));

    create policy "Household members can update their household"
    on households
    for update
    using (id in (select household_id from household_members where profile_id = auth.uid()));

    create policy "Household members can delete their household"
    on households
    for delete
    using (id in (select household_id from household_members where profile_id = auth.uid()));

    -- CRUD Houshold Members
    create policy "Household members can insert into their household"
    on household_members
    for insert
    with check (profile_id = auth.uid());

    create policy "Household members can read their household"
    on household_members
    for select
    using (profile_id = auth.uid());

    create policy "Household members can update their household"
    on household_members
    for update
    using (profile_id = auth.uid());

    create policy "Household members can delete from their household"
    on household_members
    for delete
    using (profile_id = auth.uid());

--################--
--# Stocks table #--
--################--

    create table stocks (
    household uuid references households(id) on delete cascade,
    product uuid references products(id)  on delete cascade,
    qty_needed float not null default 0,
    qty_available float not null default 0,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    primary key (household,product)
    );

    alter table stocks enable row level security;

    -- CRUD
    create policy "Household members can insert stocks of their household"
    on stocks
    for insert
    with check (household in (select household_id from household_members where profile_id = auth.uid
    ()));

    create policy "Household members can read stocks of their household"
    on stocks
    for select
    using (household in (select household_id from household_members where profile_id = auth.uid()));

    create policy "Household members can update stocks of their household"
    on stocks
    for update
    using (household in (select household_id from household_members where profile_id = auth.uid()));

    create policy "Household members can delete stocks of their household"
    on stocks
    for delete
    using (household in (select household_id from household_members where profile_id = auth.uid()));

--############--
--# Products #--
--############--
    create table products (
        product uuid primary key default gen_random_uuid(),
        ean text unique,
        name text unique not null,
        qty integer default 0,
        unit text,
        created_at timestamptz default now()
    );

    alter table products enable row level security;

    -- CRUD
    create policy "user can create a product"
    on products
    for insert
    with check (auth.role() = 'user' or auth.role() = 'admin');

    create policy "user can read a product"
    on products
    for select
    using (auth.role() = 'user' or auth.role() = 'admin');

    create policy "user can delete a product"
    on products
    for delete
    using (auth.role() = 'user' or auth.role() = 'admin');

    create policy "user can update a product"
    on products
    for update
    with check (auth.role() = 'user' or auth.role() = 'admin');


--#################--
--# Bank accounts #--
--#################--
-- Un compte (parent_id null) peut avoir plusieurs livrets (parent_id = id du compte).
-- kind : 'checking' = compte ; 'savings' / 'revolving' (crédit renouvelable) / 'card' (Visa, carte restau…) = livret.
-- ceiling : plafond de dépôt (savings), montant autorisé (revolving) ou découvert autorisé (card).
-- Le solde d'un crédit renouvelable est négatif (somme due).
-- interest_rate : % annuel (rendement pour savings, coût pour revolving, taux du découvert pour card).

    create table bank_accounts (
        id uuid primary key default gen_random_uuid(),
        household uuid not null references households(id) on delete cascade,
        parent_id uuid references bank_accounts(id) on delete cascade,
        name text not null,
        bank text,
        balance numeric(12,2) not null default 0,
        kind text not null default 'checking' check (kind in ('checking', 'savings', 'revolving', 'card')),
        interest_rate numeric(5,2) check (interest_rate >= 0),
        ceiling numeric(12,2) check (ceiling >= 0),
        position integer not null default 0,  -- ordre d'affichage parmi les comptes (ou parmi les livrets d'un compte)
        created_at timestamptz default now(),
        updated_at timestamptz default now(),
        check ((parent_id is null) = (kind = 'checking'))
    );

    create index on bank_accounts (household);
    create index on bank_accounts (parent_id);

    alter table bank_accounts enable row level security;

    -- CRUD (même règle que stocks : membres du foyer)
    create policy "Household members manage bank accounts"
    on bank_accounts
    for all
    using (household in (select household_id from household_members where profile_id = auth.uid()))
    with check (household in (select household_id from household_members where profile_id = auth.uid()));

--##############--
--# Envelopes #--
--##############--
-- Enveloppes virtuelles (charges, plaisir, santé…) : catégories créées par l'utilisateur
-- pour classer les mouvements. Une suppression laisse les mouvements « sans enveloppe ».

    create table envelopes (
        id uuid primary key default gen_random_uuid(),
        household uuid not null references households(id) on delete cascade,
        name text not null,
        icon text not null default '📁',
        color text not null default '#4f80ff' check (color ~ '^#[0-9a-fA-F]{6}$'),
        budget numeric(12,2) check (budget >= 0),  -- budget mensuel (null = pas de budget)
        created_at timestamptz default now(),
        unique (id, household),
        unique (household, name)
    );

    alter table envelopes enable row level security;

    create policy "Household members manage envelopes"
    on envelopes
    for all
    using (household in (select household_id from household_members where profile_id = auth.uid()))
    with check (household in (select household_id from household_members where profile_id = auth.uid()));

--####################--
--# Bank transactions #--
--####################--
-- Montant signé : négatif = dépense, positif = revenu.
-- status 'done'    = mouvement réel (compte dans le solde, donc dans l'historique)
-- status 'planned' = prévu (anniversaire, sortie, échéance future d'une récurrence)

    -- permet la clé étrangère composite (account, household) ci-dessous
    alter table bank_accounts add unique (id, household);

    create type recurrence as enum ('weekly', 'monthly', 'yearly');

    create table recurring_transactions (
        id uuid primary key default gen_random_uuid(),
        household uuid not null references households(id) on delete cascade,
        account_id uuid not null,
        label text not null,
        amount numeric(12,2) not null check (amount <> 0),
        gross numeric(12,2),          -- salaire : montant brut (amount = net versé sur le compte)
        envelope_id uuid,
        frequency recurrence not null,
        next_date date not null,      -- prochaine échéance pas encore générée
        end_date date,
        created_at timestamptz default now(),
        check (gross is null or (amount > 0 and gross >= amount)),
        foreign key (account_id, household) references bank_accounts(id, household) on delete cascade,
        foreign key (envelope_id, household) references envelopes(id, household) on delete set null (envelope_id)
    );

    create table bank_transactions (
        id uuid primary key default gen_random_uuid(),
        household uuid not null references households(id) on delete cascade,
        account_id uuid not null,
        recurring_id uuid references recurring_transactions(id) on delete set null,
        label text not null,
        amount numeric(12,2) not null check (amount <> 0),
        gross numeric(12,2),          -- salaire : montant brut (amount = net versé sur le compte)
        envelope_id uuid,
        date date not null,
        status text not null default 'done' check (status in ('done', 'planned')),
        correction boolean not null default false,  -- true = ajustement de solde (exclu des revenus/dépenses des graphiques)
        transfer_id uuid,  -- virement : les deux mouvements (débit / crédit) partagent le même transfer_id ; exclus des revenus/dépenses
        auto_post boolean not null default true,  -- false = remis en "à venir" à la main : generate_recurring ne le revalide pas
        created_at timestamptz default now(),
        check (gross is null or (amount > 0 and gross >= amount)),
        foreign key (account_id, household) references bank_accounts(id, household) on delete cascade,
        foreign key (envelope_id, household) references envelopes(id, household) on delete set null (envelope_id)
    );

    create index on bank_transactions (household, date);
    create index on bank_transactions (transfer_id) where transfer_id is not null;
    create index on recurring_transactions (household);

    alter table recurring_transactions enable row level security;
    alter table bank_transactions enable row level security;

    create policy "Household members manage recurring transactions"
    on recurring_transactions
    for all
    using (household in (select household_id from household_members where profile_id = auth.uid()))
    with check (household in (select household_id from household_members where profile_id = auth.uid()));

    create policy "Household members manage transactions"
    on bank_transactions
    for all
    using (household in (select household_id from household_members where profile_id = auth.uid()))
    with check (household in (select household_id from household_members where profile_id = auth.uid()));

    -- Le solde suit les mouvements 'done' (insert / passage planned->done / delete)
    create function apply_transaction_balance() returns trigger
    language plpgsql as $$
    begin
        if tg_op in ('UPDATE', 'DELETE') and old.status = 'done' then
            update bank_accounts set balance = balance - old.amount, updated_at = now()
            where id = old.account_id;
        end if;
        if tg_op in ('INSERT', 'UPDATE') and new.status = 'done' then
            update bank_accounts set balance = balance + new.amount, updated_at = now()
            where id = new.account_id;
        end if;
        return null;
    end $$;

    create trigger trigger_transaction_balance
    after insert or update or delete on bank_transactions
    for each row execute function apply_transaction_balance();

    -- Génère les échéances des récurrences jusqu'à p_horizon jours, et valide
    -- celles dont la date est passée. Appelée par l'app à l'ouverture de la page
    -- (pas de cron) ; idempotente : le verrou de ligne évite les doublons si
    -- deux membres ouvrent la page en même temps.
    -- shortcut: "+1 mois" dérive après un 31 (31 jan -> 28 fév -> 28 mars), à corriger si ça gêne.
    create function generate_recurring(p_household uuid, p_horizon int default 60)
    returns void language plpgsql as $$
    declare
        r recurring_transactions;
    begin
        for r in
            select * from recurring_transactions
            where household = p_household and next_date <= current_date + p_horizon
            for update
        loop
            while r.next_date <= current_date + p_horizon
                  and (r.end_date is null or r.next_date <= r.end_date) loop
                insert into bank_transactions (household, account_id, recurring_id, label, amount, gross, envelope_id, date, status)
                values (r.household, r.account_id, r.id, r.label, r.amount, r.gross, r.envelope_id, r.next_date,
                        case when r.next_date <= current_date then 'done' else 'planned' end);
                r.next_date := (r.next_date + case r.frequency
                    when 'weekly' then interval '7 days'
                    when 'monthly' then interval '1 month'
                    else interval '1 year' end)::date;
            end loop;
            update recurring_transactions set next_date = r.next_date where id = r.id;
        end loop;

        update bank_transactions set status = 'done'
        where household = p_household and status = 'planned'
          and recurring_id is not null and auto_post and date <= current_date;
    end $$;

    -- Corrige un virement d'un seul coup : montant (positif), libellé, date sur les deux mouvements.
    -- Le sens est conservé (débit négatif, crédit positif) ; le trigger recalcule les soldes des deux comptes.
    create function update_transfer(p_transfer uuid, p_amount numeric, p_label text, p_date date)
    returns void language plpgsql as $$
    begin
        if p_amount is null or p_amount <= 0 then
            raise exception 'Le montant d''un virement doit être positif';
        end if;
        update bank_transactions
        set amount = case when amount < 0 then -p_amount else p_amount end,
            label = p_label,
            date = p_date
        where transfer_id = p_transfer;
    end $$;

--##############################--
--# Correctifs gestion du stock #--
--##############################--
-- products : les policies V0.1 testaient auth.role() = 'user' / 'admin'. Or auth.role() vaut
-- 'authenticated' pour tout utilisateur connecté : la table était illisible et non inscriptible.
-- Le catalogue est partagé entre foyers : lecture et création pour tout utilisateur connecté ;
-- modification et suppression réservées aux admins (supprimer un produit supprime les stocks de tous les foyers).

    drop policy "user can create a product" on products;
    drop policy "user can read a product" on products;
    drop policy "user can update a product" on products;
    drop policy "user can delete a product" on products;

    create policy "authenticated can read products"
    on products for select to authenticated
    using (true);

    create policy "authenticated can create products"
    on products for insert to authenticated
    with check (true);

    create policy "admin can update products"
    on products for update to authenticated
    using (exists (select 1 from profiles where id = auth.uid() and role = 'admin'))
    with check (exists (select 1 from profiles where id = auth.uid() and role = 'admin'));

    create policy "admin can delete products"
    on products for delete to authenticated
    using (exists (select 1 from profiles where id = auth.uid() and role = 'admin'));

    -- Un produit par nom (sans tenir compte de la casse) et par code-barres
    create unique index if not exists products_name_unique on products (lower(name));
    create unique index if not exists products_ean_unique on products (ean) where ean is not null;

    -- Quantités décimales (kg, L…), jamais négatives
    alter table stocks
        alter column qty_needed type numeric(10,2),
        alter column qty_available type numeric(10,2),
        add constraint stocks_qty_positive check (qty_needed >= 0 and qty_available >= 0);
    alter table products alter column qty type numeric(10,2);

    -- updated_at suit toute modification d'un stock, quel que soit le client
    create function touch_updated_at() returns trigger
    language plpgsql as $$
    begin
        new.updated_at := now();
        return new;
    end $$;

    create trigger trigger_stocks_touch_updated_at
    before update on stocks
    for each row execute function touch_updated_at();
