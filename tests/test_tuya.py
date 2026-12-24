import json
import threading
import unittest
from unittest.mock import patch

from server.providers.tuya_ir import Remote, execute


def request(action, kind):
    return dict(action=action, deviceId="test", ip="127.0.0.1", localKey="x"*16,
                version=3.3, controlType=kind, code="AQACAA==")


class InfraredTests(unittest.TestCase):
    def test_learn_and_send(self):
        for kind, dp in [(1, "202"), (2, "2")]:
            with patch.object(Remote, "_send_receive") as transport:
                transport.side_effect = [None, None, {"dps": {"1": "study"}},
                                         {"dps": {dp: "AQACAA=="}}, None]
                code = execute(request("learn", kind), threading.Event())
                self.assertEqual(code, "AQACAA==")
                self.assertEqual(transport.call_count, 5)
                transport.side_effect = None
                transport.return_value = None
                with patch.object(Remote, "generate_payload") as payload:
                    self.assertTrue(execute(request("send", kind), threading.Event()))
                    values = payload.call_args.args[1]
                    if kind == 1:
                        self.assertEqual(json.loads(values["201"])["key1"], "1" + code)
                    else:
                        self.assertEqual(values[Remote.DP_KEY_STUDY], code)

    def test_cancel_exits_study(self):
        cancel = threading.Event()
        with patch.object(Remote, "set_value") as write, patch.object(
                Remote, "receive", side_effect=cancel.set):
            self.assertIsNone(execute(request("learn", 2), cancel))
            self.assertEqual([c.args[1] for c in write.call_args_list],
                             ["study_exit", "study", "study_exit"])

    def test_transport_error(self):
        with patch.object(Remote, "_send_receive", return_value={"Err": "901"}):
            for kind in (1, 2):
                with self.assertRaises(ConnectionError):
                    execute(request("send", kind), threading.Event())


if __name__ == "__main__":
    unittest.main()
