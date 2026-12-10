# Cree les raccourcis : Bureau (logiciel + ecran de pointage) et demarrage automatique du serveur avec Windows.
$racine = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$vbs = Join-Path $racine 'Pointage repas.vbs'
$sh = New-Object -ComObject WScript.Shell
$bureau = [Environment]::GetFolderPath('Desktop')
$demarrage = [Environment]::GetFolderPath('Startup')
$icone = "$env:SystemRoot\System32\imageres.dll,99"

function Raccourci($chemin, $arguments, $description) {
  $l = $sh.CreateShortcut($chemin)
  $l.TargetPath = "$env:SystemRoot\System32\wscript.exe"
  $l.Arguments = $arguments
  $l.WorkingDirectory = $racine
  $l.Description = $description
  $l.IconLocation = $icone
  $l.Save()
}
Raccourci (Join-Path $bureau 'Pointage repas.lnk') "`"$vbs`"" 'Logiciel de pointage repas'
Raccourci (Join-Path $bureau 'Ecran de pointage.lnk') "`"$vbs`" borne" 'Ecran de pointage plein ecran'
Raccourci (Join-Path $demarrage 'Pointage repas - serveur.lnk') "`"$vbs`" serveur" 'Demarre le serveur de pointage avec Windows'
Write-Host 'Raccourcis crees (Bureau + demarrage automatique).'
