# Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

import copy
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest


WORKFLOW = Path(__file__).resolve().parents[1] / 'workflows' / 'auto-approve-sync.yml'
REPO = 'vhco-pro/stackweaver-frontend'
HEAD = 'a' * 40
BASE = 'b' * 40
BRANCH = 'sync/874a23f'
PR = {
    'number': 425, 'state': 'open', 'draft': False, 'changed_files': 1,
    'user': {'login': 'stackweaver-release-bot[bot]'},
    'head': {'sha': HEAD, 'ref': BRANCH, 'repo': {'full_name': REPO}},
    'base': {'sha': BASE, 'ref': 'main', 'repo': {'full_name': REPO}},
}
FAKE_GH = '''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

root = Path(os.environ['FIXTURE'])
fixture = json.loads((root / 'input.json').read_text())
args = sys.argv[1:]
assert args[0] == 'api'
if args[1:3] == ['--method', 'GET']:
    assert args[3] == 'repos/vhco-pro/stackweaver-frontend/pulls'
    assert 'head=vhco-pro:sync/874a23f' in args
    result = fixture['candidates']
elif args[1:3] == ['--paginate', '--slurp']:
    assert args[3].endswith('/pulls/425/files?per_page=100')
    if fixture['files'] is False:
        sys.exit(1)
    result = fixture['files']
else:
    assert args[1].endswith('/pulls/425')
    seen = root / 'seen'
    result = fixture['after' if seen.exists() else 'before']
    seen.touch()
print(json.dumps(result))
'''

FAKE_PRIVILEGED_GH = '''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

root = Path(os.environ['FIXTURE'])
args = sys.argv[1:]
endpoint = 'repos/vhco-pro/stackweaver-frontend/pulls/425'
with (root / 'calls').open('a') as calls:
    calls.write(json.dumps(args) + '\\n')
if args[:2] == ['api', endpoint]:
    states = root / 'states.json'
    first, *rest = json.loads(states.read_text())
    states.write_text(json.dumps(rest))
    result = first['head']['sha'] if args[2:] == ['--jq', '.head.sha'] else json.dumps(first)
    print(result)
elif args[:4] == ['api', '--method', 'POST', endpoint + '/reviews']:
    print('42')
elif args[:4] == ['api', '--method', 'PUT', endpoint + '/reviews/42/dismissals']:
    pass
elif args[:3] != ['pr', 'merge', '425']:
    sys.exit(1)
'''

