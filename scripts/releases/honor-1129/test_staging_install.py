import gzip
import importlib
import tempfile
import unittest
from pathlib import Path
s=importlib.import_module("release-staging-install")

class ScopedInstall(unittest.TestCase):
    def test_overlay_preserves_unrelated_files(self):
        with tempfile.TemporaryDirectory() as a:
            p=Path(a)
            (p/"public").mkdir()
            (p/"public/only.js").write_bytes(b"one")
            result, blobs=s.overlay({"/old.js":"old"}, {"hosting":{"public/only.js":s.api.sha(b"one")}},p)
            self.assertEqual(result["/old.js"],"old")
            self.assertEqual(gzip.decompress(blobs[result["/only.js"]]),b"one")
    def test_signed_slot_scope(self):
        slot = {"bucket":s.SOURCE_UPLOAD_BUCKET,"object":"a.zip"}
        url = "https://storage.googleapis.com/"+s.SOURCE_UPLOAD_BUCKET+"/a.zip?signature=fixture"
        self.assertEqual(s.source_slot({"storageSource":slot,"uploadUrl":url}),slot)
        for bad in (url.replace("storage.googleapis.com","example.com"),url.replace("a.zip","b.zip")):
            with self.assertRaisesRegex(RuntimeError,"staging"):
                s.source_slot({"storageSource":slot,"uploadUrl":bad})
    def test_runtime_config_ignores_only_generated_source_and_revision(self):
        base={"buildConfig":{"source":{"known":1},"runtime":"nodejs22"},
              "serviceConfig":{"revision":"old","serviceAccountEmail":"runtime"}}
        self.assertEqual(s.stable_function(base),s.stable_function(
            {**base,"serviceConfig":{**base["serviceConfig"],"revision":"new"}}))
        self.assertNotEqual(s.stable_function(base),s.stable_function(
            {**base,"serviceConfig":{**base["serviceConfig"],"serviceAccountEmail":"different"}}))
