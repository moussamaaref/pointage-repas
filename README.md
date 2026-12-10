# Logiciel de pointage repas — restaurant

Ce logiciel contrôle l'accès aux repas : chaque client inscrit s'identifie sur une pointeuse et n'a droit qu'à **un déjeuner et un dîner par jour**. Tout second passage sur le même service est refusé (motif « Déjà servi »).

Il fonctionne sur un **PC Windows** ou un **Mac** (macOS 11 ou plus récent, voir § 1 bis) qui sert de serveur local. Les tablettes et les pointeuses du réseau local s'y raccordent. Il n'a pas besoin d'internet pour fonctionner.

---

## 1. Guide d'installation

### Matériel conseillé
- Un mini-PC ou un PC Windows 10/11 dans le restaurant, relié au réseau local (Wi-Fi ou câble).
- Une ou plusieurs files de pointage, au choix :
  - une tablette ou un PC avec un **lecteur de badge USB** ou un **lecteur QR USB** (en mode clavier) ;
  - une pointeuse **ZKTeco**, **Hikvision** ou **Suprema**, ou tout appareil capable d'envoyer une requête HTTP.
- En option, un écran placé à côté de chaque pointeuse pour afficher vert / rouge, le nom et la photo.

### Installation (une seule fois)
1. Copiez le dossier `logiciel` sur le PC, par exemple dans `C:\PointageRepas`.
2. Faites un clic droit sur **`Installer.bat`**, puis choisissez **Exécuter en tant qu'administrateur**.
   - Le moteur Node.js est déjà fourni dans `runtime\node.exe`. Si ce fichier manque, installez Node.js 22 LTS (ou plus récent) depuis nodejs.org.
   - L'installation crée la base de données et un certificat HTTPS, ouvre les ports 8080 et 8443 dans le pare-feu, puis ajoute les raccourcis.
3. Deux raccourcis apparaissent sur le Bureau : **Pointage repas** (administration et supervision) et **Écran de pointage** (borne plein écran).
4. Le serveur démarre ensuite automatiquement avec Windows.
5. Première connexion : identifiant **`admin`**, mot de passe **`admin`**. Le logiciel vous demande aussitôt d'en choisir un nouveau.

### Démarrer et arrêter
| Action | Comment |
|---|---|
| Ouvrir le logiciel | Raccourci **Pointage repas**, ou double-clic sur `Pointage repas.vbs` |
| Ouvrir l'écran de pointage | Raccourci **Écran de pointage** |
| Arrêter le serveur | `Arreter.bat` |
| Depuis une tablette du réseau | `http://IP-DU-PC:8080/borne.html` (ou `https://IP-DU-PC:8443/borne.html` pour la caméra QR) |
| Lancer en ligne de commande | `npm start` |

