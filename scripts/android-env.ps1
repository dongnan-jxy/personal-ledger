$projectRoot = Split-Path -Parent $PSScriptRoot
$toolsRoot = Join-Path $projectRoot '.android-tools'
$jdkRoot = Join-Path $toolsRoot 'jdk'
$jdk = Get-ChildItem -LiteralPath $jdkRoot -Directory -ErrorAction Stop | Where-Object {
    Test-Path -LiteralPath (Join-Path $_.FullName 'bin\java.exe')
} | Sort-Object Name -Descending | Select-Object -First 1

if (-not $jdk) { throw '未找到项目内的 JDK，请先安装 JDK 21。' }
$sdk = Join-Path $toolsRoot 'sdk'
if (-not (Test-Path -LiteralPath (Join-Path $sdk 'cmdline-tools\latest\bin\sdkmanager.bat'))) {
    throw '未找到项目内的 Android SDK 命令行工具。'
}

$env:JAVA_HOME = $jdk.FullName
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_USER_HOME = Join-Path $toolsRoot 'android-user'
$env:GRADLE_USER_HOME = Join-Path $toolsRoot 'gradle-user'
$env:Path = (Join-Path $env:JAVA_HOME 'bin') + [IO.Path]::PathSeparator + (Join-Path $sdk 'platform-tools') + [IO.Path]::PathSeparator + $env:Path
Write-Output "JAVA_HOME=$env:JAVA_HOME"
Write-Output "ANDROID_HOME=$env:ANDROID_HOME"
