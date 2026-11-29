# CookingLabs

Plateforme e-learning (LMS) pour former les salariés d'une entreprise.

**Site en ligne : https://cookinglabs.vercel.app**

## Stack

| Couche                      | Choix                                                                             |
| --------------------------- | --------------------------------------------------------------------------------- |
| Monorepo                    | Turborepo + pnpm                                                                  |
| Front                       | Next.js (App Router), Tailwind CSS, shadcn/ui                                     |
| Back                        | NestJS, Swagger sur `/api/docs`                                                   |
| Base de données             | PostgreSQL + Prisma                                                               |
| Sécurité                    | Guards NestJS (rôles), `@nestjs/throttler`, Security headers NestJS               |
| Tests                       | Vitest + SWC (unitaires), Testcontainers (intégration), Playwright (bout en bout) |
| Qualité                     | Biome, Husky + lint-staged, GitHub Actions                                        |
| Hébergement                 | Vercel (front), Railway ou Fly.io (API + PostgreSQL), Docker                      |
| Médias et e-mails (à venir) | Cloudflare Stream, Cloudflare R2, Resend                                          |

## Structure

```
apps/
  frontend/   Next.js : les pages, sur http://localhost:3000
  backend/    NestJS : l'API, sur http://localhost:3001/api
      prisma/schema.prisma   le modèle de données (source de vérité)
```

Le navigateur n'appelle que `/api/...` sur le site : Next.js transmet à NestJS (`rewrites` dans `apps/frontend/next.config.ts`).

## Démarrer

Prérequis : Node 24 et Docker. pnpm s'active avec `corepack enable`.

```bash
corepack enable
pnpm install
docker compose up -d
cp apps/backend/.env.example apps/backend/.env
pnpm --filter backend db:migrate
pnpm --filter backend db:seed
pnpm dev
```

## Commandes

| Commande                             | Effet                                         |
| ------------------------------------ | --------------------------------------------- |
| `pnpm dev`                           | Lance le front et l'API                       |
| `pnpm lint` / `pnpm format`          | Vérifie / corrige le code avec Biome          |
| `pnpm typecheck`                     | Vérifie les types                             |
| `pnpm test`                          | Tests unitaires                               |
| `pnpm test:integration`              | Tests avec une vraie base (Docker requis)     |
| `pnpm test:e2e`                      | Tests Playwright (Docker requis)              |
| `pnpm build`                         | Construit les deux applications               |
| `pnpm --filter backend db:migrate`   | Applique les changements de `schema.prisma`   |
| `pnpm --filter backend db:studio`    | Ouvre la base dans le navigateur              |
| `pnpm --filter backend db:seed`      | Crée les comptes de test (élève et admin)     |
| `pnpm --filter backend admin:create` | Crée le compte admin (voir « Mise en ligne ») |

Comptes de test créés par le seed (mot de passe `azerty974`) : `test@cookinglabs.local` (élève) et `admin@cookinglabs.local` (admin).

Avant chaque commit, Husky lance Biome sur les fichiers modifiés.

Convention : le code et les commentaires sont en anglais, les textes affichés à l'utilisateur en français.

L'API se construit en image Docker pour Railway ou Fly.io : `docker build -f apps/backend/Dockerfile .`

## Mise en ligne (Railway + Vercel)

Le site est sur Vercel, l'API et la base PostgreSQL sur Railway. Le navigateur n'appelle que le site : Vercel transmet `/api/...` à l'API, donc pas de CORS et le cookie de session reste sur le domaine `vercel.app`.

### 1. API et base sur Railway

1. Nouveau projet Railway : ajouter **PostgreSQL**, puis un service depuis ce dépôt GitHub.
2. Dans le service de l'API, variable `RAILWAY_DOCKERFILE_PATH=apps/backend/Dockerfile` (l'image se construit depuis la racine du dépôt).
3. Variables du service de l'API :

| Variable                      | Valeur                                                                     |
| ----------------------------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`                | `${{Postgres.DATABASE_URL}}` (référence à la base Railway)                 |
| `JWT_SECRET`                  | une valeur longue et aléatoire (commande dans `apps/backend/.env.example`) |
| `TRUST_PROXY`                 | `1`                                                                        |
| `FRONTEND_URL`                | l'adresse du site, par exemple `https://cookinglabs.vercel.app`            |
| `RESEND_API_KEY`, `MAIL_FROM` | facultatif : sans elles, l'admin copie les liens d'activation lui-même     |
4. Dans _Settings → Networking_, générer un domaine public (`https://….up.railway.app`). `https://…/api/health` doit répondre.

Les migrations s'appliquent à chaque démarrage de l'API. **Ne jamais lancer le seed en production** : le dépôt est public, ses mots de passe aussi.

### 2. Le premier compte admin

Depuis le service de l'API sur Railway (`railway ssh`, ou l'onglet _Shell_) :

```bash
ADMIN_EMAIL=direction@ecole.fr ADMIN_PASSWORD='un-mot-de-passe-long' node dist/scripts/create-admin.js
```

Relancer la commande change le mot de passe d'un admin qui l'a oublié.

### 3. Site sur Vercel

1. Importer le dépôt GitHub, avec _Root Directory_ = `apps/frontend`.
2. Variable `API_URL` = l'adresse Railway de l'API, sans `/` final. Elle doit exister **avant** le build : Next.js l'utilise pour les `rewrites`.
3. Déployer, puis reporter l'adresse `vercel.app` dans `FRONTEND_URL` sur Railway.

### 4. Inviter les élèves

Page **Groupes → Importer des élèves** avec un fichier CSV. Sans service d'e-mail, chaque lien d'activation s'affiche avec un bouton « Copier le lien » : l'élève l'ouvre et choisit son mot de passe.
