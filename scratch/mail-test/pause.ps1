# Holds one program still for a while, then lets it go on: to it, that is the same as the computer having slept (its
# clock jumps). For a TEST COPY of Mobius only. Give it the process id of the test copy's main process.
#   .\pause.ps1 -Id 1234 -Seconds 240
param([Parameter(Mandatory)][int]$Id, [int]$Seconds = 240)
Add-Type -Namespace Win32 -Name Nt -MemberDefinition @'
[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(System.IntPtr process);
[DllImport("ntdll.dll")] public static extern int NtResumeProcess(System.IntPtr process);
'@
$p = Get-Process -Id $Id -ErrorAction Stop
"Holding $($p.ProcessName) ($Id), started $($p.StartTime), $($p.Path)"
$held = $p.Handle
if ([Win32.Nt]::NtSuspendProcess($held) -ne 0) { throw 'It could not be held.' }
try { Start-Sleep -Seconds $Seconds } finally { [void][Win32.Nt]::NtResumeProcess($held) }
"Going on again at $(Get-Date -Format HH:mm:ss)"
