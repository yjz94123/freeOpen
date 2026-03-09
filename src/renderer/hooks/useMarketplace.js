import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const INITIAL_MARKETPLACE_STATE = {
  loading: false,
  error: '',
  query: '',
  activeCategory: 'all',
  categories: [{ id: 'all', name: '全部' }],
  plugins: [],
  skillSections: [],
  pluginBusyIds: {},
  pluginResults: {},
  skillBusyIds: {},
  skillResults: {},
  skillInstalledOverrides: {},
  notice: null,
};

function normalizeSkillSections(skillMarket) {
  const rawSections = Array.isArray(skillMarket && skillMarket.sections) ? skillMarket.sections : [];
  return rawSections
    .map((section, index) => {
      const rawSkills = Array.isArray(section && section.skills) ? section.skills : [];
      const skills = rawSkills
        .map((skill, skillIndex) => ({
          id: skill && skill.id ? String(skill.id) : `${section && section.id ? section.id : `section-${index}`}-skill-${skillIndex}`,
          name: skill && skill.name ? String(skill.name) : 'Unnamed Skill',
          description: skill && skill.description ? String(skill.description) : '',
          tags: Array.isArray(skill && skill.tags) ? skill.tags.map((tag) => String(tag)) : [],
          source: skill && skill.source ? String(skill.source) : '',
          repoUrl: skill && skill.repoUrl ? String(skill.repoUrl) : '',
          level: skill && skill.level ? String(skill.level) : '',
          maintainers: Array.isArray(skill && skill.maintainers) ? skill.maintainers.map((name) => String(name)) : [],
          installed: Boolean(skill && skill.installed),
          installable: skill && Object.prototype.hasOwnProperty.call(skill, 'installable')
            ? Boolean(skill.installable)
            : Boolean(skill && skill.repoUrl)
        }))
        .filter((skill) => skill.name);

      if (skills.length === 0) return null;
      return {
        id: section && section.id ? String(section.id) : `section-${index}`,
        name: section && section.name ? String(section.name) : `分组 ${index + 1}`,
        description: section && section.description ? String(section.description) : '',
        totalCount: section && typeof section.totalCount === 'number' ? section.totalCount : null,
        categorySlug: section && section.categorySlug ? String(section.categorySlug) : '',
        skills
      };
    })
    .filter(Boolean);
}

function matchesSkillQuery(skill, query) {
  if (!query) return true;
  return (
    (skill.name || '').toLowerCase().includes(query) ||
    (skill.description || '').toLowerCase().includes(query) ||
    (skill.source || '').toLowerCase().includes(query) ||
    (skill.tags || []).some((tag) => String(tag).toLowerCase().includes(query)) ||
    (skill.maintainers || []).some((name) => String(name).toLowerCase().includes(query))
  );
}

