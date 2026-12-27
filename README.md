# Relais

Espace partagé et chiffré entre ton PC et ton iPhone : textes, photos, fichiers.

## Sur ton PC Windows, sans hébergeur

Relais tourne sur le PC. [Tailscale](https://tailscale.com) relie le PC et l'iPhone par un réseau privé et fournit l'adresse en `https://` dont l'iPhone a besoin. Relais n'est pas ouvert à Internet.

1. Sur le PC, installe [Node.js](https://nodejs.org) (version LTS) et [Tailscale](https://tailscale.com/download), puis connecte-toi à Tailscale.
2. Sur l'iPhone, installe Tailscale depuis l'App Store, connecte-toi avec **le même compte** et active-le.
3. Sur GitHub : **Code → Download ZIP**. Fais un clic droit sur le fichier, puis **Extraire tout**.
4. Double-clique sur **Lancer Relais.bat**. La première fois, Tailscale peut afficher un lien : ouvre-le et accepte.
5. Relais s'ouvre dans le navigateur. Le code d'installation est écrit dans la fenêtre noire.

Ensuite, suis « Première utilisation ». Garde la fenêtre noire ouverte et le PC hors veille pendant que tu utilises Relais. Les données sont dans `%LOCALAPPDATA%\Relais`.

Activer le https inscrit le nom du PC dans un registre public de certificats. Si ce nom contient ton nom, change-le d'abord dans Tailscale.

Pour retirer l'adresse : `tailscale serve --https=443 off`.

## Mettre en ligne

L'iPhone a besoin d'une adresse en `https://` (obligatoire pour la caméra et le chiffrement). Il faut un hébergeur qui accepte un `Dockerfile`, garde le serveur allumé et fournit un **disque permanent**.

1. Déploie ce dossier (le `Dockerfile` est prêt).
2. Attache un disque permanent sur `/data`, accessible en écriture à l'utilisateur `node` (uid 1000). Sans lui, tout disparaît à chaque redémarrage.
3. Ajoute la variable secrète `SETUP_CODE` : un code d'au moins 12 caractères, que toi seul connais. Sans elle, Relais en crée un et l'écrit dans les journaux au démarrage.
4. Garde **une seule** instance du serveur.

## Première utilisation

1. Sur le PC, ouvre l'adresse, entre le code d'installation et donne un nom au PC.
2. Un QR code s'affiche. Scanne-le avec l'appareil photo de l'iPhone : la page s'ouvre dans Safari.
3. Partager → « Sur l'écran d'accueil ». Ouvre Relais depuis l'icône et scanne de nouveau le QR code.
4. Vérifie que les 3 chiffres sont identiques, puis touche « Autoriser » sur le PC.

## Essayer sur un ordinateur

Avec Node.js 22.13 ou plus récent, sans rien installer d'autre :

```bash
npm start
```

Ouvre ensuite http://localhost:3000. Le code d'installation est affiché dans le terminal. Le téléphone ne peut pas se connecter à une adresse locale.

## Réglages

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `SETUP_CODE` | créé au démarrage | Code demandé pour créer un espace |
| `DATA_DIR` | `./data` (`/data` dans Docker) | Stockage |
| `PORT` | `3000` | Port d'écoute |
| `MAX_FILE_MB` | `500` | Taille maximale d'un fichier |
| `QUOTA_MB` | `2048` | Place totale d'un espace |

## Sécurité

- Textes, fichiers, noms de fichiers et aperçus sont chiffrés sur l'appareil (AES-GCM 256). La clé ne parvient au serveur que sous une forme qu'il ne peut pas ouvrir.
- Le QR code sert une fois, expire après 2 minutes, et ne suffit pas : il faut autoriser l'appareil. Le code à 3 chiffres dépend des clés des deux appareils.
- Le serveur voit : le nom des appareils, la taille et l'heure des envois.
- Limite propre à toute application web : le serveur fournit le code de la page. Quelqu'un qui prendrait le contrôle du serveur pourrait le modifier.
- **Aucune récupération possible** si tous les appareils sont déconnectés ou si leurs données de navigation sont effacées. Relais sert à transférer, pas à sauvegarder.

## Tests

`npm test` pour le serveur ; `node test/e2e.cjs` pour le parcours complet (Playwright requis).
