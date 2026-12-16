import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("receiver_upgrade", ROOT/"deploy/website/upgrade-receiver.py")
upgrade = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upgrade)


class ReceiverUpgrade(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = pathlib.Path(self.temp.name)
        self.old = b"#!/usr/bin/python3 -I\nprint('old')\n"
        self.new = b"#!/usr/bin/python3 -I\nprint('new')\n"
        self.target = self.directory/"wefix-deploy"
        self.candidate = self.directory/"candidate.py"
        self.target.write_bytes(self.old)
        self.candidate.write_bytes(self.new)
        self.backup = self.directory/("wefix-deploy."+upgrade.digest(self.old)+".py")
        self.writes = []
        def write(path, data, mode):
            self.writes.append((path, mode))
            path.write_bytes(data)
        for key, value in {
            "TARGET": self.target, "BACKUPS": self.directory,
            "read_owned": lambda p, m: p.read_bytes(), "atomic_write": write,
            "verify_idle": lambda: None,
        }.items():
            p = patch.object(upgrade, key, value)
            p.start()
            self.addCleanup(p.stop)

    def invoke(self, apply=False, old=None, new=None):
        upgrade.replace_receiver(self.candidate, old or upgrade.digest(self.old),
                                 new or upgrade.digest(self.new), apply)

    def test_read_only_preflight_and_atomic_upgrade_order(self):
        self.invoke()
        self.assertEqual(self.writes, [])
        self.invoke(True)
        self.assertEqual(self.writes, [(self.backup, 0o600), (self.target, 0o755)])
        self.assertEqual(self.backup.read_bytes(), self.old)
        self.assertEqual(self.target.read_bytes(), self.new)
        self.invoke(True)
        self.assertEqual(len(self.writes), 2)

    def test_mismatch_and_unreviewed_bytes_never_write(self):
        for old, new in [("0"*64, None), (None, "0"*64)]:
            with self.assertRaises(upgrade.Hold):
                self.invoke(True, old, new)
        self.assertEqual(self.writes, [])
        self.backup.write_bytes(b"unexpected")
        with self.assertRaises(upgrade.Hold):
            self.invoke(True)
        self.assertEqual(self.target.read_bytes(), self.old)
        self.assertEqual(self.writes, [])

    def test_bad_syntax_and_wrong_interpreter(self):
        for data in [b"#!/usr/bin/python3 -I\nif:\n", b"#!/bin/bash\n"]:
            with self.assertRaises(upgrade.Hold):
                upgrade.reviewed_source(data, upgrade.digest(data))

    def test_pending_or_stale_candidate_blocks_writes(self):
        with patch.object(upgrade, "verify_idle", side_effect=upgrade.Hold("not idle")):
            with self.assertRaises(upgrade.Hold):
                self.invoke(True)
        self.assertEqual(self.writes, [])
