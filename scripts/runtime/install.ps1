$ErrorActionPreference = 'Stop'
$env:PATH = "$HOME\.local\bin;$env:PATH"
$env:PYTHONUTF8 = '1'
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    $env:UV_INSTALL_DIR = "$HOME\.local\bin"
    $env:UV_NO_MODIFY_PATH = '1'
    Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression
}
if ($args.Count -eq 0) {
    $args = @("$PSScriptRoot\local.py", 'service', 'install')
}
if ($args[0] -eq '-') {
    [Console]::InputEncoding = [Text.UTF8Encoding]::new()
    $OutputEncoding = [Text.UTF8Encoding]::new()
    [Console]::In.ReadToEnd() | & uv run --no-project --python 3.12 python -X utf8 -B @args
} else {
    & uv run --no-project --python 3.12 python -X utf8 -B @args
}
exit $LASTEXITCODE
