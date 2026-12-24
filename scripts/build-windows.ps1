$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

Write-Host '=== StudyFlow Windows Release Build ===' -ForegroundColor Cyan

function Require-Command([string]$Name, [string]$Hint) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "$Name was not found. $Hint"
  }
}

function Invoke-Native([string]$Program, [string[]]$Arguments) {
  Write-Host ("> {0} {1}" -f $Program, ($Arguments -join ' ')) -ForegroundColor DarkGray
  & $Program @Arguments
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    throw "Command '$Program $($Arguments -join ' ')' failed with exit code $exitCode. Fix the error above before continuing."
  }
}

Require-Command 'node' 'Install Node.js 20 or newer: https://nodejs.org/'
Require-Command 'npm' 'Install npm with Node.js.'
Require-Command 'cargo' 'Install Rust using rustup: https://www.rust-lang.org/tools/install'
Require-Command 'rustc' 'Install the Rust toolchain using rustup.'

$nodeVersion = (node --version).TrimStart('v')
$nodeMajor = [int]($nodeVersion.Split('.')[0])
if ($nodeMajor -lt 20) { throw "Node.js 20 or newer is required. Found $nodeVersion" }

$rustText = rustc --version
Write-Host "Node: $(node --version)" -ForegroundColor DarkGray
Write-Host "Rust: $rustText" -ForegroundColor DarkGray

# Tauri's Windows MSVC target requires Microsoft's C++ linker. Prefer running
# this script from the Visual Studio Developer PowerShell / Native Tools prompt.
$linker = Get-Command 'link.exe' -ErrorAction SilentlyContinue
$compiler = Get-Command 'cl.exe' -ErrorAction SilentlyContinue
if (-not $linker -or -not $compiler) {
  throw @'
Microsoft's MSVC linker/compiler were not found in this terminal.
Install Visual Studio Build Tools with the "Desktop development with C++" workload,
then reopen this project from "Developer PowerShell for Visual Studio" or
"x64 Native Tools Command Prompt for VS" and run this script again.
'@
}
Write-Host "MSVC linker: $($linker.Source)" -ForegroundColor DarkGray

Invoke-Native 'npm' @('install')
Invoke-Native 'npm' @('run', 'build')
Invoke-Native 'npm' @('run', 'tauri:build')

$ReleaseDir = Join-Path $ProjectRoot 'releases'
New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null
$InstallerDir = Join-Path $ProjectRoot 'src-tauri\target\release\bundle\nsis'
if (-not (Test-Path $InstallerDir)) {
  throw "Tauri build succeeded but the NSIS output directory was not found: $InstallerDir"
}
$Installer = Get-ChildItem -Path $InstallerDir -Filter '*setup.exe' -File |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $Installer) {
  throw "No NSIS setup.exe was found in: $InstallerDir"
}
Copy-Item $Installer.FullName (Join-Path $ReleaseDir 'StudyFlow-Setup-x64.exe') -Force

$AppExe = Join-Path $ProjectRoot 'src-tauri\target\release\studyflow.exe'
if (Test-Path $AppExe) {
  Copy-Item $AppExe (Join-Path $ReleaseDir 'StudyFlow-x64.exe') -Force
}

$CopiedInstaller = Join-Path $ReleaseDir 'StudyFlow-Setup-x64.exe'
if (-not (Test-Path $CopiedInstaller)) { throw 'Installer copy verification failed.' }
Write-Host 'Build complete.' -ForegroundColor Green
Write-Host "Installer: $CopiedInstaller" -ForegroundColor Green
if (Test-Path (Join-Path $ReleaseDir 'StudyFlow-x64.exe')) {
  Write-Host "Executable: $(Join-Path $ReleaseDir 'StudyFlow-x64.exe')" -ForegroundColor Green
}
Write-Host 'Next: install the generated setup and perform the manual checks in docs\TEST_REPORT.md.'
