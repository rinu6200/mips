# Start MIPS Starling Portal

Write-Host "Starting MIPS Starling Portal..." -ForegroundColor Green

# Check if backend is running
$backendProcess = Get-Process python -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*python*" }
if ($backendProcess) {
    Write-Host "Backend already running on port 8000" -ForegroundColor Yellow
} else {
    Write-Host "Starting Python backend..." -ForegroundColor Cyan
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd backend; python main.py"
    Start-Sleep -Seconds 3
}

# Check if frontend is running
$frontendProcess = Get-Process node -ErrorAction SilentlyContinue
if ($frontendProcess) {
    Write-Host "Frontend already running on port 3000" -ForegroundColor Yellow
} else {
    Write-Host "Starting Next.js frontend..." -ForegroundColor Cyan
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "npm run dev"
}

Write-Host ""
Write-Host "Services starting..." -ForegroundColor Green
Write-Host "Frontend: http://localhost:3000" -ForegroundColor Cyan
Write-Host "Backend:  http://localhost:8000" -ForegroundColor Cyan
Write-Host "API Docs: http://localhost:8000/docs" -ForegroundColor Cyan
