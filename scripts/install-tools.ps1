$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$toolRoot = Join-Path $projectRoot 'vendor/tools'
$toolBin = Join-Path $toolRoot 'bin'
New-Item -ItemType Directory -Force -Path $toolBin | Out-Null
$packages = @(
  @{ Name='fd'; Url='https://github.com/sharkdp/fd/releases/download/v10.5.0/fd-v10.5.0-x86_64-pc-windows-msvc.zip' },
  @{ Name='rg'; Url='https://github.com/BurntSushi/ripgrep/releases/download/15.2.0/ripgrep-15.2.0-x86_64-pc-windows-msvc.zip' },
  @{ Name='lazygit'; Url='https://github.com/jesseduffield/lazygit/releases/download/v0.66.0/lazygit_0.66.0_windows_x86_64.zip' },
  @{ Name='fzf'; Url='https://github.com/junegunn/fzf/releases/download/v0.74.5/fzf-0.74.5-windows_amd64.zip' }
)
foreach ($package in $packages) {
  if (Test-Path -LiteralPath (Join-Path $toolBin ($package.Name + '.exe'))) { continue }
  $archive = Join-Path $toolRoot ($package.Name + '.zip')
  Invoke-WebRequest -Uri $package.Url -OutFile $archive
  $expanded = Join-Path $toolRoot $package.Name
  Expand-Archive -LiteralPath $archive -DestinationPath $expanded -Force
  $executable = Get-ChildItem -LiteralPath $expanded -Recurse -Filter ($package.Name + '.exe') -File | Select-Object -First 1
  Copy-Item -LiteralPath $executable.FullName -Destination $toolBin
}
$treeSitter = Join-Path $toolBin 'tree-sitter.exe'
if (-not (Test-Path -LiteralPath $treeSitter)) {
  $archive = Join-Path $toolRoot 'tree-sitter.gz'
  Invoke-WebRequest -Uri 'https://github.com/tree-sitter/tree-sitter/releases/download/v0.27.1/tree-sitter-windows-x64.gz' -OutFile $archive
  $inputStream = [IO.File]::OpenRead($archive)
  $gzipStream = [IO.Compression.GzipStream]::new($inputStream, [IO.Compression.CompressionMode]::Decompress)
  $outputStream = [IO.File]::Create($treeSitter)
  try { $gzipStream.CopyTo($outputStream) } finally { $outputStream.Dispose(); $gzipStream.Dispose(); $inputStream.Dispose() }
}
& (Join-Path $toolBin 'fd.exe') --version
& (Join-Path $toolBin 'rg.exe') --version | Select-Object -First 1
& $treeSitter --version
