from unittest import TestCase
from unittest.mock import patch
from hosting_runtime_diff import field_diffs, normalize_environment, inspect

class RuntimeDiff(TestCase):
    def test_field_only_for_environment_values(self):
        a=normalize_environment([{"env":[{"name":"EXAMPLE","value":"secret-a"},{"name":"ORDER","value":"first"}]}])
        b=normalize_environment([{"env":[{"name":"ORDER","value":"first"},{"name":"EXAMPLE","value":"secret-b"}]}])
        self.assertEqual(field_diffs(a,b,"containers"),["containers[0].env.EXAMPLE.value"])

    def test_reorder_without_value_change_is_equivalent(self):
        a=[{"name":"A","value":"1"},{"name":"B","value":"2"}]
        self.assertEqual(normalize_environment([{"env":a}]),normalize_environment([{"env":list(reversed(a))}]))

    def test_duplicate_environment_is_not_normalized(self):
        with self.assertRaisesRegex(ValueError,"Duplicate"):
            normalize_environment([{"env":[{"name":"A","value":"x"},{"name":"A","value":"y"}]}])

    def test_live_callable_drift_stops_before_revision_reads(self):
        with patch("hosting_runtime_diff.h.p.function_state",return_value={"revision":"different"}) as state, \
                patch("hosting_runtime_diff.h.h.read") as read:
            with self.assertRaisesRegex(ValueError,"Active callable drifted"):
                inspect("fixture")
            state.assert_called_once_with("fixture")
            read.assert_not_called()
