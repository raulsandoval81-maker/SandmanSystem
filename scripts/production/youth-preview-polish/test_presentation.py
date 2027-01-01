"""Offline source and write-boundary tests for the style-only patch."""
from pathlib import Path
import sys,subprocess,unittest
from unittest.mock import patch
import presentation_release as p

class TestPresentation(unittest.TestCase):
    def test_exact_three_hashes_and_preserved_behavior(self):
        raw=p.asset_bytes()
        old={}
        for path in raw:
            old[path]=subprocess.check_output(['git','show','913418a340ac9936ce0ca338d4bb38b69e2907f4:public'+path],cwd=p.ROOT)
            self.assertEqual(p.r.sha(old[path]),p.OLD[path])
        js=raw[p.PREFIX+'preview.js'].decode()
        # Strip only our four DOM presentation annotations and compare exact JS.
        begin=js.index('// Presentation metadata only.')
        end=js.index('try {',begin)
        js=js[:begin]+js[end:]
        for line in ('  delete content.dataset.cardDetail;\n','    content.dataset.cardDetail = "true";\n','      detail.dataset.rank = rankStyles.get(rank) || "";\n'):
            self.assertEqual(js.count(line),1);js=js.replace(line,'')
        self.assertEqual(js.encode(),old[p.PREFIX+'preview.js'])
        html=raw[p.PREFIX+'index.html'].replace(b'preview.css?v=2',b'preview.css').replace(b'preview.js?v=2',b'preview.js')
        self.assertEqual(html,old[p.PREFIX+'index.html'])
    def test_overlay_has_exact_three_paths(self):
        raw=p.asset_bytes()
        rows={k:'old-'+str(i) for i,k in enumerate(raw)}|{'/other':'protected'}
        out,_=p.overlay(rows,raw)
        self.assertEqual(set(out),set(rows));self.assertEqual(out['/other'],'protected')
        self.assertEqual({k for k,v in out.items() if rows[k]!=v},set(p.NEW))
        with self.assertRaises(RuntimeError):p.overlay(rows|{},raw|{'/extra':b'bad'})
    def test_mutation_scope(self):
        w=p.HostingWriter('fake',b'',{}, {},{},p.VERSION)
        with patch.object(p.r,'request') as send:
            for url in (p.r.CF+p.r.TARGET,p.r.RUN+p.r.SERVICE,p.r.IAM,p.r.RULE,p.r.CF+p.r.PARENT+'/functions:generateUploadUrl'):
                with self.assertRaises(RuntimeError):w.post(url,{})
            send.assert_not_called()
        with self.assertRaises(RuntimeError):w.source()
        with self.assertRaises(RuntimeError):w.create()

if __name__=='__main__':unittest.main()
