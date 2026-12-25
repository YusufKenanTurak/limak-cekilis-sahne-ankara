# 4578 portundaki Ankara sahnesi sürecini ve onu yeniden açan baslat-ankara.ps1 döngüsünü durdurur.
# Yönetici PowerShell gerekir. /cekilis-sahne sürecine ve onun baslat.ps1 döngüsüne dokunmaz.
$ErrorActionPreference = 'Continue'
$listeners = @(Get-NetTCPConnection -LocalPort 4578 -State Listen -ErrorAction SilentlyContinue)
foreach ($row in $listeners) {
  $nodeId = [int]$row.OwningProcess
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$nodeId"
  $parentId = 0
  if ($proc) { $parentId = [int]$proc.ParentProcessId }
  if ($parentId -gt 4) {
    Write-Output "ebeveyn $parentId"
    Stop-Process -Id $parentId -Force -ErrorAction SilentlyContinue
  }
  Write-Output "node $nodeId"
  Stop-Process -Id $nodeId -Force -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*scripts\baslat-ankara.ps1*' } | ForEach-Object {
  Write-Output "dongu $($_.ProcessId)"
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 1
$left = @(Get-NetTCPConnection -LocalPort 4578 -State Listen -ErrorAction SilentlyContinue)
if ($left.Count -eq 0) { Write-Output '4578 bos' } else { Write-Output '4578 hala dolu' }
