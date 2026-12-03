# Hors-Champ Studio — le logiciel

Logiciel de l'association **Hors-Champ Studio** (hors-champ-studio.fr) : déchargement vérifié des rushs, live YouTube / Instagram / TikTok, montage automatique des rediffs, prompteur.
La connexion se fait avec le compte de l'espace membres. L'accès est réservé aux membres qui ont la permission « Utiliser le logiciel ».

## Télécharger
- **Windows** : [Hors-Champ-Studio-Setup.exe](../../releases/latest/download/Hors-Champ-Studio-Setup.exe)
- **Mac avec puce Apple (M1, M2, M3, M4…)** : [Hors-Champ-Studio-mac-arm64.dmg](../../releases/latest/download/Hors-Champ-Studio-mac-arm64.dmg)
- **Mac Intel** : [Hors-Champ-Studio-mac-x64.dmg](../../releases/latest/download/Hors-Champ-Studio-mac-x64.dmg)

Pour savoir quel Mac tu as : menu  → « À propos de ce Mac » → « Puce Apple » ou « Processeur Intel ».

## Installer sur Windows
Ouvre le `.exe`. Si Windows affiche « Windows a protégé votre ordinateur », clique sur **Informations complémentaires**, puis sur **Exécuter quand même**. Le logiciel se met ensuite à jour tout seul.

## Installer sur Mac
1. Ouvre le `.dmg` et glisse **Hors-Champ Studio** dans **Applications**.
2. Le logiciel n'est pas signé par Apple (ça coûte 99 $ par an). La première fois, macOS le bloque. Pour l'ouvrir :
   - fais un **clic droit** sur l'appli dans Applications → **Ouvrir** → **Ouvrir** ;
   - si macOS dit que l'appli est « endommagée », ouvre **Terminal**, colle cette ligne, puis appuie sur Entrée :
     ```
     xattr -cr "/Applications/Hors-Champ Studio.app"
     ```
3. Au premier live, macOS demande l'accès à la **caméra**, au **micro** et à l'**enregistrement de l'écran**. Accepte. Si tu as refusé : Réglages Système → Confidentialité et sécurité.
4. Sur Mac, les mises à jour ne s'installent pas toutes seules : le logiciel affiche « Nouvelle version disponible », il suffit de la retélécharger.
5. Pour diffuser **le son du Mac** (musique, vidéo…), installe le pilote gratuit **BlackHole 2ch**, puis ajoute-le comme micro dans le live.
