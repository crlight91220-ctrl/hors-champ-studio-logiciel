# Hors-Champ Studio — le logiciel (Windows)

Quatre modules, connectés aux comptes du site :

- **Rushs** : la carte mémoire est copiée sur 1 à 3 disques en une seule lecture. Chaque copie est **relue et comparée** (SHA-1). Un fichier abîmé est recopié automatiquement. Tout est rangé en `Projet / Date / CAM-A_Carte 1`, avec un rapport et les empreintes dans chaque dossier. Le déchargement est noté sur le site (même hors ligne : il est envoyé quand internet revient). Si une copie est coupée, il suffit de relancer : ça reprend là où ça s'est arrêté.
- **Live YouTube** : un studio de diffusion maison.
  - Scènes (F1 à F9) avec fondu.
  - Sources : caméra ou carte de capture, écran ou fenêtre, image, logo Hors-Champ animé, texte, **bandeau nom** (rempli depuis la liste des membres), fond de couleur.
  - Placement à la souris.
  - Micros + son du PC, avec vu-mètres, volume et coupure.
  - Diffusion RTMP sur YouTube, en 720p30, 1080p30 ou 1080p60.
  - Encodage par la carte graphique (NVIDIA, AMD ou Intel) si elle est disponible.
  - Enregistrement local en MKV, en même temps que le live ou seul.
- **Montage auto** : tu choisis l'enregistrement d'un live. Le logiciel transcrit tout ce qui est dit et repère les rires et les réactions, puis une IA choisit les moments drôles, forts ou intéressants. Tu valides la sélection (avec un aperçu), et il fabrique :
  - un **best-of 16:9** non compressé (ProRes pour DaVinci) ou en MP4 haute qualité ;
  - des **Shorts 9:16** recadrés avec des sous-titres incrustés ;
  - la **rediff complète compressée** ;
  - les **sous-titres .srt** pour YouTube.
- **Prompteur** : le texte défile sur un 2e écran, avec un miroir pour le prompteur à vitre, un compte à rebours, et un réglage de la vitesse et de la taille. Il se pilote au clavier, à la souris ou avec une télécommande de présentation.

## Qui peut l'utiliser
Seuls les comptes **admin**, ou ceux qui ont la permission **« Utiliser le logiciel Hors-Champ »**. Elle se coche sur le site : Membres & accès → Gérer.
Avant ça, lance une fois `maj-logiciel.sql` dans Supabase (SQL Editor).

## Installer sur ton PC (la première fois)
1. Installe **Node.js LTS** : https://nodejs.org
2. Double-clique sur **INSTALLER-ET-LANCER.bat**. Il télécharge les outils (2 à 5 min la première fois), puis ouvre le logiciel.
3. Les fois suivantes, le même fichier lance directement le logiciel.

## Faire un vrai installateur .exe pour les membres
Double-clique sur **CREER-L-INSTALLATEUR.bat**. Le fichier `Hors-Champ Studio Setup x.y.z.exe` apparaît dans le dossier `installateur`. Les membres n'ont pas besoin de Node.js : ils installent ce `.exe`, puis se connectent avec leur compte du site.
Windows affichera peut-être « Windows a protégé votre ordinateur ». C'est normal pour un logiciel non signé : clique sur « Informations complémentaires », puis « Exécuter quand même ».

## Le live YouTube, la première fois
1. Ouvre YouTube Studio → **Créer** → **Passer au direct** → copie la **clé de flux**.
2. Dans le logiciel : Live YouTube → **Réglages** → colle la clé. Elle est chiffrée sur le PC.
3. Choisis la qualité selon ta connexion (fais un test sur fast.com : il faut au moins 1,5 × le débit en **envoi**).
4. Prépare tes scènes, puis clique sur **Démarrer le live**. Dans YouTube Studio, l'aperçu arrive après environ 10 à 20 secondes.

## Bon à savoir
- Le live continue si tu passes sur un autre module (Rushs, Prompteur).
- Les enregistrements sont dans `Vidéos\Hors-Champ Studio` (modifiable). DaVinci Resolve ouvre le MKV directement.
- Les réglages sont sauvegardés sur le PC : scènes, disques de copie, texte du prompteur.

## Montage auto : la clé IA gratuite
Le montage auto utilise **Groq**, gratuit et sans carte bancaire, jusqu'à environ 8 h de vidéo par jour. Pour avoir une clé : console.groq.com → API Keys → Create API Key. Ensuite, dans le logiciel : Montage auto → Clé IA → colle la clé (elle commence par `gsk_`).
Le son de la vidéo est envoyé à Groq pour la transcription. Pas l'image.

