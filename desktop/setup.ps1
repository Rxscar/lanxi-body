param([switch]$Check, [switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = $PSScriptRoot

function Missing($text) { Write-Host ('✗ ' + $text) -ForegroundColor Red; exit 1 }
function MissingDependency($text) { Write-Host ('BUILD_UNAVAILABLE: 缺少构建依赖：' + $text) -ForegroundColor Red; exit 1 }
function Find($folder, $name) {
    if (Test-Path -LiteralPath $folder) {
        [IO.Directory]::EnumerateFiles($folder, $name, [IO.SearchOption]::AllDirectories)
    }
}
function Ok($text) { Write-Host ('✓ ' + $text) -ForegroundColor Green }

if ($Check -and $BuildOnly) { Missing '不能同时使用 -Check 和 -BuildOnly。' }
if (![Environment]::Is64BitOperatingSystem) { MissingDependency '桌宠只支持 64 位 Windows。' }

$header = Find (Join-Path $root 'sdk') 'Live2DCubismCore.h' |
    Where-Object {
        (Split-Path (Split-Path $_ -Parent) -Leaf) -eq 'include' -and
        (Split-Path (Split-Path (Split-Path $_ -Parent) -Parent) -Leaf) -eq 'Core'
    } | Select-Object -First 1
if (!$header) {
    MissingDependency '没找到 Cubism SDK。看 desktop\sdk\下载SDK.md，从 Live2D 官网下载并解压到 desktop\sdk。'
}
$sdk = Split-Path (Split-Path (Split-Path $header -Parent) -Parent) -Parent
Ok '找到了 Live2D SDK'

$model = Find (Join-Path $root 'model') '大肥鱼.model3.json' | Select-Object -First 1
if (!$model) {
    MissingDependency '没找到大肥鱼模型。看 desktop\model\获取模型.md，按作者说明获取并解压到 desktop\model。'
}
Ok '找到了 Live2D 模型'

$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$cpp = '-products', '*', '-latest', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64'
$studio = if (Test-Path -LiteralPath $vswhere) { & $vswhere @cpp -property installationPath }
if (!$studio) {
    MissingDependency '没装 Visual Studio C++ 生成工具。可运行：winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
}
$cmake = Join-Path $studio 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe'
if (!(Test-Path -LiteralPath $cmake)) { $cmake = (Get-Command cmake -ErrorAction SilentlyContinue).Source }
if (!$cmake) { MissingDependency '没找到 CMake。请在 Visual Studio Installer 中添加 C++ CMake 工具，或安装 Kitware CMake。' }
$line = & $vswhere @cpp -property catalog_productLineVersion
$generator = switch ($line) {
    '2026' { 'Visual Studio 18 2026' }
    '18' { 'Visual Studio 18 2026' }
    '2019' { 'Visual Studio 16 2019' }
    default { 'Visual Studio 17 2022' }
}
Ok "找到了 C++ 编译工具（$generator）"

$dotnet = Get-Command dotnet -ErrorAction SilentlyContinue
if (!$dotnet -or !(& dotnet --list-sdks | Where-Object { $_ -match '^10\.' })) {
    MissingDependency '没装 .NET 10 SDK。可运行：winget install Microsoft.DotNet.SDK.10'
}

if ($Check) {
    Ok '前置检查通过。-Check 只检查依赖，不会编译或启动桌宠。'
    exit 0
}

$renderer = Join-Path $root 'renderer'
$build = Join-Path $renderer 'build'
& $cmake -S $renderer -B $build -G $generator -A x64 "-DCUBISM_SDK=$($sdk -replace '\\', '/')"
if ($LASTEXITCODE -ne 0) { Missing 'Live2D 渲染器配置失败。' }
& $cmake --build $build --config Release --parallel --target l2d-render
if ($LASTEXITCODE -ne 0) { Missing 'Live2D 渲染器编译失败。' }
$rendererExe = Join-Path $build 'Release\l2d-render.exe'
if (!(Test-Path -LiteralPath $rendererExe)) { Missing '渲染器构建结束，但没有生成 renderer\build\Release\l2d-render.exe。' }
Ok 'Live2D 渲染器编译好了'

$output = Join-Path $root 'bin'
$project = Join-Path $root 'src\FishPet\FishPet.csproj'
if ($BuildOnly) {
    & dotnet build $project -c Release -o $output --nologo -v q
    if ($LASTEXITCODE -ne 0) { Missing '桌宠编译失败。' }
    $petExe = Join-Path $output 'FishPet.exe'
    if (!(Test-Path -LiteralPath $petExe)) { Missing '桌宠编译结束，但没有生成 desktop\bin\FishPet.exe。' }
    Ok 'Live2D 渲染器和桌宠编译好了。-BuildOnly 跳过逻辑测试。'
    exit 0
}

& dotnet publish $project -c Release -o $output --nologo -v q
if ($LASTEXITCODE -ne 0) { Missing '桌宠编译失败。' }
$petExe = Join-Path $output 'FishPet.exe'
if (!(Test-Path -LiteralPath $petExe)) { Missing '桌宠发布结束，但没有生成 desktop\bin\FishPet.exe。' }
Ok '桌宠编译好了'

$tests = Join-Path $root 'src\FishPet.Tests\FishPet.Tests.csproj'
& dotnet run --project $tests -c Release --no-launch-profile
if ($LASTEXITCODE -ne 0) { Missing '桌宠逻辑测试没通过。' }
Ok '桌宠逻辑测试通过'

Write-Host ''
Write-Host '桌宠已并入“鱼的身体”，不需要再单独配置 MCP。重载 DSH 后，它会跟随已授权工作区启动。' -ForegroundColor Cyan
Write-Host 'desktop\bin\FishPet.exe 和 renderer\build\Release\l2d-render.exe 已就绪。首次启动时，桌宠会在 desktop\api.json 写入本机监听地址和口令。'
Write-Host '这一步只编译和运行隔离测试，不会启动窗口或写 api.json；DSH 重载及桌面现场验收由用户完成。'
