"""Exercise the Files menu with Nautilus 4 and a captured launch command."""

import sys
from pathlib import Path
from unittest.mock import patch

import gi

gi.require_versions({"Nautilus": "4.1" if "4.1" in gi.Repository.get_default().enumerate_versions("Nautilus") else "4.0"})
from gi.repository import Gio

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "data" / "nautilus"))
from cusco import CuscoMenu


class File:
    def __init__(self, uri, mime="text/plain"):
        self.uri = uri
        self.mime = mime

    def get_location(self):
        return Gio.File.new_for_uri(self.uri)

    def is_directory(self):
        return self.mime == "inode/directory"

    def get_mime_type(self):
        return self.mime


provider = CuscoMenu()
files = [File("file:///tmp/meeting%20notes.txt"), File("file:///tmp/--summary.txt")]
assert not provider.get_file_items([File("sftp://example.invalid/a")])
items = provider.get_file_items(files)[0].props.menu.get_items()
with patch.object(Gio.Subprocess, "new") as launch:
    items[1].activate()
    launch.assert_called_once_with(
        ["cusco", "--quick-prompt", "summarize", "/tmp/meeting notes.txt", "/tmp/--summary.txt"],
        Gio.SubprocessFlags.NONE,
    )
    folder = File("file:///tmp/project", "inode/directory")
    provider.get_background_items(folder)[0].props.menu.get_items()[1].activate()
    assert launch.call_args.args[0] == ["cusco", "--quick-prompt", "folder", "/tmp/project"]
print("Nautilus menu smoke passed")
