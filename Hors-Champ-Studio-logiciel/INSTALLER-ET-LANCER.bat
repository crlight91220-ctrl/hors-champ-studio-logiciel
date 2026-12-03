@echo off
chcp 65001 >nul
title Hors-Champ Studio - installation
cd /d "%~dp0"
echo.
echo  === Hors-Champ Studio ===
echo  Dossier : %cd%
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  [!] Node.js n'est pas installe sur ce PC.
  echo      1. Va sur https://nodejs.org et installe la version "LTS".
  echo      2. Redemarre le PC, puis relance ce fichier.
  start https://nodejs.org/fr
  goto fin
)
for /f "delims=" %%v in ('node -v') do echo  Node.js : %%v
echo.
if not exist "node_modules\electron-updater\package.json" (
  echo  Installation des outils : 2 a 5 minutes, ne ferme pas cette fenetre...
  call npm install --no-audit --no-fund > install-log.txt 2>&1
  if errorlevel 1 goto echec
)
rem --- Electron (le moteur du logiciel) : on le telecharge s'il manque ---
if not exist "node_modules\electron\dist\electron.exe" (
  echo  Telechargement du moteur Electron, environ 100 Mo, patience...
  node node_modules\electron\install.js >> install-log.txt 2>&1
)
if not exist "node_modules\electron\dist\electron.exe" goto echec
rem --- ffmpeg (pour le live) ---
if not exist "node_modules\ffmpeg-static\ffmpeg.exe" (
  echo  Telechargement de ffmpeg, pour le live...
  node node_modules\ffmpeg-static\install.js >> install-log.txt 2>&1
)
echo  Installation OK.
echo  Lancement de Hors-Champ Studio...
call npx electron . > lancement-log.txt 2>&1
if errorlevel 1 (
  echo.
  echo  [!] Le logiciel s'est ferme avec une erreur :
  echo  ------------------------------------------------------
  powershell -NoProfile -Command "Get-Content lancement-log.txt -Tail 25"
  echo  ------------------------------------------------------
  echo  Envoie une capture de cette fenetre.
)
:fin
echo.
pause
exit /b

:echec
echo.
echo  [!] L'installation a echoue. Voici la fin du journal :
echo  ------------------------------------------------------
powershell -NoProfile -Command "Get-Content install-log.txt -Tail 25"
echo  ------------------------------------------------------
echo  Souvent : l'antivirus ou le pare-feu bloque le telechargement. Envoie une capture.
echo.
pause
