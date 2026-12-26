# Rebuild the local evidence using the user's read-only STX and an isolated Chrome profile.
[CmdletBinding()]
param(
    [string] $Disk = (Join-Path $HOME 'Downloads\DungeonMaster1v2E\DungeonMaster1v2E.stx'),
    [string] $Core = '.tmp\st12-emulation\hatarib_libretro.dll',
    [string] $Output = '.tmp\st12-check',
    [string] $Node = 'node',
    [string] $Python = 'python',
    [switch] $Resume,
    [switch] $Surface,
    [switch] $Monsters
)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $Disk = (Resolve-Path -LiteralPath $Disk).Path
    $Core = (Resolve-Path -LiteralPath $Core).Path
    $Output = [IO.Path]::GetFullPath($Output, (Get-Location).Path)
    $ending = Join-Path $Output 'endings'
    $layout = Join-Path $Output 'layout.json'
    $log = Join-Path $Output 'progress.txt'
    $options = @('--core', $Core, '--stx', $Disk, '--output', $Output)
    $reuse = if ($Resume) { '--resume' }
    $probeOptions = $options + @('--layout', $layout)
    if ($reuse) { $probeOptions += $reuse }
    New-Item -Path $Output -ItemType Directory -Force | Out-Null
    function Write-ValidationProgress([string] $Message) {
        $entry = "$(Get-Date -Format o) $Message"
        Add-Content -LiteralPath $log -Value $entry -Encoding utf8
        Write-Host $entry
    }
    function Invoke-ValidationStep([string] $Program, [string[]] $Parameters) {
        Write-ValidationProgress "Running $($Parameters -join ' ')"
        & $Program @Parameters
        if ($LASTEXITCODE -ne 0) { throw "Exit code $LASTEXITCODE from $Program $($Parameters -join ' ')" }
    }
    try {
        $null = Invoke-WebRequest -Uri 'http://127.0.0.1:5173/' -TimeoutSec 12
        Invoke-ValidationStep $Node @('-e',"require(process.env.PW_PATH || 'playwright')")
        Invoke-ValidationStep $Node @('scripts/atari-st12/layout.mjs', $Disk, $layout)
        foreach ($step in 'levels','phase') {
            Invoke-ValidationStep $Python (@('-B',"scripts/atari-st12/$step.py") + $probeOptions)
        }
        Invoke-ValidationStep $Python (@('-B','scripts/atari-st12/recovery.py','--layout',$layout) + $options)
        Invoke-ValidationStep $Python (@('-B','scripts/atari-st12/interactions.py') + $options)
        Invoke-ValidationStep $Python @('-B','scripts/atari-st12/door_throws.py','--core',$Core,'--stx',$Disk,
            '--hall',"$Output/level-0.state",'--output',"$Output/door-throws")
        Invoke-ValidationStep $Python @('-B','scripts/atari-st12/remote_teleporters.py','--core',$Core,'--stx',$Disk,
            '--checkpoints',$Output,'--output',"$Output/remote")
        Invoke-ValidationStep $Python @('-B','scripts/atari-st12/worm_gate.py','--core',$Core,'--stx',$Disk,
            '--checkpoints',$Output,'--output',"$Output/worm-gate")
        Invoke-ValidationStep $Node @('scripts/audit-atari-st12.mjs',$Disk,'--report',"$Output/content.json",
            '--throws',"$Output/door-throws/door-throws.json")
        Invoke-ValidationStep $Node @('scripts/atari-st12/compare-levels.cjs',$Output)
        if ($Surface) {
            $surfaceOptions = $options + @('--workers', '4')
            if ($reuse) { $surfaceOptions += $reuse }
            Invoke-ValidationStep $Python (@('-B','scripts/atari-st12/surface.py') + $surfaceOptions)
            Invoke-ValidationStep $Node @('scripts/atari-st12/compare-surface.cjs',$Output)
        }
        Invoke-ValidationStep $Node @('scripts/atari-st12/active-rest.cjs',$Output)
        Invoke-ValidationStep $Python @('-B','scripts/atari-st12/ending.py','--core',$Core,'--stx',$Disk,
            '--checkpoints',$Output,'--output',$ending)
        Invoke-ValidationStep $Node @('scripts/atari-st12/ending-browser.cjs',$ending,'5173')
        Invoke-ValidationStep $Node @('scripts/atari-st12/campaign.mjs')
        Invoke-ValidationStep $Node @('scripts/atari-st12/campaign-browser.cjs',$Output)
        Invoke-ValidationStep $Node @('scripts/atari-st12/campaign-browser.cjs',$Output,'--reload')
        $reportOptions = @('scripts/atari-st12/level-report.mjs',$Output,$ending,'.tmp/atari-campaign/trace.json')
        if ($Monsters) {
            Invoke-ValidationStep $Node @('scripts/atari-st12/campaign.mjs','--monsters')
            Invoke-ValidationStep $Node @('scripts/atari-st12/campaign-browser.cjs',$Output,'--monsters')
            Invoke-ValidationStep $Node @('scripts/atari-st12/campaign-browser.cjs',$Output,'--monsters','--reload')
            $reportOptions += @('.tmp/atari-campaign/monsters.json', '--verify-live-reloads')
        }
        Invoke-ValidationStep $Node $reportOptions
        Write-ValidationProgress "Completed the comparison. Open $Output/DM-14-levels.html"
    } catch {
        Write-ValidationProgress "Stopped. $($_.Exception.Message)"
        throw
    }
} finally {
    Pop-Location
}
