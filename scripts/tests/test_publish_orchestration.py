"""Verify publish orchestration without credentials, network, or containers."""
from pathlib import Path
import os, shutil, subprocess, tempfile, unittest
ROOT=Path(__file__).resolve().parents[2]

class PublishOrchestrationTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        (self.root/'scripts').mkdir()
        (self.root/'bin').mkdir()
        shutil.copyfile(ROOT/'scripts/publish.sh',self.root/'scripts/publish.sh')
        git=self.root/'bin/git'
        git.write_text('#!/bin/sh\ncase "$1" in branch) echo master;; status) :;; rev-parse) echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa;; push) echo "$*" >> "$EVENTS";; *) exit 9;; esac\n')
        git.chmod(0o755)
        self.release=self.root/'scripts/release-production.sh'
        self.release.write_text('#!/bin/sh\necho release >> "$EVENTS"\necho release_status=success\n')
        self.release.chmod(0o755)
        (self.root/'scripts/verify-production.py').write_text('import os,sys\nfrom pathlib import Path\np=Path(sys.argv[sys.argv.index("--release-log")+1])\nassert "release_status=success" in p.read_text()\nassert p.stat().st_mode & 0o777 == 0o600\nwith open(os.environ["EVENTS"],"a") as f:f.write("verify\\n")\nsys.exit(int(os.environ.get("VERIFY_EXIT","0")))\n')
        self.events=self.root/'events'
        self.env={**os.environ,'PATH':str(self.root/'bin')+os.pathsep+os.environ['PATH'],'EVENTS':str(self.events)}
    def run_publish(self,mode='--all',**env):
        return subprocess.run(['bash','scripts/publish.sh',mode],cwd=self.root,env={**self.env,**env},capture_output=True,text=True)
    def test_success_runs_verification_after_both_pushes(self):
        result=self.run_publish()
        self.assertEqual(0,result.returncode,result.stderr)
        self.assertEqual(['push emie master:master','push github master:main','release','verify'],self.events.read_text().splitlines())
    def test_release_failure_prevents_verification(self):
        self.release.write_text('#!/bin/sh\necho release >> "$EVENTS"\nexit 1\n')
        self.assertNotEqual(0,self.run_publish().returncode)
        self.assertNotIn('verify',self.events.read_text())
    def test_verification_failure_blocks_success_message(self):
        result=self.run_publish(VERIFY_EXIT='1')
        self.assertNotEqual(0,result.returncode)
        self.assertNotIn('publish_log=',result.stdout)
    def test_repository_only_never_touches_production(self):
        result=self.run_publish('--repository')
        self.assertEqual(0,result.returncode,result.stderr)
        self.assertNotIn('release',self.events.read_text())
    def test_unchanged_production_does_not_require_new_backup_metadata(self):
        self.release.write_text('#!/bin/sh\necho release >> "$EVENTS"\necho "生产已经运行目标提交，无需重复构建、上传或重启。"\n')
        result=self.run_publish('--production')
        self.assertEqual(0,result.returncode,result.stderr)
        self.assertEqual(['release'],self.events.read_text().splitlines())

if __name__=='__main__':unittest.main()
