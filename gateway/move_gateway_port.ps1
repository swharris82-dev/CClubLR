# Moves the Clubhouse IQ plant gateway off UDP 47809.
# 47809 is Compass's default BACnet/IP port for its Niagara station
# (Alerton Compass Dealer Security Guide, Table 1.1). If anyone turns that
# on, Compass and the gateway would fight over the port and one would stop
# reading with no error. The gateway moves to 47816 (47817 is kept free for
# a gateway test while the task runs).
#
# Changes only the port at the end of "bacnet" > "address" in
# C:\ClubhouseIQ\Gateway\config.json, the gateway's firewall rule, and
# restarts the "Clubhouse IQ Gateway" task. Nothing is written to the BAS.
# Backup: config.json.port-backup.json. Run with -Undo to put it back.
param([int]$NewPort = 47816, [switch]$Undo)

$ErrorActionPreference = 'Stop'
$Dir      = 'C:\ClubhouseIQ\Gateway'
$CfgPath  = "$Dir\config.json"
$Backup   = "$Dir\config.json.port-backup.json"
$Task     = 'Clubhouse IQ Gateway'
$Rule     = 'Clubhouse IQ Gateway (BACnet)'
$ResDir   = Join-Path $PSScriptRoot 'results'
New-Item -ItemType Directory -Force $ResDir | Out-Null
$Out      = Join-Path $ResDir 'gateway_port.txt'
Set-Content $Out "Gateway port change $(Get-Date)" -Encoding UTF8

function Log([string]$m, [string]$color = 'Gray') {
    Write-Host $m -ForegroundColor $color
    Add-Content $Out $m -Encoding UTF8
}

function Owners([int]$p) {
    $eps = @(Get-NetUDPEndpoint -LocalPort $p -ErrorAction SilentlyContinue)
    foreach ($e in $eps) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($e.OwningProcess)" -ErrorAction SilentlyContinue
        $cmd = if ($proc) { $proc.CommandLine } else { '(process gone)' }
        "  UDP $p  pid $($e.OwningProcess)  $($e.LocalAddress)  $cmd"
    }
}

function PortOf([string]$addr) {
    if ($addr -match ':(\d+)$') { [int]$Matches[1] } else { 47808 }
}

function Restart-Gateway {
    # schtasks writes to stderr when the task isn't running; under 'Stop'
    # Windows PowerShell 5.1 would treat that as a fatal error.
    $ErrorActionPreference = 'Continue'
    Log 'Stopping the gateway task...'
    cmd /c "schtasks /End /TN `"$Task`" >nul 2>&1"
    Start-Sleep -Seconds 3
    # Make sure the task's python is gone (not a hand-run copy from the Desktop).
    Get-CimInstance Win32_Process |
        Where-Object { $_.CommandLine -like '*ClubhouseIQ\Gateway*ciq_gateway.py*' -or ($_.CommandLine -like '*ciq_gateway.py*run*' -and $_.ExecutablePath -like 'C:\ClubhouseIQ\Gateway\*') } |
        ForEach-Object { Log "  ended pid $($_.ProcessId)"; Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }
    Start-Sleep -Seconds 2
    Log 'Starting the gateway task...'
    cmd /c "schtasks /Run /TN `"$Task`" >nul 2>&1"
    if ($LASTEXITCODE -ne 0) { Log "WARNING: schtasks could not start '$Task' (exit $LASTEXITCODE)." 'Red' }
    Log 'Waiting 30 seconds for it to open its port and read the plant once...'
    Start-Sleep -Seconds 30
}

function Set-Rule([int]$p) {
    Get-NetFirewallRule -DisplayName $Rule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $Rule -Direction Inbound -Protocol UDP -LocalPort $p -Action Allow -Profile Any | Out-Null
    Log "Firewall: '$Rule' now allows UDP $p"
}

try {
    if (-not (Test-Path $CfgPath)) { throw "Not found: $CfgPath" }
    $raw = [IO.File]::ReadAllText($CfgPath)
    $cfg = $raw.TrimStart([char]0xFEFF) | ConvertFrom-Json
    $old = [string]$cfg.bacnet.address
    if (-not $old) { throw 'config.json has no bacnet.address' }
    $oldPort = PortOf $old
    Log "Current gateway address: $old (port $oldPort)"

    Log ''
    Log 'Before:'
    foreach ($p in 47808, 47809, $NewPort) { $o = @(Owners $p); if ($o) { $o | ForEach-Object { Log $_ } } else { Log "  UDP $p  free" } }

    if ($Undo) {
        if (-not (Test-Path $Backup)) { throw "No backup at $Backup. Nothing to undo." }
        Copy-Item $Backup $CfgPath -Force
        $back = ([IO.File]::ReadAllText($CfgPath).TrimStart([char]0xFEFF) | ConvertFrom-Json).bacnet.address
        Log "Restored config.json from backup: $back" 'Yellow'
        Set-Rule (PortOf $back)
        Restart-Gateway
        $target = PortOf $back
    } else {
        if ($oldPort -eq $NewPort) {
            Log "Already on $NewPort. Nothing to change." 'Green'
            $target = $NewPort
        } else {
            $busy = @(Owners $NewPort)
            if ($busy) { throw "UDP $NewPort is already in use (see above). Stopped without changing anything." }

            $new = ($old -replace ':\d+$', '') + ":$NewPort"
            $needle = '"' + $old + '"'
            $count = ([regex]::Matches($raw, [regex]::Escape($needle))).Count
            if ($count -ne 1) { throw "Found the address $count times in config.json, expected 1. Stopped without changing anything." }

            Copy-Item $CfgPath $Backup -Force
            Log "Backup saved: $Backup"
            $text = $raw.Replace($needle, '"' + $new + '"')
            [IO.File]::WriteAllText($CfgPath, $text, (New-Object Text.UTF8Encoding($false)))
            $null = $text.TrimStart([char]0xFEFF) | ConvertFrom-Json   # still valid JSON
            Log "config.json: bacnet.address $old -> $new" 'Green'
            Set-Rule $NewPort
            Restart-Gateway
        }
        $target = $NewPort
    }

    Log ''
    Log 'After:'
    foreach ($p in 47808, 47809, $target) { $o = @(Owners $p); if ($o) { $o | ForEach-Object { Log $_ } } else { Log "  UDP $p  free" } }

    $mine = @(Owners $target) | Where-Object { $_ -like '*ciq_gateway.py*' }
    if ($mine) { Log "OK: the gateway is on UDP $target." 'Green' }
    else { Log "WARNING: nothing running ciq_gateway.py is on UDP $target yet. Check the log below, then run this again or use -Undo." 'Red' }

    $left = @(Owners 47809) | Where-Object { $_ -like '*ciq_gateway.py*' }
    if ($left -and -not $Undo) {
        Log 'NOTE: a copy of the gateway is still on 47809. It is not the scheduled task (likely the one started by hand from the Desktop). Close that window if it is not needed.' 'Yellow'
    }

    $logFile = "$Dir\gateway.log"
    if (Test-Path $logFile) {
        Log ''
        Log 'Last 15 lines of gateway.log:'
        Get-Content $logFile -Tail 15 | ForEach-Object { Log "  $_" }
    }
}
catch {
    Log "ERROR: $($_.Exception.Message)" 'Red'
    exit 1
}
