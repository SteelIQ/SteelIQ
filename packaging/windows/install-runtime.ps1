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

    $python = Join-Path $Destination "venv\Scripts\python.exe"
    $pythonHome = Join-Path $Destination "python\python.exe"
    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        throw "The portable virtual environment is incomplete: $python"
    }
    if (-not (Test-Path -LiteralPath $pythonHome -PathType Leaf)) {
        throw "The bundled Python base runtime is incomplete: $pythonHome"
    }

    # Rebase the virtual environment from the GitHub runner's build path to
    # the final installation folder so the bundled interpreter is relocatable.
    $config = Join-Path $Destination "venv\\pyvenv.cfg"
    @(
        "home = $Destination\\python",
        "include-system-site-packages = false"
    ) | Set-Content -LiteralPath $config -Encoding ascii

    exit 0
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
