param(
    [Parameter(Mandatory = $true)]
    [string]$Archive,

    [Parameter(Mandatory = $true)]
    [string]$Destination
)

$ErrorActionPreference = "Stop"

try {
    if (-not (Test-Path -LiteralPath $Archive -PathType Leaf)) {
        throw "The bundled runtime archive was not found: $Archive"
    }

    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    Expand-Archive -LiteralPath $Archive -DestinationPath $Destination -Force

    $python = Join-Path $Destination "venv\\Scripts\\python.exe"
    $pythonHome = Join-Path $Destination "python\\python.exe"
    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        throw "The portable virtual environment is incomplete: $python"
    }
    if (-not (Test-Path -LiteralPath $pythonHome -PathType Leaf)) {
        throw "The bundled Python base runtime is incomplete: $pythonHome"
    }

    exit 0
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
