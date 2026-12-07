param(
  [string]$ProfileRoot,
  [string]$StateDir,
  [string]$SessionId,
  [string]$TargetCwd
)
$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$packagePath = Join-Path $ProfileRoot 'package.json'
$patchPath = Join-Path $ProfileRoot 'cordis.patch.yml'
$linkPath = Join-Path $ProfileRoot 'node_modules\dsh-lanxi-body'
$utf8 = [Text.UTF8Encoding]::new($false)
$packageText = [IO.File]::ReadAllText($packagePath)
$patchText = [IO.File]::ReadAllText($patchPath)
$baseline = @{}
foreach ($file in @($packagePath, $patchPath)) {
  $item = Get-Item -LiteralPath $file
  $baseline[$file] = @{ size=$item.Length; mtime=$item.LastWriteTimeUtc.ToString('o'); hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash }
}
if ($packageText.Contains('"dsh-lanxi-body"') -or $patchText.Contains('id: dsh-lanxi-body')) { throw 'Already installed; inspect existing installation before changing it.' }
if (Test-Path -LiteralPath $linkPath) { throw 'Plugin path already exists.' }
if (Test-Path -LiteralPath (Join-Path $StateDir 'config.json')) { throw 'State config already exists; refusing to replace it.' }
$dependency = '"dsh-lanxi-body": "link:' + $sourceRoot.Replace('\','/') + '",'
$newPackage = $packageText.Replace('"dependencies": {', ('"dependencies": {' + "`n    " + $dependency))
$parsed = $newPackage | ConvertFrom-Json
if (-not $parsed.dependencies.'dsh-lanxi-body') { throw 'Package edit failed validation.' }
$newPatch = $patchText.TrimEnd() + "`n`n- insert:`n    - id: dsh-lanxi-body`n      name: dsh-lanxi-body`n      config: {}`n"
foreach ($file in @($packagePath, $patchPath)) {
  if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $baseline[$file].hash) { throw 'Concurrent modification detected.' }
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
foreach ($file in @($packagePath, $patchPath)) { Copy-Item -LiteralPath $file -Destination ($file + '.bak-lanxi-body-' + $stamp) }
$baseline | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $sourceRoot ('install-baseline-' + $stamp + '.json')) -Encoding utf8
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$initial = @{ target=@{ sessionId=$SessionId; cwd=$TargetCwd }; enabled=$true }
[IO.File]::WriteAllText((Join-Path $StateDir 'config.json'), ($initial | ConvertTo-Json -Depth 5), $utf8)
New-Item -ItemType Junction -Path $linkPath -Target $sourceRoot | Out-Null
[IO.File]::WriteAllText($packagePath, $newPackage, $utf8)
[IO.File]::WriteAllText($patchPath, $newPatch, $utf8)
Write-Output 'Installed plugin dependency, junction, patch, and initial binding. Existing files backed up. Runtime reload still required.'
