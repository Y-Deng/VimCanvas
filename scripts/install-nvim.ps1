[CmdletBinding()]
param(
    [string]$Version = "v0.12.6"
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$vendorRoot = Join-Path $projectRoot "vendor\nvim"
$binaryPath = Join-Path $vendorRoot "nvim-win64\bin\nvim.exe"

if (Test-Path -LiteralPath $binaryPath) {
    Write-Host "Portable Neovim already exists: $binaryPath"
    exit 0
}

New-Item -ItemType Directory -Force -Path $vendorRoot | Out-Null
$release = if ($Version -eq "latest") {
    Invoke-RestMethod -Uri "https://api.github.com/repos/neovim/neovim/releases/latest" -Headers @{ "User-Agent" = "VimCanvas-Demo" }
} else {
    Invoke-RestMethod -Uri "https://api.github.com/repos/neovim/neovim/releases/tags/$Version" -Headers @{ "User-Agent" = "VimCanvas-Demo" }
}
$asset = $release.assets | Where-Object { $_.name -eq "nvim-win64.zip" } | Select-Object -First 1
if (-not $asset) {
    throw "Release $($release.tag_name) does not contain nvim-win64.zip"
}

$archivePath = Join-Path ([System.IO.Path]::GetTempPath()) "vimcanvas-$($release.tag_name)-nvim-win64.zip"
try {
    Write-Host "Downloading Neovim $($release.tag_name)..."
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archivePath -Headers @{ "User-Agent" = "VimCanvas-Demo" }
    $expectedHash = if ($Version -eq 'v0.12.6') { '4e12b7103b601ffc8f25954b4da100f339faa73dccb69a5b135e897fa3d893ed' } else { ($asset.digest -replace '^sha256:', '') }
    if (-not $expectedHash -or (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
        throw 'Neovim archive checksum mismatch or missing official digest'
    }
    Expand-Archive -LiteralPath $archivePath -DestinationPath $vendorRoot -Force
} finally {
    if (Test-Path -LiteralPath $archivePath) {
        Remove-Item -LiteralPath $archivePath -Force
    }
}

if (-not (Test-Path -LiteralPath $binaryPath)) {
    throw "Neovim extraction completed but nvim.exe was not found at $binaryPath"
}
Write-Host "Installed Neovim $($release.tag_name): $binaryPath"
