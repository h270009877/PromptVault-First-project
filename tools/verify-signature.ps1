# SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石
# 验证 Windows 发布产物的 Authenticode 签名；只读检查，不修改证书或信任库。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools\verify-signature.ps1 -Path <exe或zip>
param(
  [Parameter(Mandatory = $true)][string]$Path,
  [switch]$RequireValid
)
$ErrorActionPreference = 'Stop'
$item = Get-Item -LiteralPath $Path
if ($item.Extension -ieq '.zip') {
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('pv-signature-' + [guid]::NewGuid().ToString('N'))
  try {
    Expand-Archive -LiteralPath $item.FullName -DestinationPath $tmp -Force
    $exe = Get-ChildItem -LiteralPath $tmp -Recurse -Filter 'PromptVault.exe' | Select-Object -First 1
    if (-not $exe) { throw '压缩包内没有找到 PromptVault.exe' }
    $sig = Get-AuthenticodeSignature -LiteralPath $exe.FullName
    $subjectPath = $exe.FullName.Substring($tmp.Length).TrimStart('\')
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
} else {
  $sig = Get-AuthenticodeSignature -LiteralPath $item.FullName
  $subjectPath = $item.Name
}
$valid = $sig.Status -eq 'Valid'
[pscustomobject]@{
  path = $subjectPath
  status = [string]$sig.Status
  valid = $valid
  signer = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { $null }
  thumbprint = if ($sig.SignerCertificate) { $sig.SignerCertificate.Thumbprint } else { $null }
  timestamp = if ($sig.TimeStamperCertificate) { $sig.TimeStamperCertificate.Subject } else { $null }
} | ConvertTo-Json
if ($RequireValid -and -not $valid) { exit 1 }
