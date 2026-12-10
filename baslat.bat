@echo off
title AirDeck — Kablosuz Telefon Mouse, Klavye & Canli Ekran
cd /d "%~dp0"
if not exist node_modules (
  echo Bagimliliklar yukleniyor...
  call npm install
)
echo AirDeck masaustu oturumunda baslatiliyor...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:4545/pc"
call npm run dev
pause
