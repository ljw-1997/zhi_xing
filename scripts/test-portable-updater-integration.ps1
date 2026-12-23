$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$rustPath = Join-Path $repoRoot 'src-tauri/src/main.rs'
$source = Get-Content -LiteralPath $rustPath -Raw
$pattern = 'const PORTABLE_UPDATE_HELPER_POWERSHELL: &str = r#"\r?\n(?<script>[\s\S]*?)\r?\n"#;'
$match = [regex]::Match($source, $pattern)
if (-not $match.Success) {
  throw 'Unable to extract PORTABLE_UPDATE_HELPER_POWERSHELL from src-tauri/src/main.rs.'
}

$helperTemplate = $match.Groups['script'].Value

$helperWriterPattern = 'helper\s*\.write_all\(&\[0xEF,\s*0xBB,\s*0xBF\]\)\s*\.and_then\(\|_\|\s*helper\.write_all\(PORTABLE_UPDATE_HELPER_POWERSHELL\.as_bytes\(\)\)\)'
if (-not [regex]::IsMatch($source, $helperWriterPattern)) {
  throw 'Production updater helper must be written as UTF-8 with a BOM for Windows PowerShell 5.1.'
}

if (-not $helperTemplate.Contains('$readinessTimeoutSeconds = 90') -or
    -not $helperTemplate.Contains('$stabilityWindowSeconds = 10')) {
  throw 'Updater helper timeout constants changed; review and update this integration test before continuing.'
}

# Keep the production helper logic intact while shortening waits for deterministic CI tests.
$helperTemplate = $helperTemplate.Replace('$readinessTimeoutSeconds = 90', '$readinessTimeoutSeconds = 3')
$helperTemplate = $helperTemplate.Replace('$stabilityWindowSeconds = 10', '$stabilityWindowSeconds = 1')

$cscCandidates = @(
  (Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
  (Join-Path $env:WINDIR 'Microsoft.NET/Framework/v4.0.30319/csc.exe')
)
$csc = $cscCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $csc) {
  throw 'The .NET Framework C# compiler was not found on this Windows runner.'
}

