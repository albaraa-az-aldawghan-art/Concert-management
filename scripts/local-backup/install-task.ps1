param([switch]$AllowPendingFirstBackup)
$ErrorActionPreference = 'Stop'
$backupRoot = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Concert-Backups'
if (-not (Test-Path -LiteralPath (Join-Path $backupRoot 'last-status.json'))) { throw 'Create and verify the initial backup before installing the schedule.' }
$status = Get-Content -Raw -LiteralPath (Join-Path $backupRoot 'last-status.json') | ConvertFrom-Json
if ($status.status -notin @('success','success_with_warnings') -or -not $status.restoreRoundTripVerified) {
  if (-not $AllowPendingFirstBackup) { throw 'Initial backup has not passed verification.' }
  $selfTest = Get-Content -Raw -LiteralPath (Join-Path $backupRoot 'self-test.json') | ConvertFrom-Json
  if (-not $selfTest.passed -or -not $selfTest.windowsKeyRoundTrip) { throw 'Local encryption and recovery-format checks have not passed.' }
}
if ((Get-TimeZone).Id -ne 'Arab Standard Time') { throw 'This schedule requires the Windows time zone to be Riyadh (Arab Standard Time).' }
$runner = Join-Path $PSScriptRoot 'run.ps1'
$powershell = Join-Path $PSHOME 'powershell.exe'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $runner + '"'
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Daily -At '07:00'
$options = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 170) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$name = 'Concert Management - Weekly Backup'
$task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $options -Principal $principal -Description 'Riyadh 07:00-09:50. Local files only. Monday adds source. No Firebase reads. Requires logged-in Windows user. Check Concert-Backups/last-status.json.'
Register-ScheduledTask -TaskName $name -InputObject $task -Force | Out-Null
$registered = Get-ScheduledTask -TaskName $name
$info = Get-ScheduledTaskInfo -TaskName $name
$settingsPath = Join-Path $backupRoot 'settings.json'
$settings = Get-Content -Raw -LiteralPath $settingsPath | ConvertFrom-Json
$settings.time = '07:00'
$settings.day = 'Monday'
[IO.File]::WriteAllText($settingsPath, ($settings | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
[pscustomobject]@{State=$registered.State;NextRunTime=$info.NextRunTime.ToString('s');Trigger=$registered.Triggers[0].StartBoundary;EveryDays=$registered.Triggers[0].DaysInterval} | ConvertTo-Json
