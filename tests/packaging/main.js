// Invoked through the staged launcher with a disposable XDG_DATA_HOME.
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import gi from 'gi';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

const [phase] = ARGV;
const data = GLib.get_user_data_dir();
check(['first', 'restart', 'roundtrip'].includes(phase)
    && GLib.path_get_basename(data) === 'cusco-package-test', 'Missing disposable profile');

const appDir = GLib.getenv('APPDIR');
const root = appDir ? `${appDir}/usr/share/cusco` : '/app/share/cusco';
const load = path => import(Gio.File.new_for_path(`${root}/${path}.js`).get_uri());
await load('application');
if (appDir) {
    const { createHostLauncher } = await load('packages/hostProcess/index');
    const launcher = createHostLauncher({ flags: Gio.SubprocessFlags.STDOUT_PIPE });
    const child = launcher.spawnv(['sh', '-c', 'test -z "$APPDIR" && printf "%s" "$PWD"']);
    const [, cwd] = child.communicate_utf8(null, null);
    check(child.get_successful() && cwd === GLib.getenv('CUSCO_APPIMAGE_CWD'),
        'Host command inherited the AppImage mount or working directory');
    const { createTurnHookContext } = await load('packages/hooks/manager');
    check(createTurnHookContext({}).cwd === cwd, 'Hook received a path inside the AppImage');
    for (const key of ['PATH', 'GI_TYPELIB_PATH', 'GIO_MODULE_DIR', 'XDG_DATA_DIRS'])
        check(launcher.getenv(key) === GLib.getenv(`CUSCO_HOST_${key}`), `Host command inherited bundled ${key}`);
}
gi.require('WebKit', '6.0');
gi.require('Xdp', '1.0');
check(Gio.TlsBackend.get_default().supports_tls(), 'Missing TLS backend');
const { APP_ID } = await load('appInfo');
check(Gio.SettingsSchemaSource.get_default().lookup(APP_ID, true), 'Missing Cusco settings schema');
const { CuscoPluginClient, CuscoPluginStore } = await load('plugins/client');
const { discoverPluginSkills, discoverInstalledSkills, importSkillFolder, DEFAULT_CUSCO_SKILLS_PATH } =
    await load('skills/skills');
check(DEFAULT_CUSCO_SKILLS_PATH === `${data}/${APP_ID}/skills`, 'Skill destination is not writable user data');

const client = new CuscoPluginClient();
const store = new CuscoPluginStore();
const sample = { name: 'sample-plugin', sourcePath: `${data}/source` };
const plugin = (await client.listPlugins()).find(entry => entry.name === 'gmail');
check(plugin, 'Missing Gmail marketplace entry');
const state = `${data}/expected-skill-ids`;
const skillIds = () => discoverPluginSkills().map(skill => skill.id).sort().join('\n');
if (phase !== 'restart') {
    check(plugin.installed, 'Missing bundled Gmail plugin');
    const ids = skillIds();
    check(ids.length > 0, 'Bundled plugin skills were not found');
    GLib.mkdir_with_parents(`${data}/sample`, 0o700);
    GLib.file_set_contents(state, ids);
    GLib.file_set_contents(`${data}/sample/SKILL.md`, '# Sample\n\nTest import.');
    importSkillFolder(`${data}/sample`);
    GLib.mkdir_with_parents(`${sample.sourcePath}/.cusco-plugin`, 0o700);
    GLib.mkdir_with_parents(`${sample.sourcePath}/skills/example`, 0o700);
    GLib.file_set_contents(`${sample.sourcePath}/.cusco-plugin/plugin.json`,
        JSON.stringify({ name: sample.name, version: '1.0.0', skills: './skills' }));
    GLib.file_set_contents(`${sample.sourcePath}/skills/example/SKILL.md`, '# Example\n\nTest plugin.');
    check(store.install(sample).path === `${data}/${APP_ID}/plugins/${sample.name}`,
        'Plugin did not install in user data');
    const duplicate = `${data}/${APP_ID}/plugins/gmail`;
    GLib.mkdir_with_parents(`${duplicate}/.cusco-plugin`, 0o700);
    GLib.file_set_contents(`${duplicate}/.cusco-plugin/plugin.json`, JSON.stringify({ name: 'gmail' }));
    GLib.mkdir_with_parents(`${duplicate}/skills/duplicate`, 0o700);
    GLib.file_set_contents(`${duplicate}/skills/duplicate/SKILL.md`, '# Duplicate\n\nStale skill.');
    await client.uninstall(plugin.pluginId);
}
if (phase !== 'first') {
    const plugins = await new CuscoPluginClient().listPlugins();
    check(plugins.find(entry => entry.name === 'gmail')?.installed === false, 'Plugin removal did not persist');
    check(store.listInstalledPlugins().some(entry => entry.name === sample.name)
        && discoverPluginSkills().some(skill => skill.path.endsWith('/sample-plugin/skills/example')),
        'User plugin or its skill disappeared');
    store.uninstall(sample);
    await client.install(plugin.pluginId);
    const [, bytes] = GLib.file_get_contents(state);
    check(skillIds() === new TextDecoder().decode(bytes), 'Plugin skill IDs changed across launches');
    check(discoverInstalledSkills({ rootPath: DEFAULT_CUSCO_SKILLS_PATH, source: 'cusco' })
        .some(skill => skill.path.endsWith('/sample') && !skill.loadError), 'Skill import did not persist');
}
print(`Cusco packaged application check passed (${phase})`);
