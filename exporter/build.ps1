param([switch]$StageForWebsite)
$ErrorActionPreference = 'Stop'
$exporterRoot = $PSScriptRoot
$exporterPython = Join-Path $exporterRoot '.venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $exporterPython)) { throw 'Create exporter/.venv and install requirements.txt first.' }
Push-Location $exporterRoot
try {
    & $exporterPython -m unittest discover -s tests -v
    if ($LASTEXITCODE -ne 0) { throw 'Exporter tests failed.' }
    & $exporterPython -m PyInstaller --noconfirm --onedir --windowed --name ShiyuExporter --collect-data wechatauto --copy-metadata wechatauto-replica --hidden-import win32crypt --hidden-import zstandard --exclude-module cv2 --exclude-module numpy --exclude-module PIL --exclude-module imageio_ffmpeg --exclude-module uiautomation --exclude-module pyautogui --exclude-module comtypes --exclude-module winrt --exclude-module wechatauto.wx --exclude-module wechatauto.guia --exclude-module wechatauto.moment --exclude-module wechatauto.moment_observer --exclude-module wechatauto.auto_download --exclude-module wechatauto.recall --exclude-module wechatauto.msgs --exclude-module wechatauto.utils --exclude-module wechatauto.uia_driver app.py
    if ($LASTEXITCODE -ne 0) { throw 'Windows build failed.' }
    $exporterExe = Join-Path $exporterRoot 'dist/ShiyuExporter/ShiyuExporter.exe'
    $check = Start-Process -FilePath $exporterExe -ArgumentList '--self-test' -PassThru -Wait -WindowStyle Hidden
    if ($check.ExitCode -ne 0) { throw 'Packaged self-test failed.' }
    Copy-Item -LiteralPath (Join-Path $exporterRoot 'README.md') -Destination (Join-Path $exporterRoot 'dist/ShiyuExporter/USAGE.md')
    Compress-Archive -LiteralPath (Join-Path $exporterRoot 'dist/ShiyuExporter') -DestinationPath (Join-Path $exporterRoot 'dist/shiyu-exporter-windows.zip') -Force
    $packageFile = Get-Item -LiteralPath (Join-Path $exporterRoot 'dist/shiyu-exporter-windows.zip')
    if ($packageFile.Length -gt 50MB) { throw 'Package exceeds the Supabase Free 50 MB file limit.' }
    if ($StageForWebsite) {
        $downloadDir = Join-Path (Split-Path -Parent $exporterRoot) 'public/downloads'
        New-Item -ItemType Directory -Path $downloadDir -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $exporterRoot 'dist/shiyu-exporter-windows.zip') -Destination (Join-Path $downloadDir 'shiyu-exporter-windows.zip') -Force
    }
    Get-FileHash -LiteralPath (Join-Path $exporterRoot 'dist/shiyu-exporter-windows.zip') -Algorithm SHA256
} finally {
    Pop-Location
}
