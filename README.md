# Marque-page : guide de mise en ligne

Ta collection de mangas et de livres sur Android : marque-pages, tomes manquants, envies, scan du code-barres, synchronisation entre appareils et lien de partage.

Il y a deux étapes. Après la première, l'app marche déjà sur ton téléphone (données gardées sur le téléphone). La deuxième ajoute la synchronisation et le partage.

---

## Étape 1 : mettre l'app en ligne avec GitHub Pages (environ 10 min)

1. Crée un compte gratuit sur **https://github.com** (si tu n'en as pas).
2. En haut à droite, clique sur **+ → New repository**.
   - Repository name : `marque-page`
   - Coche **Public** (obligatoire pour GitHub Pages gratuit ; seul le code est public, jamais tes livres)
   - Clique sur **Create repository**.
3. Sur la page qui s'affiche, clique sur le lien **uploading an existing file**.
4. Décompresse le zip sur ton ordi, puis glisse **tout le contenu** du dossier `marque-page` dans la page : `index.html`, `app.js`, `style.css`, `config.js`, `manifest.webmanifest`, `sw.js`, `schema.sql`, `README.md` **et le dossier `icons`**.
   Clique ensuite sur **Commit changes**.
5. Va dans **Settings → Pages** (menu de gauche).
   - Source : **Deploy from a branch**
   - Branch : **main**, dossier **/ (root)**, puis **Save**.
6. Attends 1 à 2 minutes et recharge la page : l'adresse de ton app s'affiche, du type
   `https://TON-PSEUDO.github.io/marque-page/`

### Installer l'app sur ton Android
1. Ouvre cette adresse dans **Chrome** sur ton téléphone.
2. Menu **⋮** → **Ajouter à l'écran d'accueil** (ou **Installer l'application**).
3. Au premier scan, Chrome demande l'accès à la caméra : accepte.

---

## Étape 2 : synchronisation et partage avec Supabase (environ 10 min)

### 2.1 Créer la base
1. Crée un compte gratuit sur **https://supabase.com** (tu peux te connecter avec GitHub).
2. **New project** : nom `marque-page`, choisis un mot de passe de base (garde-le de côté), région **Europe (Frankfurt)** ou **West EU**, plan **Free**. Clique sur **Create**, puis attends environ 2 min.
3. Menu de gauche **SQL Editor → New query**. Ouvre le fichier `schema.sql`, copie **tout** son contenu, colle-le dans l'éditeur et clique sur **Run**. Tu dois voir *Success. No rows returned*.

### 2.2 Régler la connexion
1. **Authentication → Sign In / Providers → Email** : laisse « Email » activé.
   Conseillé : désactive **Confirm email**. Tu pourras alors te connecter directement après l'inscription, sans passer par un mail de confirmation. Clique sur **Save**.
2. **Authentication → URL Configuration** : dans **Site URL**, mets l'adresse de ton app (`https://TON-PSEUDO.github.io/marque-page/`) et clique sur **Save**.

### 2.3 Relier l'app à la base
1. Dans Supabase, clique sur le bouton **Connect** en haut (ou va dans **Project Settings → API**). Copie :
   - le **Project URL** (`https://xxxx.supabase.co`)
   - la clé **anon public** (ou **publishable key**). **Pas** la clé `service_role` ni la clé `secret`.
2. Sur GitHub, ouvre ton dépôt `marque-page`, clique sur **config.js**, puis sur l'icône **crayon** (Edit). Remplis les deux valeurs entre les guillemets :
   ```js
   window.APP_CONFIG = {
     supabaseUrl: "https://xxxx.supabase.co",
     supabaseAnonKey: "eyJhbGciOi..."
   };
   ```
   Clique sur **Commit changes**.
3. Attends 1 minute, puis ouvre l'app et **ferme-la complètement puis rouvre-la** (ou recharge la page). L'écran de connexion apparaît : clique sur **Créer un compte**.

> La clé « anon » peut être publique : la base est protégée par des règles qui empêchent quiconque de modifier tes données. Ne mets **jamais** la clé secrète dans `config.js`.

### 2.4 Récupérer ce que tu as déjà encodé en mode local
Avant l'étape 2.3, sur le téléphone : **Réglages (roue dentée) → Exporter**.
Après connexion : **Réglages → Importer** et choisis le fichier. Les livres sont copiés dans ta base.

### 2.5 Partager ta collection
**Réglages → Partage** :
1. Choisis un nom de partage (ex. `victorien`) et un nom affiché.
2. Active **Collection visible par lien**, puis clique sur **Enregistrer le partage**.
3. Copie le lien (`…/marque-page/?u=victorien`) et envoie-le. Les personnes qui l'ouvrent voient ta collection, tes manquants et tes envies, **en lecture seule**, sans compte.

Désactive l'interrupteur pour rendre ta collection privée à nouveau.

---

## Utilisation au quotidien
- **Scanner** : vise le code-barres au dos du livre. Le titre, l'auteur, la couverture, la série et le numéro de tome se remplissent en général tout seuls ; vérifie-les avant d'enregistrer. Choisis **Collection** ou **Envie** en haut de la fiche. Si tu scannes depuis l'onglet Envies, le livre est rangé dans les envies par défaut.
- **Lectures** : bouton **Marque-page** pour noter ta page (+1, +10, +25…) et une note. **Terminé** marque le livre comme lu. « La suite de tes séries » te propose le prochain tome à lire.
- **Manquants** : les trous dans tes séries. Indique le nombre de **tomes parus** pour voir aussi ceux qui suivent ton dernier tome. Touche un numéro pour l'ajouter aux envies.
- **Envies** : bouton **Je l'ai** quand tu l'achètes, et le livre passe dans ta collection.
- **Série mal reconnue ?** Ouvre la fiche et corrige les champs « Série » et « Tome ». Ce sont eux qui regroupent les tomes et calculent les manquants.

## Bon à savoir
- Les fiches viennent de Google Books puis d'Open Library. Certains mangas récents n'y sont pas : la fiche s'ouvre alors avec l'ISBN déjà rempli et tu complètes le titre à la main.
- Projet Supabase gratuit : il se met en pause après 7 jours sans aucune utilisation. Tes données restent intactes ; il suffit de cliquer sur **Restore** dans le tableau de bord Supabase. Utiliser l'app au moins une fois par semaine suffit en général à l'éviter.
- Pense à faire un **Exporter** de temps en temps pour garder une sauvegarde.
