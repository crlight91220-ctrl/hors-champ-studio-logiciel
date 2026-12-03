@echo off
chcp 65001 >nul
title Hors-Champ Studio - publier une mise a jour
cd /d "%~dp0"
echo.
echo  === Publier une mise a jour du logiciel ===
echo  Tous les PC qui ont Hors-Champ Studio la recevront automatiquement.
echo.
where node >nul 2>nul || ( echo  [!] Installe d'abord Node.js LTS : https://nodejs.org & start https://nodejs.org/fr & goto fin )

rem --- 1re fois : ton pseudo GitHub ---
for /f "delims=" %%o in ('node -p "require('./package.json').build.publish[0].owner"') do set OWNER=%%o
if "%OWNER%"=="GITHUB_PSEUDO" (
  echo  Premiere publication : quel est ton pseudo GitHub ?
  set /p OWNER=  Pseudo GitHub :
)
if "%OWNER%"=="GITHUB_PSEUDO" goto fin
node -e "const f='package.json',j=require('./'+f);j.build.publish[0].owner=process.argv[1];require('fs').writeFileSync(f,JSON.stringify(j,null,2))" "%OWNER%"

rem --- numero de version ---
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set CUR=%%v
echo.
echo  Version actuelle : %CUR%
echo  Entree = petite mise a jour (correctifs)   ^|   2 = nouvelle fonction   ^|   3 = grosse version
set /p KIND=  Ton choix :
set BUMP=patch
if "%KIND%"=="2" set BUMP=minor
if "%KIND%"=="3" set BUMP=major
call npm version %BUMP% --no-git-tag-version >nul
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set NEW=%%v
echo  Nouvelle version : %NEW%

rem --- jeton GitHub (jamais enregistre dans les fichiers) ---
if "%GH_TOKEN%"=="" (
  echo.
  echo  Colle ton jeton GitHub ^(il ne s'affiche pas, c'est normal^) puis Entree :
  for /f "delims=" %%t in ('powershell -NoProfile -Command "$s=Read-Host -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))"') do set GH_TOKEN=%%t
)
if "%GH_TOKEN%"=="" ( echo  Pas de jeton, on arrete. & goto fin )

echo.
echo  Envoi du code sur GitHub...
node scripts\publier.js
if errorlevel 1 ( set GH_TOKEN= & goto fin )
set GH_TOKEN=
echo.
echo  ============================================================
echo   Version %NEW% envoyee ! GitHub fabrique maintenant les
echo   versions Windows et Mac (15-20 minutes). Ensuite tous les
echo   logiciels se mettront a jour d'eux-memes.
echo  ============================================================
for /f "delims=" %%o in ('node -p "const p=require('./package.json').build.publish[0];'https://github.com/'+p.owner+'/'+p.repo+'/actions'"') do start %%o
goto fin

:echec
set GH_TOKEN=
echo.
echo  [!] Echec. Fin du journal :
echo  ------------------------------------------------------
if exist publier-log.txt ( powershell -NoProfile -Command "Get-Content publier-log.txt -Tail 25" ) else ( powershell -NoProfile -Command "Get-Content install-log.txt -Tail 25" )
echo  ------------------------------------------------------
echo  Envoie une capture de cette fenetre.
:fin
echo.
pause
