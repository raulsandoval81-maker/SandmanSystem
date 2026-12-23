import tempfile,unittest,json
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
import release

class DiagnosticTests(unittest.TestCase):
    def test_http_error_identifies_only_check_and_code(self):
        def fail():
            raise HTTPError("https://private.invalid/?secret=abc",403,"private message",{},None)
        with tempfile.TemporaryDirectory() as d,patch.object(release,"OUT",Path(d)/"receipt.json"),patch.object(release,"JOURNAL",{"events":[],"status":"STOP_NO_RETRY"}):
            with self.assertRaisesRegex(RuntimeError,"publication archive: HTTP 403"):
                release.checked("publication archive",fail)
            result=json.loads(release.OUT.read_text())
            self.assertEqual(result["events"][-1],{"stage":"READ_ONLY_HTTP_ERROR","check":"publication archive","httpStatus":403})
            self.assertNotIn("secret",json.dumps(result))
            self.assertNotIn("private message",json.dumps(result))
    def test_success_check_returns_original_result(self):
        with tempfile.TemporaryDirectory() as d,patch.object(release,"OUT",Path(d)/"receipt.json"),patch.object(release,"JOURNAL",{"events":[]}):
            self.assertEqual(release.checked("test",lambda x:x,123),123)

if __name__=="__main__":unittest.main()
