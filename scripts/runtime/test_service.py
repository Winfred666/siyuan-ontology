import io
import json
import os
import plistlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from service import configure, service_file


class UserServiceTest(unittest.TestCase):
    def test_workspace_check_accepts_a_path_alias(self):
        from local import check_workspace
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            workspace = home / 'native notes'
            (workspace / 'conf').mkdir(parents=True)
            alias = home / 'launch notes'
            alias.symlink_to(workspace, target_is_directory=True)
            config = workspace / 'conf/conf.json'
            config.write_text(json.dumps({'system': {'workspaceDir': str(alias)}}))
            check_workspace(alias)
            check_workspace(workspace)
            config.write_text(json.dumps({'system': {'workspaceDir': str(home / 'other')}}))
            with self.assertRaises(ValueError):
                check_workspace(workspace)

    def test_native_managers_own_the_process_without_native_credentials(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            runtime = home / 'runtime'
            runtime.mkdir()
            for platform in ['darwin', 'linux', 'win32']:
                with self.subTest(platform=platform), patch('service.sys.platform', platform), \
                        patch('service.Path.home', return_value=home), patch('service.subprocess.run') as run, \
                        patch('service.urllib.request.urlopen', return_value=io.BytesIO(b'{"exit_code":0}')), \
                        patch.dict(os.environ, {'SIYUAN_TOKEN': 'private-native-token'}):
                    endpoint = configure(runtime, True)
                    self.assertRegex(endpoint, r'^http://127\.0\.0\.1:\d+/exec$')
                    path = service_file(runtime)
                    self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                    content = path.read_bytes()
                    self.assertNotIn(b'private-native-token', content)
                    self.assertIn(b'ONTOLOGY_RUNTIME_ROUTES', content)
                    if platform == 'darwin':
                        job = plistlib.loads(content)
                        self.assertTrue(job['KeepAlive'])
                        self.assertTrue(job['RunAtLoad'])
                        self.assertEqual(job['ProgramArguments'][0], str(runtime / '.venv/bin/python'))
                        self.assertNotIn('SIYUAN_TOKEN', job['EnvironmentVariables'])
                        self.assertEqual(run.call_args.args[0][:2], ['launchctl', 'bootstrap'])
                    elif platform == 'linux':
                        for directive in [b'Restart=always', b'WantedBy=default.target', b'--app-dir', b'--host" "127.0.0.1']:
                            self.assertIn(directive, content)
                        self.assertEqual(run.call_args.args[0][:4], ['systemctl', '--user', 'enable', '--now'])
                    else:
                        self.assertIn(b'.venv/Scripts/python.exe', content)
                        self.assertIn(b'Remove-Item Env:SIYUAN_URL,Env:SIYUAN_TOKEN', content)
                        self.assertIn(b'exit $LASTEXITCODE', content)
                        command = run.call_args.args[0]
                        self.assertEqual(command[:2], ['powershell.exe', '-NoProfile'])
                        for directive in ['New-ScheduledTaskTrigger -AtLogOn', '-LogonType Interactive -RunLevel Limited',
                                          '-RestartCount 255', '-ExecutionTimeLimit ([TimeSpan]::Zero)', 'Start-ScheduledTask']:
                            self.assertIn(directive, command[-1])
                    configure(runtime, False)
                    self.assertFalse(path.exists())
                    configure(runtime, False)

    def test_windows_installer_uses_native_paths(self):
        from local import install, write_status
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            workspace = home / "CEO's notes"
            (workspace / 'conf').mkdir(parents=True)
            (workspace / 'data/plugins/ontology/runtime').mkdir(parents=True)
            (workspace / 'conf/conf.json').write_text(json.dumps({'system': {'workspaceDir': str(workspace)}}))
            with patch('local.sys.platform', 'win32'), patch('local.Path.home', return_value=home), \
                    patch('local.shutil.which', return_value=__file__), patch('local.subprocess.run') as run:
                runtime = install(workspace)
                write_status(workspace, runtime)
                self.assertIn('--frozen', run.call_args.args[0])
                self.assertEqual(json.loads((workspace / 'data/storage/petal/ontology/installation.json').read_text()),
                                 {'service': False})
                self.assertTrue((runtime / 'workspace.json').is_file())


if __name__ == '__main__':
    unittest.main()
