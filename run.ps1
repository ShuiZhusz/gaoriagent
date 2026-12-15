# 一键启动：复制 .env（首次）→ 启动服务 → 打印访问地址
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$node = if ($nodeCmd) { $nodeCmd.Source } else { "C:\Users\shuizhu\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" }
if (-not (Test-Path $node)) { throw "找不到 node，请先安装 Node 20+" }

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "已创建 .env，请打开填入 LLM_API_KEY" -ForegroundColor Yellow
}

if (-not (Test-Path "data\corpus.json")) {
  Write-Host "知识库不存在，正在生成…" -ForegroundColor Yellow
  $py = "C:\Users\shuizhu\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
  if (Test-Path $py) { & $py "scripts\build_kb.py" } else { python "scripts\build_kb.py" }
}

$port = if ($env:PORT) { $env:PORT } else { "8899" }
$env:PORT = $port

Write-Host ""
Write-Host "本机访问：http://localhost:$port" -ForegroundColor Green
Write-Host "局域网/手机：http://<本机IP>:$port" -ForegroundColor Green
Write-Host ""

& $node "src\server.mjs"
