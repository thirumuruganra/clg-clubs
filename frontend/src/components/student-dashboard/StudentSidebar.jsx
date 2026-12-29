import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth-context';
import SidebarProfileFooter from '../layout/SidebarProfileFooter';
import SideNavShell from '../layout/SideNavShell';
import { cn, getPersonInitial } from '../../lib/utils';

const sideNavItems = [
  { label: 'Dashboard', icon: 'dashboard', path: '/student/dashboard' },
  { label: 'Calendar', icon: 'event', path: '/student/calendar' },
  { label: 'Clubs', icon: 'groups', path: '/student/clubs' },
];

// The same pages as a bottom bar below lg. AppShell leaves room for it (data-tab-bar).
const StudentTabBar = ({ pathname, onSelect }) => (
  <nav
    data-tab-bar
    aria-label="Main pages"
    className="glass-chrome fixed inset-x-(--shell-gap) bottom-[calc(var(--shell-gap)+env(safe-area-inset-bottom))] z-30 flex h-16 overflow-hidden rounded-full border lg:hidden"
  >
    {sideNavItems.map((item) => {
      const active = pathname.startsWith(item.path);
      return (
        <button
          key={item.path}
          type="button"
          onClick={() => onSelect(item.path)}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'flex h-full flex-1 flex-col items-center justify-center gap-1 text-xs focus-visible:-outline-offset-4',
            active ? 'font-bold text-primary' : 'font-medium text-text-secondary',
          )}
        >
          <span className={cn('flex h-6 w-16 items-center justify-center rounded-full', active && 'bg-primary/15')}>
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">{item.icon}</span>
          </span>
          {item.label}
        </button>
      );
    })}
  </nav>
);

const StudentSidebar = ({ mobileMenuOpen, onClose, children }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleNavigate = (path) => {
    navigate(path);
    if (onClose) onClose();
  };

  const hasClubAdminAccess = user?.role === 'CLUB_ADMIN' || Boolean(user?.managed_club_id);
  const navItemsWithClubAdmin = hasClubAdminAccess
    ? [...sideNavItems, { label: 'Club Admin', icon: 'admin_panel_settings', path: '/club/dashboard' }]
    : sideNavItems;

  const mappedNavItems = navItemsWithClubAdmin.map((item) => ({
    key: item.path,
    label: item.label,
    icon: item.icon,
    active: location.pathname.startsWith(item.path),
    path: item.path,
  }));

  const sidebarFooter = (
    <SidebarProfileFooter
      name={user?.name || 'Student'}
      subtitle="Student"
      avatarUrl={user?.picture || ''}
      avatarAlt={user?.name || 'Student'}
      fallbackInitial={getPersonInitial(user)}
      onProfileClick={() => handleNavigate('/student/profile')}
      onLogout={logout}
    />
  );

  return (
    <>
      <SideNavShell
        ariaLabel="Student navigation"
        mobileMenuOpen={mobileMenuOpen}
        navItems={mappedNavItems}
        onNavSelect={(item) => handleNavigate(item.path)}
        bodyContent={children}
        footer={sidebarFooter}
      />
      <StudentTabBar pathname={location.pathname} onSelect={handleNavigate} />
    </>
  );
};

export default StudentSidebar;