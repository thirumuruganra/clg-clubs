import React from 'react';
import wavcIcon from '../../assets/WAVC-edit.png';
import SidebarProfileFooter from '../layout/SidebarProfileFooter';
import SideNavShell from '../layout/SideNavShell';
import { Dropdown } from '../ui/dropdown';
import { getPersonInitial } from '../../lib/utils';

const ClubDashboardSidebar = ({
  mobileMenuOpen,
  sideNavItems,
  activeTab,
  setActiveTab,
  setMobileMenuOpen,
  club,
  clubIconUrl,
  clubInitial,
  user,
  isClubHead = true,
  navigate,
  logout,
  managedClubs = [],
  onSwitchClub = () => {},
}) => {
  const mappedNavItems = sideNavItems.map((item) => ({
    key: item.tab,
    label: item.label,
    icon: item.icon,
    active: activeTab === item.tab,
    tab: item.tab,
  }));

  const sidebarHeader = (
    <div className="space-y-3">
      <div className="flex items-center gap-3 px-3 pt-1">
        {clubIconUrl ? (
          <img src={clubIconUrl} alt="" className="size-8 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
        ) : (
          <img src={wavcIcon} alt="" className="size-8 shrink-0 object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold" title={club?.name || 'Your club'}>
            {club?.name || 'Your club'}
          </span>
          <p className="text-xs text-text-secondary">Club Admin</p>
        </div>
      </div>

      {managedClubs.length > 1 && (
        <Dropdown
          id="club-switcher"
          ariaLabel="Switch club"
          value={club?.id}
          onChange={onSwitchClub}
          options={managedClubs.map((c) => ({ value: c.id, label: c.name }))}
        />
      )}
    </div>
  );

  const sidebarBody = !isClubHead && (
    <button
      type="button"
      onClick={() => {
        navigate('/student/dashboard');
        setMobileMenuOpen(false);
      }}
      className="interactive-press touch-target flex w-full items-center gap-2 rounded-md border border-border-subtle px-4 py-2 text-left text-sm font-medium text-text-secondary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:border-border-strong dark:text-text-dark-secondary dark:hover:bg-border-strong"
    >
      <span className="material-symbols-outlined icon-sm" aria-hidden="true">arrow_back</span>
      Back to Student Dashboard
    </button>
  );

  const sidebarFooter = (
    <SidebarProfileFooter
      name={user?.name || 'Club Admin'}
      subtitle={isClubHead ? 'Club Head' : 'Club Admin'}
      avatarUrl={isClubHead ? clubIconUrl : user?.picture}
      avatarAlt={isClubHead ? (club?.name || 'Club') : (user?.name || 'Student')}
      fallbackInitial={isClubHead ? clubInitial : getPersonInitial(user)}
      onProfileClick={() => navigate('/club/profile')}
      onLogout={logout}
    />
  );

  return (
    <SideNavShell
      ariaLabel="Club dashboard navigation"
      mobileMenuOpen={mobileMenuOpen}
      navItems={mappedNavItems}
      onNavSelect={(item) => {
        setActiveTab(item.tab);
        setMobileMenuOpen(false);
      }}
      header={sidebarHeader}
      bodyContent={sidebarBody}
      footer={sidebarFooter}
    />
  );
};

export default ClubDashboardSidebar;
