<#
.SYNOPSIS
    Starts WordBridge Coach v2 (`wordbridge.exe`) locally on Windows without Docker.
.DESCRIPTION
    Launches `target\release\wordbridge.exe serve` bound to loopback (default 127.0.0.1:3007),
    storing SQLite state and audio caches under `%LOCALAPPDATA%\WordBridgeCoach`.
.PARAMETER HostAddress
    Bind host address (default: 127.0.0.1). Non-loopback hosts require -AuthToken or WORDBRIDGE_AUTH_TOKEN.
.PARAMETER Port
    Bind TCP port (default: 3007).
.PARAMETER DataRoot
    Application data directory for SQLite DB and backups (default: %LOCALAPPDATA%\WordBridgeCoach).
.PARAMETER ContentDir
    Seed content directory containing lexicon/courses (default: <repo>\data).
.PARAMETER AuthToken
    Optional bearer token for API protection (required when binding outside loopback).
.PARAMETER OpenBrowser
    Opens http://<HostAddress>:<Port> in the default browser after startup.
#>
[CmdletBinding()]
param(
    [string]$HostAddress = "127.0.0.1",
    [int]$Port = 3007,
    [string]$DataRoot = (Join-Path $env:LOCALAPPDATA "WordBridgeCoach"),
    [string]$ContentDir = "",
    [string]$AuthToken = "",
    [switch]$OpenBrowser
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$BinaryPath = Join-Path $RepoRoot "target\release\wordbridge.exe"

if (-not (Test-Path $BinaryPath)) {
    throw "wordbridge.exe not found at '$BinaryPath'. Build it first with: cd frontend && npm run build && cd .. && cargo build --release -p wb-server"
}

if ([string]::IsNullOrWhiteSpace($ContentDir)) {
    $ContentDir = Join-Path $RepoRoot "data"
}

New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null
$DbPath = Join-Path $DataRoot "wordbridge.db"

$ArgsList = @(
    "serve",
    "--host", $HostAddress,
    "--port", "$Port",
    "--db", $DbPath,
    "--data-dir", $ContentDir
)

if (-not [string]::IsNullOrWhiteSpace($AuthToken)) {
    $ArgsList += @("--auth-token", $AuthToken)
}

$Url = "http://${HostAddress}:${Port}"
Write-Host "Starting WordBridge Coach v2 at $Url" -ForegroundColor Cyan
Write-Host "Database: $DbPath" -ForegroundColor DarkGray

if ($OpenBrowser) {
    Start-Job -ScriptBlock {
        param($TargetUrl)
        for ($i = 0; $i -lt 30; $i++) {
            try {
                $resp = Invoke-WebRequest -Uri "$TargetUrl/health" -UseBasicParsing -TimeoutSec 2
                if ($resp.StatusCode -eq 200) {
                    Start-Process $TargetUrl
                    return
                }
            } catch {
                Start-Sleep -Milliseconds 300
            }
        }
        Start-Process $TargetUrl
    } -ArgumentList $Url | Out-Null
}

& $BinaryPath @ArgsList
exit $LASTEXITCODE
