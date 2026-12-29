# Executar na copia isolada depois de npm ci em worker. Sem deploy.
$ErrorActionPreference='Stop'
$raiz=Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $raiz
try {
  if (-not (Test-Path -LiteralPath 'worker/node_modules')) { throw 'Instale as dependencias em worker.' }
  if (Test-Path -LiteralPath '.firebaserc') { throw 'Use uma copia limpa sem projeto Firebase associado.' }
  foreach ($porta in 19199,19104) {
    $cliente=[System.Net.Sockets.TcpClient]::new()
    try {
      try { $cliente.Connect('127.0.0.1',$porta) } catch [System.Net.Sockets.SocketException] {}
      if ($cliente.Connected) { throw "Porta $porta em uso. Nao reutilizar outra instancia." }
    } finally { $cliente.Dispose() }
  }
  Push-Location -LiteralPath worker
  try {
    node build.js
    if ($LASTEXITCODE -ne 0) { throw 'Build interrompido.' }
    npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw 'Falha nos testes do Worker.' }
  } finally { Pop-Location }
  node tests/prepublicacao.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Configuracao local divergente.' }
  node tests/picpay.cjs
  if ($LASTEXITCODE -ne 0) { throw 'Falha no desligamento.' }
  firebase.cmd emulators:exec --config firebase.emulator.json --only "auth,database" --project demo-tuluca "node tests/permissoes.cjs && node worker/test/emulator.js"
  if ($LASTEXITCODE -ne 0) { throw 'Falha no emulador.' }
  Write-Output 'Ensaio isolado aprovado. Publicacao BLOQUEADA.'
} finally { Pop-Location }
