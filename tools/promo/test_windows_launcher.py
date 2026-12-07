"""Windows launcher regression checks; requires the promo prerequisites.

Run: python tools/promo/test_windows_launcher.py
Only -CheckOnly is invoked, so no video is recorded or overwritten.
"""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


PROMO = Path(__file__).resolve().parent
LAUNCHER = PROMO / "一键生成宣传片.bat"


@unittest.skipUnless(os.name == "nt", "Windows launcher checks")
class WindowsLauncherTests(unittest.TestCase):
    def test_windows_powershell_51_can_parse_script(self):
        script = """
        [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
        $tokens = $null; $errors = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile(
            $env:PROMO_SCRIPT, [ref]$tokens, [ref]$errors)
        if ($errors.Count) { $errors | Out-String | Write-Output; exit 1 }
        "PowerShell $($PSVersionTable.PSVersion.Major).$($PSVersionTable.PSVersion.Minor): PASS"
        """
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command", script],
            env={**os.environ, "PROMO_SCRIPT": str(PROMO / "run_promo.ps1")},
            capture_output=True, encoding="utf-8", timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("PowerShell 5.1: PASS", result.stdout)

    def test_batch_menu_and_exit_code_from_another_directory(self):
        cases = [
            ("", "frame-step", 60, "ultra"),
            ("1", "frame-step", 60, "ultra"),
            ("2", "realtime", 60, "ultra"),
            ("3", "frame-step", 30, "high"),
            ("invalid\r\n3", "frame-step", 30, "high"),
        ]
        with tempfile.TemporaryDirectory(prefix="xialifornia-launcher-test-") as cwd:
            for selection, mode, fps, quality in cases:
                with self.subTest(selection=selection):
                    result = subprocess.run(
                        f'cmd.exe /d /s /c ""{LAUNCHER}" -CheckOnly"',
                        input=(selection + "\r\n\r\n").encode("utf-8"),
                        cwd=cwd, capture_output=True, timeout=30,
                    )
                    output = (result.stdout + result.stderr).decode("utf-8", errors="replace")
                    self.assertEqual(result.returncode, 0, output)
                    self.assertIn("厦利福尼亚", output)
                    self.assertIn(f"模式: {mode}  |  帧率: {fps}fps  |  画质: {quality}", output)
                    self.assertIn("本机基础工具检查通过。", output)
                    self.assertNotIn("is not recognized", output)
                    self.assertNotIn("ParserError", output)

    def test_batch_preserves_powershell_failure(self):
        result = subprocess.run(
            f'cmd.exe /d /s /c ""{LAUNCHER}" -CheckOnly -Quality invalid"',
            input=b"\r\n", capture_output=True, timeout=30,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"Promo generation failed.", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
