"""Stage local Files selections in Cusco without submitting them."""

from gi.repository import Gio, GObject, Nautilus


class CuscoMenu(GObject.GObject, Nautilus.MenuProvider):
    def get_file_items(self, files):
        if not files:
            return []
        paths = [item.get_location().get_path() for item in files]
        if not all(paths):
            return []
        actions = [("ask", "Ask About Selection")]
        if len(files) == 1 and files[0].is_directory():
            actions.append(("folder", "Start Agent in This Folder"))
        elif all(item.get_mime_type().startswith("image/") for item in files):
            actions.append(("analyze", "Analyze Images"))
        elif not any(item.is_directory() for item in files):
            actions.extend([("summarize", "Summarize Documents"),
                            ("translate", "Translate Documents")])
        actions.append(("organize", "Plan File Organization"))
        root = Nautilus.MenuItem.new("Cusco::ask", "Ask Cusco", None, "io.github.stonega.Cusco")
        menu = Nautilus.Menu()
        for action, label in actions:
            item = Nautilus.MenuItem.new("Cusco::selection-" + action, label, None, None)
            item.connect("activate", self._open_prompt, action, paths)
            menu.append_item(item)
        root.set_submenu(menu)
        return [root]

    def get_background_items(self, folder):
        return self.get_file_items([folder])

    def _open_prompt(self, _item, action, paths):
        Gio.Subprocess.new(["cusco", "--quick-prompt", action, *paths], Gio.SubprocessFlags.NONE)
