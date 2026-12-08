@echo off
title Servidor Local - SignFlow Pro (Firmas Digitales)
echo ===================================================================
echo      SISTEMA DE REGISTRO CON FIRMA DIGITAL - SERVIDOR WI-FI
echo ===================================================================
echo.
echo Tu computadora tiene la direccion IP: 192.168.1.27
echo.
echo 1. Para abrir en esta computadora:
echo    http://localhost:8000
echo.
echo 2. Para abrir desde tu CELULAR o TABLET en la misma red Wi-Fi:
echo    http://192.168.1.27:8000
echo.
echo [!] Manten esta ventana abierta mientras se registran las personas.
echo [!] Para detener el servidor, presiona Ctrl + C o cierra la ventana.
echo ===================================================================
echo.
python -m http.server 8000
pause
