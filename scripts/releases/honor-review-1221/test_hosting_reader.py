import importlib
import io
import json
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

m = importlib.import_module("production-install")


class HonorHostingReaderTests(TestCase):
    @staticmethod
    def urls():
        return m.plan.HOSTING_API + m.HP["version"], m.plan.HOSTING_API + m.PREPARED_HOSTING

    def test_exact_preflight_transport_used_only_for_honor_hosting(self):
        url, _ = self.urls()
        with patch.object(m.plan, "http_get", return_value=b'{"name":"test"}') as get:
            self.assertEqual(m.hosting_read("token", url, "meta"), {"name":"test"})
            get.assert_called_once_with(url, "token")
            for wrong in (url.replace("sandman-main","sandman-combat-staging"),url+"#redirect",
                          "https://wrong.example/" + url, url + "/delete"):
                with self.subTest(url=wrong), self.assertRaisesRegex(ValueError,"Unexpected Honor Hosting"):
                    m.hosting_read("token", wrong, "meta")
            self.assertEqual(get.call_count, 1)

    def test_error_reports_page_without_leaking_url_or_credentials(self):
        url,_=self.urls()
        for error, suffix in ((URLError("private details"), "URLError"),
                              (HTTPError("private url",403,"internal",None,None), "HTTP 403")):
            with patch.object(m.plan,"http_get",side_effect=error), self.assertRaisesRegex(ValueError,suffix) as caught:
                m.hosting_read("PRIVATE",url,"inventory page 2")
            self.assertIn("inventory page 2", str(caught.exception))
            self.assertNotIn("private", str(caught.exception).lower())
            self.assertNotIn(url, str(caught.exception))

    def test_inventory_uses_pagination_and_names_the_failed_page(self):
        url,_=self.urls()
        api=SimpleNamespace(get=Mock(side_effect=[
            {"files":[{"path":"/first","hash":"a"*64}],"nextPageToken":"a/?"},
            {"files":[{"path":"/second","hash":"b"*64}]},
        ]))
        with redirect_stdout(io.StringIO()) as text:
            self.assertEqual(m.hosting_inventory(api,m.HP["version"]),{"/first":"a"*64,"/second":"b"*64})
        self.assertEqual(api.get.call_args_list[1].args[0],url+"/files?pageSize=1000&pageToken=a%2F%3F")
        self.assertIn("PASS CHECK: read Hosting inventory page 2",text.getvalue())
        api.get.side_effect=[
            {"files":[{"path":"/first","hash":"a"*64}],"nextPageToken":"next"}, ValueError("inventory connection"),
        ]
        with redirect_stdout(io.StringIO()) as text, self.assertRaises(ValueError):
            m.hosting_inventory(api,m.HP["version"])
        self.assertIn("CHECK: read Hosting inventory page 2",text.getvalue())
        self.assertNotIn("PASS CHECK: read Hosting inventory page 2",text.getvalue())

    def test_pagination_rejects_repeated_token(self):
        api=SimpleNamespace(get=Mock(return_value={"nextPageToken":"the-same"}))
        with redirect_stdout(io.StringIO()), self.assertRaisesRegex(ValueError,"pagination"):
            m.hosting_inventory(api,m.HP["version"])
        self.assertEqual(api.get.call_count,2)

    def test_probe_checks_both_complete_versions_and_rechecks_active_pointer(self):
        assets={path:b"page" for path in m.ASSETS}
        files={**m.HP["priorTargetHashes"],"/other":"a"*64}
        config={}
        candidate,_=m.hosting_overlay(files,assets)
        release=m.plan.HOSTING_API+m.SITE+"/releases?pageSize=1"
        old,new=self.urls()
        def fetch(url,_label):
            if url == release:
                return {"releases":[{"name":m.HP["release"],"type":"DEPLOY","version":{"name":m.HP["version"]}}]}
            if url in (old,new):
                return {"name":url.removeprefix(m.plan.HOSTING_API),"status":"FINALIZED","fileCount":len(files),"config":config}
            inv=files if url.startswith(old+"/files?") else candidate if url.startswith(new+"/files?") else self.fail(url)
            return {"files":[{"path":p,"hash":h} for p,h in inv.items()]}
        api=SimpleNamespace(get=Mock(side_effect=fetch))
        pins={"count":len(files),"configSha256":m.plan.sha(m.plan.canonical(config)),
              "inventorySha256":m.plan.sha(m.plan.canonical(files))}
        with patch.dict(m.HP,pins),redirect_stdout(io.StringIO()) as text:
            m.probe_hosting(api,assets)
        self.assertIn("PASS_HONOR_PRODUCTION_HOSTING_READ_ONLY",text.getvalue())
        self.assertEqual([c.args[0] for c in api.get.call_args_list],
                         [release,old,old+"/files?pageSize=1000",new,new+"/files?pageSize=1000",release])

    def test_read_only_cli_does_not_open_release_transport_or_journal(self):
        root=Path("/tmp/honor1221-prod.xVrroG/output")
        with patch.object(m,"check_scope"), patch.object(m,"package_at",return_value=(b"old",b"new",{})), \
             patch.object(m,"owner_token",return_value="token"), patch.object(m,"probe_hosting") as probe, \
             patch.object(m,"legacy",side_effect=AssertionError("deployment transport must not load")), \
             patch.object(m.Path,"open",side_effect=AssertionError("journal must not open")),redirect_stdout(io.StringIO()):
            m.execute(m.P,m.READ_ONLY,"a"*40,root)
        probe.assert_called_once()
