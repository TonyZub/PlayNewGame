import unittest

from _util import drop_root, make_root, write_local

import crewlib


class LocalConfigTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()

    def tearDown(self):
        drop_root(self.root)

    def test_missing_or_broken_local(self):
        ui_file = self.root / "web/src/A.ts"
        for case in ("missing", "{", "[]"):
            with self.subTest(case=case):
                path = self.root / ".claude/crew/local.json"
                if case == "missing":
                    path.unlink()
                else:
                    path.write_text(case)
                self.assertIsNone(crewlib.local_config(self.root))
                self.assertEqual(crewlib.normalize_path("web/src/A.ts", self.root, self.root), ui_file)

    def test_read_local_distinguishes_missing_and_broken(self):
        path = self.root / ".claude/crew/local.json"
        path.unlink()
        self.assertEqual(crewlib.read_local(self.root), (None, None))
        path.write_text("{broken")
        data, err = crewlib.read_local(self.root)
        self.assertIsNone(data)
        self.assertTrue(err)

    def test_local_with_bom(self):
        (self.root / ".claude/crew/local.json").write_bytes(b'\xef\xbb\xbf{"roles": ["ui"]}')  # PowerShell 5.1
        self.assertEqual(crewlib.local_config(self.root)["roles"], ["ui"])

    def test_path_map_non_string_ignored(self):
        write_local(self.root, {"path_map": {"D:\\Y\\game": 5, "D:\\Y": str(self.root)}})
        p = crewlib.normalize_path(r"D:\Y\web\src\A.ts", self.root, self.root)
        self.assertEqual(p, self.root / "web/src/A.ts")

    def test_local_config_reads_object(self):
        write_local(self.root, {"python": "python3", "roles": ["ui"]})
        self.assertEqual(crewlib.local_config(self.root)["roles"], ["ui"])


class NativePathTest(unittest.TestCase):
    """Чистое преобразование пути из инструмента в нотацию платформы — проверяется для обеих ОС."""

    def test_posix_path_map(self):
        pm = {"C:\\Projects": "/c/Projects"}
        self.assertEqual(crewlib.native_path(r"C:\Projects\HM\a.cs", "posix", pm), "/c/Projects/HM/a.cs")
        self.assertEqual(crewlib.native_path(r"c:\projects\HM\a.cs", "posix", pm), "/c/Projects/HM/a.cs")
        self.assertEqual(crewlib.native_path("file:///C:/Projects/HM/a.cs", "posix", pm), "/c/Projects/HM/a.cs")

    def test_longest_path_map_prefix_wins(self):
        pm = {"C:\\": "/mnt/c", "C:\\Projects\\HM": "/work/hm"}
        self.assertEqual(crewlib.native_path(r"C:\Projects\HM\a.cs", "posix", pm), "/work/hm/a.cs")

    def test_nt_drive_forms(self):
        self.assertEqual(crewlib.native_path(r"C:\Users\Иван Петров\HM\a.cs", "nt", {}), "C:/Users/Иван Петров/HM/a.cs")
        self.assertEqual(crewlib.native_path("/c/Users/x/HM/a.cs", "nt", {}), "C:/Users/x/HM/a.cs")

    def test_unmapped_windows_path_on_posix_stays_unresolved(self):
        self.assertEqual(crewlib.native_path(r"E:\Other\a.cs", "posix", {}), "E:/Other/a.cs")


if __name__ == "__main__":
    unittest.main()
