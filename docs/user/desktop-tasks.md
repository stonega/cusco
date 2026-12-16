# Quick Prompt and desktop tasks

Choose **Quick Prompt** from Cusco's app menu in GNOME, or run `cusco --quick-prompt`. For a source checkout use `gjs -m src/main.js --quick-prompt`.

Quick Prompt follows the main window's **Send with Enter** preference. Press Ctrl+Enter or click Send to start a new chat with either setting. Shift+Enter inserts a line break and Escape discards the draft. Turn off **Agent** to send a regular chat request. The main window keeps its previous chat and draft.

Use the attachment, clipboard, selection or camera button to add context. The selection button reads the primary selection where the source app supports it. The camera opens the interactive screenshot portal, which needs libportal and a compatible desktop portal backend. Choose a window, area or screen in the system picker. Review the draft before sending. As in chat, the selected provider may receive file contents, images and local paths.

## Keyboard and top bar

Install the matching app, settings schema and Cusco Computer Use Shell extension together. Follow the [Shell extension instructions](computer-use.md#install-the-gnome-extension), including logging out and back in after an update. Enable the extension in GNOME Extensions. Quick Prompt and the task menu work with the app's Computer Use tools turned off.

Press **Super+Shift+Enter** to open Quick Prompt. To choose a different binding or disable the shortcut, use one of these commands.

```sh
gsettings set io.github.stonega.Cusco quick-prompt-shortcut "['<Super><Alt>q']"
gsettings set io.github.stonega.Cusco quick-prompt-shortcut "[]"
gsettings reset io.github.stonega.Cusco quick-prompt-shortcut
```

The top bar shows the number of active Agent and Quick Prompt tasks. Select a title to return to the chat, or use its stop button to cancel that turn. **Stop All** cancels the listed turns. When desktop capture is enabled and a task controls the background desktop, **View Agent Desktop** opens its preview. The existing emergency stop for the current desktop stays separate.

Cusco sends a notification when a background task needs a decision or finishes. Select it to open the chat. Closing the main window stops running tasks. A task launched from Quick Prompt alone runs without showing the main window.

## Files

Install Nautilus 43 or newer and the Python extension loader (`nautilus-python` on Fedora or `python3-nautilus` on Debian). Restart Files after installing the extension. The installed `cusco` command must be on the desktop session's PATH.

Right-click local files, a folder or empty space in a folder and choose **Ask Cusco**. The menu offers editable prompts for summaries, translation, image analysis and file organization. It never sends a prompt automatically. Files are limited to 32 MiB each and 64 MiB total. Folder paths are included without recursively attaching their contents. With Agent enabled, a single selected folder becomes the Bash working directory for this chat. That directory does not restrict file access. The organization preset asks the agent to propose changes for review. The usual tool permission settings still apply.
