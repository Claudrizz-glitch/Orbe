@echo off
rem Baixa as bibliotecas e monta a pasta ORBE, vazia e pronta para abrir. Precisa do Node 24 ou mais novo: https://nodejs.org
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale antes o Node 24 ou mais novo: https://nodejs.org & pause & exit /b 1)
call npm ci && call npm run orbe
pause
