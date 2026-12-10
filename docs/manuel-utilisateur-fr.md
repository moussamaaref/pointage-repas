# Manuel utilisateur — Logiciel de pointage repas

## 1. Le principe
Chaque client inscrit a droit à **un déjeuner et un dîner par jour**. Il présente son badge, son doigt, son visage ou son QR code à la pointeuse. L'écran devient :
- **vert « ACCEPTÉ »**, avec un double bip : servez le repas ;
- **rouge « REFUSÉ »**, avec un bip grave : le motif s'affiche en français et en arabe.

Vérifiez toujours que **la photo affichée correspond à la personne** : un badge peut être prêté.

| Motif affiché | Signification |
|---|---|
| Déjà servi à HH:MM | Le client a déjà pris ce repas aujourd'hui |
| Hors horaire de service | Aucun service n'est ouvert à cette heure |
| Pas de droit au dîner / déjeuner | Le client n'a pas droit à ce service |
| Abonnement expiré / pas encore commencé | En dehors de la période d'abonnement |
| Client désactivé | Le compte a été désactivé |
| Identifiant inconnu | Ce badge n'est attribué à aucun client |
| Jour férié / Restaurant fermé | Aucun pointage possible ce jour |
| QR code expiré ou invalide | Code trop ancien (capture d'écran) : le client doit rouvrir sa page QR |

## 2. Se connecter
Ouvrez le raccourci **Pointage repas**, puis saisissez votre identifiant et votre mot de passe. Le bouton **العربية / Français** change la langue de l'interface.

## 3. Agent d'accueil
### Supervision
L'écran **Supervision** affiche en temps réel :
- le nombre de repas servis sur le service en cours, comparé au nombre d'ayants droit ;
- les derniers pointages, avec la photo, le statut et le motif ;
- les **tentatives de double passage** : un bandeau rouge et un son vous alertent ;
- l'état des pointeuses.

### Pointage manuel (client sans badge)
Si vous y êtes habilité :
1. Cliquez sur **Pointage manuel**.
2. Recherchez le client par nom, téléphone ou matricule, puis cliquez dessus.
3. Laissez « Service en cours » sélectionné, ou choisissez un autre service.
4. Saisissez le **motif**, qui est obligatoire (par exemple « badge oublié »), puis validez.

Un pointage manuel ne permet **jamais** un second repas : si le client a déjà été servi, il est refusé.

### Consulter un client
Dans **Clients**, cliquez sur une ligne : la fiche affiche la photo, les droits, la validité et les derniers pointages.

## 4. Administrateur
### Clients
- **Nouveau client** : renseignez le nom, le prénom, le téléphone, la catégorie et l'entreprise. Cochez les droits (déjeuner, dîner…) et indiquez la période d'abonnement. Ajoutez une photo depuis un fichier ou la webcam. Cliquez sur **Enregistrer**.
- **Identifiants** (dans la fiche, après le premier enregistrement) :
  - *Badge* : placez le curseur dans « Valeur », puis passez le badge sur le lecteur USB. Le numéro s'ajoute tout seul.
  - *Empreinte / Visage* : saisissez le numéro d'utilisateur enregistré dans la pointeuse.
  - *QR code dynamique* : le logiciel crée un lien et un QR. Le client scanne ce QR avec son téléphone et garde la page ouverte. Le code change toutes les 30 secondes.
- **Désactiver** : décochez « Actif ». L'historique est conservé.
- **Importer Excel** : téléchargez d'abord le modèle, remplissez-le (une ligne par client), puis importez-le. Si un client existe déjà (même matricule ou même badge), sa fiche est mise à jour.

### Entreprises
Créez les entreprises conventionnées. Le bouton **Relevé mensuel** ouvre le relevé de facturation de l'entreprise.

### Rapports
Choisissez le rapport et la période (ou le mois pour les relevés), puis cliquez sur **Afficher**. Les boutons **Export Excel**, **Export PDF** et **Imprimer** produisent le document. Le document peut être rédigé en français ou en arabe.

### Annuler un pointage erroné
Allez dans **Pointages**, cliquez sur **Annuler** à côté du pointage accepté, puis saisissez le motif. L'annulation est inscrite au journal d'audit, et le client peut de nouveau être servi.

### Services et horaires
- Modifiez les plages horaires, ou ajoutez un service (petit-déjeuner, ftour du Ramadan…) avec ses horaires. Vous pouvez donner ce droit d'un coup à tous les clients.
- Cochez les **jours d'ouverture** et ajoutez les **jours fériés** : aucun pointage n'est possible ces jours-là.
- **Heure de fin de journée** : un pointage fait avant cette heure (03:00 par défaut) compte pour la veille. C'est ce qui permet à un dîner qui finit après minuit de rester sur la bonne journée.

### Pointeuses
Ajoutez chaque appareil ou tablette. Le bouton **Raccordement** donne les réglages à saisir dans la pointeuse. Le bouton **Ouvrir l'écran** lance l'écran de pointage de cet appareil.

### Utilisateurs
Créez les comptes des agents. Cochez « Habilité au pointage manuel » pour les agents autorisés à forcer un pointage.

### Paramètres
Vous y réglez le nom du restaurant, les catégories de clients, l'heure de la sauvegarde automatique et le dossier de copie (OneDrive, Google Drive…). Vous pouvez aussi télécharger les sauvegardes et configurer la synchronisation cloud.

### Journal d'audit
Il indique qui a modifié quoi, et quand : connexions, clients, services, pointages manuels, annulations, exports, sauvegardes…

## 5. L'écran de pointage (borne)
- Mettez-le en plein écran : le bouton est en bas à droite.
- Le lecteur de badge USB fonctionne sans rien régler : le numéro lu est validé automatiquement.
- **QR caméra** active la caméra pour lire le QR présenté sur le téléphone. Sur une tablette du réseau, il faut passer par l'adresse HTTPS.
- **Hors ligne** : si la tablette perd le réseau, le bandeau « Hors ligne » s'affiche. Le contrôle continue avec les mêmes règles, puis les pointages sont envoyés au serveur dès le retour du réseau.