### Fichiers importants
| Fichier | Contenu |
|---|---|
| `data\pointage.db` | Base de données (SQLite) |
| `data\cle_chiffrement.key` | **Clé de chiffrement des photos et des identifiants. Gardez-en une copie en lieu sûr : sans elle, les photos ne peuvent pas être relues.** |
| `data\sauvegardes\` | Sauvegardes automatiques quotidiennes, conservées 30 jours |
| `data\serveur.log` | Journal technique du serveur |
| `data\certs\certificat-a-installer-sur-les-tablettes.cer` | Certificat à installer sur les tablettes pour que le navigateur fasse confiance au HTTPS |

### Restaurer une sauvegarde
1. Arrêtez le serveur avec `Arreter.bat`.
2. Remplacez `data\pointage.db` par le fichier de sauvegarde voulu, renommé en `pointage.db`. Supprimez aussi `pointage.db-wal` et `pointage.db-shm` s'ils existent.
3. Relancez **Pointage repas**.

### Raccorder une pointeuse
Allez dans **Pointeuses**, puis **Raccordement** : le logiciel affiche l'adresse exacte à saisir dans l'appareil.
- **Tablette / PC + lecteur USB** : ouvrez le lien de l'écran de pointage. La clé de la pointeuse est mémorisée par le navigateur.
- **ZKTeco (ADMS / iclock)** : sur l'appareil, ouvrez *Communication > Cloud/ADMS* et saisissez l'adresse IP du PC avec le port 8080. L'appareil apparaît tout seul dans la liste, désactivé : activez-le. Le numéro d'utilisateur (PIN) de chaque client dans la pointeuse se saisit dans sa fiche, comme identifiant « Empreinte » ou « Visage ».
- **Hikvision (ISAPI)** : choisissez *HTTP Listening*, puis indiquez l'URL affichée.
- **Suprema BioStar 2** : configurez un webhook d'événements vers l'URL affichée.
- **Autre appareil** : `POST /api/device/push` avec `{"cle": "…", "valeur": "N° badge"}`. La réponse indique si le passage est accepté ou refusé, avec le motif.

Dans tous les cas, c'est le logiciel qui décide d'accepter ou de refuser, jamais l'appareil.

---

## 1 bis. Installation sur Mac

L'application Mac est livrée dans `dist/Pointage-repas-macOS-<version>.zip`. Elle fonctionne sur les Mac Apple Silicon et Intel, sous macOS 11 ou plus récent. Le guide pas à pas est dans le fichier **LISEZ-MOI.txt**, à l'intérieur du zip. En résumé :

1. Décompressez le zip, puis faites glisser **Pointage repas**, **Écran de pointage** et **Arrêter Pointage repas** dans **Applications**.
2. Premier lancement : autorisez l'application dans *Réglages Système > Confidentialité et sécurité > Ouvrir quand même*. L'application n'est pas signée par Apple.
3. Le serveur démarre ensuite automatiquement à chaque ouverture de session (service `com.pointagerepas.serveur`).

| | Windows | Mac |
|---|---|---|
| Données | `data\` | `~/Library/Application Support/Pointage repas/` |
| Démarrage auto | tâche Windows | LaunchAgent `~/Library/LaunchAgents/com.pointagerepas.serveur.plist` |
| Arrêt | `Arreter.bat` | application « Arrêter Pointage repas » |
| Certificat HTTPS | `certificat.ps1` (PFX) | `openssl` au premier lancement (`certs/cert.pem`) |
| Export PDF | Edge | Chrome, Edge ou Brave (sinon : Imprimer > Enregistrer en PDF) |

Pour migrer depuis Windows, copiez `pointage.db` et `cle_chiffrement.key` dans le dossier de données du Mac, serveur arrêté.

### Reconstruire l'application Mac

La construction est possible depuis Windows, macOS ou Linux :

```
node scripts/construire-mac.js
```

- Le moteur Node.js 22 LTS pour macOS (arm64 et x64) est téléchargé dans `build-cache/` puis vérifié par SHA-256.
- L'icône est générée à partir de `public/img/icone.svg`. Il faut Chrome ou Edge sur la machine de construction.
- Le lanceur natif universel (`mac/lanceur.c`) est compilé avec [Zig](https://ziglang.org), placé dans `build-cache/zig-*` ou indiqué par la variable `ZIG`. Sans Zig, le lanceur est un script : Rosetta peut alors être demandé sur Apple Silicon.
- Les fichiers du lanceur sont dans `mac/` : `pointage-repas.sh`, `lanceur-secondaire.sh` et `LISEZ-MOI.txt`.

---

## 2. Conformité au cahier des charges

| Exigence | Réalisation |
|---|---|
| 4.1 Gestion des clients | Création, modification et désactivation. Fiche avec nom, prénom, téléphone, matricule, photo (fichier ou webcam), catégorie et entreprise. Droits par service. Période d'abonnement. Import Excel avec modèle téléchargeable. |
| 4.1 Identifiants | Badge RFID, empreinte, visage, **QR code dynamique** (le code change toutes les 30 s, donc une capture d'écran devient vite inutilisable). Un client peut avoir plusieurs identifiants. |
| 4.2 Services | Déjeuner (11h30–15h00) et Dîner (18h30–22h00) par défaut, modifiables. Jours d'ouverture, jours fériés. Ajout de services (petit-déjeuner, ftour…) depuis l'écran, sans toucher au code. |
| 4.3 Pointage | Identification, puis service déduit de l'heure, puis contrôles. Réponse immédiate plein écran : vert = accepté, rouge = refusé avec motif (FR + AR). Signal sonore. Nom et photo affichés. |
| 4.4 Supervision | Compteurs du service en cours (servis / ayants droit / refus), derniers pointages en temps réel, **alerte sonore et visuelle en cas de double passage**, état des pointeuses, pointage manuel avec motif obligatoire. |
| 4.5 Rapports | Par jour, service, client, catégorie, entreprise. Historique des refus. Relevés mensuels client et entreprise (avec montant si un tarif est défini). **Export Excel et PDF**, en français ou en arabe. |
| 4.6 Administration | Utilisateurs et rôles (administrateur, agent d'accueil, habilitation au pointage manuel). Journal d'audit complet. Sauvegarde automatique quotidienne. |
| RG1 Unicité | **Index UNIQUE en base** `un_repas_par_service (client_id, service_id, date_service) WHERE statut = 'accepte'` : la règle tient même avec les doubles clics et plusieurs pointeuses. |
| RG2 Service selon l'heure | Le service est déduit automatiquement de l'heure. Hors plage horaire, le pointage est refusé. |
| RG3 Journée de service | Paramètre « heure de fin de journée » (03:00 par défaut) : un dîner qui finit après minuit reste rattaché à la veille. |
| RG4 Droits | Droits par service : déjeuner seul, dîner seul, les deux, ou tout service ajouté plus tard. |
| RG5 Validité | Un client désactivé, ou dont l'abonnement n'a pas commencé ou a expiré, est refusé. |
| RG6 Pointage manuel | Réservé à un agent habilité. Motif obligatoire, tracé. Ne permet jamais un second repas. |
| RG7 Annulation | Réservée à l'administrateur, avec motif. Visible dans le journal d'audit. |
| RG8 Traçabilité | Chaque refus est enregistré : client, heure, pointeuse, identifiant masqué, motif. |
| 6 Intégration | ZKTeco ADMS, Hikvision ISAPI, Suprema webhook, push HTTP générique, tablette avec lecteur USB, caméra QR. Plusieurs pointeuses avec contrôle commun. |
| 6 Hors ligne | Le serveur est local : une coupure d'internet ne change rien. Si une tablette perd le réseau local, elle continue de contrôler avec sa copie locale (mêmes règles) puis se synchronise. Les relevés ne sont jamais comptés deux fois (identifiant unique par pointage). |
| 7 Performance | < 50 ms par pointage mesuré (cible : < 2 s), 100 pointages consécutifs testés. |
| 7 Langues | Interface en français et en arabe, avec affichage de droite à gauche. L'écran de pointage est bilingue. |
| 7 Sécurité | Mots de passe hachés (scrypt), sessions, rôles, HTTPS (certificat créé à l'installation), protection contre la force brute. |
| 7 Données personnelles (loi 18-07) | Photos, identifiants et gabarits biométriques **chiffrés (AES-256-GCM)**. Les identifiants sont recherchés par empreinte HMAC et ne sont jamais stockés en clair. |
| 7 Sauvegarde / historique | Sauvegarde automatique chaque jour, conservée 30 jours, avec copie possible vers un dossier OneDrive, Google Drive ou NAS. Les pointages ne sont jamais purgés (conservation ≥ 2 ans). |
| 8 Modèle de données | Tables `entreprises`, `clients`, `identifiants`, `services`, `pointeuses`, `pointages`, plus `utilisateurs`, `journal_audit`, `jours_feries`, `client_droits` et `parametres`. |
| 9 Synchronisation cloud | Envoi des pointages vers une URL HTTPS paramétrable, avec reprise automatique au retour d'internet. Copie des sauvegardes vers un dossier cloud. |

### Tests de recette (section 10)
```
npm run recette
```
Ce script lance un serveur sur une base temporaire et vérifie automatiquement chaque critère de recette : double déjeuner refusé, dîner puis lendemain acceptés, simultanéité sur 2 pointeuses, client « déjeuner seul » refusé au dîner, pointage hors horaire, coupure de 30 min puis synchronisation, rapport mensuel entreprise, 100 pointages en moins de 2 s. Il vérifie aussi RG1 à RG8.

Pour remplir une base d'essai avec des clients fictifs (badges DEMO0001 à DEMO0012) : `npm run demo`. À utiliser uniquement sur une base de test.

---

## 3. Architecture technique

```
 Pointeuses ZKTeco / Hikvision / Suprema ──┐ (push HTTP)
 Tablettes + lecteur USB / caméra QR  ─────┤
                                           ▼
                Mini-PC du restaurant : serveur Node.js (src/serveur.js)
                ├─ moteur de pointage RG1–RG8 (src/moteur.js)
                ├─ base SQLite + index unique (data/pointage.db)
                ├─ interface d'administration FR/AR (public/)
                ├─ sauvegardes quotidiennes (src/sauvegarde.js)
                └─ synchronisation cloud (src/synchro.js) ──► cloud (optionnel)
```

| Dossier / fichier | Rôle |
|---|---|
| `src/moteur.js` | Règles de gestion et décision accepté / refusé |
| `src/db.js` | Schéma de la base, paramètres, journal d'audit |
| `src/api.js` | API de l'interface (clients, services, rapports…) |
| `src/borne.js` | API de l'écran de pointage (pointage, cache hors ligne, synchronisation) |
| `src/connecteurs.js` | Protocoles ZKTeco, Hikvision, Suprema et push HTTP |
| `src/rapports.js` | Rapports, export Excel (ExcelJS) et PDF (moteur d'impression d'Edge, compatible arabe) |
| `src/securite.js` | Chiffrement, hachage, QR dynamique |
| `public/` | Interface (HTML/CSS/JS sans framework), écran de pointage, page QR client |
| `docs/` | Manuels utilisateur FR et AR |
