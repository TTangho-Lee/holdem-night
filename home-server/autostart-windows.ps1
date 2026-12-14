# 홀덤 나잇 집 PC 서버: 윈도 작업 스케줄러에 등록·해제·켜기·끄기
#   -Install        로그인할 때 저절로 켜지게 등록하고 지금 켬
#   -Install -Boot  로그인하지 않아도 PC가 켜지면 켬 (관리자 PowerShell 에서 실행해야 함)
#   -Uninstall      끄고 등록 지움
#   -Start / -Stop / -Restart
param([switch]$Install, [switch]$Boot, [switch]$Uninstall, [switch]$Start, [switch]$Stop, [switch]$Restart)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$TaskName = 'HoldemNight Home Server'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Split-Path -Parent $Here
$Vbs = Join-Path $Here 'run-hidden.vbs'

function Stop-Runner {
  try { Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue } catch {}
  # 실행기(node run.cjs)를 끄면 게임 서버와 cloudflared 는 몇 초 안에 따라 꺼져요
  $procs = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -like '*home-server*run.cjs*' -and $_.CommandLine -notlike '*--status*' })
  foreach ($p in $procs) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch {} }
  if ($procs.Count -gt 0) { Start-Sleep -Seconds 3; Write-Host '집 PC 서버를 껐어요' }
}

if ($Stop -or $Restart -or $Uninstall) { Stop-Runner }

if ($Uninstall) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false; Write-Host '자동 실행을 지웠어요' }
  else { Write-Host '등록된 자동 실행이 없어요' }
  exit 0
}

if ($Install) {
  $Node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $Node) { Write-Host 'Node.js 를 찾지 못했어요. 설치하고 다시 해 주세요'; exit 1 }
  $User = "$env:USERDOMAIN\$env:USERNAME"
  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"{0}" "{1}"' -f $Vbs, $Node) -WorkingDirectory $Root
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  if ($Boot) {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) { Write-Host '-Boot 는 관리자 PowerShell 에서 실행해야 해요 (시작 메뉴에서 PowerShell 을 오른쪽 클릭 → 관리자 권한으로 실행)'; exit 1 }
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId $User -LogonType S4U -RunLevel Limited
    $how = 'PC가 켜지면 (로그인하지 않아도)'
  } else {
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $User
    $principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
    $how = '이 계정으로 로그인하면'
  }
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Holdem Night game server + Cloudflare tunnel' -Force | Out-Null
  Write-Host "등록했어요: $how 저절로 켜져요 (작업 스케줄러의 '$TaskName')"
  $Start = $true
}

if ($Start -or $Restart) {
  if (-not (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) { Write-Host '아직 등록되지 않았어요. install-windows.cmd 를 먼저 실행해 주세요'; exit 1 }
  Start-ScheduledTask -TaskName $TaskName
  Write-Host '집 PC 서버를 켰어요'
}
