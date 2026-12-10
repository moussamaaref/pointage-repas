# Cree un certificat HTTPS auto-signe pour le serveur local (valable 10 ans).
# Utilise par Installer.bat. Le serveur l'utilise automatiquement sur le port 8443.
$ErrorActionPreference = 'Stop'
$dossier = Join-Path $PSScriptRoot '..\data\certs'
New-Item -ItemType Directory -Force -Path $dossier | Out-Null
$pfx = Join-Path $dossier 'cert.pfx'
if (Test-Path $pfx) { Write-Host 'Certificat deja present.'; exit 0 }

$ips = @('127.0.0.1')
try { $ips += (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' }).IPAddress } catch {}
$san = 'DNS=localhost&DNS=' + $env:COMPUTERNAME + (($ips | ForEach-Object { '&IPAddress=' + $_ }) -join '')

$cert = New-SelfSignedCertificate -Subject "CN=Pointage repas ($env:COMPUTERNAME)" -FriendlyName 'Pointage repas' `
  -TextExtension @("2.5.29.17={text}$san") -CertStoreLocation 'Cert:\CurrentUser\My' `
  -KeyExportPolicy Exportable -KeyAlgorithm RSA -KeyLength 2048 -NotAfter (Get-Date).AddYears(10)

$mdp = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password (ConvertTo-SecureString $mdp -AsPlainText -Force) | Out-Null
Set-Content -Path (Join-Path $dossier 'pfx.txt') -Value $mdp -NoNewline
Export-Certificate -Cert $cert -FilePath (Join-Path $dossier 'certificat-a-installer-sur-les-tablettes.cer') | Out-Null
Remove-Item -Path ("Cert:\CurrentUser\My\" + $cert.Thumbprint)
Write-Host "Certificat HTTPS cree pour : $san"
