# Clubhouse IQ HVAC PC fix, 12/8/2026
# Tasks made with schtasks /Create get Windows' default "stop the task if it
# runs longer than 3 days". The BAS scanner and BAS control program were
# restarted 12/3 and Windows stopped them 12/6, so the app showed the HVAC PC
# offline and writes expired. This removes the 3-day limit, has Windows
# restart a task that stops, and starts any task that isn't running.
$out = Join-Path $PSScriptRoot 'results\fix_task_limits.txt'
New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
"Fix task limits $(Get-Date)" | Out-File $out
foreach ($name in 'Clubhouse IQ Gateway', 'Clubhouse IQ BAS Scan', 'Clubhouse IQ BAS Control') {
  $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if (-not $t) { "$name : not installed" | Tee-Object -FilePath $out -Append; continue }
  $s = $t.Settings
  $s.ExecutionTimeLimit = 'PT0S'
  $s.DisallowStartIfOnBatteries = $false
  $s.StopIfGoingOnBatteries = $false
  $s.RestartCount = 999
  $s.RestartInterval = 'PT1M'
  Set-ScheduledTask -TaskName $name -Settings $s | Out-Null
  if ((Get-ScheduledTask -TaskName $name).State -ne 'Running') { Start-ScheduledTask -TaskName $name }
  Start-Sleep -Seconds 2
  $t = Get-ScheduledTask -TaskName $name
  "$name : time limit $($t.Settings.ExecutionTimeLimit), state $($t.State)" | Tee-Object -FilePath $out -Append
}
