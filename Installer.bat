@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Installation - Logiciel de pointage repas
echo.
echo  ===  Installation du logiciel de pointage repas  ===
echo.

rem --- 1. Moteur Node.js embarque (runtime\node.exe) ---
if not exist "runtime\node.exe" (
  for /f "delims=" %%i in ('where node 2^>nul') do (
    if not exist "runtime\node.exe" (
      mkdir runtime 2>nul
      copy "%%i" "runtime\node.exe" >nul
    )
  )
)
if not exist "runtime\node.exe" (
  echo  ERREUR : Node.js introuvable. Installez Node.js 22 LTS ou plus recent depuis https://nodejs.org puis relancez.
  pause & exit /b 1
)
"runtime\node.exe" -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo  ERREUR : Node.js 22.13 minimum est requis ^(module SQLite integre^).
  pause & exit /b 1
)
echo  [1/6] Moteur Node.js : OK

rem --- 2. Dependances ---
if not exist "node_modules\express" (
  call npm install --omit=dev
  if errorlevel 1 ( echo  ERREUR lors de l'installation des dependances. & pause & exit /b 1 )
)
echo  [2/6] Dependances : OK

rem --- 3. Base de donnees ---
"runtime\node.exe" --no-warnings -e "require('./src/db'); console.log('  [3/6] Base de donnees : OK (data\\pointage.db)')"
if errorlevel 1 ( pause & exit /b 1 )

rem --- 4. Certificat HTTPS ---
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\certificat.ps1"
echo  [4/6] Certificat HTTPS : OK

rem --- 5. Pare-feu (pointeuses et tablettes du reseau local) ---
netsh advfirewall firewall show rule name="Pointage repas" >nul 2>&1
if errorlevel 1 (
  netsh advfirewall firewall add rule name="Pointage repas" dir=in action=allow protocol=TCP localport=8080,8443 profile=private,domain >nul 2>&1
  if errorlevel 1 (
    echo  [5/6] Pare-feu : relancez Installer.bat "en tant qu'administrateur" pour autoriser les tablettes et pointeuses du reseau.
  ) else ( echo  [5/6] Pare-feu : ports 8080 et 8443 ouverts sur le reseau local )
) else ( echo  [5/6] Pare-feu : OK )

rem --- 6. Raccourcis ---
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\raccourcis.ps1"
echo  [6/6] Raccourcis : OK
echo.
echo  Installation terminee.
echo  Identifiant initial : admin   /   mot de passe : admin   (a changer a la premiere connexion)
echo.
start "" wscript.exe "%~dp0Pointage repas.vbs"
pause
