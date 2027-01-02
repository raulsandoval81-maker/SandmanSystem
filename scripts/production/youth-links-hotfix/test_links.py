"""Offline release contract. No credentials, application audit or network calls."""
import gzip
import subprocess
import unittest
from unittest.mock import Mock, patch
import links_release as p

r = p.r
HEAD = 'a' * 40
CANDIDATE = r.SITE + '/versions/fixture'

def rows():
    return {k: 'old' for k, v in p.OLD.items() if v} | {'/safe/' + str(i): str(i) for i in range(3254)}

class Contract(unittest.TestCase):
    def test_pinned_release(self):
        def read(rev, path):
            return subprocess.check_output(['git', 'show', rev + ':' + path], cwd=p.ROOT)
        paths = [p.removeprefix('public') for p in subprocess.check_output(
            ['git', 'diff', '--name-only', p.BASE, '--', 'public'], cwd=p.ROOT
        ).decode().splitlines()]
        self.assertEqual(set(paths), set(p.NEW))
        self.assertEqual(len(paths), 4)
        raw = p.asset_bytes()
        for path, pin in p.OLD.items():
            old = read(p.BASE, 'public' + path)
            self.assertEqual(pin, r.sha(old))
            if path.endswith('/index.html'):
                before, after = b'road2champion-placement-index.js?v=4', b'road2champion-placement-index.js?v=5'
            else:
                self.assertEqual(path, '/coaches/cards/youth/road2champion-placement-index.js')
                before, after = b'from.origin === location.origin', b'from.origin === window.location.origin'
            self.assertEqual(old.count(before), 1)
            self.assertEqual(raw[path], old.replace(before, after))
        flow = (p.ROOT / p.FLOW).read_text()
        for control in ['environment: production', 'sandman-production-hosting', p.APPROVAL,
                        'inputs.confirm_head == github.sha', 'github.run_attempt == 1']:
            self.assertIn(control, flow)
        self.assertEqual(flow.count('links_release.py publish'), 1)

    def test_exact_overlay(self):
        raw, old = p.asset_bytes(), rows()
        out, blobs = p.overlay(old, raw)
        self.assertEqual(len(out), 3258)
        self.assertEqual(p.non_targets(out), p.non_targets(old))
        self.assertEqual({k: gzip.decompress(blobs[out[k]]) for k in raw}, raw)
        for bad in [raw | {'/outside': b'bad'}, raw | {next(iter(raw)): b'bad'}, {}]:
            with self.assertRaises(RuntimeError):
                p.overlay(old, bad)
        del old[next(iter(p.OLD))]
        old['/unexpected'] = 'extra'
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
        for scenario in ('ok', 'bad public', 'third release', 'moved baseline', 'config drift', 'inventory drift', 'callable drift'):
            baseline = dict(p.BASELINE, inventoryDigest=r.digest(old), configDigest=r.digest({}))
            initial = dict(baseline)
            if scenario == 'config drift':
                initial['configDigest'] = 'changed'
            if scenario == 'inventory drift':
                initial['inventoryDigest'] = 'changed'
            if scenario == 'moved baseline':
                initial['release'] = 'changed'
            actual = dict(release='live', version=CANDIDATE, count=3258)
            hosting = Mock(side_effect=[(initial, {}, old), (actual, {}, plan), (initial, {}, old)])
            before = (p.RELEASE, p.VERSION)
            live = ('live', CANDIDATE)
            latest = Mock(side_effect=[before, before, live, ('third', 'other') if scenario == 'third release' else live, before])
            writer = Mock()
            writer.prepare_hosting.return_value = CANDIDATE
            writer.publish.return_value = {'version': {'name': CANDIDATE}}
            public = Mock(side_effect=[None, None if scenario == 'ok' else RuntimeError('bad bytes'), None])
            log = Mock()
            with patch.object(p, 'BASELINE', baseline), patch.dict(p.os.environ, GITHUB_SHA=HEAD), patch.multiple(
                r, hosting=hosting, latest=latest, check_identity=Mock(), functions=Mock(), rules=Mock(),
                anonymous_denied=Mock(), same_baseline=Mock(), github=Mock(return_value={'object': {'sha': HEAD}})
            ), patch.object(p, 'HostingWriter', return_value=writer), patch.object(
                p, 'public', public
            ), patch.object(p, 'callable_digest', return_value='changed' if scenario == 'callable drift' else p.CALLABLE_DIGEST):
                if scenario == 'ok':
                    p.publish('fake', raw, log)
                    self.assertEqual(log.call_args.args[0], 'PASS_LINKS_HOSTING_ONLY')
                else:
                    with self.assertRaises(RuntimeError):
                        p.publish('fake', raw, log)
                if scenario == 'moved baseline' or scenario.endswith('drift'):
                    writer.prepare_hosting.assert_not_called()
                    writer.publish.assert_not_called()
                else:
                    expected = [CANDIDATE, p.VERSION] if scenario == 'bad public' else [CANDIDATE]
                    self.assertEqual([c.args[0] for c in writer.publish.call_args_list], expected)
                    if scenario == 'bad public':
                        self.assertEqual(log.call_args.args[0], 'HOSTING_ROLLBACK_VERIFIED')

if __name__ == '__main__':
    unittest.main()
