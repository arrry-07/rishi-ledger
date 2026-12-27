param(
  [int]$Port = 4173,
  [switch]$Mumu,
  [switch]$Lan,
  [switch]$NoBrowser,
  [switch]$NoApi,
  [switch]$Restart,
  [int]$ApiPort = 8787,
  [string]$SetupCode = 'dev-local-setup',
  [string]$MumuSerial = '127.0.0.1:16384'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

$branch = ''
try { $branch = (git rev-parse --abbrev-ref HEAD 2>$null).Trim() } catch {}
$url = "http://127.0.0.1:$Port/"

function Get-PortPid([int]$TargetPort) {
  try {
    $conn = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) { return [int]$conn.OwningProcess }
  } catch {}
  return $null
}

function Get-LanIp {
  try {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*' -and
        $_.InterfaceAlias -notmatch 'Loopback|WSL|vEthernet|Docker|Meta|Mihomo|Clash|Tailscale'
      } |
      Select-Object -ExpandProperty IPAddress
    return ($ips | Select-Object -First 1)
  } catch {
    return $null
  }
}

function Setup-MumuReverse([int]$TargetPort, [string]$Serial) {
  $adb = Get-Command adb -ErrorAction SilentlyContinue
  if (-not $adb) {
    Write-Warning '未在 PATH 中找到 adb，已跳过 MuMu 端口转发（电脑浏览器仍可正常热更新）。'
    return
  }
  $devices = & adb devices 2>$null
  if ($devices -notmatch [regex]::Escape($Serial)) {
    & adb connect $Serial 2>$null | Out-Null
    $devices = & adb devices 2>$null
  }
  if ($devices -match "$([regex]::Escape($Serial))\s+device") {
    & adb -s $Serial reverse "tcp:$TargetPort" "tcp:$TargetPort" | Out-Null
    Write-Host "[MuMu] 已完成端口转发：模拟器浏览器访问 $url 即可实时热更新" -ForegroundColor Green
  } else {
    Write-Warning "[MuMu] 未检测到在线模拟器 $Serial，已跳过端口转发。"
  }
}

Write-Host "=== 日拾本地热更新 (HMR) ===" -ForegroundColor Cyan
Write-Host "目录：$RepoRoot"
if ($branch) { Write-Host "分支：$branch" }
Write-Host "固定端口：$Port（固定端口可保证浏览器 API Key 与本地设置不串库）"

if ($Mumu) {
  Setup-MumuReverse -TargetPort $Port -Serial $MumuSerial
}

