<#
.SYNOPSIS
  Builds Mobius's own CEF (Chromium) for Windows, with MP4 (H.264 video, AAC sound) played through Windows' own
  decoders, and lays it out where the shell's build finds it (CEF_PATH). See docs/design/mp4-export.md.

.DESCRIPTION
  CEF's ready-made builds have no H.264 or AAC: those are patented, and bundling decoders for them costs a licence. Windows
  is already licensed for them, so this build turns on Chromium's MP4 support (proprietary_codecs) WITHOUT Chrome's own
  FFmpeg decoders (ffmpeg_branding stays "Chromium"): H.264 and AAC then decode through Media Foundation.

  It takes about 6 to 10 hours and about 200 GB on a fast PC, and runs on its own once started. Run it from a normal
  PowerShell (not as administrator), on a drive with the space. It needs, already installed (it checks each first and
  stops naming what is missing, before downloading anything big):
    - Visual Studio 2026 (or its Build Tools; 2022 is still accepted by Chromium's toolchain) with "Desktop development
      with C++" and the C++ ATL and MFC parts;
    - the Windows SDK that Chromium's branch asks for (-Sdk, 10.0.28000.0 for Chromium 156) with its Debugging Tools;
    - Git on the PATH.
  Python is not needed: it uses the one that comes with depot_tools, which it downloads with Chromium's code. It changes
  nothing outside -Work and -Out.

.PARAMETER Work
  Where Chromium's code and the build go (about 200 GB). Delete it afterwards; -Out keeps the result.

.PARAMETER Out
  Where the finished CEF is laid out for the shell's build: set CEF_PATH to this folder before `npm run package`.

.PARAMETER Version
  The CEF version to build: the one the cef crate in Cargo.lock uses (156.0.15 for cef 156.3).

.PARAMETER Jobs
  How many compile jobs run at once. Left out, about one per 3 GB of memory free when the build starts, at most one per
  core. Lower it if the PC runs out of memory part way.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\build-cef.ps1 -Work C:\cef-build -Out C:\cef-mobius
#>
param(
  [Parameter(Mandatory = $true)][string]$Work,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Version = '156.0.15',
  # The Windows SDK Chromium's branch builds with: SDK_VERSION in its build/vs_toolchain.py.
  [string]$Sdk = '10.0.28000.0',
  # Extra GN arguments, for trying another way to get AAC if the first build plays H.264 but not AAC.
  [string]$ExtraGn = '',
  # Build again on the code already in -Work (after a change to the patches): no new checkout, which would start over.
  [switch]$Rebuild,
  # How many compile jobs run at once. 0 (the default) picks about one per 3 GB of free memory: Chromium's own default
  # (one per core) can use more memory than the PC has and stop the build, or the PC, part way.
  [int]$Jobs = 0
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$started = Get-Date
function Say([string]$text) { Write-Host "[$((Get-Date).ToString('HH:mm'))] $text" }

# ---- 0. What is needed is there ----------------------------------------------------------------------------------
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Git is not on the PATH.' }
New-Item -ItemType Directory -Force -Path $Work, $Out | Out-Null
$free = (Get-PSDrive -Name ((Resolve-Path $Work).Path.Substring(0, 1))).Free / 1GB
if ($free -lt 200) { throw ("The drive for -Work has {0:N0} GB free; the build needs about 200 GB." -f $free) }
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw 'Visual Studio (or its Build Tools) is not installed.' }
# The newest Visual Studio 2022 (17) or 2026 (18) with the C++ tools and ATL/MFC, Build Tools included.
$found = & $vswhere -products * -version '[17.0,19.0)' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 Microsoft.VisualStudio.Component.VC.ATLMFC -format json | ConvertFrom-Json
$vs = $found | Sort-Object { [version]$_.installationVersion } -Descending | Select-Object -First 1
if (-not $vs) { throw 'Visual Studio 2026 (or 2022) needs "Desktop development with C++" and the C++ ATL and MFC parts.' }
# Chromium's toolchain looks only under Program Files, but Build Tools installs under Program Files (x86): name it.
$year = @{ 17 = '2022'; 18 = '2026' }[([version]$vs.installationVersion).Major]
Set-Item "env:vs$($year)_install" $vs.installationPath
$kits = "${env:ProgramFiles(x86)}\Windows Kits\10"
if (-not (Test-Path "$kits\Include\$Sdk\um\windows.h")) { throw "The Windows SDK $Sdk is not installed (Chromium's branch builds with it)." }
if (-not (Test-Path "$kits\Debuggers\x64\dbghelp.dll")) { throw "The Windows SDK's Debugging Tools are not installed (Windows SDK $Sdk > Debugging Tools for Windows)." }
Say "Visual Studio $year at $($vs.installationPath); Windows SDK $Sdk; $([int]$free) GB free in $Work"

# depot_tools brings its own Python; it is set up first so nothing else needs one.
$depot = Join-Path $Work 'depot_tools'
if (-not (Test-Path $depot)) { git clone --quiet https://chromium.googlesource.com/chromium/tools/depot_tools.git $depot; if ($LASTEXITCODE -ne 0) { throw 'Getting depot_tools failed.' } }
$env:DEPOT_TOOLS_WIN_TOOLCHAIN = '0'
& (Join-Path $depot 'update_depot_tools.bat')
if ($LASTEXITCODE -ne 0) { throw 'Setting up depot_tools failed.' }
$python = Join-Path $depot 'python3.bat'

# ---- 1. Which CEF commit makes this version ----------------------------------------------------------------------
# CEF's own index of builds names the exact commit and Chromium version for each CEF version.
$index = Invoke-RestMethod 'https://cef-builds.spotifycdn.com/index.json'
$entry = $index.windows64.versions | Where-Object { $_.cef_version -like "$Version+*" } | Select-Object -First 1
if (-not $entry) { throw "CEF $Version is not in CEF's index of builds." }
# "156.0.15+gabc1234+chromium-156.0.7499.12": the commit after +g, the branch is Chromium's third number.
if ($entry.cef_version -notmatch '^\d+\.\d+\.\d+\+g([0-9a-f]+)\+chromium-\d+\.\d+\.(\d+)\.\d+$') { throw "Cannot read $($entry.cef_version)." }
$commit = $Matches[1]; $branch = $Matches[2]
Say "CEF $($entry.cef_version): branch $branch, commit $commit"

# ---- 2. The build ------------------------------------------------------------------------------------------------
$automate = Join-Path $Work 'automate-git.py'
Invoke-WebRequest 'https://raw.githubusercontent.com/chromiumembedded/cef/master/tools/automate/automate-git.py' -OutFile $automate
# MP4 on, through the system's decoders: proprietary_codecs without Chrome's FFmpeg branding. Official and release only,
# as CEF ships; no debug build (it would double the time and the space).
# No H.264 encoder of our own: proprietary_codecs would compile OpenH264 in (WebCodecs' software encoder, WebRTC's
# H.264), and Cisco's patent licence covers only Cisco's own downloaded binary. H.264 is encoded by the graphics card
# or Windows (Media Foundation), which are licensed for it.
$env:GN_DEFINES = ("is_official_build=true proprietary_codecs=true ffmpeg_branding=Chromium chrome_pgo_phase=0 symbol_level=0 media_use_openh264=false rtc_use_h264=false " + $ExtraGn).Trim()
$env:GN_ARGUMENTS = '--ide=vs2022 --sln=cef --filters=//cef/*'
$env:CEF_ARCHIVE_FORMAT = 'tar.bz2'
$env:CEF_USE_GN = '1'
Say "GN_DEFINES: $env:GN_DEFINES"

# Mobius's changes to Chromium (scripts/cef-patches): MP4 without Chrome's FFmpeg decoders (CEF issue 3559 turns off
# the media/BUILD.gn assert), and every AAC profile through Windows' own AAC decoder (Chromium sends only xHE-AAC there),
# with the ADTS header Media Source streams put on each AAC frame taken off first (that decoder is set up for raw AAC),
# and AAC tracks in plain files kept although FFmpeg can't decode them (it leaves their sample format blank).
# The checkout runs first (no build), the patches go on, then the build runs on that checkout.
# No Chromium history and no symbols: tens of GB less on a drive that has little to spare.
$common = @("--download-dir=$Work\code", "--depot-tools-dir=$depot", '--no-chromium-history', "--branch=$branch", "--checkout=$commit", '--x64-build', '--no-debug-build', '--force-clean')
if ($Rebuild) {
  Say 'Building again on the code already here.'
} else {
  Say 'Getting the code (an hour or two)…'
  & $python $automate @common --no-build --no-distrib
  if ($LASTEXITCODE -ne 0) { throw 'Getting the code failed.' }
}
$wants = Select-String -Path (Join-Path $Work 'code\chromium\src\build\vs_toolchain.py') -Pattern "^SDK_VERSION = '([^']+)'" | Select-Object -First 1
if ($wants -and $wants.Matches[0].Groups[1].Value -ne $Sdk) { throw "This Chromium builds with Windows SDK $($wants.Matches[0].Groups[1].Value), not ${Sdk}: install it and run again with -Sdk." }
$src = Join-Path $Work 'code\chromium\src'
foreach ($patch in Get-ChildItem (Join-Path $PSScriptRoot 'cef-patches') -Filter '*.patch' | Sort-Object Name) {
  # Already on (a second run on the same checkout): left as it is. Otherwise it must apply cleanly.
  git -C $src apply --reverse --check $patch.FullName 2>$null
  if ($LASTEXITCODE -eq 0) { Say "$($patch.Name): already on."; continue }
  git -C $src apply --check $patch.FullName
  if ($LASTEXITCODE -ne 0) { throw "$($patch.Name) doesn't fit this Chromium: it needs updating for $($entry.cef_version)." }
  git -C $src apply $patch.FullName
  if ($LASTEXITCODE -ne 0) { throw "$($patch.Name) could not be applied." }
  Say "$($patch.Name): on."
}
# A rebuild skips the step that writes the build's settings, so a setting added since the first build goes into its
# args.gn here (gn reads it again at the next build).
foreach ($folder in 'Release_GN_x64') {
  $gnArgs = Join-Path $src "out\$folder\args.gn"
  if (-not (Test-Path $gnArgs)) { continue }
  $have = Get-Content $gnArgs
  # The file may not end in a line break: start a new line first, or the first added setting joins its last line.
  $text = [IO.File]::ReadAllText($gnArgs)
  if ($text.Length -gt 0 -and -not $text.EndsWith("`n")) { Add-Content -Path $gnArgs -Value "`r`n" -NoNewline }
  foreach ($line in ($env:GN_DEFINES -split ' ' | Where-Object { $_ })) {
    $name = ($line -split '=')[0]
    if (-not ($have | Where-Object { $_ -match "^\s*$name\s*=" })) { Add-Content $gnArgs ($line -replace '=', ' = '); Say "args.gn: added $line" }
  }
}
# The job limit: about one job per 3 GB of free memory, between 1 and the number of cores.
if ($Jobs -le 0) {
  $freeGb = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB
  $Jobs = [Math]::Max(1, [Math]::Min([Environment]::ProcessorCount, [int][Math]::Floor($freeGb / 3)))
}
Say "Building (several hours) with $Jobs jobs at once…"
$common = $common | Where-Object { $_ -ne '--force-clean' }
# Chromium's tools write progress to stderr; that must not stop the script (Windows PowerShell treats it as an error).
$ErrorActionPreference = 'Continue'
$log = Join-Path $Work 'build.log'
# The build runs here rather than inside automate-git, which has no job limit (it calls autoninja with Chromium's
# default). The same three steps it takes: write the build's settings (args.gn) from GN_DEFINES, build libcef and
# its bootstrap programs (the minimal distribution needs nothing else; CEF's sample apps and tests take longer and didn't always compile), and the
# separate sandbox library when the official build makes its folder. Then automate-git only lays out the distribution.
$env:PATH = "$depot;$env:PATH"
$env:DEPOT_TOOLS_UPDATE = '0'
$built = 0
Push-Location (Join-Path $src 'cef')
& $python (Join-Path $src 'cef\tools\gclient_hook.py') 2>&1 | Tee-Object -FilePath $log
$built = $LASTEXITCODE
Pop-Location
Push-Location $src
# bootstrap.exe and bootstrapc.exe too: automate-git adds them on Windows, and the distribution packs them.
$steps = @(
  @{ dir = 'out\Release_GN_x64'; targets = @('libcef', 'bootstrap', 'bootstrapc') },
  @{ dir = 'out\Release_GN_x64_sandbox'; targets = @('cef_sandbox') }
)
foreach ($step in $steps) {
  if ($built -ne 0) { break }
  if (-not (Test-Path (Join-Path $src $step.dir))) { continue }
  $targets = $step.targets
  & (Join-Path $depot 'autoninja.bat') -j $Jobs -C $step.dir @targets 2>&1 | Tee-Object -FilePath $log -Append
  $built = $LASTEXITCODE
}
Pop-Location
# --force-distrib: the CEF checkout itself didn't change, which automate-git would otherwise take as nothing to do.
if ($built -eq 0) {
  & $python $automate @common --no-update --no-build --force-distrib --minimal-distrib --no-distrib-docs 2>&1 | Tee-Object -FilePath $log -Append
  $built = $LASTEXITCODE
}
$ErrorActionPreference = 'Stop'
if ($built -ne 0) { throw "The build failed: see $Work\build.log" }

# ---- 3. Laid out as the shell's build expects (CEF_PATH\<version>\cef_windows_x86_64) ------------------------------
$archive = Get-ChildItem (Join-Path $Work 'code\chromium\src\cef\binary_distrib') -Filter "cef_binary_$Version+*_windows64_minimal.tar.bz2" | Select-Object -First 1
if (-not $archive) { throw 'The build made no minimal distribution.' }
$dest = Join-Path $Out "$Version\cef_windows_x86_64"
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
$unpacked = Join-Path $Work 'unpacked'
if (Test-Path $unpacked) { Remove-Item -Recurse -Force $unpacked }
New-Item -ItemType Directory -Force -Path $unpacked | Out-Null
tar -xjf $archive.FullName -C $unpacked
$root = Get-ChildItem $unpacked -Directory | Select-Object -First 1
# Move-Item renames Release to cef_windows_x86_64, so the folder above it has to be there first.
New-Item -ItemType Directory -Force -Path (Split-Path $dest -Parent) | Out-Null
Move-Item (Join-Path $root.FullName 'Release') $dest
Get-ChildItem (Join-Path $root.FullName 'Resources') | Move-Item -Destination $dest
foreach ($part in 'CMakeLists.txt', 'cmake', 'include', 'libcef_dll', 'CREDITS.html') { Move-Item (Join-Path $root.FullName $part) $dest }
# The cef-dll-sys build checks this file names a version no newer than the one it was made for.
@{ type = 'minimal'; name = $archive.Name; sha1 = (Get-FileHash $archive.FullName -Algorithm SHA1).Hash.ToLower() } | ConvertTo-Json | Set-Content (Join-Path $dest 'archive.json')
Copy-Item $archive.FullName $Out
Say ("Done in {0:N1} hours. Set CEF_PATH={1} and build Mobius; then delete {2}." -f ((Get-Date) - $started).TotalHours, $Out, $Work)
