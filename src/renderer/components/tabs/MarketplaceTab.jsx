import { useState } from 'react';
import { MKT_ICONS, getMarketplaceBadge, mergeClassNames } from '../../lib/ui.js';

const GithubIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
    <path d="M6 .5A5.5 5.5 0 0 0 .5 6c0 2.43 1.57 4.49 3.76 5.22.27.05.37-.12.37-.26v-.92c-1.52.33-1.84-.73-1.84-.73-.25-.63-.61-.8-.61-.8-.5-.34.04-.33.04-.33.55.04.84.57.84.57.49.84 1.28.6 1.6.46.05-.36.19-.6.35-.74-1.21-.14-2.49-.61-2.49-2.7 0-.6.21-1.09.56-1.47-.06-.14-.24-.7.05-1.45 0 0 .46-.15 1.5.56a5.2 5.2 0 0 1 1.37-.18c.46 0 .93.06 1.37.18 1.04-.71 1.5-.56 1.5-.56.3.75.11 1.31.05 1.45.35.38.56.87.56 1.47 0 2.1-1.28 2.56-2.5 2.69.2.17.37.5.37 1.02v1.5c0 .15.1.32.38.26A5.5 5.5 0 0 0 11.5 6 5.5 5.5 0 0 0 6 .5z" />
  </svg>
);

const StarIcon = () => (
  <svg width="11" height="11" viewBox="0 0 11 11" fill="currentColor">
    <path d="M5.5 1l1.18 2.39 2.64.38-1.91 1.86.45 2.63L5.5 7.02 3.14 8.26l.45-2.63L1.68 3.77l2.64-.38L5.5 1z" />
  </svg>
);

