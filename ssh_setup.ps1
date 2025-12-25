# SSH 자동 접속 스크립트
$server = "192.168.219.111"
$user = "testfos"
$pass = "testfos"

# known_hosts에 서버 추가 (호스트 키 자동 수락)
$knownHostsPath = "$env:USERPROFILE\.ssh\known_hosts"
$sshDir = "$env:USERPROFILE\.ssh"

if (-not (Test-Path $sshDir)) {
    New-Item -ItemType Directory -Path $sshDir -Force | Out-Null
}

# ssh-keyscan으로 호스트 키 가져오기
Write-Host "Getting host key..."
$hostKey = & ssh-keyscan -H $server 2>$null
if ($hostKey) {
    Add-Content -Path $knownHostsPath -Value $hostKey
    Write-Host "Host key added to known_hosts"
}

Write-Host "Setup complete"
