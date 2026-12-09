<#
.SYNOPSIS
  Zero-downtime deploy of leetwrapped (Rust API + Next.js web) under pm2 on this machine.

.DESCRIPTION
  Traffic path: Cloudflare tunnel -> Next.js :3000 -> /api rewrite -> Rust API (:8080 or :8081).

  API  (blue/green): the new build starts on the idle port next to the old one, must pass
                     /api/health, then the web is switched to it and the old API is stopped.
  Web  (rolling):    2 Next.js workers in pm2 cluster mode; `pm2 reload` starts a new worker
                     before it stops an old one, so :3000 always answers.
  Builds never touch live files: the web builds into .next-<color>, the API runs from a copy
  of the exe (backend\bin\api-<color>.exe). Any failure aborts and leaves the old version live.

  Run from an elevated PowerShell (the one where `pm2 ls` works):
      powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1
  Options:
      -SkipPull    deploy the working tree as it is (no git pull)
      -SkipApi     only redeploy the web (frontend-only change)

  The very first run converts the old single-process web to cluster mode, which needs one
  restart of :3000 (a few seconds). Every run after that has no downtime.
#>
param(
    [switch]$SkipPull,
    [switch]$SkipApi
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Frontend = Join-Path $Root "frontend"
$Backend = Join-Path $Root "backend"
$StateFile = Join-Path $PSScriptRoot ".state.json"

$Ports = @{ blue = 8080; green = 8081 }
$WebPort = 3000
$WebInstances = 2

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "`nDEPLOY ABORTED: $msg" -ForegroundColor Red; exit 1 }

function Invoke-Native {
    param([string]$What, [scriptblock]$Cmd)
    & $Cmd
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" }
}

function Test-Http([string]$Url) {
    try {
        $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
        return $r.StatusCode -ge 200 -and $r.StatusCode -lt 400
    } catch { return $false }
}

function Wait-Http([string]$Url, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Http $Url) { return $true }
        Start-Sleep -Milliseconds 700
    }
    return $false
}

# PowerShell 5.1's ConvertFrom-Json rejects pm2's process list (it has keys that differ
# only by case, e.g. username/USERNAME), so Node.js reads it and returns just what we need.
$PmListJs = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const i=s.indexOf('[{');" +
    "const a=i<0?[]:JSON.parse(s.slice(i));" +
    "console.log(JSON.stringify(a.map(p=>({name:p.name,mode:p.pm2_env&&p.pm2_env.exec_mode}))))})"

function Get-PmApps {
    $json = (& pm2 jlist | node -e $PmListJs) -join ""
    if ($LASTEXITCODE -ne 0 -or -not $json) { throw "could not read the pm2 process list" }
    # 5.1 returns a JSON array as a single object; enumerate it into separate items.
    $parsed = ConvertFrom-Json $json
    return @(foreach ($a in $parsed) { $a })
}

function Get-PmNames { return @(Get-PmApps | ForEach-Object { $_.name }) }

function Get-PmMode([string]$Name) {
    $app = Get-PmApps | Where-Object { $_.name -eq $Name } | Select-Object -First 1
    if ($app) { return $app.mode }
    return $null
}

function Write-PmFile([string]$Path, [hashtable]$App) {
    @{ apps = @($App) } | ConvertTo-Json -Depth 6 | Set-Content -Path $Path -Encoding ascii
}

function Remove-PmApp([string]$Name) {
    if ((Get-PmNames) -contains $Name) {
        & pm2 delete $Name | Out-Null
    }
}

# ---------------------------------------------------------------- preflight
Write-Step "Preflight"
& pm2 ping | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "pm2 is not reachable. Run this from the elevated PowerShell where 'pm2 ls' works." }

$state = if (Test-Path $StateFile) { Get-Content $StateFile -Raw | ConvertFrom-Json } else { $null }
$active = if ($state) { $state.color } else { "legacy" }          # legacy = the original single-process setup
$next = if ($active -eq "blue") { "green" } else { "blue" }
if ($active -eq "legacy") { $next = "green" }                     # legacy API already owns :8080 (= blue's port)

$oldApiName = if ($active -eq "legacy") { "leetwrapped-api" } else { "leetwrapped-api-$active" }
$newApiName = "leetwrapped-api-$next"
$oldApiPort = if ($active -eq "legacy") { 8080 } else { $Ports[$active] }

if ($SkipApi) {
    if ($active -eq "legacy") { Fail "-SkipApi needs one full deploy first." }
    $next = $active
    $newApiName = $oldApiName
}
$newApiPort = $Ports[$next]
# The web build folder alternates on its own, so even a web-only deploy never builds
# into the folder that is being served.
$liveDist = if ($state -and $state.dist) { $state.dist } else { ".next" }
$distDir = if ($liveDist -eq ".next-blue") { ".next-green" } else { ".next-blue" }
Write-Host "Live: $active   ->   Deploying: $next (API :$newApiPort, web build $distDir)"

if (-not (Test-Http "http://127.0.0.1:$WebPort/")) {
    Write-Host "Warning: the site on :$WebPort is not answering right now." -ForegroundColor Yellow
}

# ---------------------------------------------------------------- code
if (-not $SkipPull) {
    Write-Step "Pulling latest code"
    Push-Location $Root
    try { Invoke-Native "git pull" { git pull --ff-only } } catch { Pop-Location; Fail $_ }
    Pop-Location
}
$commit = (git -C $Root rev-parse --short HEAD).Trim()

