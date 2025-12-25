$env:SSHPASS = "testfos"
$commands = "echo connected; uname -a; which node; which python3; ls -la"
$sshOutput = & ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null testfos@192.168.219.111 $commands 2>&1
Write-Host $sshOutput
