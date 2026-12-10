@echo off
rem Arrete le serveur de pointage (port 8080).
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":8080 .*LISTENING"') do (
  taskkill /F /PID %%p >nul 2>&1 && echo Serveur de pointage arrete ^(PID %%p^).
)
timeout /t 2 >nul
