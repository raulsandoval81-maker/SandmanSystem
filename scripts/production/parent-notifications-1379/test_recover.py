import unittest
from unittest.mock import patch
import recover as r

class RecoveryScope(unittest.TestCase):
    def test_correct_destination(self):
        self.assertTrue(r.destination_ok({"destination":{"cloudFunction":r.DESTINATION},"serviceAccount":r.ACCOUNT}))
        self.assertTrue(r.destination_ok({"destination":{"cloudFunction":r.DESTINATION},"serviceAccount":r.ACCOUNT,"conditions":None}))
        self.assertFalse(r.destination_ok({"destination":{"cloudRun":{"service":"schedulechangenotices"}},"serviceAccount":r.ACCOUNT}))
        self.assertFalse(r.destination_ok({"destination":{"cloudFunction":r.DESTINATION},"serviceAccount":"wrong"}))
        self.assertFalse(r.destination_ok({"destination":{"cloudFunction":r.DESTINATION},"serviceAccount":r.ACCOUNT,"conditions":{"Ready":{"code":"FAILED_PRECONDITION"}}}))
    def test_overlay(self):
        before={"/not-in-scope":"keep","/update":"old"}
        after=r.overlay(before,{"/update":b"test","/new":b"new"})
        self.assertEqual(set(after),{"/not-in-scope","/update","/new"})
        self.assertEqual(after["/not-in-scope"],"keep")
        self.assertNotEqual(after["/update"],"old")
    def test_unapproved_gate_stops(self):
        with patch.object(r,"gh") as gh:
            with self.assertRaises(RuntimeError):
                r.gate(type("Args",(),{"approval":"wrong","run":"1","head":"0"*40})(),None,None)
            gh.assert_not_called()

if __name__=="__main__":unittest.main()
