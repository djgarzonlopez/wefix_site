import pathlib
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"deploy"/"observability"))
import log_collector
import loki_sender

class CollectorHealth(unittest.TestCase):
    def test_outcomes(self):
        for records, outcome, expected in [
            ([],loki_sender.Outcome(reason="empty"),10),
            ([None],loki_sender.Outcome(reason="empty"),11),
            ([None],loki_sender.Outcome(1,1,"accepted"),0),
            ([None],loki_sender.Outcome(1,0,"rejected"),12),
            ([None,None],loki_sender.Outcome(1,0,"rejected"),14),
        ]:
            with patch.object(loki_sender,"configure",return_value=object()), patch.object(log_collector,"pull",return_value=records), patch.object(loki_sender,"send",return_value=outcome):
                self.assertEqual(log_collector.once({}),expected)
        with patch.object(loki_sender,"configure",return_value=object()), patch.object(log_collector,"pull",side_effect=ValueError("private")):
            self.assertEqual(log_collector.once({}),13)

    def test_metrics(self):
        health=log_collector.Health()
        health.record("validation_loss")
        with patch.object(log_collector.time,"time",return_value=123):
            health.record("delivery_failed")
        payload=health.exposition().decode("ascii")
        self.assertIn('outcome="validation_loss"} 1',payload)
        self.assertIn('outcome="delivery_failed"} 1',payload)
        self.assertIn("wefix_log_collector_last_cycle_timestamp_seconds 123",payload)
        self.assertEqual(payload.count("wefix_log_collector_cycles_total{"),9)
        self.assertNotIn("requestId",payload)

if __name__=="__main__":
    unittest.main()
