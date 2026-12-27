@echo off
chcp 65001 >nul
title Relais
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe.
  echo Installe la version LTS depuis https://nodejs.org puis relance ce fichier.
  pause
  exit /b 1
)
node lancer.mjs
pause
