# Install the pinned Hugo and Asciidoctor.js tools for this project (no Ruby needed).
$ErrorActionPreference = 'Stop'
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64' -or $env:OS -ne 'Windows_NT') {
    throw 'This setup script supports 64-bit Windows. See README.md for manual setup.'
}
Get-Command node, npm, python -ErrorAction Stop | Out-Null
node --version
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 'Install Python 3.11 or later.')"
if ($LASTEXITCODE -ne 0) { throw 'Python 3.11 or later is required.' }

$project = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $project '.tools'
if (Test-Path -LiteralPath $tools) {
    if ((Test-Path -LiteralPath (Join-Path $tools 'hugo.exe')) -and (Test-Path -LiteralPath (Join-Path $tools 'asciidoctor.bat'))) {
        Write-Host 'The local tools are already installed. Run python tools/site.py check.'
        exit 0
    }
    throw 'The .tools folder is incomplete. Rename it before running setup again.'
}

function Save-Release([string] $Url, [string] $File, [string] $Sha256) {
    Invoke-WebRequest -Uri $Url -OutFile $File -UseBasicParsing
    $algorithm = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($File)
    try {
        $actual = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '')
        if ($actual -ne $Sha256) { throw "The download checksum did not match: $Url" }
    } finally {
        $stream.Dispose()
        $algorithm.Dispose()
    }
}

$scratch = Join-Path $project ('.tools-setup-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
try {
    $zip = Join-Path $scratch 'hugo.zip'
    $payload = Join-Path $scratch 'install'
    Save-Release 'https://github.com/gohugoio/hugo/releases/download/v0.155.3/hugo_0.155.3_windows-amd64.zip' $zip '0cb3b395a506d6f5d7f934c11cd292f42f39c7a0fd7568fd366f0eef74539b40'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $payload)
    npm ci --prefix $PSScriptRoot
    if ($LASTEXITCODE -ne 0) { throw 'Asciidoctor.js installation failed.' }
    @'
@echo off
node "%~dp0..\tools\asciidoctor-cli.mjs" %*
'@ | Set-Content -LiteralPath (Join-Path $payload 'asciidoctor.bat') -Encoding Ascii
    @'
#!/bin/sh
exec node "$(dirname "$0")/../tools/asciidoctor-cli.mjs" "$@"
'@ | Set-Content -LiteralPath (Join-Path $payload 'asciidoctor') -Encoding Ascii
    [IO.Directory]::Move($payload, $tools)
    Write-Host 'Setup complete. Run python tools/site.py check.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $scratch).Path
    if ((Split-Path -Parent $resolved) -eq $project -and (Split-Path -Leaf $resolved) -like '.tools-setup-*') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
