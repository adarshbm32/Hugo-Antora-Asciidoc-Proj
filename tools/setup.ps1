# Install the pinned Hugo and Asciidoctor versions for this project.
$ErrorActionPreference = 'Stop'
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64' -or $env:OS -ne 'Windows_NT') {
    throw 'This setup script supports 64-bit Windows. See README.md for manual setup.'
}
Get-Command ruby, gem, python -ErrorAction Stop | Out-Null
ruby --version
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
    $gem = Join-Path $scratch 'asciidoctor-2.0.26.gem'
    $payload = Join-Path $scratch 'install'
    Save-Release 'https://github.com/gohugoio/hugo/releases/download/v0.155.3/hugo_0.155.3_windows-amd64.zip' $zip '0cb3b395a506d6f5d7f934c11cd292f42f39c7a0fd7568fd366f0eef74539b40'
    Save-Release 'https://rubygems.org/downloads/asciidoctor-2.0.26.gem' $gem '16e3accf1fc206bbd6335848649d7fd65f31d2daa60d85af13d47a8ee4b071c1'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $payload)
    $gemHome = Join-Path $payload 'gems'
    gem install --local $gem --install-dir $gemHome --bindir (Join-Path $gemHome 'bin') --no-document
    if ($LASTEXITCODE -ne 0) { throw 'Asciidoctor installation failed.' }
    @'
@echo off
set "GEM_HOME=%~dp0gems"
ruby "%~dp0gems\gems\asciidoctor-2.0.26\bin\asciidoctor" %*
'@ | Set-Content -LiteralPath (Join-Path $payload 'asciidoctor.bat') -Encoding Ascii
    [IO.Directory]::Move($payload, $tools)
    Write-Host 'Setup complete. Run python tools/site.py check.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $scratch).Path
    if ((Split-Path -Parent $resolved) -eq $project -and (Split-Path -Leaf $resolved) -like '.tools-setup-*') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}