$existingPid = Get-PortPid -TargetPort $Port
if ($existingPid) {
  $procInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$existingPid" -ErrorAction SilentlyContinue
  $procCmd = if ($procInfo) { [string]$procInfo.CommandLine } else { '' }
  $normRoot = $RepoRoot.TrimEnd('\', '/').ToLowerInvariant()
  $normCmd = $procCmd.Replace('/', '\').ToLowerInvariant()
  $isSameRepo = $normCmd.Contains($normRoot)
  $isViteNode = $procInfo -and $procInfo.Name -match '^node(\.exe)?$' -and $normCmd -match 'vite'

  $hasPresetProxy = -not [string]::IsNullOrWhiteSpace($env:VITE_DEV_API_PROXY)
  $needApiRestart = (-not $NoApi) -and (-not $hasPresetProxy) -and (-not (Get-PortPid -TargetPort $ApiPort))
  if ($Restart -or $needApiRestart -or (-not $isSameRepo -and $isViteNode)) {
    if (-not $isSameRepo) {
      Write-Host "检测到端口 $Port 正被其他目录的旧 Vite（PID=$existingPid）占用，正在自动切换为当前目录…" -ForegroundColor Yellow
    } elseif ($needApiRestart) {
      Write-Host "检测到本地账号/D1 接口（$ApiPort）未运行，正在重启热更新服务并拉起接口代理…" -ForegroundColor Yellow
    } else {
      Write-Host "端口 $Port 已被进程 PID=$existingPid 占用，正在重启热更新服务…" -ForegroundColor Yellow
    }
    Stop-Process -Id $existingPid -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
  } elseif (-not $isSameRepo) {
    Write-Error "端口 $Port 被非 Vite 进程（PID=$existingPid，$($procInfo.Name)）占用，请手动关闭或传 -Port 指定其他端口。"
    exit 1
  } else {
    Write-Host "端口 $Port 已在运行当前目录的热更新服务（PID=$existingPid）。" -ForegroundColor Green
    Write-Host "若需强制重启，请加参数：-Restart" -ForegroundColor DarkGray
    if (-not $NoBrowser) {
      Start-Process $url
    }
    exit 0
  }
}

if (-not (Test-Path (Join-Path $RepoRoot 'node_modules'))) {
  Write-Error '当前目录缺少 node_modules，请先运行 npm install。'
  exit 1
}

node scripts/copy-pdf-vendor.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$bindHost = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
Write-Host "本地地址：$url" -ForegroundColor Green
if ($Lan) {
  $lanIp = Get-LanIp
  if ($lanIp) { Write-Host "局域网地址：http://${lanIp}:${Port}/" -ForegroundColor Green }
}
Write-Host "提示：按 Ctrl+C 即可停止；若浏览器残留旧版缓存，按 Ctrl+Shift+R 硬刷新。" -ForegroundColor DarkGray

$viteBin = Join-Path $RepoRoot 'node_modules\.bin\vite.cmd'
$viteArgs = @('--host', $bindHost, '--port', "$Port", '--strictPort')
if (-not $NoBrowser) {
  $viteArgs += '--open'
}

$wranglerProc = $null
$hasPresetProxy = -not [string]::IsNullOrWhiteSpace($env:VITE_DEV_API_PROXY)
try {
  if ($hasPresetProxy) {
    Write-Host "已保留预设远端代理 VITE_DEV_API_PROXY=$($env:VITE_DEV_API_PROXY)" -ForegroundColor Green
  } elseif (-not $NoApi) {
    $localWrangler = Join-Path $RepoRoot 'node_modules\.bin\wrangler.cmd'
    $wranglerExe = $null
    $wranglerPrefix = @()
    if (Test-Path $localWrangler) {
      $wranglerExe = $localWrangler
    } elseif (Get-Command wrangler -ErrorAction SilentlyContinue) {
      $wranglerExe = (Get-Command wrangler).Source
    } elseif (Get-Command npx.cmd -ErrorAction SilentlyContinue) {
      $wranglerExe = (Get-Command npx.cmd).Source
      $wranglerPrefix = @('--no-install', 'wrangler')
    } elseif (Get-Command npx -ErrorAction SilentlyContinue) {
      $wranglerExe = (Get-Command npx).Source
      $wranglerPrefix = @('--no-install', 'wrangler')
    }
    $d1Dir = Join-Path $RepoRoot '.wrangler\rishi-local-d1'
    $apiPid = Get-PortPid -TargetPort $ApiPort
    if (-not $apiPid -and $wranglerExe) {
      Write-Host "正在初始化本地 D1 数据库并启动账号/同步接口（127.0.0.1:$ApiPort）…" -ForegroundColor Cyan
      $migArgs = @($wranglerPrefix) + @('d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', $d1Dir)
      $migOut = & $wranglerExe @migArgs 2>&1
      if ($LASTEXITCODE -ne 0 -and $wranglerPrefix.Count -gt 0) {
        $wranglerPrefix = @('-y', 'wrangler')
        $migArgs = @($wranglerPrefix) + @('d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', $d1Dir)
        $migOut = & $wranglerExe @migArgs 2>&1
      }
      if ($LASTEXITCODE -ne 0 -and $migOut) {
        Write-Warning ("本地 D1 迁移输出：" + (($migOut | Out-String).Trim()))
      }
      if ($LASTEXITCODE -eq 0) {
        $inspectorPort = $ApiPort + 100
        $devArgs = @($wranglerPrefix) + @(
          'dev', '--local', '--ip', '127.0.0.1', '--port', "$ApiPort",
          '--inspector-port', "$inspectorPort", '--persist-to', $d1Dir,
          '--var', "SETUP_CODE:$SetupCode"
        )
        $wranglerProc = Start-Process -FilePath $wranglerExe -ArgumentList $devArgs -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden
        $apiReady = $false
        for ($i = 0; $i -lt 60; $i++) {
          Start-Sleep -Milliseconds 400
          if (Get-PortPid -TargetPort $ApiPort) { $apiReady = $true; break }
        }
        if ($apiReady) {
          $env:VITE_DEV_API_PROXY = "http://127.0.0.1:$ApiPort"
          Write-Host "本地账号与 D1 云同步已就绪（首次创建本地测试账本开启口令：$SetupCode）" -ForegroundColor Green
        } else {
          Write-Warning '本地 D1 接口启动超时，本次仅启动前端与 AI 转发。'
        }
      } else {
        Write-Warning '本地 D1 迁移执行失败，本次仅启动前端与 AI 转发。'
      }
    } elseif ($apiPid) {
      $env:VITE_DEV_API_PROXY = "http://127.0.0.1:$ApiPort"
      Write-Host "已复用本地账号/D1 接口（127.0.0.1:$ApiPort，PID=$apiPid）" -ForegroundColor Green
    } else {
      Write-Warning '未找到 wrangler / npx，本次仅启动前端与 AI 转发。'
    }
  }
  & $viteBin @viteArgs
  exit $LASTEXITCODE
} finally {
  if ($wranglerProc) {
    if (-not $wranglerProc.HasExited) {
      & taskkill /PID $wranglerProc.Id /T /F 2>$null | Out-Null
    }
    foreach ($p in @($ApiPort, ($ApiPort + 100))) {
      $childApiPid = Get-PortPid -TargetPort $p
      if ($childApiPid) { & taskkill /PID $childApiPid /T /F 2>$null | Out-Null }
    }
  }
}
