# Runs the eval with an API key you paste in (hidden). The key is only kept
# for this one run and is never saved to a file.
#   cd worker
#   ./eval/run-with-key.ps1
Set-Location (Split-Path $PSScriptRoot)
$env:ANTHROPIC_API_KEY = Read-Host "Paste your Claude API key (typing is hidden), then press Enter" -MaskInput
try {
    node eval/run.mjs
} finally {
    Remove-Item Env:ANTHROPIC_API_KEY -ErrorAction SilentlyContinue
}
