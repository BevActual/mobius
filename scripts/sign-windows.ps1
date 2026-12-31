# Signs one file through Azure Artifact Signing. scripts/package.mjs calls this in its bundle stage when
# MOBIUS_SIGN_WINDOWS=1: on every program in the installer that is not signed yet (-Unsigned), and through
# scripts/installer.mjs on the installer's plug-ins, the uninstaller while it is made, and the installer.
#
# Needs the ArtifactSigning PowerShell module, an Azure sign-in (azure/login in the release workflow), and
# AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT and AZURE_CERTIFICATE_PROFILE.
#
# MOBIUS_SIGN_TRIAL, the thumbprint of a certificate in this person's store, signs with that one instead, to try the
# steps without Azure (package-check.yml makes one for its run). Nobody else's computer trusts it.
param([Parameter(Mandatory = $true)][string]$File, [switch]$Unsigned)
$ErrorActionPreference = 'Stop'
if ($Unsigned -and (Get-AuthenticodeSignature $File).Status -eq 'Valid') { exit 0 }
if ($env:MOBIUS_SIGN_TRIAL) {
  $check = Set-AuthenticodeSignature -FilePath $File -Certificate (Get-Item "Cert:\CurrentUser\My\$env:MOBIUS_SIGN_TRIAL") -HashAlgorithm SHA256
  if ($check.Status -ne 'Valid') { throw "$File does not verify after signing: $($check.Status) $($check.StatusMessage)" }
  Write-Host "Signed $(Split-Path $File -Leaf) for this trial only"
  exit 0
}
Import-Module ArtifactSigning
$params = @{
  Endpoint = $env:AZURE_SIGNING_ENDPOINT
  CodeSigningAccountName = $env:AZURE_SIGNING_ACCOUNT
  CertificateProfileName = $env:AZURE_CERTIFICATE_PROFILE
  Files = $File
  FileDigest = 'SHA256'
  TimestampRfc3161 = 'http://timestamp.acs.microsoft.com'
  TimestampDigest = 'SHA256'
  Description = 'Mobius'
  DescriptionUrl = 'https://github.com/BevActual/mobius'
  # Signed in through the Azure CLI (azure/login): the other ways of signing in are not tried.
  ExcludeEnvironmentCredential = $true
  ExcludeWorkloadIdentityCredential = $true
  ExcludeManagedIdentityCredential = $true
  ExcludeSharedTokenCacheCredential = $true
  ExcludeVisualStudioCredential = $true
  ExcludeVisualStudioCodeCredential = $true
  ExcludeAzurePowerShellCredential = $true
  ExcludeAzureDeveloperCliCredential = $true
  ExcludeInteractiveBrowserCredential = $true
}
Invoke-ArtifactSigning @params
$check = Get-AuthenticodeSignature $File
if ($check.Status -ne 'Valid') { throw "$File does not verify after signing: $($check.Status) $($check.StatusMessage)" }
Write-Host "Signed $(Split-Path $File -Leaf) as $($check.SignerCertificate.Subject)"
