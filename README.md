# Mon Français

Application web pour apprendre le français de B2 à C2 : comptes sécurisés, professeurs IA, voix, jeux, dictionnaire, lecture, classe guidée. Installable sur téléphone (PWA).

## Ce que le serveur fait
- **Comptes** : inscription, code de vérification à 6 chiffres, connexion (username ou email), mot de passe oublié. Mots de passe hachés (bcrypt), session par cookie sécurisé.
- **Sauvegarde** de ta progression (XP, série, vocabulaire, erreurs, journal) dans Postgres : tu retrouves tout sur n’importe quel appareil.
- **Professeur IA** (`/api/chat`) via Anthropic, avec la clé gardée côté serveur.
- **Voix réelles** (`/api/tts`) via ElevenLabs, un Voice ID par professeur.
- **Dictionnaire** (`/api/dict`) via le Wiktionnaire.
- **Emails** de code via Resend (optionnel).

## Déployer sur Render (via GitHub)
1. Crée un dépôt GitHub et envoie-y tout ce dossier (`git init`, `git add .`, `git commit`, `git push`).
2. Sur render.com : **New > Blueprint**, choisis ton dépôt. Render lit `render.yaml` et crée le site web et la base Postgres.
3. Renseigne les variables marquées « à renseigner » (voir ci-dessous), puis déploie.
4. Ton lien public est `https://mon-francais.onrender.com` (ou proche). Ouvre-le dans Chrome et choisis « Installer l’appli ».

## Variables d’environnement
| Variable | Rôle |
|---|---|
| `JWT_SECRET` | Générée automatiquement par Render |
| `DATABASE_URL` | Branchée automatiquement sur la base Postgres |
| `ANTHROPIC_API_KEY` | Active les professeurs IA réels |
| `ELEVENLABS_API_KEY`, `EL_VOICE_LEA`, `EL_VOICE_HUGO`, `EL_VOICE_CAMILLE`, `EL_VOICE_LEO` | Voix réelles |
| `RESEND_API_KEY`, `EMAIL_FROM` | Envoi réel des codes par email |
| `DEMO_CODES` | `true` : affiche le code à l’écran si l’email n’est pas envoyé. Mets `false` une fois Resend configuré |

Sans clé, le site fonctionne quand même : le professeur répond avec son moteur local et les voix du navigateur sont utilisées.

## À savoir
- Le plan gratuit de Render met le site en veille après un moment d’inactivité (le premier chargement est lent). La base gratuite peut avoir une durée limitée : vérifie les conditions actuelles de Render, ou utilise une base gratuite externe (Neon, Supabase) en mettant son lien dans `DATABASE_URL`.
- Avec Resend sans domaine vérifié, les emails ne partent qu’à ton propre email. Garde `DEMO_CODES=true` tant que ce n’est pas réglé.
- Le Robert intégré dans la page peut être refusé par leur site. Le Wiktionnaire prend alors le relais.

## En local
```
npm install
cp .env.example .env   # puis remplis ce que tu veux
node server.js         # http://localhost:3000
```
Sans `DATABASE_URL`, les comptes sont gardés en mémoire (perdus à l’arrêt).

© 2026 Newton Bijabi Pompey. Tous droits réservés.
