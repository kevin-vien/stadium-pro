# Script sao lưu PostgreSQL hằng ngày cho StadiumPro (Windows PowerShell)
# Cách dùng thủ công: .\backup-db.ps1
# Khuyến nghị đặt lịch tự động qua Windows Task Scheduler (hằng ngày lúc 02:00 sáng)
# và đồng bộ thư mục D:\SVD\stadium-pro\backups lên Google Drive / OneDrive / S3.

$ErrorActionPreference = "Stop"

$BackupDir = Join-Path $PSScriptRoot "backups"
if (-not (Test-Path $BackupDir)) {
  New-Item -ItemType Directory -Path $BackupDir | Out-Null
}

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$OutputFile = Join-Path $BackupDir "stadiumpro_$Timestamp.sql"

Write-Host "Dang sao luu co so du lieu StadiumPro -> $OutputFile ..."
docker exec stadium_postgres pg_dump -U postgres -d stadiumpro --clean --if-exists | Out-File -FilePath $OutputFile -Encoding UTF8

if ((Get-Item $OutputFile).Length -lt 1024) {
  throw "File backup qua nho, vui long kiem tra trang thai container stadium_postgres!"
}

# Xoa ban sao luu cu hon 14 ngay
$Cutoff = (Get-Date).AddDays(-14)
Get-ChildItem -Path $BackupDir -Filter "stadiumpro_*.sql" |
  Where-Object { $_.LastWriteTime -lt $Cutoff } |
  Remove-Item -Force

$SizeKB = [math]::Round((Get-Item $OutputFile).Length / 1KB, 1)
Write-Host "Sao luu thanh cong! File: $OutputFile ($SizeKB KB)"