# ---------------------------------------------------------------- API (blue/green)
$apiEnv = [ordered]@{
    PORT           = "$newApiPort"
    DATABASE_URL   = "sqlite:" + ((Join-Path $Backend "data\leetwrapped.db") -replace "\\", "/")
    TRUST_PROXY    = "1"
    REAL_IP_HEADER = "cf-connecting-ip"
    RUST_LOG       = "info,tower_http=debug"
}
# Optional extra/secret settings (e.g. PROXY_URLS) live in a git-ignored file.
$localEnvFile = Join-Path $PSScriptRoot "api.env.local.json"
if (Test-Path $localEnvFile) {
    (Get-Content $localEnvFile -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $apiEnv[$_.Name] = "$($_.Value)" }
}

if (-not $SkipApi) {
    Write-Step "Building API (release)"
    $built = Join-Path $Backend "target\release\lc-wrapped-api.exe"
    # The legacy process runs this exact file; Windows allows renaming a running exe,
    # which lets cargo write a fresh one.
    Get-ChildItem (Join-Path $Backend "target\release") -Filter "lc-wrapped-api.exe.old-*" -ErrorAction SilentlyContinue |
        ForEach-Object { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue }
    if (Test-Path $built) {
        try { Move-Item $built "$built.old-$(Get-Date -Format yyyyMMddHHmmss)" -Force } catch { }
    }
    Push-Location $Backend
    try { Invoke-Native "cargo build" { cargo build --release } } catch { Pop-Location; Fail $_ }
    Pop-Location

    Remove-PmApp $newApiName                                      # a leftover from a failed run
    $binDir = Join-Path $Backend "bin"
    New-Item -ItemType Directory -Force $binDir | Out-Null
    $exe = Join-Path $binDir "api-$next.exe"
    Copy-Item $built $exe -Force

    Write-Step "Starting $newApiName on :$newApiPort (old API keeps serving)"
    $apiFile = Join-Path $PSScriptRoot ".pm2-api-$next.json"
    Write-PmFile $apiFile @{
        name        = $newApiName
        script      = $exe
        interpreter = "none"
        cwd         = $Backend
        exec_mode   = "fork"
        autorestart = $true
        env         = $apiEnv
    }
    & pm2 start $apiFile | Out-Null
    if (-not (Wait-Http "http://127.0.0.1:$newApiPort/api/health" 90)) {
        Remove-PmApp $newApiName
        Fail "new API never became healthy on :$newApiPort (see: pm2 logs $newApiName). Old version is still live."
    }
    Write-Host "API $next is healthy."
}

# ---------------------------------------------------------------- web build
Write-Step "Building web into $distDir"
Push-Location $Frontend
$lockHash = (Get-FileHash (Join-Path $Frontend "package-lock.json")).Hash
$prevLock = if ($state) { $state.lockHash } else { $lockHash }    # legacy: node_modules already matches
try {
    if ($lockHash -ne $prevLock) {
        Write-Host "package-lock.json changed: installing dependencies"
        Invoke-Native "npm install" { npm install --no-audit --no-fund }
    }
    $env:NEXT_DIST_DIR = $distDir
    $env:API_URL = "http://127.0.0.1:$newApiPort"
    $env:NODE_ENV = "production"
    Invoke-Native "next build" { npm run build }
} catch {
    Pop-Location
    if (-not $SkipApi) { Remove-PmApp $newApiName }
    Fail "web build failed: $_. Old version is still live."
} finally {
    Remove-Item Env:NEXT_DIST_DIR, Env:API_URL, Env:NODE_ENV -ErrorAction SilentlyContinue
}
Pop-Location

# ---------------------------------------------------------------- web switch
$webFile = Join-Path $PSScriptRoot ".pm2-web.json"
Write-PmFile $webFile @{
    name           = "leetwrapped-web"
    script         = (Join-Path $Frontend "node_modules\next\dist\bin\next")
    args           = "start -p $WebPort"
    cwd            = $Frontend
    exec_mode      = "cluster"
    instances      = $WebInstances
    listen_timeout = 20000
    kill_timeout   = 10000
    env            = @{
        NODE_ENV      = "production"
        NEXT_DIST_DIR = $distDir
        API_URL       = "http://127.0.0.1:$newApiPort"
    }
}

if ((Get-PmMode "leetwrapped-web") -eq "cluster_mode") {
    Write-Step "Rolling reload of web (one worker at a time)"
    Invoke-Native "pm2 reload" { pm2 reload $webFile --update-env }
} else {
    Write-Step "One-time switch of web to cluster mode (brief restart of :$WebPort)"
    Remove-PmApp "leetwrapped-web"
    Invoke-Native "pm2 start web" { pm2 start $webFile }
}

if (-not (Wait-Http "http://127.0.0.1:$WebPort/" 60)) {
    Fail "web is not answering on :$WebPort after the switch. Check: pm2 logs leetwrapped-web. The old API ($oldApiName) is left running."
}
if (-not (Wait-Http "http://127.0.0.1:$WebPort/api/health" 30)) {
    Fail "web is up but /api does not reach the new API. Old API ($oldApiName) is left running."
}
Write-Host "Web is serving the new build."

# ---------------------------------------------------------------- retire old API
if (-not $SkipApi) {
    Write-Step "Draining and stopping old API ($oldApiName)"
    Start-Sleep -Seconds 15                                      # let in-flight requests finish
    Remove-PmApp $oldApiName
}

& pm2 save | Out-Null

@{ color = $next; dist = $distDir; lockHash = $lockHash; commit = $commit; deployedAt = (Get-Date).ToString("s") } |
    ConvertTo-Json | Set-Content -Path $StateFile -Encoding ascii

Write-Host "`nDeployed $commit as '$next' (API :$newApiPort, web $distDir)." -ForegroundColor Green
