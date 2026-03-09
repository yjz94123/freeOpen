import Sidebar from './components/Sidebar.jsx';
import TopbarNotices from './components/TopbarNotices.jsx';
import UpdateModal from './components/UpdateModal.jsx';
import OnboardingBanner from './components/OnboardingBanner.jsx';
import GatewayBanner from './components/GatewayBanner.jsx';
import ActionsTab from './components/tabs/ActionsTab.jsx';
import ControlTab from './components/tabs/ControlTab.jsx';
import ConfigTab from './components/tabs/ConfigTab.jsx';
import LogsTab from './components/tabs/LogsTab.jsx';
import MarketplaceTab from './components/tabs/MarketplaceTab.jsx';
import useInstallerApp from './hooks/useInstallerApp.js';

export default function App() {
  const app = useInstallerApp();

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={app.activeTab}
        setActiveTab={app.setActiveTab}
        actionNote={app.actionNote}
        installStatus={app.installStatus}
        appState={app.appState}
        appVersion={app.appVersion}
      />

      <div className="main-area">
        <TopbarNotices
          updateNotice={app.updateNotice}
          isButtonDisabled={app.isButtonDisabled}
          confirmUpdate={app.confirmUpdate}
        />

        <UpdateModal
          installerUpdateModal={app.installerUpdateModal}
          installerUpdateProgress={app.installerUpdateProgress}
          onStart={app.startInstallerDownload}
          onDismiss={app.dismissInstallerUpdateModal}
        />

        <div className="content-area">
          <OnboardingBanner onboarding={app.onboarding} dismissOnboarding={app.dismissOnboarding} />
          <GatewayBanner gateway={app.gateway} stopGateway={app.stopGateway} />

          <ActionsTab
            active={app.activeTab === 'actions'}
            isButtonDisabled={app.isButtonDisabled}
            isInstalled={app.installStatus.className.includes(' installed')}
            startAction={app.startAction}
            confirmUpdate={app.confirmUpdate}
            confirmReinstall={app.confirmReinstall}
            confirmUninstall={app.confirmUninstall}
            runDiagnose={app.runDiagnose}
            diagnose={app.diagnose}
            progress={app.progress}
            steps={app.steps}
          />

          <ControlTab
            active={app.activeTab === 'control'}
            isButtonDisabled={app.isButtonDisabled}
            controlInfo={app.controlInfo}
            refreshControlInfo={app.refreshControlInfo}
            copyControlInfo={app.copyControlInfo}
          />

          <ConfigTab
            active={app.activeTab === 'config'}
            settingsForm={app.settingsForm}
            setSettingsForm={app.setSettingsForm}
            autoStartEnabled={app.autoStartEnabled}
            setAutostartEnabled={app.setAutostartEnabled}
            isButtonDisabled={app.isButtonDisabled}
            saveSettings={app.saveSettings}
            exportSettings={app.exportSettings}
            importSettings={app.importSettings}
            pluginPanels={app.pluginPanels}
            uiRunning={app.uiRunning}
            runPluginPanelAction={app.runPluginPanelAction}
          />

          <MarketplaceTab
            active={app.activeTab === 'marketplace'}
            marketplace={app.marketplaceView}
            isButtonDisabled={app.isButtonDisabled}
            loadMarketplace={app.loadMarketplace}
            setQuery={app.setMarketplaceQuery}
            setActiveCategory={app.setMarketplaceCategory}
            installCommunityMarketplacePlugin={app.installCommunityMarketplacePlugin}
            installOfficialMarketplacePlugin={app.installOfficialMarketplacePlugin}
            installCommunityMarketplacePlugins={app.installCommunityMarketplacePlugins}
            installMarketplaceSkill={app.installMarketplaceSkill}
            installSkillSection={app.installSkillSection}
          />

          <LogsTab
            active={app.activeTab === 'logs'}
            logContainerRef={app.logContainerRef}
            visibleLogs={app.visibleLogs}
            logPlaceholder={app.logPlaceholder}
            logFilter={app.logFilter}
            setLogFilter={app.setLogFilter}
            resetLog={app.resetLog}
            inputEnabled={app.inputEnabled}
            stdinValue={app.stdinValue}
            setStdinValue={app.setStdinValue}
            sendStdin={app.sendStdin}
          />

        </div>
      </div>
    </div>
  );
}
