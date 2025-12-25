# Find and run npm
$npmPath = $null

# Check common locations
$locations = @(
    "$env:ProgramFiles\nodejs\npm.cmd",
    "${env:ProgramFiles(x86)}\nodejs\npm.cmd",
    "$env:APPDATA\npm\npm.cmd",
    "C:\nodejs\npm.cmd"
)

foreach ($loc in $locations) {
    if (Test-Path $loc) {
        $npmPath = $loc
        break
    }
}

# Check nvm locations
$nvmRoot = "$env:APPDATA\nvm"
if (Test-Path $nvmRoot) {
    $nodeVersions = Get-ChildItem $nvmRoot -Directory | Where-Object { $_.Name -match '^v?\d+' }
    if ($nodeVersions) {
        $latestNode = $nodeVersions | Sort-Object Name -Descending | Select-Object -First 1
        $nvmNpm = Join-Path $latestNode.FullName "npm.cmd"
        if (Test-Path $nvmNpm) {
            $npmPath = $nvmNpm
        }
    }
}

if ($npmPath) {
    Write-Host "Found npm at: $npmPath"
    Set-Location "c:\WORK\DEV_APP\LGA_CONTROL"
    & $npmPath install
    & $npmPath run dev
} else {
    Write-Host "npm not found. Please install Node.js from https://nodejs.org/"
    Write-Host "After installation, run these commands:"
    Write-Host "  cd c:\WORK\DEV_APP\LGA_CONTROL"
    Write-Host "  npm install"
    Write-Host "  npm run dev"
}