$workRoot = Join-Path $env:RUNNER_TEMP ('zhi-xing-updater-integration-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $workRoot -Force
$stubSourcePath = Join-Path $workRoot 'UpdaterProbe.cs'
$stubExecutablePath = Join-Path $workRoot 'UpdaterProbe.exe'

$stubSource = @'
using System;
using System.IO;
using System.Windows.Forms;

internal static class UpdaterProbe
{
    [STAThread]
    private static void Main()
    {
        string mode = Environment.GetEnvironmentVariable("ZHI_XING_TEST_MODE") ?? "success";
        string readyPath = Environment.GetEnvironmentVariable("ZHI_XING_UPDATE_READY_PATH");
        string readyToken = Environment.GetEnvironmentVariable("ZHI_XING_UPDATE_READY_TOKEN");
        int elapsedMilliseconds = 0;
        bool wroteMarker = false;

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        using (Form form = new Form())
        using (Timer timer = new Timer())
        {
            form.ShowInTaskbar = false;
            form.WindowState = FormWindowState.Minimized;
            form.Opacity = 0.0;
            timer.Interval = 100;
            timer.Tick += delegate
            {
                elapsedMilliseconds += timer.Interval;

                if (mode != "no-ready" && !wroteMarker && elapsedMilliseconds >= 100)
                {
                    string marker = mode == "wrong-token"
                        ? "00000000000000000000000000000000"
                        : readyToken;
                    File.WriteAllText(readyPath, marker);
                    wroteMarker = true;
                }

                if ((mode == "crash-after-ready" && elapsedMilliseconds >= 900) ||
                    (mode == "success" && elapsedMilliseconds >= 2500) ||
                    (mode == "no-ready" && elapsedMilliseconds >= 30000))
                {
                    timer.Stop();
                    form.Close();
                }
            };
            form.Load += delegate { timer.Start(); };
            Application.Run(form);
        }
    }
}
'@

try {
  Set-Content -LiteralPath $stubSourcePath -Value $stubSource -Encoding utf8
  & $csc /nologo /target:winexe "/out:$stubExecutablePath" /reference:System.dll /reference:System.Windows.Forms.dll $stubSourcePath
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $stubExecutablePath -PathType Leaf)) {
    throw 'Unable to compile the isolated WinForms updater probe executable.'
  }

  function Assert-Condition {
    param(
      [Parameter(Mandatory = $true)][bool]$Condition,
      [Parameter(Mandatory = $true)][string]$Message
    )
    if (-not $Condition) {
      throw $Message
    }
  }

  function Invoke-UpdaterScenario {
    param(
      [Parameter(Mandatory = $true)][string]$Name,
      [Parameter(Mandatory = $true)][string]$Mode,
      [Parameter(Mandatory = $true)][int]$ExpectedExitCode
    )

    $scenarioRoot = Join-Path $workRoot $Name
    $null = New-Item -ItemType Directory -Path $scenarioRoot -Force
    $appData = Join-Path $scenarioRoot 'app-data'
    $null = New-Item -ItemType Directory -Path $appData -Force
    $sentinelPath = Join-Path $appData 'do-not-touch.txt'
    $sentinelContent = "app-data sentinel for $Name"
    [System.IO.File]::WriteAllText($sentinelPath, $sentinelContent)

    $targetPath = Join-Path $scenarioRoot 'zhi-xing.exe'
    $stagePath = Join-Path $scenarioRoot '.zhi-xing-update-stage-test.exe'
    $backupPath = Join-Path $scenarioRoot '.zhi-xing-update-rollback-test.exe'
    $readyPath = Join-Path $scenarioRoot '.zhi-xing-update-ready-1234567890abcdef.token'
    $helperPath = Join-Path $scenarioRoot 'updater-helper-test.ps1'
    $localAppData = Join-Path $scenarioRoot 'local-app-data'
    $readyToken = '0123456789abcdef0123456789abcdef'
    $oldExecutableText = "old executable placeholder: $Name"
    $oldExecutableBytes = [System.Text.Encoding]::ASCII.GetBytes($oldExecutableText)

    [System.IO.File]::WriteAllBytes($targetPath, $oldExecutableBytes)
    Copy-Item -LiteralPath $stubExecutablePath -Destination $stagePath
    # Windows PowerShell 5.1 requires a UTF-8 BOM to decode non-ASCII script text correctly.
    [System.IO.File]::WriteAllText($helperPath, $helperTemplate, [System.Text.UTF8Encoding]::new($true))
    $helperBytes = [System.IO.File]::ReadAllBytes($helperPath)
    if ($helperBytes.Length -lt 3 -or
        $helperBytes[0] -ne 0xEF -or
        $helperBytes[1] -ne 0xBB -or
        $helperBytes[2] -ne 0xBF) {
      throw 'The updater integration helper must be written as UTF-8 with a BOM.'
    }

    $previousMode = $env:ZHI_XING_TEST_MODE
    $previousLocalAppData = $env:LOCALAPPDATA
    try {
      $env:ZHI_XING_TEST_MODE = $Mode
      $env:LOCALAPPDATA = $localAppData
      $helperOutput = @(& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $helperPath -TargetPath $targetPath -StagePath $stagePath -BackupPath $backupPath -ParentProcessId -1 -ReadyPath $readyPath -ReadyToken $readyToken 2>&1)
      $helperExitCode = $LASTEXITCODE
      # The helper's intentional exit code 1 models rollback; do not leak it to the
      # parent GitHub Actions PowerShell process after validating the scenario.
      $global:LASTEXITCODE = 0
    }
    finally {
      if ($null -eq $previousMode) {
        Remove-Item Env:ZHI_XING_TEST_MODE -ErrorAction SilentlyContinue
      } else {
        $env:ZHI_XING_TEST_MODE = $previousMode
      }
      if ($null -eq $previousLocalAppData) {
        Remove-Item Env:LOCALAPPDATA -ErrorAction SilentlyContinue
      } else {
        $env:LOCALAPPDATA = $previousLocalAppData
      }
    }

    if ($helperExitCode -ne $ExpectedExitCode) {
      $details = ($helperOutput | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine
      throw "Updater scenario '$Name' returned exit code $helperExitCode; expected $ExpectedExitCode. Output: $details"
    }

    if ($ExpectedExitCode -eq 0) {
      $actualHash = (Get-FileHash -LiteralPath $targetPath -Algorithm SHA256).Hash
      $expectedHash = (Get-FileHash -LiteralPath $stubExecutablePath -Algorithm SHA256).Hash
      Assert-Condition ($actualHash -eq $expectedHash) "Scenario '$Name' did not leave the updated executable in place."
      Assert-Condition (-not (Test-Path -LiteralPath $backupPath)) "Scenario '$Name' left an unexpected rollback image."
    } else {
      $actualText = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes($targetPath))
      Assert-Condition ($actualText -eq $oldExecutableText) "Scenario '$Name' did not restore the previous executable."
      Assert-Condition (-not (Test-Path -LiteralPath $backupPath)) "Scenario '$Name' left an unexpected rollback file after restoration."
    }

    Assert-Condition (-not (Test-Path -LiteralPath $readyPath)) "Scenario '$Name' left a readiness marker behind."
    Assert-Condition (-not (Test-Path -LiteralPath $stagePath)) "Scenario '$Name' left an update stage file behind."
    Assert-Condition ((Get-Content -LiteralPath $sentinelPath -Raw) -eq $sentinelContent) "Scenario '$Name' changed the app-data sentinel."
    Assert-Condition ((Get-ChildItem -LiteralPath $appData -Force | Measure-Object).Count -eq 1) "Scenario '$Name' changed the app-data directory contents."

    # Let the successful probe exit naturally before its temporary directory is removed.
    Start-Sleep -Milliseconds 1800
    Write-Host "PASS: updater scenario '$Name' (exit $helperExitCode); app-data preserved."
  }

  Invoke-UpdaterScenario -Name 'success' -Mode 'success' -ExpectedExitCode 0
  Invoke-UpdaterScenario -Name 'wrong-token' -Mode 'wrong-token' -ExpectedExitCode 1
  Invoke-UpdaterScenario -Name 'no-ready-timeout' -Mode 'no-ready' -ExpectedExitCode 1
  Invoke-UpdaterScenario -Name 'crash-during-stability' -Mode 'crash-after-ready' -ExpectedExitCode 1

  'All portable updater process-level integration scenarios passed.' | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
}
finally {
  Remove-Item -LiteralPath $workRoot -Recurse -Force -ErrorAction SilentlyContinue
}