## Mises à jour automatiques
Le logiciel installé avec le `Setup.exe` vérifie toutes les 2 h s'il existe une nouvelle version. Il la télécharge tout seul, puis un bouton **« Mise à jour prête · Redémarrer »** apparaît en bas à gauche. Il n'y a jamais de redémarrage pendant un live.

**Pour publier une nouvelle version (une seule fois à préparer) :**
1. Crée un compte sur https://github.com, puis un dépôt **public** nommé exactement `hors-champ-studio-logiciel` (« New repository », laisse-le vide).
2. Crée un jeton : GitHub → Settings → Developer settings → Personal access tokens → **Tokens (classic)** → Generate new token. Coche **repo**, choisis une expiration d'un an, puis copie le jeton. Garde-le pour toi, ne le partage avec personne.
3. Double-clique sur **PUBLIER-UNE-MISE-A-JOUR.bat**. Il demande ton pseudo GitHub (la première fois seulement), le type de mise à jour, puis le jeton (masqué). Il fabrique le logiciel et l'envoie sur GitHub.
4. Tous les logiciels installés se mettent à jour d'eux-mêmes. Pour un **nouveau membre**, donne-lui le `Setup.exe` de la page « Releases » de ton dépôt GitHub.

La mise à jour automatique ne marche qu'avec le logiciel installé par le `Setup.exe`, pas avec INSTALLER-ET-LANCER.bat (qui sert pour tester).

## Live sur plusieurs plateformes en même temps

Bouton **Destinations** (en bas à gauche du module Live) :

| Plateforme | Format | Clé |
|---|---|---|
| YouTube | 16:9 | Fixe (YouTube Studio → Passer au direct → Flux) |
| YouTube vertical (Shorts) | 9:16 | Fixe. Active « paysage + portrait » dans YouTube Studio, ou crée un 2e direct |
| Instagram Live | 9:16 | **Nouvelle à chaque live** (instagram.com → Créer → Vidéo en direct). Compte pro public, 1 000 abonnés |
| TikTok LIVE | 9:16 | Souvent nouvelle à chaque live. Il faut 18 ans ou plus et 1 000 abonnés |

- Le logiciel produit **deux images** : la 16:9 normale et une 9:16 recomposée automatiquement (image entière + fond flouté, ou recadrage centré : Réglages). Le logo et les bandeaux sont replacés en haut et en bas.
- Chaque image est encodée une fois puis envoyée à toutes ses plateformes. Si une plateforme coupe, les autres continuent.
- **Connexion** : il faut environ (débit 16:9 + débit 9:16) × nombre de plateformes en montant. Exemple 1080p30 sur 4 plateformes ≈ 25 Mb/s montants. Teste sur fast.com et baisse la qualité si besoin.
- Choisis l'encodage **carte graphique** (NVIDIA / AMD / Intel / Apple) dans les Réglages : deux encodages en même temps, c'est lourd pour le processeur.
- Avec « Enregistrer sur le PC », tu obtiens aussi `Live_…_vertical.mkv`, déjà prêt pour les Shorts.

## Chat des lives sur une tablette (sans fil)
1. Module Live → bouton **Chat** → coche « Envoyer le chat sur une tablette ».
2. Sur la tablette (même Wi-Fi que le PC), ouvre le navigateur (Chrome) et tape l'adresse affichée, par ex. `http://192.168.1.20:8787`, puis le code à 4 chiffres.
3. Windows demande peut-être l'accès réseau la première fois : « Autoriser » sur les réseaux privés.
4. Pendant le live, les chats YouTube (et TikTok, expérimental) s'affichent en gros. Touche un message pour le surligner, bouton « Questions » pour ne garder que les questions, A+ / A− pour la taille, ⛶ pour le plein écran.
5. Sans Wi-Fi sur place : active le **point d'accès mobile** de Windows (Paramètres → Réseau → Point d'accès mobile) et connecte la tablette dessus. Le PC garde sa propre connexion internet (câble ou clé 4G) pour le live.
6. Pense à régler la mise en veille de la tablette sur « jamais » pendant le live.
- Instagram ne permet pas de lire les commentaires d'un live ailleurs que dans son appli : il n'apparaît pas sur la tablette.
