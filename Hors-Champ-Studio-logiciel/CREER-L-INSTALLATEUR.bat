@echo off
chcp 65001 >nul
title Hors-Champ Studio - creation de l'installateur
cd /d "%~dp0"
where node >nul 2>nul || ( echo Installe d'abord Node.js LTS : https://nodejs.org & start https://nodejs.org/fr & pause & exit /b )
call npm install --no-audit --no-fund
echo  Creation de l'installateur Windows (5-10 minutes la premiere fois)...
call npm run dist
if errorlevel 1 ( echo. & echo  Echec. Envoie une capture de cette fenetre. & pause & exit /b )
echo.
echo  C'est pret : le fichier "Hors-Champ Studio Setup (version).exe" est dans le dossier "installateur".
echo  Tu peux l'envoyer aux membres qui ont la permission "Utiliser le logiciel".
explorer installateur
pause
