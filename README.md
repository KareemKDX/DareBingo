# 🎯 Bingospel

En bingo-/utmaningsapp. Spelare klarar utmaningskort, får poäng och tävlar på en live-highscore.

**Stack:** React + Vite (JavaScript) · Supabase (auth, databas, realtime) · Vercel.
Ingen egen backend – säkerheten sköts med Row Level Security i Supabase.

```
BINGOSPEL/
├── supabase/schema.sql   ← kör i Supabase SQL Editor
└── frontend/             ← React-appen (deployas till Vercel)
```

---

## 1. Supabase

1. Skapa ett projekt på [supabase.com](https://supabase.com).
2. **SQL Editor** → klistra in hela `supabase/schema.sql` → **Run**.
   - **Har du redan en databas från den gamla versionen?** Kör istället
     `supabase/migration_002_join_codes.sql` (en gång). Alla gamla spel får en kod,
     och de som redan spelat i ett spel blir medlemmar i det.
3. **Authentication → Sign In / Providers → Email**: stäng av **Confirm email**
   (så att folk kan börja spela direkt utan att bekräfta via mejl).
4. **Project Settings → API**: kopiera **Project URL** och **anon public key**.

## 2. Kör lokalt

```bash
cd frontend
cp .env.example .env      # Windows: copy .env.example .env
# fyll i VITE_SUPABASE_URL och VITE_SUPABASE_ANON_KEY i .env
npm install
npm run dev
```

Öppna http://localhost:5173. Testa på mobilen: `npm run dev -- --host` och öppna adressen som visas (samma wifi).

## 3. Admin (valfritt)

Alla inloggade kan skapa egna spel. En admin ser och kan hantera **alla** spel.
Registrera ett konto i appen, sen i SQL Editor:

```sql
update profiles set is_admin = true where username = 'DITT_ANVÄNDARNAMN';
```

Ladda om appen – länken **Admin** dyker upp.

## 4. Deploya till Vercel

1. Lägg koden på GitHub.
2. På [vercel.com](https://vercel.com): **Add New → Project** → välj repot.
3. **Root Directory:** `frontend` (viktigt!). Framework: Vite (hittas automatiskt).
4. **Environment Variables:** lägg till `VITE_SUPABASE_URL` och `VITE_SUPABASE_ANON_KEY`.
5. **Deploy.**
6. I Supabase → **Authentication → URL Configuration**: sätt **Site URL** till din Vercel-adress.

`vercel.json` gör att alla adresser (t.ex. `/game/123`) går till `index.html`, så att React Router funkar vid refresh.

> Ändrar du env-variabler i Vercel måste du deploya om (Deployments → Redeploy).

---

## Hur det funkar

| Funktion | Var |
|---|---|
| Inloggning / profil | `src/AuthContext.jsx` |
| Skyddade sidor | `src/components/ProtectedRoute.jsx`, `AdminRoute.jsx` |
| Startsida: gå med med kod, skapa spel, mina spel | `src/pages/GamesPage.jsx` |
| Delad länk `/join/KOD` | `src/pages/JoinPage.jsx` |
| Kort, highscore, realtime, vinnare | `src/pages/GamePage.jsx` |
| Hantera ett spel (kort, spelare, kod) | `src/pages/ManageGamePage.jsx` |
| Admin: översikt över alla spel | `src/pages/AdminPage.jsx` |

- **Spel och koder:** vem som helst skapar ett spel och får en kod på 6 tecken (t.ex. `K7MX4Q`).
  Koden (eller länken `/join/K7MX4Q`) delas till dem som ska vara med. Man går med direkt –
  ingen väntan på att alla ska ansluta. Koden görs av databasen (`create_game`) och ändras aldrig.
- **Ta bort spelare:** den som skapade spelet kan ta bort spelare på hanteringssidan.
  Deras poäng raderas och de kan inte gå med igen med koden, tills skaparen släpper in dem igen.
- **Highscore** kommer från vyn `leaderboard` i databasen. Sorteras på poäng, och vid lika
  poäng vinner den vars senaste klara kort kom tidigast (= nådde poängen först).
  Tiden sätts alltid av servern, så den går inte att fuska med.
- **Realtime:** spelsidan lyssnar på ändringar i `completions` och `games` och laddar om.
- **Säkerhet (RLS):** man ser bara spel man är medlem i (tabellen `game_members`), även
  kort, poäng och highscore. Man blir medlem bara via koden (`join_game`). Spelare får bara
  skapa/ta bort sina egna completions och bara när spelet är aktivt. Bara skaparen (eller en
  admin) får ändra spelet och korten. Koden och ägaren går inte att ändra från appen.
  Ingen kan göra sig själv till admin via appen.

## Felsökning

- **"Missing VITE_SUPABASE_URL"** i konsolen → `.env` saknas eller dev-servern behöver startas om.
- **Highscore uppdateras inte live** → kolla Database → Publications → `supabase_realtime`
  att `completions` och `games` är påslagna.
- **"Database error saving new user"** vid registrering → användarnamnet är troligen upptaget.
- **404 vid refresh på Vercel** → kontrollera att Root Directory är `frontend` (så att `vercel.json` hittas).
