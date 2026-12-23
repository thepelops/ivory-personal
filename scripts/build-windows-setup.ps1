$ErrorActionPreference = 'Stop'

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RootDir

$CargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path $CargoBin) {
    $env:PATH = "$CargoBin;$env:PATH"
}

$Required = @(
    @{ Name = 'Node.js'; Cmd = 'node'; Args = @('--version') },
    @{ Name = 'npm'; Cmd = 'npm.cmd'; Args = @('--version') },
    @{ Name = 'Rust (rustc)'; Cmd = 'rustc'; Args = @('--version') },
    @{ Name = 'Cargo'; Cmd = 'cargo'; Args = @('--version') }
)

foreach ($Tool in $Required) {
    try {
        $null = & $Tool.Cmd @($Tool.Args) 2>$null
        if ($LASTEXITCODE -ne 0) {
            throw "$($Tool.Name) doğrulanamadı."
        }
        Write-Host "OK $($Tool.Name)"
    } catch {
        Write-Error "EKSİK $($Tool.Name). Windows NSIS kurulumu için Node.js ve Rust (MSVC toolchain + Windows SDK + WebView2) kurulu olmalıdır."
        exit 1
    }
}

Write-Host '==> Windows NSIS kurulum paketi derleniyor (npm run desktop:build:windows)...'
& npm.cmd run desktop:build:windows
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

$ReleaseDir = Join-Path $RootDir 'dist-releases'
New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null

$NsisDir = Join-Path $RootDir 'src-tauri\target\release\bundle\nsis'
$Installers = Get-ChildItem -Path $NsisDir -Filter '*-setup.exe' -File -ErrorAction SilentlyContinue

if (-not $Installers) {
    Write-Error "HATA: $NsisDir altında *-setup.exe bulunamadı."
    exit 1
}

foreach ($File in $Installers) {
    Copy-Item -Path $File.FullName -Destination (Join-Path $ReleaseDir $File.Name) -Force
    Write-Host "Kopyalandı: dist-releases\$($File.Name)"
}
