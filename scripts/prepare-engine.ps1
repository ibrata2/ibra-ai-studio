# يجهز مجلد build/engine: بايثون مضمّن + ComfyUI + الإضافات — يشتغل على GitHub Actions (Windows)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$eng = Join-Path $root 'build\engine'
$pyVer = '3.12.10'

if (Test-Path $eng) { Remove-Item $eng -Recurse -Force }
New-Item -ItemType Directory -Force -Path $eng | Out-Null

# 1) بايثون المضمّن
$zip = Join-Path $env:RUNNER_TEMP 'py.zip'
Invoke-WebRequest "https://www.python.org/ftp/python/$pyVer/python-$pyVer-embed-amd64.zip" -OutFile $zip
Expand-Archive $zip -DestinationPath (Join-Path $eng 'python')
$pth = Get-ChildItem (Join-Path $eng 'python') -Filter 'python*._pth' | Select-Object -First 1
@("python312.zip", ".", "Lib\site-packages", "import site") | Set-Content -Encoding ascii $pth.FullName
New-Item -ItemType Directory -Force -Path (Join-Path $eng 'python\Lib\site-packages') | Out-Null

# 2) pip جاهز داخل بايثون
Invoke-WebRequest 'https://bootstrap.pypa.io/get-pip.py' -OutFile (Join-Path $eng 'get-pip.py')
& (Join-Path $eng 'python\python.exe') (Join-Path $eng 'get-pip.py') --no-warn-script-location
if ($LASTEXITCODE -ne 0) { throw 'get-pip failed' }

# 3) ComfyUI + الإضافات
$cu = Join-Path $eng 'ComfyUI'
git clone --depth 1 https://github.com/comfyanonymous/ComfyUI $cu
$commit = (git -C $cu rev-parse --short HEAD).Trim()
$cn = Join-Path $cu 'custom_nodes'
git clone --depth 1 https://github.com/city96/ComfyUI-GGUF (Join-Path $cn 'ComfyUI-GGUF')
git clone --depth 1 https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite (Join-Path $cn 'ComfyUI-VideoHelperSuite')
git clone --depth 1 https://github.com/Kosinkadink/ComfyUI-AnimateDiff-Evolved (Join-Path $cn 'ComfyUI-AnimateDiff-Evolved')
Copy-Item -Recurse (Join-Path $root 'engine\ibra_nodes') (Join-Path $cn 'ibra_nodes')
Get-ChildItem $cu -Recurse -Force -Directory -Filter '.git' | Remove-Item -Recurse -Force
Get-ChildItem $cu -Recurse -Force -Directory -Filter '.github' | Remove-Item -Recurse -Force

# 4) قائمة المكتبات (بدون torch — ينزل حسب كارت المستخدم أول تشغيل)
$req = @()
$req += Get-Content (Join-Path $cu 'requirements.txt') | Where-Object { $_ -notmatch '^\s*(torch|torchvision|torchaudio)\s*$' -and $_ -notmatch '^\s*#' -and $_.Trim() -ne '' }
foreach ($n in 'ComfyUI-GGUF', 'ComfyUI-VideoHelperSuite', 'ComfyUI-AnimateDiff-Evolved') {
  $f = Join-Path $cn "$n\requirements.txt"
  if (Test-Path $f) { $req += Get-Content $f | Where-Object { $_ -notmatch '^\s*#' -and $_.Trim() -ne '' } }
}
$req += 'onnxruntime', 'protobuf', 'imageio-ffmpeg', 'sentencepiece', 'sacremoses'
$req = $req | ForEach-Object { $_.Trim() } | Where-Object { $_ -notmatch '^(torch|torchvision|torchaudio)([<>=!~ ].*)?$' } | Select-Object -Unique
$req | Set-Content -Encoding utf8 (Join-Path $eng 'requirements-ibra.txt')
Write-Host "requirements:"; Get-Content (Join-Path $eng 'requirements-ibra.txt')

# 5) ختم النسخة (إذا تغير، البرنامج يحدّث المحرك تلقائياً)
@{ version = "$commit-$env:GITHUB_RUN_NUMBER"; comfy = $commit; python = $pyVer } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $eng 'engine-stamp.json')
$size = (Get-ChildItem $eng -Recurse | Measure-Object -Property Length -Sum).Sum / 1MB
Write-Host ("engine size: {0:N0} MB" -f $size)
