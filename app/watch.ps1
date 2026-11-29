# Opens the Claude wallpaper whenever the Claude desktop app opens. (The wallpaper closes itself when Claude closes.)
# Started at sign-in from the Startup folder. It only starts the wallpaper when Claude goes from closed to open,
# so if you quit the wallpaper yourself it stays off until the next time Claude starts.
$dir = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $dir 'node_modules\electron\dist\electron.exe'
# The wallpaper keeps this file while it runs and removes it when it quits in the ordinary way. Still there with
# the wallpaper gone means it crashed: it is opened again (at most 3 times in a row, a minute apart).
$mark = Join-Path $dir '.runtime\running'
$mutex = New-Object System.Threading.Mutex($false, 'Local\ClaudeWallpaperWatcher')
if (-not $mutex.WaitOne(0)) { exit }   # already watching
function ClaudeUp { [bool](Get-Process -Name Claude -ErrorAction SilentlyContinue | Where-Object { $_.Path -match '\\WindowsApps\\Claude_|\\AnthropicClaude\\|\\Programs\\Claude\\' }) }
function WallUp { [bool](Get-Process -Name electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($dir) }) }
$was = $false; $last = [datetime]::MinValue; $tries = 0
function StartWall { Start-Process -FilePath $exe -ArgumentList "`"$dir`""; $script:last = Get-Date }
while ($true) {
  $up = ClaudeUp
  $wall = WallUp
  if ($up -and -not $wall) {
    if (-not $was) { StartWall; $tries = 0 }
    elseif ((Test-Path $mark) -and $tries -lt 3 -and ((Get-Date) - $last).TotalSeconds -ge 60) { StartWall; $tries++ }
  }
  if ($wall -and ((Get-Date) - $last).TotalMinutes -ge 10) { $tries = 0 }
  $was = $up
  Start-Sleep -Seconds 4
}
