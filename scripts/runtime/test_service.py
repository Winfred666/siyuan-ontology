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
    def test_connection_accepts_the_same_native_workspace_through_a_path_alias(self):
        from local import connection
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            workspace = home / 'native notes'
            (workspace / 'conf').mkdir(parents=True)
            alias = home / 'launch notes'
            alias.symlink_to(workspace, target_is_directory=True)
            (home / '.config/siyuan').mkdir(parents=True)
            (home / '.config/siyuan/port.json').write_text('{"41":1234}')
            kernel = str(home / 'app/kernel/SiYuan-Kernel')
            conf = {'system': {'appDir': str(home / 'app'), 'homeDir': str(home), 'workspaceDir': str(alias)},
                    'api': {'token': 'private-token'}}
            (workspace / 'conf/conf.json').write_text(json.dumps(conf))
            with patch('local.subprocess.run') as run, patch.dict(os.environ):
                run.return_value.stdout = f'{kernel} serve --workspace {alias} --port 0'
                for path in (alias, alias.resolve()):
                    connection(path)
                    self.assertEqual(os.environ['SIYUAN_URL'], 'http://127.0.0.1:1234')
                    self.assertEqual(os.environ['SIYUAN_TOKEN'], 'private-token')
                run.return_value.stdout = f'{kernel} serve --workspace {home / "other"} --port 0'
                with self.assertRaises(ValueError):
                    connection(workspace)
                conf['system']['workspaceDir'] = str(home / 'other')
                (workspace / 'conf/conf.json').write_text(json.dumps(conf))
                with self.assertRaises(ValueError):
                    connection(workspace)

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

    def test_windows_launcher_and_connection_use_native_paths_and_process_identity(self):
        from local import connection, install
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            workspace = home / "CEO's notes"
            (workspace / 'conf').mkdir(parents=True)
            (workspace / 'data/plugins/ontology/runtime').mkdir(parents=True)
            (home / '.config/siyuan').mkdir(parents=True)
            (home / '.config/siyuan/port.json').write_text('{"41":1234}')
            kernel = str(home / 'app/kernel/SiYuan-Kernel.exe')
            conf = {'system': {'appDir': str(home / 'app'), 'homeDir': str(home), 'workspaceDir': str(workspace)},
                    'api': {'token': 'private-token'}}
            (workspace / 'conf/conf.json').write_text(json.dumps(conf))
            with patch('local.sys.platform', 'win32'), patch('local.Path.home', return_value=home), \
                    patch('local.shutil.which', return_value=__file__), patch('local.subprocess.run') as run, \
                    patch('service.powershell') as ps, patch.dict(os.environ):
                ps.return_value.stdout = json.dumps({'ExecutablePath': kernel, 'CommandLine': f'"{kernel}" --workspace "{workspace}"'})
                connection(workspace)
                self.assertEqual(os.environ['SIYUAN_URL'], 'http://127.0.0.1:1234')
                self.assertEqual(os.environ['SIYUAN_TOKEN'], 'private-token')
                self.assertIn('Win32_Process', ps.call_args.args[0])
                runtime, _, launcher = install(workspace)
                self.assertEqual(launcher.suffix, '.cmd')
                self.assertIn('%*', launcher.read_text())
                self.assertIn('-X utf8', launcher.read_text())
                self.assertNotIn('private-token', launcher.read_text())
                self.assertIn('--frozen', run.call_args.args[0])
                self.assertEqual(json.loads((workspace / 'data/storage/petal/ontology/installation.json').read_text()),
                                 {'cli': True, 'service': False})
                self.assertTrue((runtime / 'workspace.json').is_file())
                ps.return_value.stdout = json.dumps({'ExecutablePath': '/wrong/kernel.exe', 'CommandLine': f'--workspace "{workspace}"'})
                with self.assertRaises(ValueError):
                    connection(workspace)


if __name__ == '__main__':
    unittest.main()
