@echo off
chcp 65001 > nul
echo [헬름 협곡: 최후의 성채] 3D 중세 공성전 로컬 서버를 시작합니다...
start http://localhost:8090/medieval-siege-defense/
python -m http.server 8090
