$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "🚀 Đang khởi chạy StadiumPro + Cloudflare Tunnel (vientn.id.vn)..." -ForegroundColor Green
docker compose up -d
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
Write-Host ""
Write-Host "✅ Website đã sẵn sàng:" -ForegroundColor Green
Write-Host "   - Website:     https://vientn.id.vn" -ForegroundColor Cyan
Write-Host "   - Website www: https://www.vientn.id.vn" -ForegroundColor Cyan
Write-Host "   - API Health:  https://api.vientn.id.vn/api/health" -ForegroundColor Cyan
Write-Host "   - Local:       http://localhost:3000" -ForegroundColor Gray
