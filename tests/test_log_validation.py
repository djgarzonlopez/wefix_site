import json
import pathlib
import sys
import unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"deploy"/"observability"))
import log_validation

class LogContract(unittest.TestCase):
    def test_closed_schema(self):
        value={"schema":1,"event":"http_response","operation":"help","status":200,"duration_ms":50}
        self.assertIsNotNone(log_validation.validate_line(json.dumps(value)))
        for key in ("email","token","url","message","user_id"):
            self.assertIsNone(log_validation.validate_line(json.dumps({**value,key:"private"})))
        self.assertIsNone(log_validation.validate_line(json.dumps({**value,"operation":"arbitrary/path"})))
        now=100_000_000_000
        self.assertEqual(len(log_validation.validate_batch(((now,json.dumps(value)),),now_ns=now)),1)
        self.assertEqual(log_validation.validate_batch(((1,json.dumps(value)),),now_ns=now),())

    def test_request_reference_contract(self):
        value={"schema":1,"event":"http_response","operation":"help","status":503,"duration_ms":50}
        reference="550e8400-e29b-41d4-a716-446655440000"
        line=json.dumps({**value,"requestId":reference})
        self.assertEqual(json.loads(log_validation.validate_line(line))["requestId"],reference)
        now=100_000_000_000
        self.assertEqual(json.loads(log_validation.validate_batch(((now,line),),now_ns=now)[0][1])["requestId"],reference)
        for invalid in (None,123,"private@example.com","550e8400-e29b-11d4-a716-446655440000",reference.upper(),reference+"\n"):
            self.assertIsNone(log_validation.validate_line(json.dumps({**value,"requestId":invalid})))
        self.assertIsNone(log_validation.validate_line(json.dumps({**value,"requestId":reference,"email":"private@example.com"})))
        self.assertIsNone(log_validation.validate_line(line[:-1]+',"requestId":"'+reference+'"}'))

if __name__=="__main__":
    unittest.main()
