"""Offline release contract. No credentials, application audit or network calls."""
import gzip
import subprocess
import unittest
from unittest.mock import Mock, patch
import staff_release as p

r = p.r
HEAD = 'a' * 40
CANDIDATE = r.SITE + '/versions/fixture'

def rows():
    return {k: 'old' for k, v in p.OLD.items() if v} | {'/safe/' + str(i): str(i) for i in range(3248)}

class Contract(unittest.TestCase):
    def test_pinned_release(self):
        def read(rev, path):
            return subprocess.check_output(['git', 'show', rev + ':' + path], cwd=p.ROOT)
        paths = [line[8:] for line in read(p.APP, 'YOUTH-INSTRUCTION-V3.md').decode().splitlines()
                 if line.startswith('- public/')]
        self.assertEqual(set(paths), set(p.NEW))
        self.assertEqual(len(paths), 8)
        self.assertEqual({k: read(p.APP, 'public' + k) for k in paths}, p.asset_bytes())
        for path, pin in p.OLD.items():
            if pin:
                self.assertEqual(pin, r.sha(read(p.APP + '^', 'public' + path)))
        self.assertEqual({k for k, v in p.OLD.items() if v is None}, {
            '/assets/js/youth-instruction.js', '/assets/css/youth-instruction.css',
            '/assets/data/youth-instruction-v3.json'})
        flow = (p.ROOT / p.FLOW).read_text()
        for control in ['environment: production', 'sandman-production-hosting', p.APPROVAL,
                        'inputs.confirm_head == github.sha', 'github.run_attempt == 1']:
            self.assertIn(control, flow)
        self.assertEqual(flow.count('staff_release.py publish'), 1)

    def test_exact_overlay(self):
        raw, old = p.asset_bytes(), rows()
        out, blobs = p.overlay(old, raw)
        self.assertEqual(len(out), 3256)
        self.assertEqual(p.non_targets(out), p.non_targets(old))
        self.assertEqual({k: gzip.decompress(blobs[out[k]]) for k in raw}, raw)
        for bad in [raw | {'/outside': b'bad'}, raw | {next(iter(raw)): b'bad'}, {}]:
            with self.assertRaises(RuntimeError):
                p.overlay(old, bad)
        del old['/safe/0']
        old[next(k for k, v in p.OLD.items() if v is None)] = 'unexpected'
        with self.assertRaises(RuntimeError):
            p.overlay(old, raw)

    def test_reviewer_required(self):
        actor = 'raulsandoval81-maker'
        e = dict(GITHUB_REPOSITORY=r.REPO, GITHUB_ACTOR=actor, GITHUB_TRIGGERING_ACTOR=actor,
                 GITHUB_REF='refs/heads/main', GITHUB_EVENT_NAME='workflow_dispatch',
                 GITHUB_WORKFLOW_REF=r.REPO+'/'+p.FLOW+'@refs/heads/main', GITHUB_RUN_ATTEMPT='1',
                 CONFIRM_PROJECT=r.P, APPROVAL=p.APPROVAL, CONFIRM_HEAD=HEAD, GITHUB_SHA=HEAD, GITHUB_RUN_ID='2')
        run = dict(path=p.FLOW, head_sha=HEAD, head_branch='main', event='workflow_dispatch', run_attempt=1)
        for who in (actor, 'getathleteready'):
            review = dict(state='approved', user=dict(login=who), environments=[dict(name='production')])
            with patch.object(r, 'github', side_effect=[{'object': {'sha': HEAD}}, run, [review]]):
                if who == actor:
                    with self.assertRaises(RuntimeError):
                        p.guard(e)
                else:
                    p.guard(e)
        with self.assertRaises(RuntimeError):
            p.guard(e | {'CONFIRM_HEAD': 'b' * 40})

    def test_hosting_only(self):
        writer = p.HostingWriter('fake', b'', {}, {}, {}, p.VERSION)
        with patch.object(r, 'request') as send:
            for url in (r.CF+r.TARGET, r.IAM, r.RULE, r.RUN+r.SERVICE, r.HOST+r.SITE+'/unrelated'):
                with self.assertRaises(RuntimeError):
                    writer.post(url, {})
            send.assert_not_called()

    def test_publish_and_recovery(self):
        raw, old = p.asset_bytes(), rows()
        plan, _ = p.overlay(old, raw)
        for scenario in ('ok', 'bad public', 'third release', 'moved baseline'):
            initial = dict(release=p.RELEASE, version=p.VERSION, count=3253)
            if scenario == 'moved baseline':
                initial['release'] = 'changed'
            actual = dict(release='live', version=CANDIDATE, count=3256)
            hosting = Mock(side_effect=[(initial, {}, old), (actual, {}, plan), (initial, {}, old)])
            before = (p.RELEASE, p.VERSION)
            live = ('live', CANDIDATE)
            latest = Mock(side_effect=[before, before, live, ('third', 'other') if scenario == 'third release' else live, before])
            writer = Mock()
            writer.prepare_hosting.return_value = CANDIDATE
            writer.publish.return_value = {'version': {'name': CANDIDATE}}
            public = Mock(side_effect=[None, None if scenario == 'ok' else RuntimeError('bad bytes'), None])
            log = Mock()
            with patch.dict(p.os.environ, GITHUB_SHA=HEAD), patch.multiple(
                r, hosting=hosting, latest=latest, check_identity=Mock(), functions=Mock(), rules=Mock(),
                anonymous_denied=Mock(), same_baseline=Mock(), github=Mock(return_value={'object': {'sha': HEAD}})
            ), patch.object(p, 'HostingWriter', return_value=writer), patch.object(
                p, 'public', public
            ), patch.object(p, 'callable_digest', return_value='stable'):
                if scenario == 'ok':
                    p.publish('fake', raw, log)
                    self.assertEqual(log.call_args.args[0], 'PASS_STAFF_HOSTING_ONLY')
                else:
                    with self.assertRaises(RuntimeError):
                        p.publish('fake', raw, log)
                if scenario == 'moved baseline':
                    writer.prepare_hosting.assert_not_called()
                    writer.publish.assert_not_called()
                else:
                    expected = [CANDIDATE, p.VERSION] if scenario == 'bad public' else [CANDIDATE]
                    self.assertEqual([c.args[0] for c in writer.publish.call_args_list], expected)
                    if scenario == 'bad public':
                        self.assertEqual(log.call_args.args[0], 'HOSTING_ROLLBACK_VERIFIED')

if __name__ == '__main__':
    unittest.main()
