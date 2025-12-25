@echo off
echo y | plink -ssh testfos@192.168.219.111 -pw testfos -batch "echo connected && uname -a && which node && which python3"