function formatStars(n) {
  if (!n || n < 0) return null;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function InstallResult({ result }) {
  if (!result) return null;
  return (
    <div className={mergeClassNames('mkt-install-result', result.ok ? 'ok' : 'err')}>
      {result.ok ? '✓' : '✗'} {result.message}
    </div>
  );
}

function MarketplaceCard({ plugin, installCommunityMarketplacePlugin, installOfficialMarketplacePlugin }) {
  const icon = MKT_ICONS[plugin.id] || { bg: '#52525b', label: '?' };
  const badge = getMarketplaceBadge(plugin);
  const installedVer = plugin.installedVersion || (plugin.installed ? plugin.version : null);

  return (
    <div className={mergeClassNames('mkt-card', plugin.comingSoon && 'mkt-card-soon')}>
      <div className="mkt-card-top">
        <div className="mkt-icon" style={{ background: icon.bg }}>{icon.label}</div>
        <div className="mkt-card-badges">
          {plugin.hasUpdate ? <span className="mkt-badge mkt-badge-update">有更新</span> : null}
          <span className={badge.className}>{badge.text}</span>
        </div>
      </div>
      <div className="mkt-card-name">{plugin.name}</div>
      {plugin.source === 'community' && plugin.author ? <div className="mkt-author">by {plugin.author}</div> : null}
      <div className="mkt-card-desc">{plugin.description || ''}</div>
      {Array.isArray(plugin.tags) && plugin.tags.length > 0 ? (
        <div className="mkt-tags">
          {plugin.tags.slice(0, 3).map((tag) => (
            <span key={`${plugin.id}-${tag}`} className="mkt-tag">{tag}</span>
          ))}
        </div>
      ) : null}
      <InstallResult result={plugin.installResult} />
      {plugin.source === 'community' ? (
        <div className="mkt-card-footer">
          <div className="mkt-footer-left">
            <span className="mkt-version">{installedVer ? `v${installedVer}` : plugin.version ? `v${plugin.version}` : ''}</span>
            {plugin.license ? <span className="mkt-license">{plugin.license}</span> : null}
          </div>
          <div className="mkt-btn-group">
            {plugin.githubUrl ? (
              <button type="button" className="btn btn-github btn-sm" title="在 GitHub 查看" onClick={() => window.appAPI.openExternal(plugin.githubUrl)}>
                <GithubIcon />
              </button>
            ) : null}
            {plugin.installed ? (
              plugin.hasUpdate ? (
                <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(plugin.installing)} onClick={() => installCommunityMarketplacePlugin(plugin)}>
                  {plugin.installing ? '更新中…' : '更新'}
                </button>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" disabled>已安装</button>
              )
            ) : plugin.npmPackage ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(plugin.installing)} onClick={() => installCommunityMarketplacePlugin(plugin)}>
                {plugin.installing ? '安装中…' : '安装'}
              </button>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" disabled>手动安装</button>
            )}
          </div>
        </div>
      ) : (
        <div className="mkt-card-footer">
          <span className="mkt-version">{installedVer ? `v${installedVer}` : plugin.version ? `v${plugin.version}` : ''}</span>
          {plugin.bundled && plugin.installed ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled>内置</button>
          ) : plugin.installed ? (
            plugin.hasUpdate ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(plugin.installing)} onClick={() => installOfficialMarketplacePlugin(plugin)}>
                {plugin.installing ? '更新中…' : '更新'}
              </button>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" disabled>已安装</button>
            )
          ) : plugin.comingSoon ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled>即将推出</button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(plugin.installing)} onClick={() => installOfficialMarketplacePlugin(plugin)}>
              {plugin.installing ? '安装中…' : '安装'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SkillCard({ skill, installMarketplaceSkill }) {
  const label = (skill.name || '?').slice(0, 2).toUpperCase();
  const stars = formatStars(skill.stars);
  return (
    <div className="mkt-card mkt-skill-card">
      <div className="mkt-card-top">
        <div className="mkt-skill-icon">{label}</div>
        {skill.level ? <span className="mkt-badge mkt-badge-available">{skill.level}</span> : null}
      </div>
      <div className="mkt-card-name">{skill.name}</div>
      {Array.isArray(skill.maintainers) && skill.maintainers.length > 0 ? <div className="mkt-author">维护者：{skill.maintainers.join(', ')}</div> : null}
      <div className="mkt-card-desc">{skill.description || ''}</div>
      {Array.isArray(skill.tags) && skill.tags.length > 0 ? (
        <div className="mkt-tags">
          {skill.tags.slice(0, 4).map((tag) => (
            <span key={`${skill.id}-${tag}`} className="mkt-tag">{tag}</span>
          ))}
        </div>
      ) : null}
      <InstallResult result={skill.installResult} />
      <div className="mkt-card-footer">
        <div className="mkt-footer-left">
          <span className="mkt-version">{skill.source || ''}</span>
          {stars ? (
            <span className="mkt-stars">
              <StarIcon />
              {stars}
            </span>
          ) : null}
        </div>
        <div className="mkt-btn-group">
          {skill.repoUrl ? (
            <button type="button" className="btn btn-github btn-sm" title="查看 Skill 仓库" onClick={() => window.appAPI.openExternal(skill.repoUrl)}>
              <GithubIcon />
            </button>
          ) : null}
          {skill.installed ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled>已安装</button>
          ) : !skill.installable ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled>不可安装</button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(skill.installing)} onClick={() => installMarketplaceSkill(skill)}>
              {skill.installing ? '安装中…' : '安装'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function SectionHeader({ title, count, totalCount, actions }) {
  const countLabel = typeof totalCount === 'number' && totalCount > count ? `${count} / ${totalCount}` : count;
  return (
    <div className="mkt-section-header">
      <span className="mkt-section-title">{title}</span>
      <span className="mkt-section-count">{countLabel}</span>
      {actions ? <div className="mkt-section-actions">{actions}</div> : null}
    </div>
  );
}

export default function MarketplaceTab({
  active,
  marketplace,
  isButtonDisabled,
  loadMarketplace,
  setQuery,
  setActiveCategory,
  installCommunityMarketplacePlugin,
  installOfficialMarketplacePlugin,
  installCommunityMarketplacePlugins,
  installMarketplaceSkill,
  installSkillSection
}) {
  const [activeView, setActiveView] = useState('discover');

  const updatableCount = marketplace.installed.filter((p) => p.hasUpdate).length;
  const installedBadge = (marketplace.installedCount || 0) > 0 ? marketplace.installedCount : null;

  const hasDiscoverContent = (marketplace.official.length + marketplace.community.length + (marketplace.visibleSkillCount || 0)) > 0;
  const hasInstalledContent = marketplace.installed.length > 0;

  return (
    <div className={mergeClassNames('tab-panel', active && 'active')}>

      {/* ── 顶部 Tab + 刷新 ── */}
      <div className="mkt-header">
        <div className="mkt-intro">
          <div className="mkt-intro-title">市场</div>
          <div className="mkt-intro-subtitle">浏览 5000+ 精选 OpenClaw Skills，一键导入到本地。登录后可访问官方插件与社区插件。</div>
        </div>

        <div className="mkt-topbar">
          <div className="mkt-view-tabs">
            <button
              type="button"
              className={mergeClassNames('mkt-view-tab', activeView === 'discover' && 'active')}
              onClick={() => setActiveView('discover')}
            >
              发现
            </button>
            <button
              type="button"
              className={mergeClassNames('mkt-view-tab', activeView === 'installed' && 'active')}
              onClick={() => setActiveView('installed')}
            >
              已安装
              {installedBadge ? (
                <span className={mergeClassNames('mkt-tab-badge', updatableCount > 0 && 'has-update')}>
                  {updatableCount > 0 ? updatableCount : installedBadge}
                </span>
              ) : null}
            </button>
          </div>

          <button id="mktRefreshBtn" type="button" className="btn btn-ghost btn-sm" disabled={isButtonDisabled('mktRefreshBtn') || marketplace.loading} onClick={loadMarketplace}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6A4 4 0 0 1 9.5 3.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <path d="M10 6A4 4 0 0 1 2.5 8.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <path d="M8.5 2l1 1.5-1.5 1M3.5 8l-1 1.5 1.5 1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            刷新
          </button>
        </div>

        <div className="mkt-search-wrap">
          <svg className="mkt-search-icon" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.3" />
            <path d="M9.5 9.5L12 12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
          <input type="text" className="mkt-search-input" placeholder="搜索 Skill 或插件…" value={marketplace.query} onChange={(event) => setQuery(event.target.value)} />
        </div>

        {activeView === 'discover' ? (
          <div className="mkt-category-bar">
            {marketplace.categories.map((category) => (
              <button key={category.id} type="button" className={mergeClassNames('mkt-cat-pill', category.id === marketplace.activeCategory && 'active')} onClick={() => setActiveCategory(category.id)}>
                {category.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* ── 通知条 ── */}
      {marketplace.notice ? (
        <div style={{ marginBottom: '10px' }}>
          <span className={marketplace.notice.ok ? 'plugin-notice plugin-notice-ok' : 'plugin-notice plugin-notice-err'}>
            {marketplace.notice.ok ? '✓' : '✕'} {marketplace.notice.message}
          </span>
        </div>
      ) : null}

      {/* ── 状态行 ── */}
      <div className="mkt-meta">
        <span className="mkt-count">
          {marketplace.loading
            ? '加载中…'
            : marketplace.error
              ? `加载失败：${marketplace.error}`
              : activeView === 'discover'
                ? `Skills ${marketplace.visibleSkillCount || 0}${marketplace.official.length + marketplace.community.length > 0 ? ` · 插件 ${marketplace.official.length + marketplace.community.length}` : ''}`
                : `已安装 ${marketplace.installed.length} 个${updatableCount > 0 ? ` · ${updatableCount} 个可更新` : ''}`}
        </span>
      </div>

      {/* ── 内容区 ── */}
      <div className="mkt-grid">
        {marketplace.loading ? null : activeView === 'discover' ? (

          /* 发现页 */
          !hasDiscoverContent ? (
            <div className="mkt-empty">未找到匹配的 Skill 或插件。</div>
          ) : (
            <>
              {marketplace.official.length > 0 ? (
                <>
                  <SectionHeader title="官方插件" count={marketplace.official.length} />
                  <div className="mkt-sub-grid">
                    {marketplace.official.map((plugin) => (
                      <MarketplaceCard key={plugin.id} plugin={plugin} installCommunityMarketplacePlugin={installCommunityMarketplacePlugin} installOfficialMarketplacePlugin={installOfficialMarketplacePlugin} />
                    ))}
                  </div>
                </>
              ) : null}

              {marketplace.community.length > 0 ? (
                <>
                  <SectionHeader
                    title="社区开源插件 · GitHub"
                    count={marketplace.community.length}
                    actions={
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={(marketplace.communityInstallableCount || 0) === 0}
                        onClick={() => installCommunityMarketplacePlugins(marketplace.community)}
                      >
                        一键安装社区库 ({marketplace.communityInstallableCount || 0})
                      </button>
                    }
                  />
                  <div className="mkt-sub-grid">
                    {marketplace.community.map((plugin) => (
                      <MarketplaceCard key={plugin.id} plugin={plugin} installCommunityMarketplacePlugin={installCommunityMarketplacePlugin} installOfficialMarketplacePlugin={installOfficialMarketplacePlugin} />
                    ))}
                  </div>
                </>
              ) : null}

              {Array.isArray(marketplace.skillSections) && marketplace.skillSections.length > 0 ? (
                marketplace.skillSections.map((section) => (
                  <div key={section.id}>
                    <SectionHeader
                      title={section.name}
                      count={section.skills.length}
                      totalCount={section.totalCount}
                      actions={
                        <>
                          {section.id === 'openclaw-essential' ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={(section.installableCount || 0) === 0}
                              onClick={() => installSkillSection(section)}
                            >
                              一键安装必备 Skill ({section.installableCount || 0})
                            </button>
                          ) : null}
                          {section.categorySlug ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => window.appAPI.openExternal(`https://github.com/VoltAgent/awesome-openclaw-skills/blob/main/categories/${section.categorySlug}.md`)}
                            >
                              查看全部 {section.totalCount ? `(${section.totalCount})` : ''}
                            </button>
                          ) : null}
                          {section.description && !section.categorySlug ? <span className="mkt-section-note">{section.description}</span> : null}
                        </>
                      }
                    />
                    <div className="mkt-sub-grid">
                      {section.skills.map((skill) => (
                        <SkillCard key={skill.id} skill={skill} installMarketplaceSkill={installMarketplaceSkill} />
                      ))}
                    </div>
                  </div>
                ))
              ) : null}
            </>
          )

        ) : (

          /* 已安装页 */
          !hasInstalledContent ? (
            <div className="mkt-empty">暂未安装任何插件。切换到「发现」浏览并安装。</div>
          ) : (
            <>
              {updatableCount > 0 ? (
                <>
                  <SectionHeader title="可更新" count={updatableCount} />
                  <div className="mkt-sub-grid">
                    {marketplace.installed.filter((p) => p.hasUpdate).map((plugin) => (
                      <MarketplaceCard key={plugin.id} plugin={plugin} installCommunityMarketplacePlugin={installCommunityMarketplacePlugin} installOfficialMarketplacePlugin={installOfficialMarketplacePlugin} />
                    ))}
                  </div>
                </>
              ) : null}

              <SectionHeader
                title={updatableCount > 0 ? '已是最新' : '已安装插件'}
                count={marketplace.installed.length - updatableCount}
              />
              <div className="mkt-sub-grid">
                {marketplace.installed.filter((p) => !p.hasUpdate).map((plugin) => (
                  <MarketplaceCard key={plugin.id} plugin={plugin} installCommunityMarketplacePlugin={installCommunityMarketplacePlugin} installOfficialMarketplacePlugin={installOfficialMarketplacePlugin} />
                ))}
              </div>
            </>
          )

        )}
      </div>
    </div>
  );
}