export default function useMarketplace({ uiRunning, appendLog, onPluginsChanged, auth }) {
  const [marketplaceState, setMarketplaceState] = useState(INITIAL_MARKETPLACE_STATE);
  const authRef = useRef(auth);

  useEffect(() => {
    authRef.current = auth;
  }, [auth]);

  useEffect(() => {
    if (!marketplaceState.notice) return;
    const timer = setTimeout(() => {
      setMarketplaceState((prev) => ({ ...prev, notice: null }));
    }, 5000);
    return () => clearTimeout(timer);
  }, [marketplaceState.notice]);

  const loadMarketplace = useCallback(async () => {
    setMarketplaceState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const authState = authRef.current;
      if (authState && typeof authState.refreshAuthState === 'function') {
        await authState.refreshAuthState();
      }

      if (!window.pluginHost || !window.pluginHost.getMarketplace) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      if (!window.pluginHost || !window.pluginHost.getMarketplace) {
        throw new Error('插件市场服务不可用。');
      }
      const catalog = await window.pluginHost.getMarketplace();

      if (catalog && catalog.authRequired) {
        // 未登录时仍然展示精选 Skills，只是不加载远端插件
        const skillSections = normalizeSkillSections(catalog.skillMarket);
        const apiCategories = Array.isArray(catalog.categories) ? catalog.categories : [];
        const categories = apiCategories.some((c) => c.id === 'all') ? apiCategories : [{ id: 'all', name: '全部' }, ...apiCategories];
        setMarketplaceState((prev) => ({
          ...prev,
          loading: false,
          error: '',
          plugins: [],
          skillSections,
          categories,
          activeCategory: categories.some((c) => c.id === prev.activeCategory) ? prev.activeCategory : 'all'
        }));
        return;
      }

      const plugins = Array.isArray(catalog && catalog.plugins) ? catalog.plugins : [];
      const apiCategories = Array.isArray(catalog && catalog.categories) ? catalog.categories : [];
      const categories = apiCategories.some((category) => category.id === 'all') ? apiCategories : [{ id: 'all', name: '全部' }, ...apiCategories];
      const skillSections = normalizeSkillSections(catalog && catalog.skillMarket);
      setMarketplaceState((prev) => ({
        ...prev,
        loading: false,
        error: '',
        plugins,
        skillSections,
        categories,
        activeCategory: categories.some((category) => category.id === prev.activeCategory) ? prev.activeCategory : 'all'
      }));
    } catch (err) {
      setMarketplaceState((prev) => ({ ...prev, loading: false, error: err.message || '未知错误' }));
    }
  }, []);

  const installCommunityMarketplacePlugin = useCallback(async (plugin) => {
    if (!plugin || !plugin.npmPackage || plugin.installed || marketplaceState.pluginBusyIds[plugin.id]) return;
    setMarketplaceState((prev) => ({ ...prev, pluginBusyIds: { ...prev.pluginBusyIds, [plugin.id]: true } }));
    appendLog(`正在安装社区插件：${plugin.name}（${plugin.npmPackage}）…`);
    try {
      const result = await window.pluginHost.installCommunityPlugin(plugin.npmPackage, plugin.id);
      if (result && result.ok) {
        const versionText = (result.version || plugin.version || '').trim();
        const successMsg = `${plugin.name} 安装成功${versionText ? `（v${versionText}）` : ''}`;
        appendLog(`✓ ${successMsg}`);
        setMarketplaceState((prev) => ({
          ...prev,
          plugins: (prev.plugins || []).map((item) => (
            item.id === plugin.id
              ? { ...item, installed: true, installedVersion: versionText || item.installedVersion || item.version || '' }
              : item
          )),
          pluginResults: { ...prev.pluginResults, [plugin.id]: { ok: true, message: '安装成功' } },
          notice: { ok: true, message: successMsg }
        }));
        await onPluginsChanged();
        return;
      }
      const errMsg = result && result.message ? result.message : '未知错误';
      appendLog(`✗ ${plugin.name} 安装失败：${errMsg}`);
      setMarketplaceState((prev) => ({
        ...prev,
        pluginResults: { ...prev.pluginResults, [plugin.id]: { ok: false, message: errMsg } },
        notice: { ok: false, message: `${plugin.name} 安装失败：${errMsg}` }
      }));
    } finally {
      setMarketplaceState((prev) => {
        const nextBusy = { ...prev.pluginBusyIds };
        delete nextBusy[plugin.id];
        return { ...prev, pluginBusyIds: nextBusy };
      });
    }
  }, [appendLog, marketplaceState.pluginBusyIds, onPluginsChanged]);

  const installOfficialMarketplacePlugin = useCallback(async (plugin) => {
    if (!plugin || plugin.installed || plugin.comingSoon || (plugin.bundled && plugin.installed) || marketplaceState.pluginBusyIds[plugin.id]) {
      return;
    }
    setMarketplaceState((prev) => ({ ...prev, pluginBusyIds: { ...prev.pluginBusyIds, [plugin.id]: true } }));
    appendLog(`开始安装插件：${plugin.id}…`);
    try {
      const result = await window.pluginHost.installPlugin(plugin.id);
      if (result && result.ok) {
        const versionText = (result.version || plugin.version || '').trim();
        const successMsg = `${plugin.name || plugin.id} 安装成功${versionText ? `（v${versionText}）` : ''}`;
        appendLog(`✓ ${successMsg}`);
        setMarketplaceState((prev) => ({
          ...prev,
          plugins: (prev.plugins || []).map((item) => (
            item.id === plugin.id
              ? { ...item, installed: true, installedVersion: versionText || item.installedVersion || item.version || '' }
              : item
          )),
          pluginResults: { ...prev.pluginResults, [plugin.id]: { ok: true, message: '安装成功' } },
          notice: { ok: true, message: successMsg }
        }));
        await onPluginsChanged();
        return;
      }
      const errMsg = result && result.message ? result.message : `插件 ${plugin.id} 安装失败。`;
      appendLog(errMsg);
      setMarketplaceState((prev) => ({
        ...prev,
        pluginResults: { ...prev.pluginResults, [plugin.id]: { ok: false, message: errMsg } },
        notice: { ok: false, message: errMsg }
      }));
    } finally {
      setMarketplaceState((prev) => {
        const nextBusy = { ...prev.pluginBusyIds };
        delete nextBusy[plugin.id];
        return { ...prev, pluginBusyIds: nextBusy };
      });
    }
  }, [appendLog, marketplaceState.pluginBusyIds, onPluginsChanged]);

  const installMarketplaceSkill = useCallback(async (skill) => {
    if (!skill || !skill.id || skill.installed || !skill.installable || marketplaceState.skillBusyIds[skill.id]) {
      return;
    }
    if (!window.pluginHost || typeof window.pluginHost.installMarketplaceSkill !== 'function') {
      appendLog(`✗ ${skill.name} 安装失败：当前 openInstall 版本不支持 Skill 一键安装。`);
      setMarketplaceState((prev) => ({
        ...prev,
        skillResults: { ...prev.skillResults, [skill.id]: { ok: false, message: '当前版本不支持' } },
        notice: { ok: false, message: `${skill.name} 安装失败：当前版本不支持` }
      }));
      return;
    }

    setMarketplaceState((prev) => ({ ...prev, skillBusyIds: { ...prev.skillBusyIds, [skill.id]: true } }));
    try {
      const result = await window.pluginHost.installMarketplaceSkill(skill.id, skill.name, skill.repoUrl);
      if (result && result.ok) {
        const message = result.alreadyInstalled ? '已安装（跳过）' : '安装成功';
        appendLog(`✓ ${skill.name} ${message}`);
        const successMsg = `${skill.name} ${message}`;
        setMarketplaceState((prev) => ({
          ...prev,
          skillSections: (prev.skillSections || []).map((section) => ({
            ...section,
            skills: (section.skills || []).map((item) => (
              item.id === skill.id ? { ...item, installed: true } : item
            ))
          })),
          skillResults: { ...prev.skillResults, [skill.id]: { ok: true, message } },
          skillInstalledOverrides: { ...prev.skillInstalledOverrides, [skill.id]: true },
          notice: { ok: true, message: successMsg }
        }));
        await loadMarketplace();
        return;
      }
      const errMsg = result && result.message ? result.message : '未知错误';
      appendLog(`✗ ${skill.name} 安装失败：${errMsg}`);
      setMarketplaceState((prev) => ({
        ...prev,
        skillResults: { ...prev.skillResults, [skill.id]: { ok: false, message: errMsg } },
        notice: { ok: false, message: `${skill.name} 安装失败：${errMsg}` }
      }));
    } finally {
      setMarketplaceState((prev) => {
        const nextBusy = { ...prev.skillBusyIds };
        delete nextBusy[skill.id];
        return { ...prev, skillBusyIds: nextBusy };
      });
    }
  }, [appendLog, loadMarketplace, marketplaceState.skillBusyIds]);

  const installCommunityMarketplacePlugins = useCallback(async (plugins) => {
    const list = Array.isArray(plugins) ? plugins : [];
    const pending = list.filter((plugin) => plugin && !plugin.installed && plugin.npmPackage);
    if (pending.length === 0) {
      appendLog('社区插件均已安装，无需执行一键安装。');
      return;
    }
    appendLog(`开始一键安装社区插件，共 ${pending.length} 个…`);
    for (let i = 0; i < pending.length; i++) {
      appendLog(`[${i + 1}/${pending.length}] ${pending[i].name}`);
      // eslint-disable-next-line no-await-in-loop
      await installCommunityMarketplacePlugin(pending[i]);
    }
    appendLog('社区插件一键安装流程结束。');
  }, [appendLog, installCommunityMarketplacePlugin]);

  const installSkillSection = useCallback(async (section) => {
    const skills = Array.isArray(section && section.skills) ? section.skills : [];
    const pending = skills.filter((skill) => skill && !skill.installed && skill.installable);
    if (pending.length === 0) {
      appendLog(`${section && section.name ? section.name : '该分组'}无可安装 Skill。`);
      return;
    }
    appendLog(`开始一键安装 ${section && section.name ? section.name : 'Skill'}，共 ${pending.length} 个…`);
    for (let i = 0; i < pending.length; i++) {
      appendLog(`[${i + 1}/${pending.length}] ${pending[i].name}`);
      // eslint-disable-next-line no-await-in-loop
      await installMarketplaceSkill(pending[i]);
    }
    appendLog(`${section && section.name ? section.name : 'Skill'} 一键安装流程结束。`);
  }, [appendLog, installMarketplaceSkill]);

  const clearMarketplace = useCallback(() => {
    setMarketplaceState((prev) => ({
      ...prev,
      loading: false,
      error: '',
      query: '',
      activeCategory: 'all',
      categories: [{ id: 'all', name: '全部' }],
      plugins: [],
      skillSections: [],
      pluginBusyIds: {},
      pluginResults: {},
      skillBusyIds: {},
      skillResults: {},
      skillInstalledOverrides: {},
      notice: null
    }));
  }, []);

  const marketplaceView = useMemo(() => {
    const query = String(marketplaceState.query || '').trim().toLowerCase();
    const allPlugins = marketplaceState.plugins || [];

    const pluginMatchesText = (plugin) =>
      !query ||
      (plugin.name || '').toLowerCase().includes(query) ||
      (plugin.description || '').toLowerCase().includes(query) ||
      (plugin.author || '').toLowerCase().includes(query) ||
      (plugin.tags || []).some((tag) => String(tag).toLowerCase().includes(query));

    const hasUpdate = (plugin) =>
      plugin.installed &&
      plugin.installedVersion &&
      plugin.version &&
      plugin.installedVersion !== plugin.version;

    const installedPlugins = allPlugins.filter((plugin) => plugin.installed && pluginMatchesText(plugin));

    const activeCategory = marketplaceState.activeCategory;
    const isAwesomeCategory = activeCategory !== 'all' && activeCategory.startsWith('awesome-');
    const pendingPlugins = allPlugins.filter((plugin) => {
      if (plugin.installed) return false;
      if (isAwesomeCategory) return false; // 浏览精选 Skills 时隐藏插件
      const categoryMatch = activeCategory === 'all' || plugin.category === activeCategory;
      return categoryMatch && pluginMatchesText(plugin);
    });

    const communityPlugins = pendingPlugins.filter((plugin) => plugin.source === 'community');
    const officialPlugins = pendingPlugins.filter((plugin) => plugin.source !== 'community' && plugin.source !== 'installed-local');
    const installedCount = allPlugins.filter((plugin) => plugin.installed).length;
    const visibleSkillSections = (marketplaceState.skillSections || [])
      .map((section) => {
        const sectionSkills = (section.skills || []).filter((skill) => matchesSkillQuery(skill, query));
        const enrichedSkills = sectionSkills.map((skill) => ({
          ...skill,
          installed: Boolean(skill.installed || marketplaceState.skillInstalledOverrides[skill.id]),
          installing: Boolean(uiRunning || marketplaceState.skillBusyIds[skill.id]),
          installResult: marketplaceState.skillResults[skill.id] || null
        }));
        const installableCount = enrichedSkills.filter((skill) => !skill.installed && skill.installable).length;
        return {
          ...section,
          skills: enrichedSkills,
          installableCount,
          totalCount: section.totalCount || null,
          categorySlug: section.categorySlug || ''
        };
      })
      .filter((section) => {
        if (section.skills.length === 0) return false;
        if (activeCategory === 'all') return true;
        return section.id === activeCategory;
      });

    const allSkillCount = (marketplaceState.skillSections || []).reduce((sum, section) => sum + (Array.isArray(section.skills) ? section.skills.length : 0), 0);
    const visibleSkillCount = visibleSkillSections.reduce((sum, section) => sum + section.skills.length, 0);

    return {
      query: marketplaceState.query,
      categories: marketplaceState.categories,
      activeCategory: marketplaceState.activeCategory,
      loading: marketplaceState.loading,
      error: marketplaceState.error,
      allCount: (marketplaceState.plugins || []).length,
      visibleCount: installedPlugins.length + pendingPlugins.length,
      notice: marketplaceState.notice,
      installedCount,
      installed: installedPlugins
        .map((plugin) => ({ ...plugin, hasUpdate: hasUpdate(plugin), installing: Boolean(uiRunning || marketplaceState.pluginBusyIds[plugin.id]), installResult: marketplaceState.pluginResults[plugin.id] || null })),
      official: officialPlugins
        .map((plugin) => ({ ...plugin, installing: Boolean(uiRunning || marketplaceState.pluginBusyIds[plugin.id]), installResult: marketplaceState.pluginResults[plugin.id] || null })),
      community: communityPlugins
        .map((plugin) => ({ ...plugin, installing: Boolean(uiRunning || marketplaceState.pluginBusyIds[plugin.id]), installResult: marketplaceState.pluginResults[plugin.id] || null })),
      communityInstallableCount: communityPlugins.filter((plugin) => !plugin.installed && plugin.npmPackage).length,
      skillSections: visibleSkillSections,
      allSkillCount,
      visibleSkillCount
    };
  }, [marketplaceState, uiRunning]);

  return {
    marketplace: marketplaceView,
    loadMarketplace,
    clearMarketplace,
    setQuery: (query) => setMarketplaceState((prev) => ({ ...prev, query })),
    setActiveCategory: (activeCategory) => setMarketplaceState((prev) => ({ ...prev, activeCategory })),
    installCommunityMarketplacePlugin,
    installOfficialMarketplacePlugin,
    installCommunityMarketplacePlugins,
    installMarketplaceSkill,
    installSkillSection
  };
}
