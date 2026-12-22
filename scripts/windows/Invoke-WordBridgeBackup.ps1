<#
.SYNOPSIS
    Creates a verified online SQLite backup of WordBridge Coach v2 and prunes old snapshots.
.DESCRIPTION
    Invokes `wordbridge.exe backup` (which runs SQLite `VACUUM INTO` and verifies
    `PRAGMA integrity_check == ok`) into `%LOCALAPPDATA%\WordBridgeCoach\backups`,
    retaining the most recent N backups (default 30). Output snapshots are standalone
    SQLite files compatible with Restic, Litestream, or Windows Task Scheduler.
.PARAMETER DataRoot
    Application data directory containing wordbridge.db (default: %LOCALAPPDATA%\WordBridgeCoach).
.PARAMETER BackupDir
    Destination directory for backup snapshots (default: <DataRoot>\backups).
.PARAMETER Keep
    Number of recent snapshots to retain (default: 30).
.PARAMETER BinaryPath
    Path to wordbridge.exe (default: <repo>\target\release\wordbridge.exe).
#>
[CmdletBinding()]
param(
    [string]$DataRoot = (Join-Path $env:LOCALAPPDATA "WordBridgeCoach"),
    [string]$BackupDir = "",
    [ValidateRange(1, 3650)]
    [int]$Keep = 30,
    [string]$BinaryPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if ([string]::IsNullOrWhiteSpace($BinaryPath)) {
    $BinaryPath = Join-Path $RepoRoot "target\release\wordbridge.exe"
}
if (-not (Test-Path $BinaryPath)) {
    throw "wordbridge.exe not found at '$BinaryPath'. Build it first with: cargo build --release -p wb-server"
}

$DbPath = Join-Path $DataRoot "wordbridge.db"
if (-not (Test-Path $DbPath)) {
    throw "WordBridge database not found at '$DbPath'."
}

if ([string]::IsNullOrWhiteSpace($BackupDir)) {
    $BackupDir = Join-Path $DataRoot "backups"
}
New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$BackupFile = Join-Path $BackupDir "wordbridge-$Timestamp.db"

Write-Host "Running verified SQLite backup -> $BackupFile" -ForegroundColor Cyan
& $BinaryPath backup --db $DbPath --output $BackupFile
if ($LASTEXITCODE -ne 0) {
    throw "wordbridge.exe backup failed with exit code $LASTEXITCODE"
}

if (-not (Test-Path $BackupFile)) {
    throw "Backup completed without creating expected file '$BackupFile'."
}

# Prune backups older than the newest $Keep files
$Snapshots = @(Get-ChildItem -Path $BackupDir -Filter "wordbridge-*.db" -File | Sort-Object LastWriteTimeUtc -Descending)
if ($Snapshots.Count -gt $Keep) {
    $ToDelete = $Snapshots | Select-Object -Skip $Keep
    foreach ($OldFile in $ToDelete) {
        Remove-Item -Path $OldFile.FullName -Force
        Write-Host "Pruned old backup: $($OldFile.Name)" -ForegroundColor DarkGray
    }
}

$SizeKB = [math]::Round((Get-Item $BackupFile).Length / 1KB, 1)
Write-Host "Backup verified OK ($SizeKB KB). Retained $([math]::Min($Snapshots.Count, $Keep)) of max $Keep snapshots." -ForegroundColor Green
exit 0
