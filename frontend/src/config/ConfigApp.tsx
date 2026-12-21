import React, { useState } from 'react';
import { HeroUIProvider, Tabs, Tab, Spinner } from '@heroui/react';
import { BarChart3, Settings as SettingsIcon, ShoppingBag, Code, Info } from 'lucide-react';
import { usePluginConfig } from './hooks/usePluginConfig';
import { ConfigHeader } from './components/ConfigHeader';
import { SettingsTab } from './tabs/settings/SettingsTab';
import { StatisticsTab } from './tabs/statistics/StatisticsTab';
import { MarketplaceTab } from './tabs/marketplace/MarketplaceTab';
import { ApiDocTab } from './tabs/api/ApiDocTab';
import { AboutTab } from './tabs/about/AboutTab';
import { useTranslation } from '../shared/i18n';

export const ConfigApp: React.FC = () => {
  const { t } = useTranslation();
  const [selectedTab, setSelectedTab] = useState<string>('statistics');
  const { config, loading, saving, saveSuccess, updateField, updateConfig } = usePluginConfig();

  if (loading) {
    return (
      <HeroUIProvider>
        <div className="dark text-foreground bg-transparent p-12 flex items-center justify-center min-h-[400px]">
          <Spinner label="Loading JellyEmu Dashboard..." color="primary" size="lg" />
        </div>
      </HeroUIProvider>
    );
  }

  return (
    <HeroUIProvider>
      <div className="dark text-foreground bg-transparent min-h-screen w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Header */}
        <ConfigHeader version={__APP_VERSION__} />

        {/* HeroUI Modern Solid Full-Width Segmented Navigation */}
        <div className="w-full">
          <Tabs
            selectedKey={selectedTab}
            onSelectionChange={(key) => setSelectedTab(key as string)}
            aria-label="JellyEmu Navigation Tabs"
            color="primary"
            variant="solid"
            radius="lg"
            size="lg"
            classNames={{
              base: "w-full max-w-full pb-1",
              tabList: "w-full flex items-center gap-1 sm:gap-1.5 p-1 sm:p-1.5 bg-[#141416]/90 border border-white/10 backdrop-blur-2xl rounded-2xl shadow-xl justify-between",
              cursor: "bg-gradient-to-r from-primary to-primary-600 shadow-lg shadow-primary/30 rounded-xl",
              tab: "flex-1 min-w-0 sm:min-w-[120px] h-10 sm:h-11 px-2 sm:px-3 text-slate-400 hover:text-white data-[selected=true]:text-white font-semibold text-sm transition-all duration-200 rounded-xl",
              tabContent: "font-bold tracking-wide flex items-center justify-center gap-2 text-sm",
              panel: "pt-6 w-full max-w-full"
            }}
          >
            <Tab
              key="statistics"
              title={
                <div className="flex items-center gap-2" title={t('config.tabs.statistics')} aria-label={t('config.tabs.statistics')}>
                  <BarChart3 className="w-4 h-4 text-cyan-400 group-data-[selected=true]:text-white transition-colors shrink-0" />
                  <span className="hidden sm:inline">{t('config.tabs.statistics')}</span>
                </div>
              }
            >
              <StatisticsTab
                showcaseEnabled={config.EnablePublicShowcase ?? true}
                onToggleShowcase={(enabled) => {
                  updateField('EnablePublicShowcase', enabled);
                  void updateConfig({ ...config, EnablePublicShowcase: enabled });
                }}
              />
            </Tab>

            <Tab
              key="settings"
              title={
                <div className="flex items-center gap-2" title={t('config.tabs.settings')} aria-label={t('config.tabs.settings')}>
                  <SettingsIcon className="w-4 h-4 text-blue-400 group-data-[selected=true]:text-white transition-colors shrink-0" />
                  <span className="hidden sm:inline">{t('config.tabs.settings')}</span>
                </div>
              }
            >
              <SettingsTab
                config={config}
                onUpdate={updateField}
                onSave={() => updateConfig(config)}
                saving={saving}
                saveSuccess={saveSuccess}
              />
            </Tab>

            <Tab
              key="marketplace"
              title={
                <div className="flex items-center gap-2" title={t('config.tabs.marketplace')} aria-label={t('config.tabs.marketplace')}>
                  <ShoppingBag className="w-4 h-4 text-emerald-400 group-data-[selected=true]:text-white transition-colors shrink-0" />
                  <span className="hidden sm:inline">{t('config.tabs.marketplace')}</span>
                </div>
              }
            >
              <MarketplaceTab />
            </Tab>

            <Tab
              key="api"
              title={
                <div className="flex items-center gap-2" title={t('config.tabs.api')} aria-label={t('config.tabs.api')}>
                  <Code className="w-4 h-4 text-amber-400 group-data-[selected=true]:text-white transition-colors shrink-0" />
                  <span className="hidden sm:inline">{t('config.tabs.api')}</span>
                </div>
              }
            >
              <ApiDocTab />
            </Tab>

            <Tab
              key="about"
              title={
                <div className="flex items-center gap-2" title={t('config.tabs.about')} aria-label={t('config.tabs.about')}>
                  <Info className="w-4 h-4 text-sky-400 group-data-[selected=true]:text-white transition-colors shrink-0" />
                  <span className="hidden sm:inline">{t('config.tabs.about')}</span>
                </div>
              }
            >
              <AboutTab />
            </Tab>
          </Tabs>
        </div>
      </div>
    </HeroUIProvider>
  );
};
