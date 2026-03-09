import { useCallback, useMemo, useState } from 'react';
import { buildPluginCatalogItems } from '../lib/ui.js';

export default function usePluginCatalog({ uiRunning, appendLog, onPluginsChanged }) {
  const [status, setStatus] = useState('尚未同步插件注册表。');
  const [remote, setRemote] = useState([]);
  const [local, setLocal] = useState([]);
  const [busyIds, setBusyIds] = useState({});
  const [refreshing, setRefreshing] = useState(false);

  const items = useMemo(() => buildPluginCatalogItems(remote, local, busyIds, uiRunning), [busyIds, local, remote, uiRunning]);

  const refreshPluginCatalog = useCallback(async () => {
    if (!window.pluginHost) return;
    setRefreshing(true);
    setStatus('同步插件注册表中…');
    try {
      const [catalog, localList] = await Promise.all([window.pluginHost.getCatalog(), window.pluginHost.listLocalPlugins()]);
      const remoteList = Array.isArray(catalog && catalog.plugins) ? catalog.plugins : [];
      const installedList = Array.isArray(localList) ? localList : [];
      setRemote(remoteList);
      setLocal(installedList);
      setStatus(catalog && catalog.source ? `来源：${catalog.source}` : '未配置插件注册表，当前仅显示本地插件。');
    } catch (err) {
      setRemote([]);
      setLocal([]);
      setStatus(`同步失败：${err.message}`);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const installPluginFromCatalog = useCallback(async (pluginId) => {
    const plugin = remote.find((item) => item.id === pluginId);
    if (!plugin || busyIds[pluginId]) return;
    setBusyIds((prev) => ({ ...prev, [pluginId]: true }));
    appendLog(`开始安装/更新插件：${plugin.id}…`);
    try {
      const result = await window.pluginHost.installPlugin(plugin.id);
      if (result && result.ok) {
        appendLog(`插件 ${plugin.id} 已更新到 v${result.version || plugin.version || ''}`.trim());
        await onPluginsChanged();
      } else {
        appendLog(result && result.message ? result.message : `插件 ${plugin.id} 更新失败。`);
      }
    } finally {
      setBusyIds((prev) => {
        const next = { ...prev };
        delete next[pluginId];
        return next;
      });
    }
  }, [appendLog, busyIds, onPluginsChanged, remote]);

  return {
    status,
    items,
    refreshing,
    refreshPluginCatalog,
    installPluginFromCatalog
  };
}