class SyncApproval(unittest.TestCase):
    def run_approval(self, *states):
        step = WORKFLOW.read_text().split('      - name: Approve the verified commit', 1)[1]
        script = '\n'.join(line.removeprefix(' ' * 10) for line in step.split('        run: |\n')[1].splitlines())
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            gh = root / 'gh'
            gh.write_text(FAKE_PRIVILEGED_GH)
            gh.chmod(0o755)
            (root / 'states.json').write_text(json.dumps(states))
            environment = dict(os.environ, PATH=f'{root}:{os.environ["PATH"]}', FIXTURE=str(root),
                               GITHUB_REPOSITORY=REPO, PR='425', BASE_SHA=BASE,
                               HEAD_REF=BRANCH, HEAD_SHA=HEAD)
            result = subprocess.run(['bash', '-c', script], env=environment, capture_output=True, text=True, timeout=10)
            return result, [json.loads(line) for line in (root / 'calls').read_text().splitlines()]

    def run_guard(self, *, files=None, candidates=None, before=None, after=None):
        text = WORKFLOW.read_text()
        step = text.split('        id: guard\n', 1)[1].split('\n      - name:', 1)[0]
        script = '\n'.join(line.removeprefix(' ' * 10) for line in step.split('        run: |\n')[1].splitlines())
        if files is None:
            files = [[{'filename': 'src/App.tsx', 'status': 'modified'}]]
        if candidates is None:
            candidates = [PR]
        if before is None:
            before = PR
        if after is None:
            after = before
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            gh = root / 'gh'
            output = root / 'output'
            gh.write_text(FAKE_GH)
            gh.chmod(0o755)
            (root / 'input.json').write_text(json.dumps({
                'candidates': candidates, 'before': before, 'after': after, 'files': files,
            }))
            environment = dict(os.environ, PATH=f'{root}:{os.environ["PATH"]}', FIXTURE=str(root),
                               GITHUB_OUTPUT=str(output), GITHUB_REPOSITORY=REPO,
                               GITHUB_REPOSITORY_OWNER='vhco-pro', HEAD_REF=BRANCH, HEAD_SHA=HEAD)
            result = subprocess.run(['bash', '-c', script], env=environment, capture_output=True, text=True, timeout=10)
            return result, output.read_text() if output.exists() else ''

    def assert_blocked(self, **fixture):
        run, output = self.run_guard(**fixture)
        self.assertNotEqual(run.returncode, 0, run.stdout)
        self.assertEqual(output, '')

    def test_only_a_verified_pr_reaches_privileged_steps(self):
        run, output = self.run_guard()
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual(output, f'pr=425\nhead_sha={HEAD}\nbase_sha={BASE}\n')
        workflow = WORKFLOW.read_text()
        for name in ['Mint pr-reviewer App token', 'Approve the verified commit and enable squash auto-merge']:
            self.assertRegex(workflow.split(f'- name: {name}\n', 1)[1].split('\n      - name:', 1)[0],
                             re.escape("if: steps.guard.outputs.pr != ''"))
        self.assertIn('-f commit_id="$HEAD_SHA"', workflow)
        self.assertIn('--match-head-commit "$HEAD_SHA"', workflow)

    def test_workflow_changes_block_approval_for_either_side_of_a_rename(self):
        for item in [
            {'filename': '.github/workflows/release.yml', 'status': 'added'},
            {'filename': '.github/workflows/release.yml', 'status': 'removed'},
            {'filename': '.github/WORKFLOWS/release.yml', 'status': 'modified'},
            {'filename': '.github/workflows', 'status': 'modified'},
            {'filename': 'docs/old.yml', 'status': 'renamed', 'previous_filename': '.github/workflows/old.yml'},
            {'filename': '.github/workflows/new.yml', 'status': 'renamed', 'previous_filename': 'docs/old.yml'},
            {'filename': 'docs/unknown.yml', 'status': 'renamed'},
        ]:
            with self.subTest(item=item):
                self.assert_blocked(files=[[item]])

    def test_all_pages_are_checked(self):
        first_page = [{'filename': f'src/file-{number}.tsx', 'status': 'modified'} for number in range(100)]
        pr = dict(PR, changed_files=101)
        self.assert_blocked(before=pr, files=[first_page])
        self.assert_blocked(before=pr, files=[first_page, [first_page[0]]])
        self.assert_blocked(before=pr, files=[first_page, [{'filename': '.github/workflows/late.yml'}]])
        run, output = self.run_guard(before=pr, files=[first_page, [{'filename': 'src/last.tsx'}]])
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual(output, f'pr=425\nhead_sha={HEAD}\nbase_sha={BASE}\n')

    def test_malformed_listing_and_api_error_are_rejected(self):
        self.assert_blocked(files={'unexpected': [{'filename': 'src/App.tsx'}]})
        self.assert_blocked(files=[[]])
        self.assert_blocked(files=False)
        self.assert_blocked(before=dict(PR, changed_files=3001))

    def test_stale_head_or_base_and_unexpected_pr_are_rejected(self):
        stale = copy.deepcopy(PR)
        stale['head']['sha'] = 'c' * 40
        self.assert_blocked(candidates=[stale])
        self.assert_blocked(after=stale)
        self.assert_blocked(after=dict(PR, base=dict(PR['base'], sha='c' * 40)))
        self.assert_blocked(before=dict(PR, base=dict(PR['base'], sha=None)))
        self.assert_blocked(candidates=[dict(PR, user={'login': 'someone'})])
        self.assert_blocked(candidates=[dict(PR, head=dict(PR['head'], repo={'full_name': 'someone/fork'}))])
        self.assert_blocked(candidates=[dict(PR, draft=True)])
        self.assert_blocked(candidates=[PR, PR])

    def test_an_already_closed_pr_does_not_mint_credentials(self):
        run, output = self.run_guard(candidates=[])
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual(output, '')

    def test_changed_pr_is_not_approved(self):
        for state in [
            dict(PR, draft=True),
            dict(PR, state='closed'),
            dict(PR, base=dict(PR['base'], ref='staging')),
            dict(PR, base=dict(PR['base'], sha='c' * 40)),
            dict(PR, head=dict(PR['head'], sha='c' * 40)),
        ]:
            with self.subTest(state=state):
                run, calls = self.run_approval(state)
                self.assertNotEqual(run.returncode, 0, run.stdout)
                self.assertEqual(len(calls), 1)

    def test_drift_after_approval_dismisses_that_review_without_merging(self):
        run, calls = self.run_approval(PR, dict(PR, base=dict(PR['base'], ref='staging')))
        self.assertNotEqual(run.returncode, 0, run.stdout)
        self.assertEqual([call[:3] for call in calls if '--method' in call],
                         [['api', '--method', 'POST'], ['api', '--method', 'PUT']])
        self.assertTrue(calls[-1][3].endswith('/reviews/42/dismissals'))
        self.assertFalse(any(call[:2] == ['pr', 'merge'] for call in calls))

    def test_unchanged_pr_is_approved_and_merged_at_the_tested_head(self):
        run, calls = self.run_approval(PR, PR)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual(len(calls), 4)
        self.assertIn(f'commit_id={HEAD}', calls[1])
        self.assertEqual(calls[-1][-2:], ['--match-head-commit', HEAD])


if __name__ == '__main__':
    unittest.main()
